import express from 'express';
import { body, validationResult } from 'express-validator';
import { authenticate, checkTeamRole } from '../middleware/auth.js';
import prisma from '../config/database.js';
import { notifyTeamInvited } from '../utils/notifications.js';

const router = express.Router();

// All routes require authentication
router.use(authenticate);

// Get all teams for current user
router.get('/', async (req, res) => {
  try {
    const teams = await prisma.team.findMany({
      where: {
        members: {
          some: {
            userId: req.user.id,
          },
        },
      },
      include: {
        members: {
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
        },
        _count: {
          select: {
            tasks: true,
            members: true,
          },
        },
      },
    });

    res.json({ teams });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Create team
router.post(
  '/',
  [
    body('name').trim().notEmpty().withMessage('Team name is required'),
    body('description').optional().trim(),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { name, description } = req.body;

      const team = await prisma.team.create({
        data: {
          name,
          description,
          members: {
            create: {
              userId: req.user.id,
              role: 'OWNER',
            },
          },
        },
        include: {
          members: {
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
          },
        },
      });

      res.status(201).json({ team });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }
);

// Get team by ID
router.get('/:teamId', async (req, res) => {
  try {
    const { teamId } = req.params;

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

    const team = await prisma.team.findUnique({
      where: { id: teamId },
      include: {
        members: {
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
        },
        _count: {
          select: {
            tasks: true,
            members: true,
          },
        },
      },
    });

    res.json({ team });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Update team
router.put(
  '/:teamId',
  checkTeamRole(['OWNER', 'MANAGER']),
  [
    body('name').optional().trim().notEmpty(),
    body('description').optional().trim(),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { teamId } = req.params;
      const { name, description } = req.body;

      const team = await prisma.team.update({
        where: { id: teamId },
        data: {
          ...(name && { name }),
          ...(description !== undefined && { description }),
        },
        include: {
          members: {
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
          },
        },
      });

      res.json({ team });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }
);

// Delete team (only owner)
router.delete('/:teamId', checkTeamRole(['OWNER']), async (req, res) => {
  try {
    const { teamId } = req.params;

    await prisma.team.delete({
      where: { id: teamId },
    });

    res.json({ message: 'Team deleted successfully' });
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

// Add member to team
router.post(
  '/:teamId/members',
  checkTeamRole(['OWNER', 'MANAGER']),
  [
    body('email').isEmail().normalizeEmail(),
    body('role').optional().isIn(['MEMBER', 'MANAGER']),
  ],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { teamId } = req.params;
      const { email, role = 'MEMBER' } = req.body;

      const user = await prisma.user.findUnique({
        where: { email },
      });

      if (!user) {
        return res.status(404).json({ error: 'User not found' });
      }

      const existingMember = await prisma.teamMember.findUnique({
        where: {
          userId_teamId: {
            userId: user.id,
            teamId,
          },
        },
      });

      if (existingMember) {
        return res.status(400).json({ error: 'User is already a member of this team' });
      }

      const team = await prisma.team.findUnique({
        where: { id: teamId },
      });

      const membership = await prisma.teamMember.create({
        data: {
          userId: user.id,
          teamId,
          role,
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

      // Send notification
      await notifyTeamInvited(user.id, teamId, team.name, req.user.name);

      res.status(201).json({ membership });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }
);

// Update member role
router.put(
  '/:teamId/members/:userId',
  checkTeamRole(['OWNER']),
  [body('role').isIn(['MEMBER', 'MANAGER', 'OWNER'])],
  async (req, res) => {
    try {
      const errors = validationResult(req);
      if (!errors.isEmpty()) {
        return res.status(400).json({ errors: errors.array() });
      }

      const { teamId, userId } = req.params;
      const { role } = req.body;

      // Prevent changing owner role
      const currentMember = await prisma.teamMember.findUnique({
        where: {
          userId_teamId: {
            userId,
            teamId,
          },
        },
      });

      if (currentMember?.role === 'OWNER' && role !== 'OWNER') {
        return res.status(400).json({ error: 'Cannot change owner role' });
      }

      const membership = await prisma.teamMember.update({
        where: {
          userId_teamId: {
            userId,
            teamId,
          },
        },
        data: { role },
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

      res.json({ membership });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }
);

// Remove member from team
router.delete(
  '/:teamId/members/:userId',
  checkTeamRole(['OWNER', 'MANAGER']),
  async (req, res) => {
    try {
      const { teamId, userId } = req.params;

      // Prevent removing owner
      const member = await prisma.teamMember.findUnique({
        where: {
          userId_teamId: {
            userId,
            teamId,
          },
        },
      });

      if (member?.role === 'OWNER') {
        return res.status(400).json({ error: 'Cannot remove team owner' });
      }

      await prisma.teamMember.delete({
        where: {
          userId_teamId: {
            userId,
            teamId,
          },
        },
      });

      res.json({ message: 'Member removed successfully' });
    } catch (error) {
      res.status(500).json({ error: error.message });
    }
  }
);

export default router;

