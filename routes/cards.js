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

// Move a card to a list (same board) at a 0-based index and save the order of both lists.
router.patch('/:id/move', (req, res) => {
  const listId = Number(req.body.list_id);
  let index = Number(req.body.index);
  if (!Number.isInteger(listId) || !Number.isInteger(index) || index < 0)
    return res.status(400).json({ error: 'list_id and index are required.' });

  const card = db.prepare(
    `SELECT c.id, c.list_id, l.board_id FROM cards c JOIN lists l ON l.id = c.list_id
     JOIN boards b ON b.id = l.board_id WHERE c.id = ? AND b.user_id = ?`).get(req.params.id, req.user.id);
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
  const r = db.prepare(`DELETE FROM cards WHERE ${own}`).run(req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

module.exports = router;
