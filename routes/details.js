// Labels and checklist items, addressed by their own ids (mounted at /api).
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { access, roleForLabel, roleForItem, blocked } = require('../access');
const router = express.Router();

const mine = `card_id IN (SELECT c.id FROM cards c JOIN lists l ON l.id = c.list_id WHERE ${access('l.board_id')})`;

router.delete('/labels/:id', requireAuth, (req, res) => {
  if (blocked(res, roleForLabel(req.params.id, req.user.id))) return;
  const r = db.prepare(`DELETE FROM card_labels WHERE id = ? AND ${mine}`).run(req.params.id, req.user.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

router.patch('/items/:id', requireAuth, (req, res) => {
  if (blocked(res, roleForItem(req.params.id, req.user.id))) return;
  const item = db.prepare(`SELECT text, done FROM checklist_items WHERE id = ? AND ${mine}`).get(req.params.id, req.user.id, req.user.id);
  if (!item) return res.status(404).json({ error: 'Not found' });
  let { text, done } = req.body;
  if (text === undefined) text = item.text;
  if (done === undefined) done = !!item.done;
  text = typeof text === 'string' ? text.trim() : '';
  if (!text || text.length > 200) return res.status(400).json({ error: 'Item text is required (max 200 characters).' });
  if (typeof done !== 'boolean') return res.status(400).json({ error: 'done must be true or false.' });
  db.prepare('UPDATE checklist_items SET text = ?, done = ? WHERE id = ?').run(text, done ? 1 : 0, req.params.id);
  res.json({ id: Number(req.params.id), text, done });
});

router.delete('/items/:id', requireAuth, (req, res) => {
  if (blocked(res, roleForItem(req.params.id, req.user.id))) return;
  const r = db.prepare(`DELETE FROM checklist_items WHERE id = ? AND ${mine}`).run(req.params.id, req.user.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

module.exports = router;
