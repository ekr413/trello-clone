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
      const { token } = await api(path, { method: 'POST', body: { email: form.email.value, password: form.password.value } });
      localStorage.setItem('token', token);
      // Land straight on a board: the first existing one, or a new default board.
      const boards = await api('/boards');
      const board = boards.find((b) => b.owned) || boards[0] || await api('/boards', { method: 'POST', body: { title: 'My first board' } });
      location.href = '/board.html?id=' + board.id;
    } catch (ex) { err.textContent = ex.message; }
  });
}

// Tiny DOM helper: h('div', { className: 'x' }, child1, child2)
function h(tag, props = {}, ...kids) { const e = document.createElement(tag); Object.assign(e, props); e.append(...kids); return e; }
