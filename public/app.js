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
      location.href = '/boards.html';
    } catch (ex) { err.textContent = ex.message; }
  });
}
