const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();
router.use(requireAuth);

const title = (t) => (typeof t === 'string' && t.trim() && t.trim().length <= 100 ? t.trim() : null);

router.get('/', (req, res) => {
  res.json(db.prepare('SELECT id, title, created_at FROM boards WHERE user_id = ? ORDER BY id').all(req.user.id));
});

const owns = (req) => db.prepare('SELECT 1 FROM boards WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);

router.get('/:id', (req, res) => {
  const b = db.prepare('SELECT id, title FROM boards WHERE id = ? AND user_id = ?').get(req.params.id, req.user.id);
  if (!b) return res.status(404).json({ error: 'Not found' });
  res.json(b);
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
  if (!owns(req)) return res.status(404).json({ error: 'Not found' });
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
