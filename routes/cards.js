const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { sendInvite } = require('../mailer');
const live = require('../live');
const { notify, commentAudience } = require('../notify');
const cardInfo = (id) => db.prepare('SELECT c.title, l.board_id FROM cards c JOIN lists l ON l.id = c.list_id WHERE c.id = ?').get(id);
const router = express.Router();
const whoAmI = (id) => { const u = db.prepare('SELECT name, email FROM users WHERE id = ?').get(id); return u.name || u.email; };
router.use(requireAuth);

const COLORS = ['green', 'yellow', 'orange', 'red', 'purple', 'blue'];
const { access, cardAccess, roleForCard, boardRoleForCard, roleForBoard, blocked } = require('../access');
const own = `id = ? AND ${cardAccess('id')}`;                       // reachable through the board or a direct card share
const ownByBoard = `id = ? AND list_id IN (SELECT l.id FROM lists l WHERE ${access('l.board_id')})`; // board members only
const PRIORITIES = ['low', 'medium', 'high'];
const getCard = (req) => db.prepare(`SELECT id, list_id, title, description, due_date, priority, position, done, started FROM cards WHERE ${own}`)
  .get(req.params.id, req.user.id, req.user.id, req.user.id);

function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

// Cards other people have shared with me directly (not through a board).
router.get('/shared-with-me', (req, res) => {
  res.json(db.prepare(
    `SELECT c.id, c.title, m.role, (SELECT u.email FROM users u JOIN boards b ON b.user_id = u.id JOIN lists l ON l.board_id = b.id WHERE l.id = c.list_id) AS owner_email
     FROM card_members m JOIN cards c ON c.id = m.card_id WHERE m.user_id = ? ORDER BY c.title`).all(req.user.id));
});

// Full card with labels and checklist (for the details dialog).
router.get('/:id', (req, res) => {
  const card = getCard(req);
  if (!card) return res.status(404).json({ error: 'Not found' });
  card.done = !!card.done;
  card.status = card.done ? 'done' : card.started ? 'in_progress' : 'todo';
  delete card.started;
  card.labels = db.prepare('SELECT id, name, color FROM card_labels WHERE card_id = ? ORDER BY id').all(card.id);
  card.items = db.prepare('SELECT id, text, done FROM checklist_items WHERE card_id = ? ORDER BY position, id')
    .all(card.id).map((i) => ({ ...i, done: !!i.done }));
  // The public link is only revealed to people who can manage it (not viewers).
  card.assignees = db.prepare('SELECT u.id, u.name, u.email FROM card_assignees a JOIN users u ON u.id = a.user_id WHERE a.card_id = ? ORDER BY u.id').all(card.id);
  card.me = req.user.id;
  const role = roleForCard(card.id, req.user.id), brole = boardRoleForCard(card.id, req.user.id);
  card.role = role;                 // owner / editor / viewer
  card.via = brole ? 'board' : 'card'; // how this person can see it
  card.board_id = brole ? db.prepare('SELECT l.board_id FROM lists l WHERE l.id = ?').get(card.list_id).board_id : undefined;
  const manage = !!brole && brole !== 'viewer';
  card.can_share = manage;
  if (manage) card.share_token = db.prepare('SELECT share_token FROM cards WHERE id = ?').get(card.id).share_token;
  res.json(card);
});

// Turn on a public, read-only link for this card (anyone with the link can view it, no login).
router.post('/:id/share', (req, res) => {
  if (blocked(res, boardRoleForCard(req.params.id, req.user.id))) return;
  const cur = db.prepare('SELECT share_token FROM cards WHERE id = ?').get(req.params.id).share_token;
  const token = cur || require('crypto').randomBytes(24).toString('base64url');
  db.prepare('UPDATE cards SET share_token = ? WHERE id = ?').run(token, req.params.id);
  res.json({ share_token: token });
});

// Turn the public link off. The old link stops working at once.
router.delete('/:id/share', (req, res) => {
  if (blocked(res, boardRoleForCard(req.params.id, req.user.id))) return;
  db.prepare('UPDATE cards SET share_token = NULL WHERE id = ?').run(req.params.id);
  res.status(204).end();
});

router.patch('/:id', (req, res) => {
  if (blocked(res, roleForCard(req.params.id, req.user.id))) return;
  const card = getCard(req);
  if (!card) return res.status(404).json({ error: 'Not found' });
  let { title, description, due_date, priority, done, status } = req.body;
  let started = !!card.started;
  if (status !== undefined) {
    if (!['todo', 'in_progress', 'done'].includes(status)) return res.status(400).json({ error: 'Status must be todo, in_progress or done.' });
    done = status === 'done';
    if (!done) started = status === 'in_progress';
  } else if (done === undefined) done = !!card.done;
  else if (typeof done !== 'boolean') return res.status(400).json({ error: 'Done must be true or false.' });
  if (title === undefined) title = card.title;
  if (description === undefined) description = card.description;
  if (due_date === undefined) due_date = card.due_date;
  if (priority === undefined) priority = card.priority;
  if (priority === '' || priority === null) priority = null;
  else if (!PRIORITIES.includes(priority)) return res.status(400).json({ error: 'Priority must be low, medium or high.' });
  title = typeof title === 'string' ? title.trim() : '';
  if (!title || title.length > 200) return res.status(400).json({ error: 'Title is required (max 200 characters).' });
  if (typeof description !== 'string' || description.length > 5000)
    return res.status(400).json({ error: 'Description must be text (max 5000 characters).' });
  if (due_date === '' || due_date === null) due_date = null;
  else if (typeof due_date !== 'string' || !validDate(due_date))
    return res.status(400).json({ error: 'Due date must be a valid date (YYYY-MM-DD).' });
  description = description.trim();
  db.prepare('UPDATE cards SET title = ?, description = ?, due_date = ?, priority = ?, done = ?, started = ? WHERE id = ?').run(title, description, due_date, priority, done ? 1 : 0, started ? 1 : 0, card.id);
  res.json({ id: card.id, title, description, due_date, priority, done, status: done ? 'done' : started ? 'in_progress' : 'todo' });
});

router.post('/:id/labels', (req, res) => {
  if (blocked(res, roleForCard(req.params.id, req.user.id))) return;
  const card = getCard(req);
  if (!card) return res.status(404).json({ error: 'Not found' });
  const name = typeof req.body.name === 'string' ? req.body.name.trim() : '';
  if (!name || name.length > 30) return res.status(400).json({ error: 'Label name is required (max 30 characters).' });
  if (!COLORS.includes(req.body.color)) return res.status(400).json({ error: 'Pick a label color.' });
  const id = db.prepare('INSERT INTO card_labels (card_id, name, color) VALUES (?, ?, ?)').run(card.id, name, req.body.color).lastInsertRowid;
  res.status(201).json({ id, name, color: req.body.color });
});

router.post('/:id/items', (req, res) => {
  if (blocked(res, roleForCard(req.params.id, req.user.id))) return;
  const card = getCard(req);
  if (!card) return res.status(404).json({ error: 'Not found' });
  const text = typeof req.body.text === 'string' ? req.body.text.trim() : '';
  if (!text || text.length > 200) return res.status(400).json({ error: 'Item text is required (max 200 characters).' });
  const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM checklist_items WHERE card_id = ?').get(card.id).p;
  const id = db.prepare('INSERT INTO checklist_items (card_id, text, position) VALUES (?, ?, ?)').run(card.id, text, pos).lastInsertRowid;
  res.status(201).json({ id, text, done: false });
});

// Move a card to a list (same board) at a 0-based index and save the order of both lists.
router.patch('/:id/move', (req, res) => {
  if (blocked(res, boardRoleForCard(req.params.id, req.user.id))) return;
  const listId = Number(req.body.list_id);
  let index = Number(req.body.index);
  if (!Number.isInteger(listId) || !Number.isInteger(index) || index < 0)
    return res.status(400).json({ error: 'list_id and index are required.' });

  const card = db.prepare(
    `SELECT c.id, c.list_id, l.board_id FROM cards c JOIN lists l ON l.id = c.list_id
     WHERE c.id = ? AND ${access('l.board_id')}`).get(req.params.id, req.user.id, req.user.id);
  const target = db.prepare('SELECT id FROM lists WHERE id = ? AND board_id = ?').get(listId, card && card.board_id);
  if (!card || !target) return res.status(404).json({ error: 'Not found' });

  const ids = (list) => db.prepare('SELECT id FROM cards WHERE list_id = ? AND id != ? ORDER BY position, id')
    .all(list, card.id).map((r) => r.id);
  const setPos = db.prepare('UPDATE cards SET list_id = ?, position = ? WHERE id = ?');

  db.transaction(() => {
    const dest = ids(listId);
    dest.splice(Math.min(index, dest.length), 0, card.id);
    dest.forEach((id, i) => setPos.run(listId, i, id));
    if (card.list_id !== listId) ids(card.list_id).forEach((id, i) => setPos.run(card.list_id, i, id));
  })();
  res.status(204).end();
});

// Move a card to a list on another board. Only the owner of the card's current board may take it off that board;
// the destination must be a board they own or can edit.
router.patch('/:id/board', (req, res) => {
  const from = boardRoleForCard(req.params.id, req.user.id);
  if (!from) return res.status(404).json({ error: 'Not found' });
  if (from !== 'owner') return res.status(403).json({ error: 'Only the board owner can move a card to another board.' });
  let list;
  if (req.body.list_id === undefined && req.body.board_id !== undefined) {
    // Moving onto a board by itself: land in its first list, creating one if the board is empty.
    const boardId = Number(req.body.board_id);
    if (blocked(res, roleForBoard(boardId, req.user.id))) return;
    list = db.prepare('SELECT id, board_id FROM lists WHERE board_id = ? ORDER BY position, id LIMIT 1').get(boardId);
    if (!list) {
      const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM lists WHERE board_id = ?').get(boardId).p;
      list = { id: db.prepare('INSERT INTO lists (board_id, title, position) VALUES (?, ?, ?)').run(boardId, 'Moved cards', pos).lastInsertRowid, board_id: boardId };
    }
  } else {
    list = db.prepare('SELECT id, board_id FROM lists WHERE id = ?').get(Number(req.body.list_id));
    if (blocked(res, list && roleForBoard(list.board_id, req.user.id))) return;
  }
  const card = db.prepare('SELECT c.id, c.list_id, l.board_id FROM cards c JOIN lists l ON l.id = c.list_id WHERE c.id = ?').get(req.params.id);
  if (list.board_id === card.board_id) return res.status(400).json({ error: 'Pick a list on a different board.' });

  db.transaction(() => {
    const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM cards WHERE list_id = ?').get(list.id).p;
    db.prepare('UPDATE cards SET list_id = ?, position = ? WHERE id = ?').run(list.id, pos, card.id);
    // Invitations and notifications about this card follow it to the new board.
    for (const table of ['invitations', 'email_invites', 'notifications'])
      db.prepare(`UPDATE ${table} SET board_id = ? WHERE card_id = ?`).run(list.board_id, card.id);
    db.prepare('UPDATE notifications SET link = replace(link, ?, ?) WHERE card_id = ?')
      .run('/board.html?id=' + card.board_id + '&', '/board.html?id=' + list.board_id + '&', card.id);
    // Unassign anyone who cannot open the card any more.
    for (const a of db.prepare('SELECT user_id FROM card_assignees WHERE card_id = ?').all(card.id))
      if (!roleForCard(card.id, a.user_id)) db.prepare('DELETE FROM card_assignees WHERE card_id = ? AND user_id = ?').run(card.id, a.user_id);
  })();
  // The live middleware tells the old board; tell the new one too.
  live.toBoard(list.board_id, { type: 'changed', board: list.board_id, card: card.id, origin: req.get('x-client-id') || null });
  res.json({ id: card.id, list_id: list.id, board_id: list.board_id });
});

router.delete('/:id', (req, res) => {
  if (blocked(res, boardRoleForCard(req.params.id, req.user.id))) return;
  const r = db.prepare(`DELETE FROM cards WHERE ${ownByBoard}`).run(req.params.id, req.user.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

// ---- Assigning a card to people who can open it (board owner/editors manage this) ----
const nameOf = (u) => u.name || u.email.split('@')[0];
router.get('/:id/people', (req, res) => {
  if (!canManage(req)) return res.status(404).json({ error: 'Not found' });
  const bid = db.prepare('SELECT l.board_id FROM cards c JOIN lists l ON l.id = c.list_id WHERE c.id = ?').get(req.params.id).board_id;
  res.json(db.prepare(
    `SELECT u.id, u.name, u.email FROM users u WHERE u.id IN (SELECT user_id FROM boards WHERE id = ?)
       OR u.id IN (SELECT user_id FROM board_members WHERE board_id = ?) OR u.id IN (SELECT user_id FROM card_members WHERE card_id = ?)
     ORDER BY u.email`).all(bid, bid, req.params.id));
});

router.post('/:id/assignees', (req, res) => {
  if (!canManage(req)) return blocked(res, boardRoleForCard(req.params.id, req.user.id)) || res.status(404).json({ error: 'Not found' });
  const uid = Number(req.body.user_id);
  if (!Number.isInteger(uid) || !roleForCard(req.params.id, uid)) return res.status(400).json({ error: 'That person does not have access to this card.' });
  const added = db.prepare('INSERT OR IGNORE INTO card_assignees (card_id, user_id) VALUES (?, ?)').run(req.params.id, uid).changes;
  if (added) { const ci = cardInfo(req.params.id); notify(uid, { type: 'assigned', actorId: req.user.id, boardId: ci.board_id, cardId: Number(req.params.id), title: ci.title }); }
  res.status(201).json({ user_id: uid });
});

router.delete('/:id/assignees/:userId', (req, res) => {
  if (!canManage(req)) return blocked(res, boardRoleForCard(req.params.id, req.user.id)) || res.status(404).json({ error: 'Not found' });
  const r = db.prepare('DELETE FROM card_assignees WHERE card_id = ? AND user_id = ?').run(req.params.id, Number(req.params.userId));
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

// ---- Comments: anyone who can open the card reads them; editors and owners write. Edit/delete your own; the board owner can delete any. ----
const cleanBody = (b) => (typeof b === 'string' && b.trim() && b.trim().length <= 2000 ? b.trim() : null);
router.get('/:id/comments', (req, res) => {
  if (!roleForCard(req.params.id, req.user.id)) return res.status(404).json({ error: 'Not found' });
  const rows = db.prepare(
    `SELECT m.id, m.body, m.created_at, m.edited_at, u.id AS user_id, u.name, u.email FROM comments m JOIN users u ON u.id = m.user_id
     WHERE m.card_id = ? ORDER BY m.id`).all(req.params.id);
  const boardRole = boardRoleForCard(req.params.id, req.user.id);
  res.json(rows.map((r) => ({ id: r.id, body: r.body, created_at: r.created_at, edited_at: r.edited_at, author: { id: r.user_id, name: r.name, email: r.email },
    mine: r.user_id === req.user.id, can_delete: r.user_id === req.user.id || boardRole === 'owner' })));
});
router.post('/:id/comments', (req, res) => {
  if (blocked(res, roleForCard(req.params.id, req.user.id))) return;
  const body = cleanBody(req.body.body);
  if (!body) return res.status(400).json({ error: 'Write a comment (up to 2000 characters).' });
  const id = db.prepare('INSERT INTO comments (card_id, user_id, body) VALUES (?, ?, ?)').run(req.params.id, req.user.id, body).lastInsertRowid;
  const ci = cardInfo(req.params.id);
  for (const uid of commentAudience(Number(req.params.id), req.user.id)) notify(uid, { type: 'comment', actorId: req.user.id, boardId: ci.board_id, cardId: Number(req.params.id), title: ci.title });
  res.status(201).json({ id });
});
router.patch('/:id/comments/:cid', (req, res) => {
  if (blocked(res, roleForCard(req.params.id, req.user.id))) return;
  const body = cleanBody(req.body.body);
  if (!body) return res.status(400).json({ error: 'Write a comment (up to 2000 characters).' });
  const r = db.prepare("UPDATE comments SET body = ?, edited_at = CURRENT_TIMESTAMP WHERE id = ? AND card_id = ? AND user_id = ?").run(body, req.params.cid, req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.json({ id: Number(req.params.cid) });
});
router.delete('/:id/comments/:cid', (req, res) => {
  const role = roleForCard(req.params.id, req.user.id);
  if (!role) return res.status(404).json({ error: 'Not found' });
  const c = db.prepare('SELECT user_id FROM comments WHERE id = ? AND card_id = ?').get(req.params.cid, req.params.id);
  if (!c) return res.status(404).json({ error: 'Not found' });
  const owner = boardRoleForCard(req.params.id, req.user.id) === 'owner';
  if (c.user_id !== req.user.id && !owner) return res.status(403).json({ error: 'You can only delete your own comments.' });
  db.prepare('DELETE FROM comments WHERE id = ?').run(req.params.cid);
  res.status(204).end();
});

// ---- Sharing one card with specific people (they see only this card, not the board) ----
const ROLES = ['editor', 'viewer'];
const canManage = (req) => { const r = boardRoleForCard(req.params.id, req.user.id); return r === 'owner' || r === 'editor'; };

// Who has this card: people on it, plus invitations still waiting (with or without an account).
router.get('/:id/members', (req, res) => {
  if (!canManage(req)) return res.status(404).json({ error: 'Not found' });
  const members = db.prepare('SELECT u.id, u.email, m.role FROM card_members m JOIN users u ON u.id = m.user_id WHERE m.card_id = ? ORDER BY u.email').all(req.params.id);
  const invites = [
    ...db.prepare("SELECT 'i' || i.id AS id, u.email, i.role FROM invitations i JOIN users u ON u.id = i.invitee_id WHERE i.card_id = ? AND i.status = 'pending'").all(req.params.id),
    ...db.prepare("SELECT 'e' || id AS id, email, role FROM email_invites WHERE card_id = ?").all(req.params.id),
  ].sort((x, y) => (x.email < y.email ? -1 : 1));
  res.json({ members, invites });
});

router.post('/:id/invites', async (req, res) => {
  if (!canManage(req)) return res.status(404).json({ error: 'Not found' });
  const email = String(req.body.email || '').trim().toLowerCase();
  const role = req.body.role === undefined ? 'editor' : req.body.role;
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email) || email.length > 200) return res.status(400).json({ error: 'Enter a valid email address.' });
  if (!ROLES.includes(role)) return res.status(400).json({ error: 'Role must be editor or viewer.' });
  const card = db.prepare('SELECT c.id, l.board_id FROM cards c JOIN lists l ON l.id = c.list_id WHERE c.id = ?').get(req.params.id);
  const user = db.prepare('SELECT id, email FROM users WHERE email = ?').get(email);
  if (user) {
    if (user.id === req.user.id) return res.status(400).json({ error: "You can't invite yourself." });
    if (boardRoleForCard(card.id, user.id)) return res.status(409).json({ error: 'That person is already on this board, so they can already open this card.' });
    if (db.prepare('SELECT 1 FROM card_members WHERE card_id = ? AND user_id = ?').get(card.id, user.id)) return res.status(409).json({ error: 'That person already has this card.' });
    if (db.prepare("SELECT 1 FROM invitations WHERE card_id = ? AND invitee_id = ? AND status = 'pending'").get(card.id, user.id)) return res.status(409).json({ error: 'That person already has a pending invitation.' });
    const id = db.prepare('INSERT INTO invitations (board_id, card_id, inviter_id, invitee_id, role) VALUES (?, ?, ?, ?, ?)').run(card.board_id, card.id, req.user.id, user.id, role).lastInsertRowid;
    live.toUser(user.id, { type: 'refresh' });
    { const ci = cardInfo(card.id); notify(user.id, { type: 'invite', actorId: req.user.id, boardId: ci.board_id, cardId: card.id, title: ci.title, extra: role }); }
    const mail = await sendInvite({ userId: req.user.id, to: email, inviter: whoAmI(req.user.id), what: 'card', title: db.prepare('SELECT title FROM cards WHERE id = ?').get(card.id).title, role, hasAccount: true });
    return res.status(201).json({ id: 'i' + id, email, role, mail });
  }
  if (db.prepare('SELECT 1 FROM email_invites WHERE card_id = ? AND email = ?').get(card.id, email)) return res.status(409).json({ error: 'That person already has a pending invitation.' });
  if (db.prepare('SELECT COUNT(*) AS n FROM email_invites WHERE card_id = ?').get(card.id).n >= 50) return res.status(400).json({ error: 'Too many pending invitations on this card (50).' });
  const id = db.prepare('INSERT INTO email_invites (board_id, card_id, inviter_id, email, role) VALUES (?, ?, ?, ?, ?)').run(card.board_id, card.id, req.user.id, email, role).lastInsertRowid;
  const mail = await sendInvite({ userId: req.user.id, to: email, inviter: whoAmI(req.user.id), what: 'card', title: db.prepare('SELECT title FROM cards WHERE id = ?').get(card.id).title, role, hasAccount: false });
  res.status(201).json({ id: 'e' + id, email, role, mail });
});

router.delete('/:id/invites/:key', (req, res) => {
  if (!canManage(req)) return res.status(404).json({ error: 'Not found' });
  const key = String(req.params.key);
  const r = key.startsWith('e')
    ? db.prepare('DELETE FROM email_invites WHERE id = ? AND card_id = ?').run(key.slice(1), req.params.id)
    : db.prepare("DELETE FROM invitations WHERE id = ? AND card_id = ? AND status = 'pending'").run(key.replace(/^i/, ''), req.params.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

router.patch('/:id/members/:userId', (req, res) => {
  if (!canManage(req)) return res.status(404).json({ error: 'Not found' });
  if (!ROLES.includes(req.body.role)) return res.status(400).json({ error: 'Role must be editor or viewer.' });
  const r = db.prepare('UPDATE card_members SET role = ? WHERE card_id = ? AND user_id = ?').run(req.body.role, req.params.id, Number(req.params.userId));
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  { const ci = cardInfo(req.params.id); notify(Number(req.params.userId), { type: 'role_changed', actorId: req.user.id, boardId: ci.board_id, cardId: Number(req.params.id), title: ci.title, extra: req.body.role }); }
  res.json({ user_id: Number(req.params.userId), role: req.body.role });
});

// Board people can remove someone from the card; a person can always remove themselves (leave).
router.delete('/:id/members/:userId', (req, res) => {
  const target = Number(req.params.userId);
  if (!(canManage(req) || target === req.user.id)) return res.status(404).json({ error: 'Not found' });
  const r = db.prepare('DELETE FROM card_members WHERE card_id = ? AND user_id = ?').run(req.params.id, target);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  if (!boardRoleForCard(req.params.id, target)) db.prepare('DELETE FROM card_assignees WHERE card_id = ? AND user_id = ?').run(req.params.id, target);
  if (target !== req.user.id) { const ci = cardInfo(req.params.id); notify(target, { type: 'removed', actorId: req.user.id, boardId: ci.board_id, title: ci.title }); }
  res.status(204).end();
});

module.exports = router;
