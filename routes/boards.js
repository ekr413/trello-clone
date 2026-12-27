const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { access, ROLES, roleForBoard, blocked } = require('../access');
const router = express.Router();
router.use(requireAuth);

const title = (t) => (typeof t === 'string' && t.trim() && t.trim().length <= 100 ? t.trim() : null);

// Boards I own plus boards shared with me (accepted invitations).
router.get('/', (req, res) => {
  const rows = db.prepare(
    `SELECT b.id, b.title, b.created_at, b.user_id = ? AS owned, u.email AS owner_email,
       CASE WHEN b.user_id = ? THEN 'owner' ELSE (SELECT m2.role FROM board_members m2 WHERE m2.board_id = b.id AND m2.user_id = ?) END AS role,
       (SELECT COUNT(*) FROM board_members m WHERE m.board_id = b.id) AS member_count,
       (SELECT COUNT(*) FROM invitations i WHERE i.board_id = b.id AND i.status = 'pending' AND b.user_id = ?) AS pending_count
     FROM boards b JOIN users u ON u.id = b.user_id WHERE ${access('b.id')} ORDER BY b.id`)
    .all(req.user.id, req.user.id, req.user.id, req.user.id, req.user.id, req.user.id);
  res.json(rows.map((r) => ({ ...r, owned: !!r.owned })));
});

// Owner or member: may view and edit lists and cards.
const owns = (req) => db.prepare(`SELECT 1 FROM boards WHERE id = ? AND ${access('id')}`).get(req.params.id, req.user.id, req.user.id);
// Owner only: rename, delete, invite, remove others.
const isOwner = (req) => db.prepare('SELECT 1 FROM boards WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);

router.get('/:id', (req, res) => {
  const b = db.prepare(`SELECT id, title, user_id = ? AS owned FROM boards WHERE id = ? AND ${access('id')}`)
    .get(req.user.id, req.params.id, req.user.id, req.user.id);
  if (!b) return res.status(404).json({ error: 'Not found' });
  res.json({ ...b, owned: !!b.owned, role: roleForBoard(b.id, req.user.id) });
});

router.get('/:id/members', (req, res) => {
  const b = db.prepare(
    `SELECT b.user_id AS owner_id, u.email AS owner_email FROM boards b JOIN users u ON u.id = b.user_id
     WHERE b.id = ? AND ${access('b.id')}`).get(req.params.id, req.user.id, req.user.id);
  if (!b) return res.status(404).json({ error: 'Not found' });
  const owned = b.owner_id === req.user.id;
  const members = db.prepare(
    'SELECT u.id, u.email, m.role FROM board_members m JOIN users u ON u.id = m.user_id WHERE m.board_id = ? ORDER BY u.email').all(req.params.id);
  const invites = owned ? db.prepare(
    `SELECT i.id, u.email, i.role FROM invitations i JOIN users u ON u.id = i.invitee_id
     WHERE i.board_id = ? AND i.status = 'pending' ORDER BY i.id`).all(req.params.id) : [];
  res.json({ owner: { id: b.owner_id, email: b.owner_email }, members, invites, you: req.user.id, owned, role: roleForBoard(req.params.id, req.user.id) });
});

// Invite a registered user, by email, to share this board. They answer from the app (Accept / Decline).
router.post('/:id/invites', (req, res) => {
  if (!isOwner(req)) return res.status(404).json({ error: 'Not found' });
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!email) return res.status(400).json({ error: 'Enter an email address.' });
  const role = req.body.role === undefined ? 'editor' : req.body.role;
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Role must be editor or viewer.' });
  const user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email);
  if (!user) return res.status(404).json({ error: 'No registered user has that email.' });
  if (user.id === req.user.id) return res.status(400).json({ error: "You can't invite yourself." });
  if (db.prepare('SELECT 1 FROM board_members WHERE board_id = ? AND user_id = ?').get(req.params.id, user.id))
    return res.status(409).json({ error: 'That person is already a member.' });
  if (db.prepare("SELECT 1 FROM invitations WHERE board_id = ? AND invitee_id = ? AND status = 'pending'").get(req.params.id, user.id))
    return res.status(409).json({ error: 'That person already has a pending invitation.' });
  const id = db.prepare('INSERT INTO invitations (board_id, inviter_id, invitee_id, role) VALUES (?, ?, ?, ?)')
    .run(req.params.id, req.user.id, user.id, role).lastInsertRowid;
  res.status(201).json({ id, email: user.email, role });
});

// The owner can change a member's role (editor <-> viewer).
router.patch('/:id/members/:userId', (req, res) => {
  if (!isOwner(req)) return res.status(404).json({ error: 'Not found' });
  if (!ROLES.includes(req.body.role)) return res.status(400).json({ error: 'Role must be editor or viewer.' });
  const r = db.prepare('UPDATE board_members SET role = ? WHERE board_id = ? AND user_id = ?').run(req.body.role, req.params.id, Number(req.params.userId));
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.json({ user_id: Number(req.params.userId), role: req.body.role });
});

router.delete('/:id/invites/:inviteId', (req, res) => {
  if (!isOwner(req)) return res.status(404).json({ error: 'Not found' });
  const r = db.prepare("DELETE FROM invitations WHERE id = ? AND board_id = ? AND status = 'pending'").run(req.params.inviteId, req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

// The owner can remove a member; a member can remove themselves (leave).
router.delete('/:id/members/:userId', (req, res) => {
  const target = Number(req.params.userId);
  if (!owns(req) || !(isOwner(req) || target === req.user.id)) return res.status(404).json({ error: 'Not found' });
  const r = db.prepare('DELETE FROM board_members WHERE board_id = ? AND user_id = ?').run(req.params.id, target);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

router.get('/:id/lists', (req, res) => {
  if (!owns(req)) return res.status(404).json({ error: 'Not found' });
  res.json(db.prepare('SELECT id, title, position FROM lists WHERE board_id = ? ORDER BY position, id').all(req.params.id));
});

router.get('/:id/cards', (req, res) => {
  if (!owns(req)) return res.status(404).json({ error: 'Not found' });
  const cards = db.prepare(
    `SELECT c.id, c.list_id, c.title, c.description, c.due_date, c.priority, c.position,
       (SELECT COUNT(*) FROM checklist_items i WHERE i.card_id = c.id) AS items_total,
       (SELECT COUNT(*) FROM checklist_items i WHERE i.card_id = c.id AND i.done = 1) AS items_done
     FROM cards c JOIN lists l ON l.id = c.list_id WHERE l.board_id = ? ORDER BY c.position, c.id`).all(req.params.id);
  const labels = db.prepare(
    `SELECT k.card_id, k.id, k.name, k.color FROM card_labels k JOIN cards c ON c.id = k.card_id
     JOIN lists l ON l.id = c.list_id WHERE l.board_id = ? ORDER BY k.id`).all(req.params.id);
  for (const c of cards) c.labels = labels.filter((k) => k.card_id === c.id).map(({ id, name, color }) => ({ id, name, color }));
  res.json(cards);
});

router.post('/:id/lists', (req, res) => {
  const t = title(req.body.title);
  if (!t) return res.status(400).json({ error: 'Title is required (max 100 characters).' });
  if (blocked(res, roleForBoard(req.params.id, req.user.id))) return;
  const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM lists WHERE board_id = ?').get(req.params.id).p;
  const id = db.prepare('INSERT INTO lists (board_id, title, position) VALUES (?, ?, ?)').run(req.params.id, t, pos).lastInsertRowid;
  res.status(201).json({ id, title: t, position: pos });
});

router.post('/', (req, res) => {
  const t = title(req.body.title);
  if (!t) return res.status(400).json({ error: 'Title is required (max 100 characters).' });
  const id = db.prepare('INSERT INTO boards (user_id, title) VALUES (?, ?)').run(req.user.id, t).lastInsertRowid;
  res.status(201).json(db.prepare('SELECT id, title, created_at FROM boards WHERE id = ?').get(id));
});

router.patch('/:id', (req, res) => {
  const t = title(req.body.title);
  if (!t) return res.status(400).json({ error: 'Title is required (max 100 characters).' });
  const r = db.prepare('UPDATE boards SET title = ? WHERE id = ? AND user_id = ?').run(t, req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.json({ id: Number(req.params.id), title: t });
});

router.delete('/:id', (req, res) => {
  const r = db.prepare('DELETE FROM boards WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

module.exports = router;
