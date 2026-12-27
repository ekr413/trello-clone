// The card details dialog, shared by the board page and the standalone card page (card.html).
// Needs app.js (api, h) and an overlay element with id "modal" in the page.
//   opts.boardId  - set on the board page: the address bar then follows the open card
//   opts.onClose  - called after the dialog closes (refresh the page behind it)
//   opts.onError  - called with an Error when the card cannot be opened
//   opts.invited  - (internal) {email, mail} just invited, to show what happened with the email
// The dialog currently open (if any), so live updates can refresh it without losing what you are typing.
let currentCardDialog = null;
const CARD_COLORS = ['green', 'yellow', 'orange', 'red', 'purple', 'blue'];

async function openCardDialog(cardId, opts = {}) {
  let card, me;
  try { [card, me] = await Promise.all([api('/cards/' + cardId), api('/auth/me')]); } catch (e) { return (opts.onError || alert)(e); }
  const canEdit = card.role !== 'viewer';
  const overlay = document.getElementById('modal');
  overlay.replaceChildren(); overlay.hidden = false;
  const msg = h('p', { className: 'error' });
  const fail = (e) => { msg.textContent = e.message; };
  if (opts.boardId) history.replaceState(null, '', '/board.html?id=' + opts.boardId + '&card=' + cardId);
  const close = () => {
    if (opts.boardId) history.replaceState(null, '', '/board.html?id=' + opts.boardId);
    overlay.hidden = true; overlay.replaceChildren(); document.onkeydown = null; currentCardDialog = null;
    if (opts.onClose) opts.onClose();
  };
  overlay.onclick = (e) => { if (e.target === overlay) close(); };
  document.onkeydown = (e) => { if (e.key === 'Escape') close(); };

  // Edits to title/description/due date save as soon as a field changes; other actions wait for them.
  let pending = Promise.resolve();
  const save = (fields) => { pending = pending.then(() => api('/cards/' + cardId, { method: 'PATCH', body: fields })).catch(fail); };
  const act = async (fn) => {
    msg.textContent = '';
    try { await pending; const out = await fn(); openCardDialog(cardId, { ...opts, invited: out && out.invited, focusItem: !!(out && out.focusItem) }); } catch (e) { fail(e); }
  };
  const copyText = async (btn, text, label) => {
    try { await navigator.clipboard.writeText(text); btn.textContent = '\u2713 ' + label; setTimeout(() => { btn.textContent = btn.dataset.label; }, 2000); } catch { prompt('Copy this link:', text); }
  };

  const link = location.origin + (card.via === 'board' ? '/board.html?id=' + card.board_id + '&card=' + cardId : '/card.html?id=' + cardId);
  const copyBtn = h('button', { className: 'secondary', type: 'button', title: 'Copy a link to this card (only people who can open it will see it)', textContent: '\u{1F517} Copy link' });
  copyBtn.dataset.label = copyBtn.textContent; copyBtn.onclick = () => copyText(copyBtn, link, 'Link copied');
  const title = h('input', { className: 'big', value: card.title, maxLength: 200, disabled: !canEdit });
  title.onchange = () => { if (title.value.trim()) save({ title: title.value }); else title.value = card.title; };

  const status = h('select', { disabled: !canEdit, onchange: () => save({ status: status.value }) },
    h('option', { value: 'todo', textContent: 'To do' }), h('option', { value: 'in_progress', textContent: 'In progress' }), h('option', { value: 'done', textContent: 'Done' }));
  status.value = card.status;
  const statusRow = h('label', { className: 'donerow' }, 'Status', status);

  const labelName = h('input', { placeholder: 'New label', maxLength: 30, required: true });
  const labelColor = h('select', {}, ...CARD_COLORS.map((c) => h('option', { value: c, textContent: c })));
  const labelForm = h('form', { className: 'row', onsubmit: (e) => { e.preventDefault(); act(() => api('/cards/' + cardId + '/labels', { method: 'POST', body: { name: labelName.value, color: labelColor.value } })); } },
    labelName, labelColor, h('button', { textContent: 'Add label' }));
  const labels = h('div', { className: 'labels' }, ...card.labels.map((k) => h('span', { className: 'lbl lbl-' + k.color }, k.name + ' ',
    ...(!canEdit ? [] : [h('button', { className: 'x', textContent: '\u00D7', title: 'Remove label', onclick: () => act(() => api('/labels/' + k.id, { method: 'DELETE' })) })]))));

  const priority = h('select', { title: 'Priority', disabled: !canEdit, onchange: () => save({ priority: priority.value }) },
    h('option', { value: '', textContent: 'None' }), h('option', { value: 'low', textContent: 'Low' }),
    h('option', { value: 'medium', textContent: 'Medium' }), h('option', { value: 'high', textContent: 'High' }));
  priority.value = card.priority || '';

  const due = h('input', { type: 'date', value: card.due_date || '', disabled: !canEdit });
  due.onchange = () => save({ due_date: due.value });
  const clearDue = h('button', { className: 'secondary', type: 'button', textContent: 'Clear', onclick: () => { due.value = ''; save({ due_date: '' }); } });

  const desc = h('textarea', { disabled: !canEdit, rows: 4, value: card.description, placeholder: 'Add a more detailed description...', maxLength: 5000 });
  desc.onchange = () => save({ description: desc.value });

  const done = card.items.filter((i) => i.done).length;
  const items = card.items.map((i) => {
    const box = h('input', { type: 'checkbox', checked: i.done, disabled: !canEdit, onchange: (e) => act(() => api('/items/' + i.id, { method: 'PATCH', body: { done: e.target.checked } })) });
    return h('div', { className: 'item' + (i.done ? ' done' : '') }, box, h('span', { textContent: i.text }),
      ...(canEdit ? [h('button', { className: 'x', textContent: '\u00D7', title: 'Delete item', onclick: () => act(() => api('/items/' + i.id, { method: 'DELETE' })) })] : []));
  });
  const itemText = h('input', { placeholder: 'Add a checklist item', maxLength: 200, required: true });
  const itemForm = h('form', { className: 'row', onsubmit: (e) => { e.preventDefault(); act(async () => { await api('/cards/' + cardId + '/items', { method: 'POST', body: { text: itemText.value } }); return { focusItem: true }; }); } },
    itemText, h('button', { textContent: 'Add' }));
  const bar = h('div', { className: 'bar' }, h('div', { style: 'width:' + (card.items.length ? Math.round(done / card.items.length * 100) : 0) + '%' }));

  // ---- Assigned to: board people who are working on this card.
  let assign = [];
  {
    const chips = card.assignees.map((u) => h('span', { className: 'assignee', title: u.email },
      h('span', { className: 'avatar', textContent: initials(u) }), personName(u),
      ...(card.can_share ? [h('button', { type: 'button', className: 'x', textContent: '\u00D7', title: 'Unassign', onclick: () => act(() => api('/cards/' + cardId + '/assignees/' + u.id, { method: 'DELETE' })) })] : [])));
    let picker = [];
    if (card.can_share) {
      let ppl = [];
      try { ppl = await api('/cards/' + cardId + '/people'); } catch (e) { fail(e); }
      const free = ppl.filter((p) => !card.assignees.some((a) => a.id === p.id));
      if (free.length) {
        const sel = h('select', { title: 'Assign this card to someone', onchange: () => { if (sel.value) act(() => api('/cards/' + cardId + '/assignees', { method: 'POST', body: { user_id: Number(sel.value) } })); } },
          h('option', { value: '', textContent: '+ Assign to...' }), ...free.map((p) => h('option', { value: p.id, textContent: personName(p) + (p.id === card.me ? ' (you)' : '') + ' \u2013 ' + p.email })));
        picker = [sel];
      }
    }
    if (chips.length || picker.length) assign = [h('h3', { textContent: 'Assigned to' }), h('div', { className: 'assignees' }, ...(chips.length ? chips : [h('span', { className: 'hint', textContent: 'Nobody yet' })]), ...picker)];
  }

  // ---- Comments: updated in place so the dialog keeps its scroll position.
  const list = h('div', { className: 'comments' });
  const draft = h('textarea', { rows: 2, maxLength: 2000, placeholder: 'Write a comment...' });
  async function loadComments() {
    let cs = [];
    try { cs = await api('/cards/' + cardId + '/comments'); } catch (e) { return fail(e); }
    list.replaceChildren(...(cs.length ? cs.map((m) => {
      const body = h('div', { className: 'cbody', textContent: m.body });
      const row = h('div', { className: 'comment' }, h('span', { className: 'avatar', textContent: initials(m.author), title: m.author.email }),
        h('div', { className: 'cmain' }, h('div', { className: 'cmeta' }, h('strong', { textContent: personName(m.author) }), ' ' + fmtWhen(m.created_at) + (m.edited_at ? ' \u00B7 edited' : '')), body));
      const tools = h('div', { className: 'ctools' });
      if (m.mine && canEdit) tools.append(h('button', { type: 'button', className: 'linkbtn', textContent: 'Edit', onclick: () => {
        const ta = h('textarea', { rows: 2, maxLength: 2000, value: m.body });
        const saveBtn = h('button', { type: 'button', textContent: 'Save', onclick: async () => { try { await api('/cards/' + cardId + '/comments/' + m.id, { method: 'PATCH', body: { body: ta.value } }); loadComments(); } catch (e) { fail(e); } } });
        body.replaceWith(h('div', { className: 'cedit' }, ta, h('div', { className: 'row' }, saveBtn, h('button', { type: 'button', className: 'secondary', textContent: 'Cancel', onclick: loadComments })))); tools.remove(); ta.focus();
      } }));
      if (m.can_delete) tools.append(h('button', { type: 'button', className: 'linkbtn', textContent: 'Delete', onclick: async () => { if (!confirm('Delete this comment?')) return; try { await api('/cards/' + cardId + '/comments/' + m.id, { method: 'DELETE' }); loadComments(); } catch (e) { fail(e); } } }));
      row.querySelector('.cmain').append(tools); return row;
    }) : [h('p', { className: 'hint', textContent: 'No comments yet.' })]));
  }
  const post = async () => {
    if (!draft.value.trim()) return;
    msg.textContent = '';
    try { await api('/cards/' + cardId + '/comments', { method: 'POST', body: { body: draft.value } }); draft.value = ''; await loadComments(); } catch (e) { fail(e); }
  };
  draft.onkeydown = (e) => { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); post(); } };
  const comments = [h('h3', { textContent: 'Comments' }), list,
    ...(canEdit ? [draft, h('div', { className: 'row' }, h('button', { type: 'button', textContent: 'Comment', onclick: post }), h('span', { className: 'hint', textContent: 'Ctrl+Enter to post' }))]
      : [h('p', { className: 'hint', textContent: 'Viewers can read comments but not write them.' })])];
  loadComments();
  currentCardDialog = {
    cardId: Number(cardId), comments: loadComments,
    typing: () => overlay.contains(document.activeElement) && /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName),
    // Re-render from fresh data (keeps scroll). If the card is gone or no longer visible, quietly close.
    async reopen() {
      const top = overlay.scrollTop;
      await openCardDialog(cardId, { ...opts, onError: () => { overlay.hidden = true; overlay.replaceChildren(); document.onkeydown = null; currentCardDialog = null; if (opts.boardId) history.replaceState(null, '', '/board.html?id=' + opts.boardId); } });
      overlay.scrollTop = top;
    },
  };

  // ---- Share with specific people: they get this one card (full dialog), not the board.
  let people = [];
  if (card.can_share) {
    let sh = { members: [], invites: [] };
    try { sh = await api('/cards/' + cardId + '/members'); } catch (e) { fail(e); }
    const row = (email, ...ctl) => h('div', { className: 'person' }, h('span', { className: 'who', textContent: email }), ...ctl);
    const roleSelect = (value, onchange) => {
      const s = h('select', { onchange: (e) => onchange(e.target.value) }, h('option', { value: 'editor', textContent: 'Editor' }), h('option', { value: 'viewer', textContent: 'Viewer' }));
      s.value = value; return s;
    };
    const rows = [
      ...sh.members.map((m) => row(m.email, roleSelect(m.role, (r) => act(() => api('/cards/' + cardId + '/members/' + m.id, { method: 'PATCH', body: { role: r } }))),
        h('button', { type: 'button', className: 'danger', textContent: 'Remove', onclick: () => { if (confirm('Stop sharing this card with ' + m.email + '?')) act(() => api('/cards/' + cardId + '/members/' + m.id, { method: 'DELETE' })); } }))),
      ...sh.invites.map((i) => row(i.email, h('span', { className: 'tag', textContent: 'Invited as ' + i.role }),
        h('button', { type: 'button', className: 'secondary', textContent: 'Cancel', onclick: () => act(() => api('/cards/' + cardId + '/invites/' + i.id, { method: 'DELETE' })) }))),
    ];
    const email = h('input', { type: 'email', placeholder: 'Email address', required: true, maxLength: 200 });
    const roleSel = h('select', { title: 'Role' }, h('option', { value: 'editor', textContent: 'Editor (can edit)' }), h('option', { value: 'viewer', textContent: 'Viewer (read only)' }));
    const form = h('form', { className: 'row', onsubmit: (e) => {
      e.preventDefault();
      act(async () => { const sent = email.value.trim().toLowerCase(); const r = await api('/cards/' + cardId + '/invites', { method: 'POST', body: { email: sent, role: roleSel.value } }); return { invited: { email: sent, mail: r.mail } }; });
    } }, email, roleSel, h('button', { textContent: 'Share' }));
    const note = opts.invited ? [inviteNote(opts.invited, 'Card')] : [];
    people = [h('h3', { textContent: 'Share with people' }),
      h('p', { className: 'hint', textContent: 'They get this whole card (checklist, labels, description) but nothing else on the board. They accept the invitation first.' }),
      ...note, ...rows, form];
  }

  // ---- Public read-only link for anyone (off by default).
  let pub = [];
  if (card.can_share) {
    if (card.share_token) {
      const url = location.origin + '/shared.html?t=' + card.share_token;
      const box = h('input', { readOnly: true, value: url, title: 'Anyone with this link can view this card', onfocus: (e) => e.target.select() });
      const copy = h('button', { type: 'button', className: 'secondary', textContent: 'Copy' }); copy.dataset.label = 'Copy'; copy.onclick = () => copyText(copy, url, 'Copied');
      pub = [h('h3', { textContent: 'Public link' }),
        h('p', { className: 'hint', textContent: 'Anyone with this link can view this card (read only, no login). They cannot see the rest of the board.' }),
        h('div', { className: 'sharebox' }, box, copy,
          h('button', { type: 'button', className: 'danger', textContent: 'Stop sharing', onclick: () => act(() => api('/cards/' + cardId + '/share', { method: 'DELETE' })) }))];
    } else {
      pub = [h('h3', { textContent: 'Public link' }),
        h('p', { className: 'hint', textContent: 'Share a read-only view with anyone, no login needed.' }),
        h('div', { className: 'sharebox' }, h('button', { type: 'button', textContent: 'Create public link', onclick: () => act(() => api('/cards/' + cardId + '/share', { method: 'POST' })) }))];
    }
  }

  // ---- Move to another board (the owner of this card's board only).
  let move = [];
  if (card.role === 'owner' && card.via === 'board') {
    let others = [];
    try { others = (await api('/boards')).filter((b) => b.id !== card.board_id && b.role !== 'viewer'); } catch (e) { fail(e); }
    if (others.length) {
      const boardSel = h('select', { title: 'Board' }, h('option', { value: '', textContent: 'Choose a board\u2026' }), ...others.map((b) => h('option', { value: b.id, textContent: b.title })));
      const listSel = h('select', { title: 'List', disabled: true });
      const moveBtn = h('button', { type: 'button', textContent: 'Move', disabled: true });
      boardSel.onchange = async () => {
        const chosen = boardSel.value;
        listSel.replaceChildren(); listSel.disabled = moveBtn.disabled = true; msg.textContent = '';
        if (!chosen) return;
        try {
          const lists = await api('/boards/' + chosen + '/lists');
          if (boardSel.value !== chosen) return; // picked another board while loading
          // an empty board has no list to land in: offer to create one (the server does it)
          listSel.replaceChildren(...(lists.length ? lists.map((l) => h('option', { value: l.id, textContent: l.title })) : [h('option', { value: '', textContent: 'New list \u201CMoved cards\u201D' })]));
          listSel.disabled = moveBtn.disabled = false;
        } catch (e) { fail(e); }
      };
      moveBtn.onclick = async () => {
        moveBtn.disabled = true;
        try { await pending; await api('/cards/' + cardId + '/board', { method: 'PATCH', body: listSel.value ? { list_id: Number(listSel.value) } : { board_id: Number(boardSel.value) } }); close(); }
        catch (e) { moveBtn.disabled = false; fail(e); }
      };
      move = [h('h3', { textContent: 'Move to another board' }), h('div', { className: 'sharebox' }, boardSel, listSel, moveBtn)];
    }
  }

  // People who only have this card (not the board) can leave it.
  const leave = card.via === 'card' ? [h('h3', { textContent: 'Shared with you' }),
    h('p', { className: 'hint', textContent: 'This card was shared with you. You can only see this card, not the rest of the board.' }),
    h('div', { className: 'sharebox' }, h('button', { type: 'button', className: 'danger', textContent: 'Leave this card', onclick: async () => {
      if (!confirm('Leave this card? You will lose access until you are invited again.')) return;
      try { await api('/cards/' + cardId + '/members/' + me.id, { method: 'DELETE' }); close(); } catch (e) { fail(e); }
    } }))] : [];

  overlay.append(h('div', { className: 'dialog', role: 'dialog' },
    h('div', { className: 'row' }, title, copyBtn, h('button', { className: 'secondary', textContent: 'Close', onclick: close })),
    statusRow,
    ...(canEdit ? [] : [h('p', { className: 'hint', textContent: card.via === 'card' ? 'You have view-only access to this card.' : 'You have view-only access to this board.' })]),
    ...assign,
    h('h3', { textContent: 'Labels' }), labels, ...(canEdit ? [labelForm] : []),
    h('h3', { textContent: 'Priority' }), h('div', { className: 'row' }, priority),
    h('h3', { textContent: 'Due date' }), h('div', { className: 'row' }, due, ...(canEdit ? [clearDue] : [])),
    h('h3', { textContent: 'Description' }), desc,
    h('h3', { textContent: 'Checklist' + (card.items.length ? ' (' + done + '/' + card.items.length + ')' : '') }),
    ...(card.items.length ? [bar] : []), ...items, ...(canEdit ? [itemForm] : []), ...comments, ...people, ...move, ...pub, ...leave, msg));
  if (opts.focusItem && canEdit) itemText.focus(); // after adding a task, stay in the box for the next one
}

// A change to this card arrived live: refresh the open dialog. If you are typing in it, only the comments update.
function refreshOpenCard(cardId) {
  const d = currentCardDialog;
  if (!d || d.cardId !== Number(cardId)) return;
  if (d.typing()) d.comments(); else d.reopen();
}
