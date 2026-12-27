const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();
router.use(requireAuth);

const COLORS = ['green', 'yellow', 'orange', 'red', 'purple', 'blue'];
const { access, roleForCard, blocked } = require('../access');
const own = `id = ? AND list_id IN (SELECT l.id FROM lists l WHERE ${access('l.board_id')})`;
const PRIORITIES = ['low', 'medium', 'high'];
const getCard = (req) => db.prepare(`SELECT id, list_id, title, description, due_date, priority, position FROM cards WHERE ${own}`)
  .get(req.params.id, req.user.id, req.user.id);

function validDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const d = new Date(s + 'T00:00:00Z');
  return !isNaN(d) && d.toISOString().slice(0, 10) === s;
}

// Full card with labels and checklist (for the details dialog).
router.get('/:id', (req, res) => {
  const card = getCard(req);
  if (!card) return res.status(404).json({ error: 'Not found' });
  card.labels = db.prepare('SELECT id, name, color FROM card_labels WHERE card_id = ? ORDER BY id').all(card.id);
  card.items = db.prepare('SELECT id, text, done FROM checklist_items WHERE card_id = ? ORDER BY position, id')
    .all(card.id).map((i) => ({ ...i, done: !!i.done }));
  // The public link is only revealed to people who can manage it (not viewers).
  const manage = roleForCard(card.id, req.user.id) !== 'viewer';
  card.can_share = manage;
  if (manage) card.share_token = db.prepare('SELECT share_token FROM cards WHERE id = ?').get(card.id).share_token;
  res.json(card);
});

// Turn on a public, read-only link for this card (anyone with the link can view it, no login).
router.post('/:id/share', (req, res) => {
  if (blocked(res, roleForCard(req.params.id, req.user.id))) return;
  const cur = db.prepare('SELECT share_token FROM cards WHERE id = ?').get(req.params.id).share_token;
  const token = cur || require('crypto').randomBytes(24).toString('base64url');
  db.prepare('UPDATE cards SET share_token = ? WHERE id = ?').run(token, req.params.id);
  res.json({ share_token: token });
});

// Turn the public link off. The old link stops working at once.
router.delete('/:id/share', (req, res) => {
  if (blocked(res, roleForCard(req.params.id, req.user.id))) return;
  db.prepare('UPDATE cards SET share_token = NULL WHERE id = ?').run(req.params.id);
  res.status(204).end();
});

router.patch('/:id', (req, res) => {
  if (blocked(res, roleForCard(req.params.id, req.user.id))) return;
  const card = getCard(req);
  if (!card) return res.status(404).json({ error: 'Not found' });
  let { title, description, due_date, priority } = req.body;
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
  db.prepare('UPDATE cards SET title = ?, description = ?, due_date = ?, priority = ? WHERE id = ?').run(title, description, due_date, priority, card.id);
  res.json({ id: card.id, title, description, due_date, priority });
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
  if (blocked(res, roleForCard(req.params.id, req.user.id))) return;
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

router.delete('/:id', (req, res) => {
  if (blocked(res, roleForCard(req.params.id, req.user.id))) return;
  const r = db.prepare(`DELETE FROM cards WHERE ${own}`).run(req.params.id, req.user.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

module.exports = router;
