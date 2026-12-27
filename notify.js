// In-app notifications: stored per person, pushed live to their open pages ({type:'notify'} over the WebSocket).
const db = require('./db');
const live = require('./live');
const { boardRoleForCard, roleForCard, roleForBoard } = require('./access');

// Where clicking a notification should go for this person.
function linkFor(userId, { boardId, cardId, type }) {
  if (cardId) return boardRoleForCard(cardId, userId) ? `/board.html?id=${boardId}&card=${cardId}` : `/card.html?id=${cardId}`;
  if (boardId && type !== 'invite' && type !== 'invite_accepted' && type !== 'invite_declined' && type !== 'removed' && roleForBoard(boardId, userId)) return `/board.html?id=${boardId}`;
  return '/boards.html';
}

// type: invite | invite_accepted | invite_declined | assigned | comment | role_changed | removed
// Never notifies someone about their own action.
function notify(userId, { type, actorId, boardId = null, cardId = null, title, extra = null }) {
  if (!userId || userId === actorId) return;
  const link = linkFor(userId, { boardId, cardId, type });
  if (type === 'comment') { // a burst of comments by one person on one card is one notification
    const dup = db.prepare("SELECT id FROM notifications WHERE user_id = ? AND type = 'comment' AND actor_id = ? AND card_id = ? AND read_at IS NULL").get(userId, actorId, cardId);
    if (dup) db.prepare('UPDATE notifications SET created_at = CURRENT_TIMESTAMP, title = ? WHERE id = ?').run(title, dup.id);
    else insert();
  } else insert();
  function insert() {
    db.prepare('INSERT INTO notifications (user_id, type, actor_id, board_id, card_id, title, extra, link) VALUES (?, ?, ?, ?, ?, ?, ?, ?)')
      .run(userId, type, actorId || null, boardId, cardId, String(title || '').slice(0, 200), extra, link);
    // keep each person's list from growing forever: newest 200
    db.prepare('DELETE FROM notifications WHERE user_id = ? AND id NOT IN (SELECT id FROM notifications WHERE user_id = ? ORDER BY id DESC LIMIT 200)').run(userId, userId);
  }
  live.toUser(userId, { type: 'notify' });
}

// People who should hear about a new comment: whoever is assigned or has commented before, if they can still open the card.
function commentAudience(cardId, authorId) {
  const ids = new Set([
    ...db.prepare('SELECT user_id FROM card_assignees WHERE card_id = ?').all(cardId).map((r) => r.user_id),
    ...db.prepare('SELECT DISTINCT user_id FROM comments WHERE card_id = ?').all(cardId).map((r) => r.user_id),
  ]);
  ids.delete(authorId);
  return [...ids].filter((u) => roleForCard(cardId, u));
}

module.exports = { notify, commentAudience };
