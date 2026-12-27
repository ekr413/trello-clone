// Live updates over WebSockets (path /ws).
//
// A browser connects, sends {type:'auth', token}, then {type:'watch', board:ID} (or {card:ID} for someone who only has
// that card). The server checks access before subscribing. After any successful change it sends small "something
// changed" messages containing only ids, never content: browsers re-fetch through the normal API with their own
// permissions, so a live message can never reveal anything.
const { WebSocketServer } = require('ws');
const db = require('./db');
const { verify } = require('./middleware/auth');
const { roleForBoard, roleForCard } = require('./access');

const rooms = new Map(); // "board:5" | "card:9" | "user:2" -> Set of sockets
const MAX_ROOMS = 20, MAX_SOCKETS_PER_USER = 20;

function join(ws, key) {
  if (!rooms.has(key)) rooms.set(key, new Set());
  rooms.get(key).add(ws); ws.rooms.add(key);
}
function leave(ws, key) {
  const set = rooms.get(key); if (set) { set.delete(ws); if (!set.size) rooms.delete(key); }
  ws.rooms.delete(key);
}
const send = (ws, msg) => { if (ws.readyState === 1) ws.send(JSON.stringify(msg)); };

// Deliver to everyone in a room; sockets that have lost access in the meantime are dropped and told so.
function emit(key, msg, roleOf) {
  for (const ws of [...(rooms.get(key) || [])]) {
    if (roleOf && !roleOf(ws.user.id)) { leave(ws, key); send(ws, { type: 'denied', room: key }); continue; }
    send(ws, msg);
  }
}
const toBoard = (id, msg) => emit('board:' + id, msg, (uid) => roleForBoard(id, uid));
const toCard = (id, msg) => emit('card:' + id, msg, (uid) => roleForCard(id, uid));
const toUser = (id, msg) => emit('user:' + id, msg);

function attach(server) {
  const wss = new WebSocketServer({ server, path: '/ws', maxPayload: 4096 });
  wss.on('connection', (ws, req) => {
    ws.rooms = new Set(); ws.user = null; ws.alive = true;
    const authTimer = setTimeout(() => { if (!ws.user) ws.close(4001, 'auth timeout'); }, 10000);
    ws.on('pong', () => { ws.alive = true; });
    ws.on('close', () => { clearTimeout(authTimer); for (const k of [...ws.rooms]) leave(ws, k); });
    ws.on('error', () => {});
    ws.on('message', (raw) => {
      let m; try { m = JSON.parse(raw.toString()); } catch { return ws.close(4002, 'bad message'); }
      if (!m || typeof m !== 'object') return;
      if (m.type === 'ping') return send(ws, { type: 'pong' });
      if (m.type === 'auth') {
        if (ws.user) return;
        let u; try { u = verify(m.token); } catch { return ws.close(4003, 'unauthorized'); }
        if (!db.prepare('SELECT 1 FROM users WHERE id = ?').get(u.id)) return ws.close(4003, 'unauthorized');
        if ((rooms.get('user:' + u.id) || new Set()).size >= MAX_SOCKETS_PER_USER) return ws.close(4004, 'too many connections');
        ws.user = { id: u.id }; join(ws, 'user:' + u.id);
        return send(ws, { type: 'ready' });
      }
      if (!ws.user) return ws.close(4003, 'unauthorized');
      if (m.type === 'watch' || m.type === 'unwatch') {
        const kind = Number.isInteger(m.board) ? 'board' : Number.isInteger(m.card) ? 'card' : null;
        if (!kind) return;
        const id = m[kind], key = kind + ':' + id;
        if (m.type === 'unwatch') return leave(ws, key);
        if (ws.rooms.size >= MAX_ROOMS) return send(ws, { type: 'denied', room: key });
        const ok = kind === 'board' ? roleForBoard(id, ws.user.id) : roleForCard(id, ws.user.id);
        if (!ok) return send(ws, { type: 'denied', room: key });
        join(ws, key); send(ws, { type: 'watching', room: key });
      }
    });
  });
  const beat = setInterval(() => {
    for (const ws of wss.clients) { if (!ws.alive) { ws.terminate(); continue; } ws.alive = false; ws.ping(); }
  }, 30000);
  beat.unref(); wss.on('close', () => clearInterval(beat));
  return wss;
}

// ---- Work out, before a write request runs, which board/card it touches (a delete would erase the evidence),
// and announce it once the request has succeeded.
const boardOfList = db.prepare('SELECT board_id FROM lists WHERE id = ?');
const boardOfCard = db.prepare('SELECT l.board_id FROM cards c JOIN lists l ON l.id = c.list_id WHERE c.id = ?');
const cardOfLabel = db.prepare('SELECT card_id FROM card_labels WHERE id = ?');
const cardOfItem = db.prepare('SELECT card_id FROM checklist_items WHERE id = ?');
const inviteRow = db.prepare('SELECT board_id, card_id FROM invitations WHERE id = ?');
const boardPeople = (id) => [
  ...db.prepare('SELECT user_id FROM boards WHERE id = ?').all(id), ...db.prepare('SELECT user_id FROM board_members WHERE board_id = ?').all(id),
].map((r) => r.user_id);
const cardPeople = (id) => db.prepare('SELECT user_id FROM card_members WHERE card_id = ?').all(id).map((r) => r.user_id);

function middleware(req, res, next) {
  if (req.method === 'GET' || req.method === 'HEAD' || req.method === 'OPTIONS') return next();
  const p = req.path; let m, board = null, card = null, refreshUsers = [];
  try {
    if ((m = /^\/boards\/(\d+)(?:\/|$)/.exec(p))) {
      board = +m[1];
      if (/^\/boards\/\d+(?:$|\/(members|invites))/.test(p)) refreshUsers = boardPeople(board); // the boards page shows names and counts
    } else if ((m = /^\/lists\/(\d+)/.exec(p))) board = (boardOfList.get(+m[1]) || {}).board_id || null;
    else if ((m = /^\/cards\/(\d+)/.exec(p)) || (m = /^\/(labels|items)\/(\d+)/.exec(p))) {
      card = m[2] ? +(((m[1] === 'labels' ? cardOfLabel : cardOfItem).get(+m[2]) || {}).card_id) || null : +m[1];
      if (card) {
        board = (boardOfCard.get(card) || {}).board_id || null;
        if (/^\/cards\/\d+\/(members|invites)/.test(p)) refreshUsers = cardPeople(card);
      }
    } else if ((m = /^\/invitations\/(\d+)\/(accept|decline)/.exec(p))) {
      const inv = inviteRow.get(+m[1]);
      if (inv) { board = inv.board_id; card = inv.card_id; refreshUsers = boardPeople(inv.board_id); }
    }
  } catch { /* never block a request because of live updates */ }
  res.on('finish', () => {
    if (res.statusCode >= 400) return;
    const origin = req.get('x-client-id') || null;
    if (board) toBoard(board, { type: 'changed', board, card, origin });
    if (card) toCard(card, { type: 'changed', board, card, origin });
    for (const u of new Set(refreshUsers)) toUser(u, { type: 'refresh', origin });
    if (req.method === 'POST' && p === '/boards' && req.user) toUser(req.user.id, { type: 'refresh', origin }); // my other tabs
  });
  next();
}

module.exports = { attach, middleware, toUser, toBoard, toCard };
