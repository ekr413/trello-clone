// Live updates: keeps a WebSocket open and calls you back when something you are looking at changed.
//   liveConnect({ board, card, onChange, onRefresh, onReconnect, onDenied })
// Messages only say *that* something changed; the page then re-fetches through the normal API.
// Changes made by this very tab are ignored (it already updated itself).
function liveConnect(opts) {
  let ws = null, delay = 1000, closed = false, opened = false, timer = null, heartbeat = null;
  const url = (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host + '/ws';
  const dot = document.createElement('span');
  dot.className = 'live'; dot.textContent = '\u25CF Live'; dot.title = 'Changes from other people appear here automatically';
  const who = document.getElementById('who');
  if (who) who.before(dot);
  if (typeof initBell === 'function') initBell(); // the notification bell lives next to the live dot
  const status = (ok) => { dot.classList.toggle('off', !ok); dot.textContent = ok ? '\u25CF Live' : '\u25CB Reconnecting\u2026'; dot.title = ok ? 'Changes from other people appear here automatically' : 'Trying to reconnect. Reload the page if this stays.'; };
  status(false);

  // several messages in a row (e.g. a drag renumbers cards) become one refresh
  const pending = {}; const later = (name, fn, arg) => { clearTimeout(pending[name]); pending[name] = setTimeout(() => fn && fn(arg), 150); };

  function open() {
    ws = new WebSocket(url);
    window.__live = { socket: ws }; // handy for tests/debugging
    ws.onopen = () => ws.send(JSON.stringify({ type: 'auth', token: localStorage.getItem('token') }));
    ws.onmessage = (e) => {
      let m; try { m = JSON.parse(e.data); } catch { return; }
      if (m.type === 'ready') {
        if (opts.board) ws.send(JSON.stringify({ type: 'watch', board: Number(opts.board) }));
        if (opts.card) ws.send(JSON.stringify({ type: 'watch', card: Number(opts.card) }));
        delay = 1000; status(true);
        if (typeof bellRefresh === 'function') bellRefresh(false);
        if (opened) later('reconnect', opts.onReconnect); // we may have missed changes while offline
        opened = true;
      } else if (m.type === 'changed') { if (m.origin !== CLIENT_ID) later('change', opts.onChange, m); }
      else if (m.type === 'refresh') { if (m.origin !== CLIENT_ID) later('refresh', opts.onRefresh, m); }
      else if (m.type === 'notify') { if (typeof bellRefresh === 'function') bellRefresh(true); if (opts.onNotify) opts.onNotify(); }
      else if (m.type === 'denied') { if (opts.onDenied) opts.onDenied(m); }
    };
    ws.onclose = (e) => {
      status(false); clearInterval(heartbeat);
      if (closed || e.code === 4003) return; // 4003: our token is not valid any more
      timer = setTimeout(open, delay); delay = Math.min(delay * 2, 30000);
    };
    ws.onerror = () => {};
    heartbeat = setInterval(() => { if (ws.readyState === 1) ws.send('{"type":"ping"}'); }, 25000);
  }
  open();
  return { close() { closed = true; clearTimeout(timer); clearInterval(heartbeat); if (ws) ws.close(); dot.remove(); } };
}
