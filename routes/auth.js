const express = require('express');
const bcrypt = require('bcryptjs');
const db = require('../db');
const { sign, requireAuth } = require('../middleware/auth');
const { notify } = require('./../notify');
const router = express.Router();

const valid = (e, p) =>
  typeof e === 'string' && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e) &&
  typeof p === 'string' && p.length >= 8;

const cleanName = (n) => (typeof n === 'string' && n.trim() && n.trim().length <= 50 ? n.trim().replace(/\s+/g, ' ') : null);

router.post('/signup', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const { password } = req.body;
  const name = cleanName(req.body.name);
  if (!name) return res.status(400).json({ error: 'Enter your name (up to 50 characters).' });
  if (!valid(email, password))
    return res.status(400).json({ error: 'Enter a valid email and a password of at least 8 characters.' });
  if (db.prepare('SELECT 1 FROM users WHERE email = ?').get(email))
    return res.status(409).json({ error: 'Email already registered.' });
  const hash = bcrypt.hashSync(password, 10);
  const id = db.prepare('INSERT INTO users (email, name, password_hash) VALUES (?, ?, ?)').run(email, name, hash).lastInsertRowid;
  // Anyone who invited this address before it had an account: turn those into normal invitations to accept or decline.
  const waiting = db.prepare('SELECT board_id, card_id, inviter_id, role FROM email_invites WHERE email = ?').all(email);
  for (const w of waiting) { const t = w.card_id ? db.prepare('SELECT title FROM cards WHERE id = ?').get(w.card_id) : db.prepare('SELECT title FROM boards WHERE id = ?').get(w.board_id); if (t) notify(id, { type: 'invite', actorId: w.inviter_id, boardId: w.board_id, cardId: w.card_id, title: t.title, extra: w.role }); }
  for (const w of waiting) db.prepare('INSERT OR IGNORE INTO invitations (board_id, card_id, inviter_id, invitee_id, role) VALUES (?, ?, ?, ?, ?)').run(w.board_id, w.card_id, w.inviter_id, id, w.role);
  db.prepare('DELETE FROM email_invites WHERE email = ?').run(email);
  res.status(201).json({ token: sign({ id, email }) });
});

router.post('/login', (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email = ?').get(email);
  if (!user || typeof req.body.password !== 'string' || !bcrypt.compareSync(req.body.password, user.password_hash))
    return res.status(401).json({ error: 'Invalid email or password.' });
  res.json({ token: sign(user) });
});

// Read from the database (not the token) so a changed name shows up straight away.
router.get('/me', requireAuth, (req, res) => {
  const u = db.prepare('SELECT id, email, name FROM users WHERE id = ?').get(req.user.id);
  if (!u) return res.status(401).json({ error: 'Unauthorized' });
  res.json(u);
});

router.patch('/me', requireAuth, (req, res) => {
  const name = cleanName(req.body.name);
  if (!name) return res.status(400).json({ error: 'Enter your name (up to 50 characters).' });
  db.prepare('UPDATE users SET name = ? WHERE id = ?').run(name, req.user.id);
  res.json({ id: req.user.id, name });
});

module.exports = router;
