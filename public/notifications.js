// The notification bell: unread count, a dropdown list, and a short pop-up when something new arrives live.
// Needs app.js (api, h, personName, fmtWhen). Started by liveConnect() (live.js), which also calls bellRefresh() on pushes.
let bell = null;

function notificationText(n) {
  const who = n.actor ? personName(n.actor) : 'Someone';
  const t = '\u201C' + n.title + '\u201D';
  switch (n.type) {
    case 'invite': return n.link.startsWith('/card.html') || n.link.includes('&card=') ? who + ' shared the task ' + t + ' with you' : who + ' invited you to the board ' + t;
    case 'invite_accepted': return who + ' accepted your invitation to ' + t;
    case 'invite_declined': return who + ' declined your invitation to ' + t;
    case 'assigned': return who + ' assigned you to ' + t;
    case 'comment': return who + ' commented on ' + t;
    case 'role_changed': return who + ' made you ' + (n.extra === 'viewer' ? 'a viewer' : 'an editor') + ' on ' + t;
    case 'removed': return who + ' removed you from ' + t;
    default: return who + ' did something on ' + t;
  }
}

function initBell() {
  const who = document.getElementById('who');
  if (bell || !who) return;
  const badge = h('span', { className: 'bell-count', hidden: true });
  const btn = h('button', { id: 'bell', type: 'button', className: 'secondary bell-btn', title: 'Notifications', 'aria-haspopup': 'true', 'aria-expanded': 'false', 'aria-label': 'Notifications' }, '\u{1F514}', badge);
  const panel = h('div', { className: 'bellpanel', hidden: true, role: 'region', 'aria-label': 'Notifications' });
  const wrap = h('span', { className: 'bellwrap' }, btn, panel);
  const toasts = h('div', { className: 'toasts', 'aria-live': 'polite' });
  who.before(wrap); document.body.append(toasts);
  bell = { btn, badge, panel, toasts, items: [], unread: 0, lastSeen: null, open: false };

  const setOpen = (open) => { bell.open = open; panel.hidden = !open; btn.setAttribute('aria-expanded', String(open)); if (open) render(); };
  btn.onclick = (e) => { e.stopPropagation(); setOpen(!bell.open); };
  document.addEventListener('click', (e) => { if (bell.open && !wrap.contains(e.target)) setOpen(false); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && bell.open) setOpen(false); });
  bellRefresh(false);
}

function renderBell() {
  const { badge, btn } = bell;
  badge.hidden = !bell.unread; badge.textContent = bell.unread > 99 ? '99+' : String(bell.unread);
  btn.setAttribute('aria-label', 'Notifications' + (bell.unread ? ', ' + bell.unread + ' unread' : ''));
  if (bell.open) render();
}

function render() {
  const go = async (n, e) => {
    e.preventDefault();
    try { await api('/notifications/' + n.id + '/read', { method: 'POST' }); } catch { /* still go there */ }
    location.href = n.link;
  };
  const head = h('div', { className: 'bellhead' }, h('strong', { textContent: 'Notifications' }),
    h('button', { type: 'button', className: 'linkbtn', textContent: 'Mark all read', disabled: !bell.unread,
      onclick: async () => { await api('/notifications/read-all', { method: 'POST' }); bellRefresh(false); } }));
  const list = bell.items.length ? bell.items.map((n) => h('a', { className: 'nitem' + (n.unread ? ' unread' : ''), href: n.link, onclick: (e) => go(n, e) },
    h('span', { className: 'ndot' }), h('span', { className: 'ntext' }, h('span', { textContent: notificationText(n) }), h('small', { textContent: fmtWhen(n.created_at) }))))
    : [h('p', { className: 'hint nempty', textContent: 'You\u2019re all caught up.' })];
  bell.panel.replaceChildren(head, h('div', { className: 'nlist' }, ...list));
}

function toast(n) {
  const t = h('a', { className: 'toast', href: n.link, onclick: async (e) => { e.preventDefault(); try { await api('/notifications/' + n.id + '/read', { method: 'POST' }); } catch {} location.href = n.link; } },
    h('span', { textContent: notificationText(n) }));
  bell.toasts.append(t); setTimeout(() => t.remove(), 6000);
  while (bell.toasts.children.length > 3) bell.toasts.firstChild.remove();
}

// Fetch the latest. With announce=true (a live push), pop up whatever unread item we have not seen before.
// A "seen" key is id + time, so a comment that merged into an existing notification (same id, newer time) counts as new.
async function bellRefresh(announce) {
  if (!bell) return;
  let data; try { data = await api('/notifications'); } catch { return; }
  const key = (n) => n.id + '|' + n.created_at;
  if (announce && bell.seen) for (const n of data.items.filter((x) => x.unread && !bell.seen.has(key(x))).reverse().slice(-3)) toast(n);
  bell.seen = new Set(data.items.map(key));
  bell.items = data.items; bell.unread = data.unread; renderBell();
}
