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
const roleForCard = viaBoard('SELECT l.board_id FROM cards c JOIN lists l ON l.id = c.list_id WHERE c.id = ?');
const roleForLabel = viaBoard('SELECT l.board_id FROM card_labels k JOIN cards c ON c.id = k.card_id JOIN lists l ON l.id = c.list_id WHERE k.id = ?');
const roleForItem = viaBoard('SELECT l.board_id FROM checklist_items i JOIN cards c ON c.id = i.card_id JOIN lists l ON l.id = c.list_id WHERE i.id = ?');

// Call at the start of any route that changes data. Returns true (after replying) when the user may not.
// Outsiders get 404 (they must not learn the board exists); viewers can see it, so they get a clear 403.
function blocked(res, role) {
  if (!role) { res.status(404).json({ error: 'Not found' }); return true; }
  if (role === 'viewer') { res.status(403).json({ error: 'You have view-only access to this board.' }); return true; }
  return false;
}

module.exports = { access, ROLES, roleForBoard, roleForList, roleForCard, roleForLabel, roleForItem, blocked };
