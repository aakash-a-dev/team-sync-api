import express from 'express';
import { body, validationResult } from 'express-validator';
import { authenticate, checkTeamRole } from '../middleware/auth.js';
import prisma from '../config/database.js';
import { notifyTaskAssigned, notifyTaskUpdated } from '../utils/notifications.js';

const router = express.Router();

// All routes require authentication
router.use(authenticate);

// Get all tasks for a team
router.get('/team/:teamId', async (req, res) => {
  try {
    const { teamId } = req.params;
    const { status, assigneeId } = req.query;

    // Check if user is team member
    const membership = await prisma.teamMember.findUnique({
      where: {
        userId_teamId: {
          userId: req.user.id,
          teamId,
        },
      },
    });

    if (!membership) {
      return res.status(403).json({ error: 'You are not a member of this team' });
    }

    const where = {
      teamId,
      ...(status && { status }),
      ...(assigneeId && { assigneeId }),
    };

    const tasks = await prisma.task.findMany({
      where,
      include: {
        creator: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
          },
        },
        assignee: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
          },
        },
        comments: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                avatar: true,
              },
            },
          },
          orderBy: {
            createdAt: 'desc',
          },
        },
        attachments: {
          select: {
            id: true,
            filename: true,
            originalName: true,
            mimeType: true,
            size: true,
            createdAt: true,
          },
        },
        _count: {
          select: {
            comments: true,
            attachments: true,
          },
        },
      },
      orderBy: {
        createdAt: 'desc',
      },
    });

    res.json({ tasks });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Get task by ID
router.get('/:taskId', async (req, res) => {
  try {
    const { taskId } = req.params;

    const task = await prisma.task.findUnique({
      where: { id: taskId },
      include: {
        creator: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
          },
        },
        assignee: {
          select: {
            id: true,
            name: true,
            email: true,
            avatar: true,
          },
        },
        team: {
          select: {
            id: true,
            name: true,
          },
        },
        comments: {
          include: {
            user: {
              select: {
                id: true,
                name: true,
                avatar: true,
              },
            },
          },
          orderBy: {
            createdAt: 'asc',
          },
        },
        attachments: {
          select: {
            id: true,
            filename: true,
            originalName: true,
            mimeType: true,
            size: true,
            createdAt: true,
          },
        },
      },
    });

    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    // Check if user is team member
    const membership = await prisma.teamMember.findUnique({
      where: {
        userId_teamId: {
          userId: req.user.id,
          teamId: task.teamId,
        },
      },
    });

    if (!membership) {
      return res.status(403).json({ error: 'You are not a member of this team' });
    }

    res.json({ task });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create task
router.post(
  '/',
  [
    body('title').trim().notEmpty().withMessage('Title is required'),
    body('description').optional().trim(),
    body('teamId').notEmpty().withMessage('Team ID is required'),
    body('assigneeId').optional().isUUID(),
    body('status').optional().isIn(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']),
    body('priority').optional().isInt({ min: 0, max: 2 }),
    body('dueDate').optional().isISO8601(),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { title, description, teamId, assigneeId, status, priority, dueDate } = req.body;

      // Check if user is team member
      const membership = await prisma.teamMember.findUnique({
        where: {
          userId_teamId: {
            userId: req.user.id,
            teamId,
          },
        },
      });

      if (!membership) {
        return res.status(403).json({ error: 'You are not a member of this team' });
      }

      const task = await prisma.task.create({
        data: {
          title,
          description,
          teamId,
          creatorId: req.user.id,
          assigneeId,
          status: status || 'TODO',
          priority: priority || 0,
          dueDate: dueDate ? new Date(dueDate) : null,
        },
        include: {
          creator: {
            select: {
              id: true,
              name: true,
              email: true,
              avatar: true,
            },
          },
          assignee: {
            select: {
              id: true,
              name: true,
              email: true,
              avatar: true,
            },
          },
          team: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      });

      // Notify assignee if assigned
      if (assigneeId && assigneeId !== req.user.id) {
        await notifyTaskAssigned(assigneeId, task.id, task.title, task.team.name);
      }

      res.status(201).json({ task });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }
);

// Update task
router.put(
  '/:taskId',
  [
    body('title').optional().trim().notEmpty(),
    body('description').optional().trim(),
    body('status').optional().isIn(['TODO', 'IN_PROGRESS', 'IN_REVIEW', 'DONE']),
    body('priority').optional().isInt({ min: 0, max: 2 }),
    body('assigneeId').optional().isUUID(),
    body('dueDate').optional().isISO8601(),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { taskId } = req.params;
      const { title, description, status, priority, assigneeId, dueDate } = req.body;

      const existingTask = await prisma.task.findUnique({
        where: { id: taskId },
        include: {
          team: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      });

      if (!existingTask) {
        return res.status(404).json({ error: 'Task not found' });
      }

      // Check if user is team member
      const membership = await prisma.teamMember.findUnique({
        where: {
          userId_teamId: {
            userId: req.user.id,
            teamId: existingTask.teamId,
          },
        },
      });

      if (!membership) {
        return res.status(403).json({ error: 'You are not a member of this team' });
      }

      const changes = {};
      if (title !== undefined) changes.title = title;
      if (description !== undefined) changes.description = description;
      if (status !== undefined) changes.status = status;
      if (priority !== undefined) changes.priority = priority;
      if (assigneeId !== undefined) changes.assigneeId = assigneeId;
      if (dueDate !== undefined) changes.dueDate = dueDate ? new Date(dueDate) : null;

      const task = await prisma.task.update({
        where: { id: taskId },
        data: changes,
        include: {
          creator: {
            select: {
              id: true,
              name: true,
              email: true,
              avatar: true,
            },
          },
          assignee: {
            select: {
              id: true,
              name: true,
              email: true,
              avatar: true,
            },
          },
          team: {
            select: {
              id: true,
              name: true,
            },
          },
        },
      });

      // Notify assignee if changed
      if (assigneeId && assigneeId !== existingTask.assigneeId && assigneeId !== req.user.id) {
        await notifyTaskAssigned(assigneeId, task.id, task.title, task.team.name);
      }

      // Notify creator and assignee of updates
      if (existingTask.creatorId !== req.user.id) {
        await notifyTaskUpdated(existingTask.creatorId, task.id, task.title, changes);
      }
      if (existingTask.assigneeId && existingTask.assigneeId !== req.user.id) {
        await notifyTaskUpdated(existingTask.assigneeId, task.id, task.title, changes);
      }

      res.json({ task });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }
);

// Delete task
router.delete('/:taskId', async (req, res) => {
  try {
    const { taskId } = req.params;

    const task = await prisma.task.findUnique({
      where: { id: taskId },
    });

    if (!task) {
      return res.status(404).json({ error: 'Task not found' });
    }

    // Check permissions - only creator, assignee, or team manager/owner can delete
    const membership = await prisma.teamMember.findUnique({
      where: {
        userId_teamId: {
          userId: req.user.id,
          teamId: task.teamId,
        },
      },
    });

    if (!membership) {
      return res.status(403).json({ error: 'You are not a member of this team' });
    }

    const canDelete =
      task.creatorId === req.user.id ||
      task.assigneeId === req.user.id ||
      ['OWNER', 'MANAGER'].includes(membership.role);

    if (!canDelete) {
      return res.status(403).json({ error: 'You do not have permission to delete this task' });
    }

    await prisma.task.delete({
      where: { id: taskId },
    });

    res.json({ message: 'Task deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Add comment to task
router.post(
  '/:taskId/comments',
  [body('content').trim().notEmpty().withMessage('Comment content is required')],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { taskId } = req.params;
      const { content } = req.body;

      const task = await prisma.task.findUnique({
        where: { id: taskId },
      });

      if (!task) {
        return res.status(404).json({ error: 'Task not found' });
      }

      // Check if user is team member
      const membership = await prisma.teamMember.findUnique({
        where: {
          userId_teamId: {
            userId: req.user.id,
            teamId: task.teamId,
          },
        },
      });

      if (!membership) {
        return res.status(403).json({ error: 'You are not a member of this team' });
      }

      const comment = await prisma.taskComment.create({
        data: {
          content,
          taskId,
          userId: req.user.id,
        },
        include: {
          user: {
            select: {
              id: true,
              name: true,
              avatar: true,
            },
          },
        },
      });

      // Notify task creator and assignee
      if (task.creatorId !== req.user.id) {
        await notifyTaskUpdated(task.creatorId, taskId, task.title, { comment: 'New comment added' });
      }
      if (task.assigneeId && task.assigneeId !== req.user.id) {
        await notifyTaskUpdated(task.assigneeId, taskId, task.title, { comment: 'New comment added' });
      }

      res.status(201).json({ comment });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }
);

export default router;

