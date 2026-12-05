const express = require('express');
const http = require('http');
const path = require('path');
const bcrypt = require('bcryptjs');
const jwt = require('jsonwebtoken');
const multer = require('multer');
const { Server } = require('socket.io');
const db = require('./db');

const app = express();
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' }, maxHttpBufferSize: 1e8 });
const PORT = process.env.PORT || 3000;
const JWT_SECRET = 'secret-key-change-me';

app.use(express.json());
app.use(express.static(path.join(__dirname, 'public')));
app.use('/uploads', express.static(path.join(__dirname, 'public/uploads')));

// Загрузка файлов
const storage = multer.diskStorage({
  destination: (req, file, cb) => {
    let dest = 'public/uploads/';
    if (file.fieldname === 'avatar') dest += 'avatars/';
    else if (file.fieldname === 'voice') dest += 'voice/';
    else if (file.fieldname === 'circle') dest += 'circles/';
    else if (file.fieldname === 'video') dest += 'videos/';
    else if (file.fieldname === 'sticker') dest += 'stickers/';
    else if (file.fieldname === 'wallpaper') dest += 'wallpapers/';
    cb(null, path.join(__dirname, dest));
  },
  filename: (req, file, cb) => cb(null, Date.now() + path.extname(file.originalname))
});
const upload = multer({ storage, limits: { fileSize: 50 * 1024 * 1024 } });

const onlineUsers = new Map();
const auth = (req, res, next) => {
  const token = req.headers.authorization?.split(' ')[1];
  if (!token) return res.status(401).json({ error: 'Нет токена' });
  try { req.user = db.prepare('SELECT * FROM users WHERE id = ?').get(jwt.verify(token, JWT_SECRET).id); next(); }
  catch { res.status(401).json({ error: 'Ошибка токена' }); }
};

// AUTH
app.post('/api/register', (req, res) => {
  const { username, password } = req.body;
  if (!username || username.length < 3) return res.status(400).json({ error: 'Ник от 3 символов' });
  if (db.prepare('SELECT id FROM users WHERE username_lower = ?').get(username.toLowerCase())) return res.status(400).json({ error: 'Занят' });
  const info = db.prepare('INSERT INTO users (username, username_lower, password_hash, display_name) VALUES (?, ?, ?, ?)').run(username, username.toLowerCase(), bcrypt.hashSync(password, 10), username);
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(info.lastInsertRowid);
  res.json({ token: jwt.sign({ id: user.id }, JWT_SECRET), user });
});
app.post('/api/login', (req, res) => {
  const user = db.prepare('SELECT * FROM users WHERE username_lower = ?').get(req.body.username.toLowerCase());
  if (!user || !bcrypt.compareSync(req.body.password, user.password_hash)) return res.status(401).json({ error: 'Неверные данные' });
  res.json({ token: jwt.sign({ id: user.id }, JWT_SECRET), user });
});
app.get('/api/me', auth, (req, res) => res.json(req.user));
app.patch('/api/me', auth, (req, res) => {
  const { display_name, bio, age, settings } = req.body;
  db.prepare('UPDATE users SET display_name = ?, bio = ?, age = ?, settings = ? WHERE id = ?').run(display_name, bio, age, settings, req.user.id);
  res.json(db.prepare('SELECT * FROM users WHERE id = ?').get(req.user.id));
});
app.get('/api/users', auth, (req, res) => res.json(db.prepare('SELECT id, username, display_name, avatar_path FROM users WHERE id != ?').all(req.user.id)));

// ЗАГРУЗКИ
app.post('/api/upload/:type', auth, upload.single('file'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Нет файла' });
  const type = req.params.type;
  const filePath = `/uploads/${type}s/${req.file.filename}`;
  if (type === 'avatar') db.prepare('UPDATE users SET avatar_path = ? WHERE id = ?').run(filePath, req.user.id);
  if (type === 'wallpaper') db.prepare('UPDATE users SET wallpaper_path = ? WHERE id = ?').run(filePath, req.user.id);
  res.json({ path: filePath });
});

// ВИДЕО И ПОСТЫ
app.get('/api/videos', auth, (req, res) => res.json(db.prepare('SELECT v.*, u.display_name, u.avatar_path FROM videos v JOIN users u ON u.id = v.user_id ORDER BY v.id DESC').all()));
app.post('/api/videos', auth, upload.single('video'), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'Нет видео' });
  db.prepare('INSERT INTO videos (user_id, video_path, description) VALUES (?, ?, ?)').run(req.user.id, `/uploads/videos/${req.file.filename}`, req.body.description || '');
  res.json({ ok: true });
});
app.get('/api/posts', auth, (req, res) => res.json(db.prepare('SELECT p.*, u.display_name, u.avatar_path FROM posts p JOIN users u ON u.id = p.user_id ORDER BY p.id DESC').all()));
app.post('/api/posts', auth, (req, res) => {
  db.prepare('INSERT INTO posts (user_id, content) VALUES (?, ?)').run(req.user.id, req.body.content);
  res.json({ ok: true });
});

// ГРУППЫ И ЧАТЫ
app.get('/api/chats', auth, (req, res) => {
  const comms = db.prepare(`SELECT c.*, (SELECT COUNT(*) FROM community_members WHERE community_id = c.id) as members FROM communities c JOIN community_members m ON m.community_id = c.id WHERE m.user_id = ?`).all(req.user.id);
  res.json(comms);
});
app.post('/api/communities', auth, upload.single('avatar'), (req, res) => {
  const { name, description, type } = req.body;
  let avatarPath = null;
  if (req.file) avatarPath = `/uploads/avatars/${req.file.filename}`;
  const info = db.prepare('INSERT INTO communities (name, description, type, avatar_path, owner_id) VALUES (?, ?, ?, ?, ?)').run(name, description, type || 'group', avatarPath, req.user.id);
  db.prepare('INSERT INTO community_members (community_id, user_id) VALUES (?, ?)').run(info.lastInsertRowid, req.user.id);
  res.json({ ok: true });
});
app.get('/api/communities/:id/messages', auth, (req, res) => {
  res.json(db.prepare('SELECT m.*, u.display_name, u.avatar_path FROM messages_community m JOIN users u ON u.id = m.from_id WHERE m.community_id = ? ORDER BY m.id ASC').all(req.params.id));
});
app.get('/api/dm/:otherId/messages', auth, (req, res) => {
  const otherId = req.params.otherId;
  res.json(db.prepare(`SELECT m.*, u.display_name, u.avatar_path FROM messages_dm m JOIN users u ON u.id = m.from_id WHERE (m.from_id = ? AND m.to_id = ?) OR (m.from_id = ? AND m.to_id = ?) ORDER BY m.id ASC`).all(req.user.id, otherId, otherId, req.user.id));
});

// СТИКЕРЫ
app.get('/api/stickers', auth, (req, res) => res.json(db.prepare('SELECT * FROM stickers WHERE owner_id IS NULL OR owner_id = ?').all(req.user.id)));
app.post('/api/stickers', auth, upload.single('sticker'), (req, res) => {
  db.prepare('INSERT INTO stickers (owner_id, file_path) VALUES (?, ?)').run(req.user.id, `/uploads/stickers/${req.file.filename}`);
  res.json({ ok: true });
});

// ДРУЗЬЯ
app.get('/api/friends', auth, (req, res) => {
  res.json(db.prepare(`SELECT u.id, u.display_name, u.avatar_path FROM users u JOIN friends f ON (f.friend_id = u.id AND f.user_id = ?) OR (f.user_id = u.id AND f.friend_id = ?) WHERE f.status = 'accepted'`).all(req.user.id, req.user.id));
});
app.post('/api/friends/request/:id', auth, (req, res) => {
  db.prepare('INSERT OR IGNORE INTO friends (user_id, friend_id) VALUES (?, ?)').run(req.user.id, req.params.id);
  res.json({ ok: true });
});

// SOCKET.IO
io.use((socket, next) => {
  try {
    const token = socket.handshake.auth?.token;
    socket.user = db.prepare('SELECT * FROM users WHERE id = ?').get(jwt.verify(token, JWT_SECRET).id);
    if (!socket.user) throw new Error();
    next();
  } catch { next(new Error('Auth failed')); }
});

io.on('connection', (socket) => {
  const uid = socket.user.id;
  if (!onlineUsers.has(uid)) onlineUsers.set(uid, new Set());
  onlineUsers.get(uid).add(socket.id);
  
  socket.on('message', ({ type, to, content, msgType, attachmentPath }) => {
    if (type === 'dm') {
      const info = db.prepare('INSERT INTO messages_dm (from_id, to_id, content, type, attachment_path) VALUES (?, ?, ?, ?, ?)').run(uid, to, content, msgType, attachmentPath);
      const msg = db.prepare('SELECT m.*, u.display_name, u.avatar_path FROM messages_dm m JOIN users u ON u.id = m.from_id WHERE m.id = ?').get(info.lastInsertRowid);
      socket.emit('message', msg);
      onlineUsers.get(Number(to))?.forEach(sid => io.to(sid).emit('message', msg));
    } else {
      const info = db.prepare('INSERT INTO messages_community (community_id, from_id, content, type, attachment_path) VALUES (?, ?, ?, ?, ?)').run(to, uid, content, msgType, attachmentPath);
      const msg = db.prepare('SELECT m.*, u.display_name, u.avatar_path FROM messages_community m JOIN users u ON u.id = m.from_id WHERE m.id = ?').get(info.lastInsertRowid);
      io.emit('community_message', { chatId: to, ...msg });
    }
  });

  socket.on('disconnect', () => {
    onlineUsers.get(uid)?.delete(socket.id);
    if (onlineUsers.get(uid)?.size === 0) onlineUsers.delete(uid);
  });
});

server.listen(PORT, () => console.log('✅ http://localhost:' + PORT));