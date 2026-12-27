const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();
router.use(requireAuth);

const title = (t) => (typeof t === 'string' && t.trim() && t.trim().length <= 100 ? t.trim() : null);

router.get('/', (req, res) => {
  res.json(db.prepare('SELECT id, title, created_at FROM boards WHERE user_id = ? ORDER BY id').all(req.user.id));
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
