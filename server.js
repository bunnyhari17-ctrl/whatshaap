const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const path = require('path');

const app = express();
const server = http.createServer(app);
const io = new Server(server, {
  cors: { origin: '*' }
});

app.use(express.static(path.join(__dirname)));

// In-memory store
const users = new Map(); // socketId -> { id, username, color, joinedAt }
const messages = [];     // persisted for session so new joiners see history

const AVATAR_COLORS = [
  '#00a884','#f5a623','#e74c3c','#9b59b6',
  '#3498db','#1abc9c','#e67e22','#2ecc71',
];
let colorIdx = 0;

function getColor() {
  return AVATAR_COLORS[colorIdx++ % AVATAR_COLORS.length];
}

io.on('connection', (socket) => {
  console.log(`[+] Socket connected: ${socket.id}`);

  /* ── JOIN ── */
  socket.on('join', ({ username }) => {
    const user = {
      id: socket.id,
      username: username.trim().slice(0, 24) || 'Anonymous',
      color: getColor(),
      joinedAt: Date.now(),
    };
    users.set(socket.id, user);

    // Send current state to the joining user
    socket.emit('init', {
      myId: socket.id,
      user,
      users: Array.from(users.values()),
      history: messages.slice(-60), // last 60 messages
    });

    // Tell everyone else
    socket.broadcast.emit('user_joined', user);
    io.emit('users_update', Array.from(users.values()));

    // System message
    const sysMsg = {
      id: `sys-${Date.now()}`,
      type: 'system',
      text: `${user.username} joined the chat`,
      timestamp: new Date().toISOString(),
    };
    messages.push(sysMsg);
    io.emit('message', sysMsg);
  });

  /* ── MESSAGE ── */
  socket.on('message', ({ text }) => {
    const user = users.get(socket.id);
    if (!user || !text || !text.trim()) return;

    const msg = {
      id: `${socket.id}-${Date.now()}`,
      type: 'chat',
      from: socket.id,
      username: user.username,
      color: user.color,
      text: text.trim().slice(0, 1000),
      timestamp: new Date().toISOString(),
    };

    messages.push(msg);
    if (messages.length > 200) messages.splice(0, messages.length - 200);

    io.emit('message', msg);
  });

  /* ── TYPING ── */
  socket.on('typing', ({ isTyping }) => {
    const user = users.get(socket.id);
    if (!user) return;
    socket.broadcast.emit('typing', {
      id: socket.id,
      username: user.username,
      color: user.color,
      isTyping,
    });
  });

  /* ── DISCONNECT ── */
  socket.on('disconnect', () => {
    const user = users.get(socket.id);
    users.delete(socket.id);
    console.log(`[-] Socket disconnected: ${socket.id}`);

    if (user) {
      io.emit('user_left', { id: socket.id, username: user.username });
      io.emit('users_update', Array.from(users.values()));

      const sysMsg = {
        id: `sys-${Date.now()}`,
        type: 'system',
        text: `${user.username} left the chat`,
        timestamp: new Date().toISOString(),
      };
      messages.push(sysMsg);
      io.emit('message', sysMsg);
    }
  });
});

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => {
  console.log(`\n✅  WhatsApp Clone running → http://localhost:${PORT}\n`);
});
