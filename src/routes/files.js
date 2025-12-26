import express from 'express';
import { authenticate } from '../middleware/auth.js';
import { upload } from '../middleware/upload.js';
import prisma from '../config/database.js';
import { notifyFileUploaded } from '../utils/notifications.js';
import path from 'path';
import fs from 'fs';

const router = express.Router();

// All routes require authentication
router.use(authenticate);

// Upload file
router.post('/upload', upload.single('file'), async (req, res) => {
  try {
    if (!req.file) {
      return res.status(400).json({ error: 'No file uploaded' });
    }

    const { taskId, teamId } = req.body;

    if (!taskId && !teamId) {
      // Delete uploaded file if no destination specified
      fs.unlinkSync(req.file.path);
      return res.status(400).json({ error: 'Either taskId or teamId is required' });
    }

    // Verify user has access
    if (taskId) {
      const task = await prisma.task.findUnique({
        where: { id: taskId },
      });

      if (!task) {
        fs.unlinkSync(req.file.path);
        return res.status(404).json({ error: 'Task not found' });
      }

      const membership = await prisma.teamMember.findUnique({
        where: {
          userId_teamId: {
            userId: req.user.id,
            teamId: task.teamId,
          },
        },
      });

      if (!membership) {
        fs.unlinkSync(req.file.path);
        return res.status(403).json({ error: 'You are not a member of this team' });
      }
    }

    if (teamId) {
      const membership = await prisma.teamMember.findUnique({
        where: {
          userId_teamId: {
            userId: req.user.id,
            teamId,
          },
        },
      });

      if (!membership) {
        fs.unlinkSync(req.file.path);
        return res.status(403).json({ error: 'You are not a member of this team' });
      }
    }

    const file = await prisma.file.create({
      data: {
        filename: req.file.filename,
        originalName: req.file.originalname,
        mimeType: req.file.mimetype,
        size: req.file.size,
        path: req.file.path,
        uploadedById: req.user.id,
        taskId: taskId || null,
        teamId: teamId || null,
      },
      include: {
        uploadedBy: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    // Notify team members if uploaded to team
    if (teamId) {
      const team = await prisma.team.findUnique({
        where: { id: teamId },
        include: {
          members: {
            where: {
              userId: {
                not: req.user.id,
              },
            },
          },
        },
      });

      if (team) {
        for (const member of team.members) {
          await notifyFileUploaded(member.userId, req.file.originalname, team.name);
        }
      }
    }

    res.status(201).json({ file });
  } catch (error) {
    if (req.file) {
      fs.unlinkSync(req.file.path);
    }
    res.status(500).json({ error: error.message });
  }
});

// Get file by ID
router.get('/:fileId', async (req, res) => {
  try {
    const { fileId } = req.params;

    const file = await prisma.file.findUnique({
      where: { id: fileId },
      include: {
        uploadedBy: {
          select: {
            id: true,
            name: true,
            email: true,
          },
        },
      },
    });

    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }

    // Verify access
    if (file.taskId) {
      const task = await prisma.task.findUnique({
        where: { id: file.taskId },
      });

      const membership = await prisma.teamMember.findUnique({
        where: {
          userId_teamId: {
            userId: req.user.id,
            teamId: task.teamId,
          },
        },
      });

      if (!membership) {
        return res.status(403).json({ error: 'Access denied' });
      }
    }

    if (file.teamId) {
      const membership = await prisma.teamMember.findUnique({
        where: {
          userId_teamId: {
            userId: req.user.id,
            teamId: file.teamId,
          },
        },
      });

      if (!membership) {
        return res.status(403).json({ error: 'Access denied' });
      }
    }

    res.json({ file });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Download file
router.get('/:fileId/download', async (req, res) => {
  try {
    const { fileId } = req.params;

    const file = await prisma.file.findUnique({
      where: { id: fileId },
    });

    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }

    // Verify access
    if (file.taskId) {
      const task = await prisma.task.findUnique({
        where: { id: file.taskId },
      });

      const membership = await prisma.teamMember.findUnique({
        where: {
          userId_teamId: {
            userId: req.user.id,
            teamId: task.teamId,
          },
        },
      });

      if (!membership) {
        return res.status(403).json({ error: 'Access denied' });
      }
    }

    if (file.teamId) {
      const membership = await prisma.teamMember.findUnique({
        where: {
          userId_teamId: {
            userId: req.user.id,
            teamId: file.teamId,
          },
        },
      });

      if (!membership) {
        return res.status(403).json({ error: 'Access denied' });
      }
    }

    if (!fs.existsSync(file.path)) {
      return res.status(404).json({ error: 'File not found on server' });
    }

    res.download(file.path, file.originalName);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Delete file
router.delete('/:fileId', async (req, res) => {
  try {
    const { fileId } = req.params;

    const file = await prisma.file.findUnique({
      where: { id: fileId },
    });

    if (!file) {
      return res.status(404).json({ error: 'File not found' });
    }

    // Only uploader or team owner/manager can delete
    if (file.uploadedById !== req.user.id) {
      if (file.teamId) {
        const membership = await prisma.teamMember.findUnique({
          where: {
            userId_teamId: {
              userId: req.user.id,
              teamId: file.teamId,
            },
          },
        });

        if (!membership || !['OWNER', 'MANAGER'].includes(membership.role)) {
          return res.status(403).json({ error: 'You do not have permission to delete this file' });
        }
      } else {
        return res.status(403).json({ error: 'You do not have permission to delete this file' });
      }
    }

    // Delete file from filesystem
    if (fs.existsSync(file.path)) {
      fs.unlinkSync(file.path);
    }

    await prisma.file.delete({
      where: { id: fileId },
    });

    res.json({ message: 'File deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

export default router;

