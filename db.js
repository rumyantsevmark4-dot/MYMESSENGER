const Database = require('better-sqlite3');
const path = require('path');
const fs = require('fs');

const db = new Database(path.join(__dirname, 'localmessenger.db'));
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

// Создаем папки для загрузок
const dirs = ['public/uploads/avatars', 'public/uploads/voice', 'public/uploads/circles', 'public/uploads/videos', 'public/uploads/stickers', 'public/uploads/wallpapers'];
dirs.forEach(d => { if (!fs.existsSync(path.join(__dirname, d))) fs.mkdirSync(path.join(__dirname, d), { recursive: true }); });

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL,
  username_lower TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  display_name TEXT,
  bio TEXT DEFAULT '',
  age INTEGER,
  avatar_path TEXT,
  wallpaper_path TEXT,
  settings TEXT DEFAULT '{}',
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS friends (
  user_id INTEGER NOT NULL,
  friend_id INTEGER NOT NULL,
  status TEXT DEFAULT 'pending',
  PRIMARY KEY (user_id, friend_id)
);

CREATE TABLE IF NOT EXISTS videos (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  video_path TEXT NOT NULL,
  description TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS posts (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL,
  content TEXT NOT NULL,
  image_path TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS communities (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  description TEXT DEFAULT '',
  emoji TEXT DEFAULT '💬',
  color TEXT DEFAULT '#6366f1',
  avatar_path TEXT,
  type TEXT DEFAULT 'community',
  owner_id INTEGER NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS community_members (
  community_id INTEGER NOT NULL,
  user_id INTEGER NOT NULL,
  PRIMARY KEY (community_id, user_id)
);

CREATE TABLE IF NOT EXISTS messages_dm (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  from_id INTEGER NOT NULL,
  to_id INTEGER NOT NULL,
  content TEXT,
  type TEXT DEFAULT 'text',
  attachment_path TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS messages_community (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  community_id INTEGER NOT NULL,
  from_id INTEGER NOT NULL,
  content TEXT,
  type TEXT DEFAULT 'text',
  attachment_path TEXT,
  created_at TEXT DEFAULT (datetime('now'))
);

CREATE TABLE IF NOT EXISTS stickers (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  owner_id INTEGER,
  file_path TEXT NOT NULL,
  created_at TEXT DEFAULT (datetime('now'))
);

-- Стандартные стикеры
INSERT OR IGNORE INTO stickers (owner_id, file_path) VALUES 
(NULL, 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f600/512.webp'),
(NULL, 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f60e/512.webp'),
(NULL, 'https://fonts.gstatic.com/s/e/notoemoji/latest/1f525/512.webp');
`);
module.exports = db;