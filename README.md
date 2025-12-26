# TeamSync Backend

A comprehensive backend API for team collaboration with realtime chat, task management, notifications, and file uploads.

## Features

- ✅ User authentication (JWT)
- ✅ Team creation & role management (Owner, Manager, Member)
- ✅ Task boards with full CRUD operations
- ✅ Realtime chat using Socket.io
- ✅ Email & in-app notifications
- ✅ File uploads for attachments

## Tech Stack

- **Node.js** with Express
- **Prisma** ORM
- **PostgreSQL** database
- **Socket.io** for realtime communication
- **JWT** for authentication
- **Multer** for file uploads
- **Nodemailer** for email notifications

## Setup Instructions

### 1. Install Dependencies

```bash
npm install
```

### 2. Configure Environment Variables

Create a `.env` file in the root directory (use `.env.example` as reference):

```env
DATABASE_URL="postgresql://user:password@localhost:5432/teamsync?schema=public"
JWT_SECRET=your-super-secret-jwt-key-change-this-in-production
JWT_EXPIRES_IN=7d
PORT=3000
NODE_ENV=development

# Email Configuration
SMTP_HOST=smtp.gmail.com
SMTP_PORT=587
SMTP_USER=your-email@gmail.com
SMTP_PASS=your-app-password
SMTP_FROM=noreply@teamsync.com

# File Upload
UPLOAD_DIR=./uploads
MAX_FILE_SIZE=10485760
```

### 3. Database Setup

```bash
# Generate Prisma Client
npm run prisma:generate

# Run migrations
npm run prisma:migrate

# (Optional) Open Prisma Studio to view data
npm run prisma:studio
```

### 4. Start the Server

```bash
# Development mode (with auto-reload)
npm run dev

# Production mode
npm start
```

## API Endpoints

### Authentication

- `POST /api/auth/register` - Register new user
- `POST /api/auth/login` - Login user
- `GET /api/auth/me` - Get current user

### Teams

- `GET /api/teams` - Get all teams for current user
- `POST /api/teams` - Create new team
- `GET /api/teams/:teamId` - Get team details
- `PUT /api/teams/:teamId` - Update team (Owner/Manager only)
- `DELETE /api/teams/:teamId` - Delete team (Owner only)
- `POST /api/teams/:teamId/members` - Add member to team
- `PUT /api/teams/:teamId/members/:userId` - Update member role (Owner only)
- `DELETE /api/teams/:teamId/members/:userId` - Remove member (Owner/Manager only)

### Tasks

- `GET /api/tasks/team/:teamId` - Get all tasks for a team
- `GET /api/tasks/:taskId` - Get task details
- `POST /api/tasks` - Create new task
- `PUT /api/tasks/:taskId` - Update task
- `DELETE /api/tasks/:taskId` - Delete task
- `POST /api/tasks/:taskId/comments` - Add comment to task

### Files

- `POST /api/files/upload` - Upload file (multipart/form-data)
- `GET /api/files/:fileId` - Get file metadata
- `GET /api/files/:fileId/download` - Download file
- `DELETE /api/files/:fileId` - Delete file

### Notifications

- `GET /api/notifications` - Get all notifications
- `GET /api/notifications/unread/count` - Get unread count
- `PUT /api/notifications/:notificationId/read` - Mark as read
- `PUT /api/notifications/read-all` - Mark all as read
- `DELETE /api/notifications/:notificationId` - Delete notification

## Socket.io Events

### Client → Server

- `join-team` - Join a team's chat room
- `leave-team` - Leave a team's chat room
- `send-message` - Send a chat message
- `get-messages` - Get chat history

### Server → Client

- `joined-team` - Confirmation of joining team
- `new-message` - New message received
- `messages-history` - Chat history response
- `error` - Error occurred

## Authentication

All protected routes require a JWT token in the Authorization header:

```
Authorization: Bearer <token>
```

For Socket.io, pass the token in the connection:

```javascript
const socket = io('http://localhost:3000', {
  auth: {
    token: 'your-jwt-token'
  }
});
```

## File Uploads

Files are stored in the `uploads/` directory (configurable via `UPLOAD_DIR`). When uploading, include:
- `file`: The file to upload
- `taskId` or `teamId`: Destination for the file

## Role Permissions

- **OWNER**: Full control (create, update, delete team, manage members)
- **MANAGER**: Can update team, manage members (except owner), create/update tasks
- **MEMBER**: Can view team, create tasks, comment

## Database Schema

The Prisma schema includes:
- Users
- Teams & TeamMembers (with roles)
- Tasks & TaskComments
- ChatRooms & ChatMessages
- Notifications
- Files

## Notes

- Email notifications require proper SMTP configuration
- File uploads are stored locally (consider cloud storage for production)
- Socket.io CORS is set to `*` - configure properly for production
- JWT secret should be strong and kept secure

