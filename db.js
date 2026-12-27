const Database = require('better-sqlite3');
const db = new Database(process.env.DB_FILE || 'app.db');
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');
db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  email TEXT NOT NULL UNIQUE,
  password_hash TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS boards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE TABLE IF NOT EXISTS lists (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS cards (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  list_id INTEGER NOT NULL REFERENCES lists(id) ON DELETE CASCADE,
  title TEXT NOT NULL,
  description TEXT NOT NULL DEFAULT '',
  position INTEGER NOT NULL DEFAULT 0
);
CREATE TABLE IF NOT EXISTS board_members (
  board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (board_id, user_id)
);
CREATE TABLE IF NOT EXISTS invitations (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  inviter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  invitee_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  status TEXT NOT NULL DEFAULT 'pending',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE UNIQUE INDEX IF NOT EXISTS one_pending_invite ON invitations(board_id, invitee_id) WHERE status = 'pending';
-- Invitations to an email address that has no account yet. They become normal invitations when that person signs up.
CREATE TABLE IF NOT EXISTS email_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  inviter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  UNIQUE (board_id, email)
);
CREATE TABLE IF NOT EXISTS card_labels (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  name TEXT NOT NULL,
  color TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS checklist_items (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  text TEXT NOT NULL,
  done INTEGER NOT NULL DEFAULT 0,
  position INTEGER NOT NULL DEFAULT 0
);
`);
// Migration for databases created before due dates existed.
// Optional public read-only link for a single card (null = not shared).
if (!db.prepare('PRAGMA table_info(cards)').all().some((c) => c.name === 'share_token')) {
  db.exec('ALTER TABLE cards ADD COLUMN share_token TEXT');
  db.exec('CREATE UNIQUE INDEX IF NOT EXISTS cards_share_token ON cards(share_token) WHERE share_token IS NOT NULL');
}
if (!db.prepare('PRAGMA table_info(cards)').all().some((c) => c.name === 'due_date')) {
  db.exec('ALTER TABLE cards ADD COLUMN due_date TEXT');
}
// Roles: existing members become editors (what they could already do); new ones pick editor or viewer.
if (!db.prepare('PRAGMA table_info(board_members)').all().some((c) => c.name === 'role')) {
  db.exec("ALTER TABLE board_members ADD COLUMN role TEXT NOT NULL DEFAULT 'editor'");
}
if (!db.prepare('PRAGMA table_info(invitations)').all().some((c) => c.name === 'role')) {
  db.exec("ALTER TABLE invitations ADD COLUMN role TEXT NOT NULL DEFAULT 'editor'");
}
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'name')) {
  db.exec('ALTER TABLE users ADD COLUMN name TEXT');
}
if (!db.prepare('PRAGMA table_info(cards)').all().some((c) => c.name === 'priority')) {
  db.exec('ALTER TABLE cards ADD COLUMN priority TEXT');
}
module.exports = db;
