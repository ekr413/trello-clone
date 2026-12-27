const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { access, ROLES, roleForBoard, blocked } = require('../access');
const { sendInvite } = require('../mailer');
const live = require('../live');
const { notify } = require('../notify');
const router = express.Router();
const whoAmI = (id) => { const u = db.prepare('SELECT name, email FROM users WHERE id = ?').get(id); return u.name || u.email; };
router.use(requireAuth);

const title = (t) => (typeof t === 'string' && t.trim() && t.trim().length <= 100 ? t.trim() : null);

// Boards I own plus boards shared with me (accepted invitations).
router.get('/', (req, res) => {
  const rows = db.prepare(
    `SELECT b.id, b.title, b.created_at, b.user_id = ? AS owned, u.email AS owner_email,
       CASE WHEN b.user_id = ? THEN 'owner' ELSE (SELECT m2.role FROM board_members m2 WHERE m2.board_id = b.id AND m2.user_id = ?) END AS role,
       (SELECT COUNT(*) FROM board_members m WHERE m.board_id = b.id) AS member_count,
       ((SELECT COUNT(*) FROM invitations i WHERE i.board_id = b.id AND i.card_id IS NULL AND i.status = 'pending') + (SELECT COUNT(*) FROM email_invites e WHERE e.board_id = b.id AND e.card_id IS NULL)) * (b.user_id = ?) AS pending_count
     FROM boards b JOIN users u ON u.id = b.user_id WHERE ${access('b.id')} ORDER BY b.id`)
    .all(req.user.id, req.user.id, req.user.id, req.user.id, req.user.id, req.user.id);
  res.json(rows.map((r) => ({ ...r, owned: !!r.owned })));
});

// Progress on every board I can open: cards marked done and checklist tasks ticked.
router.get('/stats', (req, res) => {
  res.json(db.prepare(
    `SELECT b.id, b.title, COUNT(c.id) AS cards_total, COALESCE(SUM(c.done), 0) AS cards_done,
       COALESCE(SUM((SELECT COUNT(*) FROM checklist_items i WHERE i.card_id = c.id)), 0) AS items_total,
       COALESCE(SUM((SELECT COUNT(*) FROM checklist_items i WHERE i.card_id = c.id AND i.done = 1)), 0) AS items_done
     FROM boards b LEFT JOIN lists l ON l.board_id = b.id LEFT JOIN cards c ON c.list_id = l.id
     WHERE ${access('b.id')} GROUP BY b.id ORDER BY b.id`).all(req.user.id, req.user.id));
});

// Unfinished cards across every board I can open that have a due date or are assigned to me (the home page "My tasks").
router.get('/tasks', (req, res) => {
  const rows = db.prepare(
    `SELECT c.id, c.title, c.due_date, c.priority, b.id AS board_id, b.title AS board_title, l.title AS list_title,
       EXISTS (SELECT 1 FROM card_assignees a WHERE a.card_id = c.id AND a.user_id = ?) AS mine,
       CASE WHEN b.user_id = ? THEN 'owner' ELSE (SELECT m2.role FROM board_members m2 WHERE m2.board_id = b.id AND m2.user_id = ?) END AS role
     FROM cards c JOIN lists l ON l.id = c.list_id JOIN boards b ON b.id = l.board_id
     WHERE c.done = 0 AND ${access('b.id')}
       AND (c.due_date IS NOT NULL OR EXISTS (SELECT 1 FROM card_assignees a2 WHERE a2.card_id = c.id AND a2.user_id = ?))
     ORDER BY c.due_date IS NULL, c.due_date, CASE c.priority WHEN 'high' THEN 0 WHEN 'medium' THEN 1 ELSE 2 END, c.id LIMIT 300`)
    .all(req.user.id, req.user.id, req.user.id, req.user.id, req.user.id, req.user.id);
  res.json(rows.map((r) => ({ ...r, mine: !!r.mine })));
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
  // Pending invitations, whether or not the person has an account yet (the owner can't tell the difference).
  const invites = owned ? [
    ...db.prepare(
      `SELECT 'i' || i.id AS key, u.email, i.role, i.id AS n FROM invitations i JOIN users u ON u.id = i.invitee_id
       WHERE i.board_id = ? AND i.card_id IS NULL AND i.status = 'pending'`).all(req.params.id),
    ...db.prepare("SELECT 'e' || id AS key, email, role, created_at AS n FROM email_invites WHERE board_id = ? AND card_id IS NULL").all(req.params.id),
  ].sort((a, b) => (a.email < b.email ? -1 : 1)).map(({ key, email, role }) => ({ id: key, email, role })) : [];
  res.json({ owner: { id: b.owner_id, email: b.owner_email }, members, invites, you: req.user.id, owned, role: roleForBoard(req.params.id, req.user.id) });
});

// Invite a registered user, by email, to share this board. They answer from the app (Accept / Decline).
router.post('/:id/invites', async (req, res) => {
  if (!isOwner(req)) return res.status(404).json({ error: 'Not found' });
  const email = String(req.body.email || '').trim().toLowerCase();
  if (!email) return res.status(400).json({ error: 'Enter an email address.' });
  const role = req.body.role === undefined ? 'editor' : req.body.role;
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Role must be editor or viewer.' });
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return res.status(400).json({ error: 'Enter a valid email address.' });
  const user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email);
  if (!user) { // no account yet: keep the invitation until they sign up with this address
    if (db.prepare('SELECT 1 FROM email_invites WHERE board_id = ? AND card_id IS NULL AND email = ?').get(req.params.id, email))
      return res.status(409).json({ error: 'That person already has a pending invitation.' });
    if (db.prepare('SELECT COUNT(*) AS n FROM email_invites WHERE board_id = ? AND card_id IS NULL').get(req.params.id).n >= 50)
      return res.status(400).json({ error: 'Too many pending invitations on this board (50). Cancel some first.' });
    const eid = db.prepare('INSERT INTO email_invites (board_id, inviter_id, email, role) VALUES (?, ?, ?, ?)').run(req.params.id, req.user.id, email, role).lastInsertRowid;
    const mail = await sendInvite({ userId: req.user.id, to: email, inviter: whoAmI(req.user.id), what: 'board', title: db.prepare('SELECT title FROM boards WHERE id = ?').get(req.params.id).title, role, hasAccount: false });
    return res.status(201).json({ id: 'e' + eid, email, role, mail });
  }
  if (user.id === req.user.id) return res.status(400).json({ error: "You can't invite yourself." });
  if (db.prepare('SELECT 1 FROM board_members WHERE board_id = ? AND user_id = ?').get(req.params.id, user.id))
    return res.status(409).json({ error: 'That person is already a member.' });
  if (db.prepare("SELECT 1 FROM invitations WHERE board_id = ? AND card_id IS NULL AND invitee_id = ? AND status = 'pending'").get(req.params.id, user.id))
    return res.status(409).json({ error: 'That person already has a pending invitation.' });
  const id = db.prepare('INSERT INTO invitations (board_id, inviter_id, invitee_id, role) VALUES (?, ?, ?, ?)')
    .run(req.params.id, req.user.id, user.id, role).lastInsertRowid;
  live.toUser(user.id, { type: 'refresh' }); // their open pages show the new invitation at once
  notify(user.id, { type: 'invite', actorId: req.user.id, boardId: Number(req.params.id), title: db.prepare('SELECT title FROM boards WHERE id = ?').get(req.params.id).title, extra: role });
  const mail = await sendInvite({ userId: req.user.id, to: user.email, inviter: whoAmI(req.user.id), what: 'board', title: db.prepare('SELECT title FROM boards WHERE id = ?').get(req.params.id).title, role, hasAccount: true });
  res.status(201).json({ id, email: user.email, role, mail });
});

// The owner can change a member's role (editor <-> viewer).
router.patch('/:id/members/:userId', (req, res) => {
  if (!isOwner(req)) return res.status(404).json({ error: 'Not found' });
  if (!ROLES.includes(req.body.role)) return res.status(400).json({ error: 'Role must be editor or viewer.' });
  const r = db.prepare('UPDATE board_members SET role = ? WHERE board_id = ? AND user_id = ?').run(req.body.role, req.params.id, Number(req.params.userId));
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  notify(Number(req.params.userId), { type: 'role_changed', actorId: req.user.id, boardId: Number(req.params.id), title: db.prepare('SELECT title FROM boards WHERE id = ?').get(req.params.id).title, extra: req.body.role });
  res.json({ user_id: Number(req.params.userId), role: req.body.role });
});

router.delete('/:id/invites/:inviteId', (req, res) => {
  if (!isOwner(req)) return res.status(404).json({ error: 'Not found' });
  const key = String(req.params.inviteId);
  const r = key.startsWith('e')
    ? db.prepare('DELETE FROM email_invites WHERE id = ? AND board_id = ? AND card_id IS NULL').run(key.slice(1), req.params.id)
    : db.prepare("DELETE FROM invitations WHERE id = ? AND board_id = ? AND card_id IS NULL AND status = 'pending'").run(key.replace(/^i/, ''), req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

// The owner can remove a member; a member can remove themselves (leave).
router.delete('/:id/members/:userId', (req, res) => {
  const target = Number(req.params.userId);
  if (!owns(req) || !(isOwner(req) || target === req.user.id)) return res.status(404).json({ error: 'Not found' });
  const r = db.prepare('DELETE FROM board_members WHERE board_id = ? AND user_id = ?').run(req.params.id, target);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  if (target !== req.user.id) notify(target, { type: 'removed', actorId: req.user.id, boardId: Number(req.params.id), title: db.prepare('SELECT title FROM boards WHERE id = ?').get(req.params.id).title });
  // they can no longer open these cards (unless the card was also shared with them directly), so unassign them
  db.prepare(`DELETE FROM card_assignees WHERE user_id = ? AND card_id IN (SELECT c.id FROM cards c JOIN lists l ON l.id = c.list_id WHERE l.board_id = ?)
    AND card_id NOT IN (SELECT card_id FROM card_members WHERE user_id = ?)`).run(target, req.params.id, target);
  res.status(204).end();
});

router.get('/:id/lists', (req, res) => {
  if (!owns(req)) return res.status(404).json({ error: 'Not found' });
  res.json(db.prepare('SELECT id, title, position FROM lists WHERE board_id = ? ORDER BY position, id').all(req.params.id));
});

router.get('/:id/cards', (req, res) => {
  if (!owns(req)) return res.status(404).json({ error: 'Not found' });
  const cards = db.prepare(
    `SELECT c.id, c.list_id, c.title, c.description, c.due_date, c.priority, c.position, c.done, c.started,
       (SELECT COUNT(*) FROM checklist_items i WHERE i.card_id = c.id) AS items_total,
       (SELECT COUNT(*) FROM checklist_items i WHERE i.card_id = c.id AND i.done = 1) AS items_done
     FROM cards c JOIN lists l ON l.id = c.list_id WHERE l.board_id = ? ORDER BY c.position, c.id`).all(req.params.id);
  const labels = db.prepare(
    `SELECT k.card_id, k.id, k.name, k.color FROM card_labels k JOIN cards c ON c.id = k.card_id
     JOIN lists l ON l.id = c.list_id WHERE l.board_id = ? ORDER BY k.id`).all(req.params.id);
  for (const c of cards) c.labels = labels.filter((k) => k.card_id === c.id).map(({ id, name, color }) => ({ id, name, color }));
  const assigned = db.prepare(
    `SELECT a.card_id, u.id, u.name, u.email FROM card_assignees a JOIN users u ON u.id = a.user_id
     JOIN cards c ON c.id = a.card_id JOIN lists l ON l.id = c.list_id WHERE l.board_id = ? ORDER BY u.id`).all(req.params.id);
  const counts = Object.fromEntries(db.prepare(
    `SELECT m.card_id, COUNT(*) AS n FROM comments m JOIN cards c ON c.id = m.card_id JOIN lists l ON l.id = c.list_id
     WHERE l.board_id = ? GROUP BY m.card_id`).all(req.params.id).map((r) => [r.card_id, r.n]));
  for (const c of cards) {
    c.assignees = assigned.filter((a) => a.card_id === c.id).map(({ id, name, email }) => ({ id, name, email }));
    c.comment_count = counts[c.id] || 0;
  }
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
