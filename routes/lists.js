const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { access, roleForList, blocked } = require('../access');
const router = express.Router();
router.use(requireAuth);

// A list is reachable by the board's owner and by members the board was shared with.
const own = `id = ? AND ${access('board_id')}`;

router.patch('/:id', (req, res) => {
  if (blocked(res, roleForList(req.params.id, req.user.id))) return;
  const t = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  if (!t || t.length > 100) return res.status(400).json({ error: 'Title is required (max 100 characters).' });
  const r = db.prepare(`UPDATE lists SET title = ? WHERE ${own}`).run(t, req.params.id, req.user.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.json({ id: Number(req.params.id), title: t });
});

router.post('/:id/cards', (req, res) => {
  if (blocked(res, roleForList(req.params.id, req.user.id))) return;
  const t = typeof req.body.title === 'string' ? req.body.title.trim() : '';
  if (!t || t.length > 200) return res.status(400).json({ error: 'Title is required (max 200 characters).' });
  if (!db.prepare(`SELECT 1 FROM lists WHERE ${own}`).get(req.params.id, req.user.id, req.user.id))
    return res.status(404).json({ error: 'Not found' });
  const pos = db.prepare('SELECT COALESCE(MAX(position), -1) + 1 AS p FROM cards WHERE list_id = ?').get(req.params.id).p;
  const id = db.prepare('INSERT INTO cards (list_id, title, position) VALUES (?, ?, ?)').run(req.params.id, t, pos).lastInsertRowid;
  res.status(201).json({ id, list_id: Number(req.params.id), title: t, description: '', position: pos });
});

router.delete('/:id', (req, res) => {
  if (blocked(res, roleForList(req.params.id, req.user.id))) return;
  const r = db.prepare(`DELETE FROM lists WHERE ${own}`).run(req.params.id, req.user.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

module.exports = router;
