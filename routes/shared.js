const express = require('express');
const db = require('../db');
const router = express.Router();

// Public, read-only view of one card, found by its secret link. No login. Reveals only the card itself:
// no board name, no people, no other cards.
router.get('/:token', (req, res) => {
  res.set({ 'Cache-Control': 'no-store', 'X-Robots-Tag': 'noindex', 'Referrer-Policy': 'no-referrer' });
  const t = req.params.token;
  const card = t.length >= 20 && t.length <= 100
    ? db.prepare('SELECT id, title, description, due_date, priority FROM cards WHERE share_token = ?').get(t) : null;
  if (!card) return res.status(404).json({ error: 'This link is not available. It may have been turned off.' });
  card.labels = db.prepare('SELECT name, color FROM card_labels WHERE card_id = ? ORDER BY id').all(card.id);
  card.items = db.prepare('SELECT text, done FROM checklist_items WHERE card_id = ? ORDER BY position, id').all(card.id).map((i) => ({ ...i, done: !!i.done }));
  delete card.id;
  res.json(card);
});
module.exports = router;
