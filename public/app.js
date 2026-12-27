async function api(path, options = {}) {
  const token = localStorage.getItem('token');
  const res = await fetch('/api' + path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: 'Bearer ' + token } : {}) },
    body: options.body ? JSON.stringify(options.body) : undefined,
  });
  if (res.status === 401 && !path.startsWith('/auth/login') && !path.startsWith('/auth/signup')) {
    localStorage.removeItem('token');
    location.href = '/login.html';
    throw new Error('Unauthorized');
  }
  const data = res.status === 204 ? null : await res.json();
  if (!res.ok) throw new Error(data.error || 'Request failed');
  return data;
}
function authForm(path) {
  const form = document.getElementById('form');
  const err = document.getElementById('error');
  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    err.textContent = '';
    try {
      const body = { email: form.email.value, password: form.password.value };
      const nameField = form.elements.namedItem('name'); // only on the signup form
      if (nameField) body.name = nameField.value;
      const { token } = await api(path, { method: 'POST', body });
      localStorage.setItem('token', token);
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
