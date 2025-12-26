import prisma from '../config/database.js';
import { sendEmail } from '../config/email.js';

export const createNotification = async (userId, type, title, message, metadata = null) => {
  try {
    const notification = await prisma.notification.create({
      data: {
        userId,
        type,
        title,
        message,
        metadata: metadata ? JSON.stringify(metadata) : null,
      },
      include: {
        user: {
          select: {
            email: true,
            name: true,
          },
        },
      },
    });

    // Send email notification
    const emailHtml = `
      <h2>${title}</h2>
      <p>${message}</p>
      ${metadata ? `<p>Details: ${JSON.stringify(metadata, null, 2)}</p>` : ''}
    `;

    await sendEmail(notification.user.email, title, emailHtml);

    return notification;
  } catch (error) {
    console.error('Error creating notification:', error);
    return null;
  }
};

export const notifyTaskAssigned = async (assigneeId, taskId, taskTitle, teamName) => {
  return createNotification(
    assigneeId,
    'TASK_ASSIGNED',
    'New Task Assigned',
    `You have been assigned to task "${taskTitle}" in team "${teamName}"`,
    { taskId, taskTitle, teamName }
  );
};

export const notifyTaskUpdated = async (userId, taskId, taskTitle, changes) => {
  return createNotification(
    userId,
    'TASK_UPDATED',
    'Task Updated',
    `Task "${taskTitle}" has been updated`,
    { taskId, taskTitle, changes }
  );
};

export const notifyTeamInvited = async (userId, teamId, teamName, inviterName) => {
  return createNotification(
    userId,
    'TEAM_INVITED',
    'Team Invitation',
    `${inviterName} has invited you to join team "${teamName}"`,
    { teamId, teamName, inviterName }
  );
};

export const notifyChatMentioned = async (userId, chatRoomId, messageId, mentionedBy) => {
  return createNotification(
    userId,
    'CHAT_MENTIONED',
    'You were mentioned in chat',
    `${mentionedBy} mentioned you in a chat message`,
    { chatRoomId, messageId, mentionedBy }
  );
};

export const notifyFileUploaded = async (userId, fileName, teamName) => {
  return createNotification(
    userId,
    'FILE_UPLOADED',
    'New File Uploaded',
    `A new file "${fileName}" has been uploaded to team "${teamName}"`,
    { fileName, teamName }
  );
};

