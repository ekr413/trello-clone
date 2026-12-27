// Invitations addressed to me: list them, Accept or Decline.
const express = require('express');
const db = require('../db');
const { requireAuth } = require('../middleware/auth');
const { notify } = require('../notify');
const router = express.Router();
router.use(requireAuth);

router.get('/', (req, res) => {
  res.json(db.prepare(
    `SELECT i.id, i.board_id, i.card_id, i.role, b.title AS board_title, (SELECT title FROM cards WHERE id = i.card_id) AS card_title, u.email AS inviter_email, i.created_at
     FROM invitations i JOIN boards b ON b.id = i.board_id JOIN users u ON u.id = i.inviter_id
     WHERE i.invitee_id = ? AND i.status = 'pending' ORDER BY i.id DESC`).all(req.user.id));
});

function answer(status) {
  return (req, res) => {
    const inv = db.prepare('SELECT id, board_id, card_id, inviter_id, status, role FROM invitations WHERE id = ? AND invitee_id = ?').get(req.params.id, req.user.id);
    if (!inv) return res.status(404).json({ error: 'Not found' });
    if (inv.status !== 'pending') return res.status(409).json({ error: 'You already answered this invitation.' });
    db.transaction(() => {
      db.prepare('UPDATE invitations SET status = ? WHERE id = ?').run(status, inv.id);
      if (status === 'accepted' && inv.card_id) db.prepare('INSERT OR IGNORE INTO card_members (card_id, user_id, role) VALUES (?, ?, ?)').run(inv.card_id, req.user.id, inv.role);
      else if (status === 'accepted') db.prepare('INSERT OR IGNORE INTO board_members (board_id, user_id, role) VALUES (?, ?, ?)').run(inv.board_id, req.user.id, inv.role);
    })();
    const what = inv.card_id ? db.prepare('SELECT title FROM cards WHERE id = ?').get(inv.card_id) : db.prepare('SELECT title FROM boards WHERE id = ?').get(inv.board_id);
    notify(inv.inviter_id, { type: status === 'accepted' ? 'invite_accepted' : 'invite_declined', actorId: req.user.id, boardId: inv.board_id, cardId: inv.card_id, title: what ? what.title : '' });
    res.json({ id: inv.id, status, board_id: inv.board_id, card_id: inv.card_id });
  };
}
router.post('/:id/accept', answer('accepted'));
router.post('/:id/decline', answer('declined'));

module.exports = router;
