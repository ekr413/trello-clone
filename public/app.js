// Identifies this tab, so live updates caused by our own changes can be ignored.
const CLIENT_ID = Math.random().toString(36).slice(2) + Date.now().toString(36);
async function api(path, options = {}) {
  const token = localStorage.getItem('token');
  const res = await fetch('/api' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', 'X-Client-Id': CLIENT_ID, ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/signup')) {
    localStorage.removeItem('token');
    goToLogin();
    throw new Error('Unauthorized');
  }
  const data = res.status === 204 ? null : await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
// Send the person to log in, remembering the board/card link they were trying to open.
function goToLogin() {
  const back = (location.pathname === '/board.html' || location.pathname === '/card.html') ? '?next=' + encodeURIComponent(location.pathname + location.search) : '';
  location.href = '/login.html' + back;
}
// Only plain links to a board (optionally a card) are honoured after login, never other addresses.
function nextLink() {
  const n = new URLSearchParams(location.search).get('next');
  return n && /^\/(board\.html\?id=\d+(&card=\d+)?|card\.html\?id=\d+)$/.test(n) ? n : null;
}
function authForm(path) {
  const next = nextLink();
  if (next) for (const a of document.querySelectorAll('a[href="login.html"], a[href="signup.html"]')) a.search = '?next=' + encodeURIComponent(next);
  const form = document.getElementById('form');
  const err = document.getElementById('error');
  const pre = new URLSearchParams(location.search).get('email'); // from an invitation's signup link
  if (pre && form.elements.namedItem('email')) form.elements.namedItem('email').value = pre.slice(0, 200);
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    try {
      const body = { email: form.email.value, password: form.password.value };
      const nameField = form.elements.namedItem('name'); // only on the signup form
      if (nameField) body.name = nameField.value;
      const { token } = await api(path, { method: 'POST', body });
      localStorage.setItem('token', token);
      if (next) { location.href = next; return; }
      // New to the app with invitations waiting (e.g. invited before signing up): show them first.
      if (path.includes('signup') && (await api('/invitations')).length) { location.href = '/boards.html'; return; }
      // Land straight on a board: the first existing one, or a new default board.
      const boards = await api('/boards');
      const board = boards.find((b) => b.owned) || boards[0] || await api('/boards', { method: 'POST', body: { title: 'My first board' } });
      location.href = '/board.html?id=' + board.id;
    } catch (ex) { err.textContent = ex.message; }
  });
}

// Fills #who with "Hello <name>". Click it to change your name (older accounts have none yet,
// so they see the first part of their email until they set one). Returns the user.
async function showGreeting() {
  const el = document.getElementById('who');
  const user = await api('/auth/me');
  const render = () => { el.textContent = 'Hello ' + (user.name || user.email.split('@')[0]); };
  render();
  el.title = 'Click to change your name'; el.style.cursor = 'pointer';
  el.onclick = async () => {
    const n = prompt('Your name', user.name || '');
    if (!n || !n.trim()) return;
    try { user.name = (await api('/auth/me', { method: 'PATCH', body: { name: n } })).name; render(); } catch (e) { alert(e.message); }
  };
  return user;
}

// Tiny DOM helper: h('div', { className: 'x' }, child1, child2)
function h(tag, props = {}, ...kids) { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids); return e; }

// Members dialog for one board: who can see it, and (for the owner) inviting people by email.
// Used from the board page and from the boards list. `onClose` runs after the dialog closes (to refresh the page).
async function openMembers(boardId, onClose, justInvited) {
  let m;
  try { m = await api('/boards/' + boardId + '/members'); } catch (e) { return alert(e.message); }
  const previous = document.getElementById('members-overlay');
  if (previous) previous.remove();
  const overlay = h('div', { className: 'overlay', id: 'members-overlay' });
  const msg = h('p', { className: 'error' });
  const onKey = (e) => { if (e.key === 'Escape') close(); };
  function close() { overlay.remove(); document.removeEventListener('keydown', onKey); if (onClose) onClose(); }
  document.addEventListener('keydown', onKey, { once: false });
  overlay.onclick = (e) => { if (e.target === overlay) close(); };
  const act = async (fn) => {
    msg.textContent = '';
    try { const out = await fn(); document.removeEventListener('keydown', onKey); openMembers(boardId, onClose, out && out.invited); } catch (e) { msg.textContent = e.message; }
  };

  const row = (email, tag, ...buttons) => h('div', { className: 'person' },
    h('span', { className: 'who', textContent: email }), ...(tag ? [h('span', { className: 'tag', textContent: tag })] : []), ...buttons);
  const people = [row(m.owner.email, m.owner.id === m.you ? 'Owner (you)' : 'Owner')];
  for (const u of m.members) {
    const mine = u.id === m.you;
    const roleName = u.role === 'viewer' ? 'Viewer' : 'Editor';
    const roleCtl = m.owned ? h('select', { title: 'Change role', onchange: (e) => act(() => api('/boards/' + boardId + '/members/' + u.id, { method: 'PATCH', body: { role: e.target.value } })) },
      h('option', { value: 'editor', textContent: 'Editor' }), h('option', { value: 'viewer', textContent: 'Viewer' })) : null;
    if (roleCtl) roleCtl.value = u.role;
    people.push(row(u.email, roleCtl ? '' : roleName + (mine ? ' (you)' : ''), ...(roleCtl ? [roleCtl] : []), (m.owned || mine)
      ? h('button', {
        className: 'danger', textContent: mine ? 'Leave' : 'Remove',
        onclick: async () => {
          if (!confirm(mine ? 'Leave this board?' : 'Remove ' + u.email + ' from this board?')) return;
          if (mine) { try { await api('/boards/' + boardId + '/members/' + u.id, { method: 'DELETE' }); location.href = '/boards.html'; } catch (e) { msg.textContent = e.message; } }
          else act(() => api('/boards/' + boardId + '/members/' + u.id, { method: 'DELETE' }));
        },
      }) : ''));
  }
  for (const i of m.invites) {
    people.push(row(i.email, 'Invited as ' + (i.role === 'viewer' ? 'viewer' : 'editor'), h('button', { className: 'secondary', textContent: 'Cancel', onclick: () => act(() => api('/boards/' + boardId + '/invites/' + i.id, { method: 'DELETE' })) })));
  }

  const email = h('input', { type: 'email', placeholder: 'Email address', required: true, maxLength: 200 });
  const roleSel = h('select', { title: 'Role' }, h('option', { value: 'editor', textContent: 'Editor (can edit)' }), h('option', { value: 'viewer', textContent: 'Viewer (read only)' }));
  const invite = h('form', { className: 'row', onsubmit: (e) => { e.preventDefault(); act(async () => { const sent = email.value.trim().toLowerCase(); const r = await api('/boards/' + boardId + '/invites', { method: 'POST', body: { email: sent, role: roleSel.value } }); return { invited: { email: sent, mail: r.mail } }; }); } },
    email, roleSel, h('button', { textContent: 'Invite' }));

  // After inviting: they may not have an account (we can't send email), so offer a signup link to pass on.
  const sentNote = justInvited ? [inviteNote(justInvited, 'Board')] : [];
  overlay.append(h('div', { className: 'dialog', role: 'dialog' },
    h('div', { className: 'row' }, h('h2', { className: 'dlg-title', textContent: 'Board members' }), h('button', { className: 'secondary', textContent: 'Close', onclick: close })),
    ...sentNote,
    ...people,
    ...(m.owned ? [h('h3', { textContent: 'Invite someone' }), invite,
      h('p', { className: 'hint', textContent: 'They will see your invitation in the app and can accept or decline it. No account yet? The invitation waits for them and appears when they sign up with this email.' })] : []),
    msg));
  document.body.appendChild(overlay);
  if (m.owned) email.focus();
}

// Double-click a title to rename it in place. Enter or clicking away saves, Escape cancels.
// `save(newTitle)` does the API call and refreshes the page; blank or unchanged titles are ignored.
function editInPlace(el, current, maxLength, save) {
  const input = h('input', { className: 'inline-edit', value: current, maxLength });
  input.style.width = Math.max(el.offsetWidth, 120) + 'px';
  let finished = false;
  const finish = (commit) => {
    if (finished) return; finished = true;
    const v = input.value.trim();
    if (commit && v && v !== current) save(v); else input.replaceWith(el);
  };
  input.onkeydown = (e) => { e.stopPropagation(); if (e.key === 'Enter') finish(true); else if (e.key === 'Escape') finish(false); };
  input.onblur = () => finish(true);
  input.onclick = input.ondblclick = (e) => e.stopPropagation();
  input.draggable = false;
  el.replaceWith(input); input.focus(); input.select();
}

// Run `single` for a plain click and `dbl` for a double-click, without firing `single` twice first.
function clickOrDouble(el, single, dbl) {
  let timer = null;
  el.addEventListener('click', (e) => {
    if (e.button !== 0 || e.ctrlKey || e.metaKey || e.shiftKey || e.altKey) return; // keep "open in new tab" etc.
    e.preventDefault();
    if (e.detail > 1) return; // the second click of a double-click
    clearTimeout(timer); timer = setTimeout(() => single(e), 250);
  });
  el.addEventListener('dblclick', (e) => { e.preventDefault(); clearTimeout(timer); dbl(e); });
}

// How to show a person: their name, or the first part of their email for older accounts.
function personName(u) { return u.name || String(u.email).split('@')[0]; }
function initials(u) { const p = personName(u).trim().split(/\s+/); return ((p[0][0] || '?') + (p.length > 1 ? p[p.length - 1][0] : '')).toUpperCase(); }
// SQLite stores UTC as "YYYY-MM-DD HH:MM:SS".
function fmtWhen(s) { return new Date(s.replace(' ', 'T') + 'Z').toLocaleString(undefined, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' }); }

// The note shown after inviting someone: what happened with the email, plus a signup link to pass on if they have no account.
function inviteNote(invited, what) {
  const url = location.origin + '/signup.html?email=' + encodeURIComponent(invited.email);
  const msgs = {
    sent: ['\u2713 ' + what + ' shared with ' + invited.email + ' and an email was sent to them.', 'They accept or decline the invitation after logging in. No account yet? They can sign up with this address and it will be waiting.'],
    not_configured: ['\u2713 ' + what + ' shared with ' + invited.email + '.', 'Email sending is not set up on this server (see the README), so nobody was emailed. Tell them yourself, or send this link.'],
    failed: ['\u2713 ' + what + ' shared with ' + invited.email + ', but the email could not be sent.', 'Check the server log. Meanwhile, tell them yourself or send this link.'],
    rate_limited: ['\u2713 ' + what + ' shared with ' + invited.email + ', but no email was sent: you reached the limit of 20 invitation emails per hour.', 'Tell them yourself or send this link.'],
  };
  const [head, tip] = msgs[invited.mail] || msgs.not_configured;
  const box = h('input', { readOnly: true, value: url, onfocus: (e) => e.target.select() });
  const copy = h('button', { type: 'button', className: 'secondary', textContent: 'Copy' });
  copy.onclick = async () => { try { await navigator.clipboard.writeText(url); copy.textContent = '\u2713 Copied'; } catch { box.select(); } };
  return h('div', { className: 'sentnote' }, h('p', { className: invited.mail === 'sent' ? 'ok' : 'warn', textContent: head }), h('p', { className: 'hint', textContent: tip }), h('div', { className: 'sharebox' }, box, copy));
}
