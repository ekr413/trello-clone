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
-- Invitations to an email address that has no account yet. They become normal invitations when that person signs up.
CREATE TABLE IF NOT EXISTS email_invites (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
  inviter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  role TEXT NOT NULL DEFAULT 'editor',
  card_id INTEGER REFERENCES cards(id) ON DELETE CASCADE,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
);
-- People given access to one single card (not the whole board).
CREATE TABLE IF NOT EXISTS card_members (
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL DEFAULT 'editor',
  PRIMARY KEY (card_id, user_id)
);
-- Who a card is assigned to (people who can open the card), and the discussion on it.
CREATE TABLE IF NOT EXISTS card_assignees (
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  PRIMARY KEY (card_id, user_id)
);
CREATE TABLE IF NOT EXISTS comments (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  card_id INTEGER NOT NULL REFERENCES cards(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  body TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  edited_at TEXT
);
CREATE INDEX IF NOT EXISTS comments_by_card ON comments(card_id, id);
-- What happened that a person should hear about (shown under the bell).
CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  type TEXT NOT NULL,
  actor_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  board_id INTEGER REFERENCES boards(id) ON DELETE CASCADE,
  card_id INTEGER REFERENCES cards(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  extra TEXT,
  link TEXT NOT NULL DEFAULT '/boards.html',
  created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
  read_at TEXT
);
CREATE INDEX IF NOT EXISTS notifications_by_user ON notifications(user_id, id);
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
// Card-level sharing: invitations (and waiting email invitations) can point at a single card.
if (!db.prepare('PRAGMA table_info(invitations)').all().some((c) => c.name === 'card_id')) {
  db.exec('ALTER TABLE invitations ADD COLUMN card_id INTEGER REFERENCES cards(id) ON DELETE CASCADE');
}
db.exec('DROP INDEX IF EXISTS one_pending_invite');
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS one_pending_invite_v2 ON invitations(board_id, invitee_id, COALESCE(card_id, 0)) WHERE status = 'pending'");
if (!db.prepare('PRAGMA table_info(email_invites)').all().some((c) => c.name === 'card_id')) {
  // older shape had UNIQUE(board_id, email) inline: rebuild the table (keeps its rows)
  db.exec(`ALTER TABLE email_invites RENAME TO email_invites_old;
    CREATE TABLE email_invites (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      board_id INTEGER NOT NULL REFERENCES boards(id) ON DELETE CASCADE,
      inviter_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      email TEXT NOT NULL,
      role TEXT NOT NULL DEFAULT 'editor',
      card_id INTEGER REFERENCES cards(id) ON DELETE CASCADE,
      created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
    );
    INSERT INTO email_invites (id, board_id, inviter_id, email, role, created_at) SELECT id, board_id, inviter_id, email, role, created_at FROM email_invites_old;
    DROP TABLE email_invites_old;`);
}
db.exec('CREATE UNIQUE INDEX IF NOT EXISTS one_email_invite ON email_invites(board_id, email, COALESCE(card_id, 0))');
if (!db.prepare('PRAGMA table_info(users)').all().some((c) => c.name === 'name')) {
  db.exec('ALTER TABLE users ADD COLUMN name TEXT');
}
if (!db.prepare('PRAGMA table_info(cards)').all().some((c) => c.name === 'priority')) {
  db.exec('ALTER TABLE cards ADD COLUMN priority TEXT');
}
if (!db.prepare('PRAGMA table_info(cards)').all().some((c) => c.name === 'done')) {
  db.exec('ALTER TABLE cards ADD COLUMN done INTEGER NOT NULL DEFAULT 0');
}
// Card status is To do / In progress / Done. "Done" is the done column; "started" marks work in progress.
if (!db.prepare('PRAGMA table_info(cards)').all().some((c) => c.name === 'started')) {
  db.exec('ALTER TABLE cards ADD COLUMN started INTEGER NOT NULL DEFAULT 0');
}
module.exports = db;
