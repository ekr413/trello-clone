const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();
router.use(requireAuth);

const own = 'id = ? AND board_id IN (SELECT id FROM boards WHERE user_id = ?)';

router.patch('/:id', (req, res) => {
  const t = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  if (!t || t.length > 100) return res.status(400).json({ error: 'Title is required (max 100 characters).' });
  const r = db.prepare(`UPDATE lists SET title = ? WHERE ${own}`).run(t, req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.json({ id: Number(req.params.id), title: t });
});

router.delete('/:id', (req, res) => {
  const r = db.prepare(`DELETE FROM lists WHERE ${own}`).run(req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

module.exports = router;
