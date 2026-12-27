const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const router = express.Router();
router.use(requireAuth);

// Newest first, with who did it, plus how many are unread in total.
router.get('/', (req, res) => {
  const items = db.prepare(
    `SELECT n.id, n.type, n.title, n.extra, n.link, n.created_at, n.read_at IS NULL AS unread, n.actor_id, u.name AS actor_name, u.email AS actor_email
     FROM notifications n LEFT JOIN users u ON u.id = n.actor_id WHERE n.user_id = ? ORDER BY n.id DESC LIMIT 30`).all(req.user.id)
    .map((r) => ({ ...r, unread: !!r.unread, actor: r.actor_id ? { name: r.actor_name, email: r.actor_email } : null, actor_id: undefined, actor_name: undefined, actor_email: undefined }));
  const unread = db.prepare('SELECT COUNT(*) AS n FROM notifications WHERE user_id = ? AND read_at IS NULL').get(req.user.id).n;
  res.json({ items, unread });
});

router.post('/read-all', (req, res) => {
  db.prepare('UPDATE notifications SET read_at = CURRENT_TIMESTAMP WHERE user_id = ? AND read_at IS NULL').run(req.user.id);
  res.status(204).end();
});

router.post('/:id/read', (req, res) => {
  const r = db.prepare('UPDATE notifications SET read_at = COALESCE(read_at, CURRENT_TIMESTAMP) WHERE id = ? AND user_id = ?').run(req.params.id, req.user.id);
  if (!r.changes) return res.status(404).json({ error: 'Not found' });
  res.status(204).end();
});

module.exports = router;
