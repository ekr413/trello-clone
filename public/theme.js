// Theme + display settings, remembered in this browser. Runs in <head>, so everything is applied before first paint.
(function () {
  var THEME_KEY = 'theme', SETTINGS_KEY = 'settings';
  var root = document.documentElement;
  var media = window.matchMedia('(prefers-color-scheme: dark)');

  // ---- Theme: light / dark, following the system until the user picks one ----
  function storedTheme() { try { var t = localStorage.getItem(THEME_KEY); return t === 'light' || t === 'dark' ? t : null; } catch (e) { return null; } }
  function currentTheme() { return storedTheme() || (media.matches ? 'dark' : 'light'); }
  function applyTheme() { root.setAttribute('data-theme', currentTheme()); }

  // ---- Display settings. First value of each list is the default (and sets no attribute). ----
  var OPTIONS = {
    layout: ['columns', 'grid', 'rows'],
    width: ['normal', 'narrow', 'wide'],
    density: ['comfortable', 'compact'],
    text: ['medium', 'small', 'large'],
    cardbtn: ['hover', 'always'],
    accent: ['indigo', 'teal', 'rose', 'orange', 'green'],
    bg: ['aurora', 'ocean', 'sunset', 'forest', 'slate'],
  };
  function readSettings() {
    var s = {};
    try { s = JSON.parse(localStorage.getItem(SETTINGS_KEY)) || {}; } catch (e) { s = {}; }
    var out = {};
    Object.keys(OPTIONS).forEach(function (k) { out[k] = OPTIONS[k].indexOf(s[k]) > -1 ? s[k] : OPTIONS[k][0]; }); // ignore unknown values
    return out;
  }
  function applySettings(s) {
    Object.keys(OPTIONS).forEach(function (k) {
      if (s[k] === OPTIONS[k][0]) root.removeAttribute('data-' + k); else root.setAttribute('data-' + k, s[k]);
    });
  }
  function saveSettings(s) { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(s)); } catch (e) { /* private mode: applies for this page only */ } }

  applyTheme();
  applySettings(readSettings());

  var toggle;
  function label() {
    if (!toggle) return;
    var dark = currentTheme() === 'dark';
    toggle.textContent = dark ? '\u2600 Light' : '\u263E Dark';
    toggle.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  }
  media.addEventListener('change', function () { if (!storedTheme()) { applyTheme(); label(); } });

  // ---- Settings dialog ----
  function el(tag, props) {
    var e = document.createElement(tag);
    Object.keys(props || {}).forEach(function (k) { e[k] = props[k]; });
    for (var i = 2; i < arguments.length; i++) if (arguments[i]) e.append(arguments[i]);
    return e;
  }
  var SWATCH = {
    accent: { indigo: '#4f46e5', teal: '#0d9488', rose: '#e11d48', orange: '#ea580c', green: '#16a34a' },
    bg: {
      aurora: 'linear-gradient(135deg,#4f46e5,#7c3aed 50%,#c026d3)', ocean: 'linear-gradient(135deg,#0ea5e9,#2563eb 55%,#1e3a8a)',
      sunset: 'linear-gradient(135deg,#f97316,#ec4899 55%,#9333ea)', forest: 'linear-gradient(135deg,#10b981,#059669 50%,#0f766e)',
      slate: 'linear-gradient(135deg,#64748b,#334155)',
    },
  };
  function cap(s) { return s.charAt(0).toUpperCase() + s.slice(1); }

  function openSettings() {
    var old = document.getElementById('settings-overlay');
    if (old) old.remove();
    var overlay = el('div', { className: 'overlay', id: 'settings-overlay' });
    function close() { overlay.remove(); document.removeEventListener('keydown', onKey); }
    function onKey(e) { if (e.key === 'Escape') close(); }
    document.addEventListener('keydown', onKey);
    overlay.onclick = function (e) { if (e.target === overlay) close(); };

    var body = el('div', { className: 'dialog', role: 'dialog' });
    function seg(labelText, choices, getValue, setValue, extra) {
      var group = el('div', { className: 'seg' + (extra && extra.swatches ? ' swatches' : '') });
      var buttons = [];
      choices.forEach(function (c) {
        var b = el('button', { type: 'button', textContent: extra && extra.swatches ? '' : c.text, title: c.text });
        b.setAttribute('data-value', c.value);
        if (extra && extra.swatches) b.style.background = c.color;
        b.onclick = function () { setValue(c.value); refresh(); };
        group.append(b); buttons.push(b);
      });
      function refresh() { var v = getValue(); buttons.forEach(function (b) { b.setAttribute('aria-pressed', String(b.getAttribute('data-value') === v)); }); }
      refresh();
      var wrap = el('div', { className: 'setting' }, el('label', { textContent: labelText }), group);
      if (extra && extra.note) wrap.append(el('p', { className: 'note', textContent: extra.note }));
      wrap.refresh = refresh;
      return wrap;
    }
    var controls = [];
    function setting(key, labelText, texts, extra) {
      var choices = OPTIONS[key].map(function (v, i) { return { value: v, text: texts ? texts[i] : cap(v), color: extra && extra.colors ? extra.colors[v] : null }; });
      var s = seg(labelText, choices, function () { return readSettings()[key]; }, function (v) {
        var cur = readSettings(); cur[key] = v; saveSettings(cur); applySettings(cur);
      }, extra);
      controls.push(s); return s;
    }

    var themeChoices = [{ value: 'system', text: 'System' }, { value: 'light', text: 'Light' }, { value: 'dark', text: 'Dark' }];
    var themeSeg = seg('Theme', themeChoices, function () { return storedTheme() || 'system'; }, function (v) {
      try { if (v === 'system') localStorage.removeItem(THEME_KEY); else localStorage.setItem(THEME_KEY, v); } catch (e) { /* ignore */ }
      applyTheme(); label();
    });
    controls.push(themeSeg);

    var resetBtn = el('button', { type: 'button', className: 'secondary', textContent: 'Reset to defaults' });
    resetBtn.onclick = function () {
      try { localStorage.removeItem(SETTINGS_KEY); localStorage.removeItem(THEME_KEY); } catch (e) { /* ignore */ }
      applySettings(readSettings()); applyTheme(); label();
      controls.forEach(function (c) { c.refresh(); });
    };

    body.append(
      el('div', { className: 'row' }, el('h2', { className: 'dlg-title', textContent: 'Settings' }), el('button', { type: 'button', className: 'secondary', textContent: 'Close', onclick: close })),
      themeSeg,
      setting('layout', 'Board layout', ['Columns', 'Grid', 'Rows'], { note: 'Columns scroll sideways. Grid wraps lists onto new lines. Rows shows each list as a wide row of cards.' }),
      setting('width', 'List width', ['Normal', 'Narrow', 'Wide']),
      setting('density', 'Density', ['Comfortable', 'Compact']),
      setting('text', 'Text size', ['Medium', 'Small', 'Large']),
      setting('cardbtn', 'Card buttons', ['Show on hover', 'Always show']),
      setting('accent', 'Accent color', null, { swatches: true, colors: SWATCH.accent }),
      setting('bg', 'Background', null, { swatches: true, colors: SWATCH.bg }),
      el('div', { className: 'settings-foot' }, el('span', { className: 'note', textContent: 'Saved in this browser.' }), resetBtn));
    overlay.append(body);
    document.body.appendChild(overlay);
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
      var settingsBtn = el('button', { type: 'button', id: 'settings-btn', className: 'secondary settings-btn', textContent: '\u2699 Settings' });
      settingsBtn.onclick = openSettings;
      host.insertBefore(settingsBtn, logout);
      host.insertBefore(toggle, logout);
    } else { toggle.classList.add('floating'); document.body.appendChild(toggle); }
    label();
  });
})();
