const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();
router.use(requireAuth);

const own = `id = ? AND list_id IN (SELECT l.id FROM lists l JOIN boards b ON b.id = l.board_id WHERE b.user_id = ?)`;

router.patch('/:id', (req, res) => {
  const card = db.prepare(`SELECT title, description FROM cards WHERE ${own}`).get(req.params.id, req.user.id);
  if (!card) return res.status(404).json({ error: 'Not found' });
  let { title, description } = req.body;
  if (title === undefined) title = card.title;
  if (description === undefined) description = card.description;
  title = typeof title === 'string' ? title.trim() : '';
  if (!title || title.length > 200) return res.status(400).json({ error: 'Title is required (max 200 characters).' });
  if (typeof description !== 'string' || description.length > 5000)
    return res.status(400).json({ error: 'Description must be text (max 5000 characters).' });
  db.prepare(`UPDATE cards SET title = ?, description = ? WHERE ${own}`).run(title, description.trim(), req.params.id, req.user.id);
  res.json({ id: Number(req.params.id), title, description: description.trim() });
});

router.delete('/:id', (req, res) => {
  const r = db.prepare(`DELETE FROM cards WHERE ${own}`).run(req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

module.exports = router;
