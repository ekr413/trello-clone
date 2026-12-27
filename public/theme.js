// Light/dark theme: follows the system until the user picks one, then remembers the choice.
(function () {
  var KEY = 'theme';
  var media = window.matchMedia('(prefers-color-scheme: dark)');
  function stored() { try { return localStorage.getItem(KEY); } catch (e) { return null; } }
  function current() { return stored() || (media.matches ? 'dark' : 'light'); }
  function apply() { document.documentElement.setAttribute('data-theme', current()); }
  apply(); // runs in <head>, before first paint, so there is no flash
  media.addEventListener('change', function () { if (!stored()) { apply(); label(); } });

  var btn;
  function label() {
    if (!btn) return;
    var dark = current() === 'dark';
    btn.textContent = dark ? '\u2600 Light' : '\u263E Dark';
    btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  }
  document.addEventListener('DOMContentLoaded', function () {
    btn = document.createElement('button');
    btn.type = 'button';
    btn.id = 'theme-toggle';
    btn.className = 'secondary theme-toggle';
    btn.onclick = function () {
      var next = current() === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(KEY, next); } catch (e) { /* private mode: still switches for this page */ }
      document.documentElement.setAttribute('data-theme', next);
      label();
    };
    var logout = document.getElementById('logout');
    if (logout) {
      var host = logout.parentNode;
      if (host.tagName === 'HEADER') { // keep toggle + Log out together on the right
        var group = document.createElement('div');
        host.insertBefore(group, logout);
        group.appendChild(logout);
        host = group;
      }
      host.insertBefore(btn, logout);
    } else { btn.classList.add('floating'); document.body.appendChild(btn); }
    label();
  });
})();
