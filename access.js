// SQL condition: the board id in `col` belongs to the user or has been shared with them.
// The user id must be bound twice, e.g. .get(id, req.user.id, req.user.id).
const access = (col) =>
  `(${col} IN (SELECT id FROM boards WHERE user_id = ?) OR ${col} IN (SELECT board_id FROM board_members WHERE user_id = ?))`;

module.exports = { access };
