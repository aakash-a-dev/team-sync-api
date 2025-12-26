import { Server } from 'socket.io';
import jwt from 'jsonwebtoken';
import prisma from '../config/database.js';
import { notifyChatMentioned } from '../utils/notifications.js';

export const setupSocketIO = (server) => {
  const io = new Server(server, {
    cors: {
      origin: '*', // Configure this properly in production
      methods: ['GET', 'POST'],
    },
  });

  // Authentication middleware for Socket.io
  io.use(async (socket, next) => {
    try {
      const token = socket.handshake.auth.token || socket.handshake.headers.authorization?.split(' ')[1];

      if (!token) {
        return next(new Error('Authentication error'));
      }

      const decoded = jwt.verify(token, process.env.JWT_SECRET);
      const user = await prisma.user.findUnique({
        where: { id: decoded.userId },
        select: {
          id: true,
          email: true,
          name: true,
          avatar: true,
        },
      });

      if (!user) {
        return next(new Error('User not found'));
      }

      socket.user = user;
      next();
    } catch (error) {
      next(new Error('Authentication error'));
    }
  });

  io.on('connection', (socket) => {
    console.log(`User connected: ${socket.user.name} (${socket.user.id})`);

    // Join team chat rooms
    socket.on('join-team', async (teamId) => {
      try {
        // Verify user is team member
        const membership = await prisma.teamMember.findUnique({
          where: {
            userId_teamId: {
              userId: socket.user.id,
              teamId,
            },
          },
        });

        if (!membership) {
          socket.emit('error', { message: 'You are not a member of this team' });
          return;
        }

        // Get or create chat room for team
        let chatRoom = await prisma.chatRoom.findFirst({
          where: { teamId },
        });

        if (!chatRoom) {
          chatRoom = await prisma.chatRoom.create({
            data: {
              name: `Team Chat`,
              teamId,
            },
          });
        }

        socket.join(`team-${teamId}`);
        socket.emit('joined-team', { teamId, chatRoomId: chatRoom.id });
      } catch (error) {
        socket.emit('error', { message: error.message });
      }
    });

    // Leave team chat
    socket.on('leave-team', (teamId) => {
      socket.leave(`team-${teamId}`);
      socket.emit('left-team', { teamId });
    });

    // Send message
    socket.on('send-message', async (data) => {
      try {
        const { chatRoomId, content } = data;

        if (!content || !content.trim()) {
          socket.emit('error', { message: 'Message content is required' });
          return;
        }

        // Verify chat room exists and user has access
        const chatRoom = await prisma.chatRoom.findUnique({
          where: { id: chatRoomId },
          include: {
            team: {
              include: {
                members: true,
              },
            },
          },
        });

        if (!chatRoom) {
          socket.emit('error', { message: 'Chat room not found' });
          return;
        }

        const membership = chatRoom.team.members.find(
          (m) => m.userId === socket.user.id
        );

        if (!membership) {
          socket.emit('error', { message: 'You are not a member of this team' });
          return;
        }

        // Create message
        const message = await prisma.chatMessage.create({
          data: {
            content: content.trim(),
            userId: socket.user.id,
            chatRoomId,
          },
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                avatar: true,
              },
            },
          },
        });

        // Check for mentions (@username)
        const mentionRegex = /@(\w+)/g;
        const mentions = content.match(mentionRegex);

        if (mentions) {
          // Get all team members
          const teamMembers = await prisma.teamMember.findMany({
            where: { teamId: chatRoom.teamId },
            include: {
              user: {
                select: {
                  id: true,
                  name: true,
                  email: true,
                },
              },
            },
          });

          // Notify mentioned users
          for (const mention of mentions) {
            const mentionedName = mention.substring(1).toLowerCase();
            const mentionedUser = teamMembers.find(
              (m) => m.user.name.toLowerCase() === mentionedName
            );

            if (mentionedUser && mentionedUser.userId !== socket.user.id) {
              await notifyChatMentioned(
                mentionedUser.userId,
                chatRoomId,
                message.id,
                socket.user.name
              );
            }
          }
        }

        // Broadcast message to all users in the team
        io.to(`team-${chatRoom.teamId}`).emit('new-message', {
          message,
          chatRoomId,
        });
      } catch (error) {
        socket.emit('error', { message: error.message });
      }
    });

    // Get chat history
    socket.on('get-messages', async (data) => {
      try {
        const { chatRoomId, limit = 50 } = data;

        const chatRoom = await prisma.chatRoom.findUnique({
          where: { id: chatRoomId },
          include: {
            team: {
              include: {
                members: true,
              },
            },
          },
        });

        if (!chatRoom) {
          socket.emit('error', { message: 'Chat room not found' });
          return;
        }

        const membership = chatRoom.team.members.find(
          (m) => m.userId === socket.user.id
        );

        if (!membership) {
          socket.emit('error', { message: 'You are not a member of this team' });
          return;
        }

        const messages = await prisma.chatMessage.findMany({
          where: { chatRoomId },
          include: {
            user: {
              select: {
                id: true,
                name: true,
                email: true,
                avatar: true,
              },
            },
          },
          orderBy: {
            createdAt: 'desc',
          },
          take: parseInt(limit),
        });

        socket.emit('messages-history', {
          messages: messages.reverse(),
          chatRoomId,
        });
      } catch (error) {
        socket.emit('error', { message: error.message });
      }
    });

    socket.on('disconnect', () => {
      console.log(`User disconnected: ${socket.user.name} (${socket.user.id})`);
    });
  });

  return io;
};

