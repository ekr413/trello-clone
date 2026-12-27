// Who may do what on a board.
//   owner  - everything (rename, delete, invite, change roles)
//   editor - edit lists and cards
//   viewer - read only
const db = require('./db');

// SQL condition: the board id in `col` belongs to the user or has been shared with them (any role).
// The user id must be bound twice, e.g. .get(id, req.user.id, req.user.id).
const access = (col) =>
  `(${col} IN (SELECT id FROM boards WHERE user_id = ?) OR ${col} IN (SELECT board_id FROM board_members WHERE user_id = ?))`;

const ROLES = ['editor', 'viewer']; // roles that can be given to an invited person

function roleForBoard(boardId, userId) {
  const b = db.prepare('SELECT user_id FROM boards WHERE id = ?').get(boardId);
  if (!b) return null;
  if (b.user_id === userId) return 'owner';
  const m = db.prepare('SELECT role FROM board_members WHERE board_id = ? AND user_id = ?').get(boardId, userId);
  return m ? m.role : null;
}
const viaBoard = (sql) => (id, userId) => {
  const r = db.prepare(sql).get(id);
  return r ? roleForBoard(r.board_id, userId) : null;
};
const roleForList = viaBoard('SELECT board_id FROM lists WHERE id = ?');

// Board role only (what someone has through the board itself, not through a single shared card).
const boardRoleForCard = viaBoard('SELECT l.board_id FROM cards c JOIN lists l ON l.id = c.list_id WHERE c.id = ?');
// Role on a card: through the board, or else through the card having been shared with them directly.
function roleForCard(cardId, userId) {
  const r = boardRoleForCard(cardId, userId);
  if (r) return r;
  const m = db.prepare('SELECT role FROM card_members WHERE card_id = ? AND user_id = ?').get(cardId, userId);
  return m ? m.role : null;
}
const viaCard = (sql) => (id, userId) => { const r = db.prepare(sql).get(id); return r ? roleForCard(r.card_id, userId) : null; };
const roleForLabel = viaCard('SELECT card_id FROM card_labels WHERE id = ?');
const roleForItem = viaCard('SELECT card_id FROM checklist_items WHERE id = ?');

// SQL condition: card id in `col` is reachable by the user through its board or because it was shared with them.
// The user id must be bound three times.
const cardAccess = (col) => `(${col} IN (SELECT c.id FROM cards c JOIN lists l ON l.id = c.list_id WHERE ${access('l.board_id')}) OR ${col} IN (SELECT card_id FROM card_members WHERE user_id = ?))`;

// Call at the start of any route that changes data. Returns true (after replying) when the user may not.
// Outsiders get 404 (they must not learn the board exists); viewers can see it, so they get a clear 403.
function blocked(res, role) {
  if (!role) { res.status(404).json({ error: 'Not found' }); return true; }
  if (role === 'viewer') { res.status(403).json({ error: 'You have view-only access to this board.' }); return true; }
  return false;
}

module.exports = { access, cardAccess, boardRoleForCard, ROLES, roleForBoard, roleForList, roleForCard, roleForLabel, roleForItem, blocked };
