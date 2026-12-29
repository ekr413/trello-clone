// Light/dark theme, remembered in this browser. Runs in <head>, so everything is applied before first paint.
(function () {
  var THEME_KEY = 'theme';
  var root = document.documentElement;
  var media = window.matchMedia('(prefers-color-scheme: dark)');

  // ---- Theme: light / dark, following the system until the user picks one ----
  function storedTheme() { try { var t = localStorage.getItem(THEME_KEY); return t === 'light' || t === 'dark' ? t : null; } catch (e) { return null; } }
  function currentTheme() { return storedTheme() || (media.matches ? 'dark' : 'light'); }
  function applyTheme() { root.setAttribute('data-theme', currentTheme()); }

  applyTheme();

  var toggle;
  function label() {
    if (!toggle) return;
    var dark = currentTheme() === 'dark';
    toggle.textContent = dark ? '\u2600 Light' : '\u263E Dark';
    toggle.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  }
  media.addEventListener('change', function () { if (!storedTheme()) { applyTheme(); label(); } });

  function el(tag, props) {
    var e = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) { e[k] = props[k]; });
    return e;
  }

  document.addEventListener('DOMContentLoaded', function () {
    toggle = el('button', { type: 'button', id: 'theme-toggle', className: 'secondary theme-toggle' });
    toggle.onclick = function () {
      var next = currentTheme() === 'dark' ? 'light' : 'dark';
      try { localStorage.setItem(THEME_KEY, next); } catch (e) { /* private mode: still switches for this page */ }
      root.setAttribute('data-theme', next);
      label();
    };
    var logout = document.getElementById('logout');
    if (logout) {
      var host = logout.parentNode;
      if (host.tagName === 'HEADER') { // keep the buttons together on the right
        var group = el('div');
        host.insertBefore(group, logout);
        group.appendChild(logout);
        host = group;
      }
      host.insertBefore(toggle, logout);
    } else { toggle.classList.add('floating'); document.body.appendChild(toggle); }
    label();
  });
})();
