/* =========================================================
   VOID — Minimal Todo App
   ========================================================= */

const STORAGE_KEY = 'void_todo_v1';
const THEME_KEY = 'void_theme';

let state = {
  tasks: loadTasks(),
  currentView: 'tasks',
  calendarDate: new Date(2026, 11, 15),
  selectedDay: null,
  editingTaskId: null,
  parentTaskId: null,
  expandedCountdowns: new Set(),
  selectedPriority: 'none',
  confirmCallback: null,
};

function loadTasks() {
  try {
    const raw = JSON.parse(localStorage.getItem(STORAGE_KEY)) || [];
    // Migrate: ensure priority field exists
    const migrate = (list) => list.map(t => ({
      ...t,
      priority: t.priority || 'none',
      children: t.children ? migrate(t.children) : [],
    }));
    return migrate(raw);
  } catch { return []; }
}
function saveTasks() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.tasks));
}

// ---------- UTILITIES ----------
function uid() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Priority sorting: high > medium > low > none
const PRIORITY_ORDER = { high: 0, medium: 1, low: 2, none: 3 };
function sortByPriority(tasks) {
  return [...tasks].sort((a, b) => {
    const pa = PRIORITY_ORDER[a.priority || 'none'];
    const pb = PRIORITY_ORDER[b.priority || 'none'];
    return pa - pb;
  });
}

function findTaskById(id, list = state.tasks, parent = null) {
  for (const t of list) {
    if (t.id === id) return { task: t, parent, siblings: list };
    if (t.children && t.children.length) {
      const found = findTaskById(id, t.children, t);
      if (found) return found;
    }
  }
  return null;
}

function flattenTasks(list = state.tasks, depth = 0, parentDeadline = null) {
  const out = [];
  for (const t of list) {
    const ownDeadline = t.deadline || null;
    const effectiveDeadline = ownDeadline || parentDeadline;
    out.push({ ...t, depth, effectiveDeadline, inherited: !ownDeadline && !!parentDeadline });
    if (t.children && t.children.length) {
      out.push(...flattenTasks(t.children, depth + 1, effectiveDeadline));
    }
  }
  return out;
}

function getAllDescendants(task) {
  const out = [];
  if (!task.children) return out;
  for (const c of task.children) {
    out.push(c);
    out.push(...getAllDescendants(c));
  }
  return out;
}

function formatDateTime(d) {
  if (!d) return '';
  const date = new Date(d);
  return date.toLocaleString(undefined, {
    month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit'
  });
}

function formatCountdown(d) {
  if (!d) return { text: '—', overdue: false };
  const diff = new Date(d) - new Date();
  if (diff <= 0) {
    const past = -diff;
    const days = Math.floor(past / 86400000);
    if (days > 0) return { text: `${days}d overdue`, overdue: true };
    const hours = Math.floor(past / 3600000);
    if (hours > 0) return { text: `${hours}h overdue`, overdue: true };
    return { text: 'Just passed', overdue: true };
  }
  const days = Math.floor(diff / 86400000);
  if (days > 0) return { text: `${days}d left`, overdue: false };
  const hours = Math.floor(diff / 3600000);
  if (hours > 0) return { text: `${hours}h left`, overdue: false };
  const mins = Math.floor(diff / 60000);
  return { text: `${mins}m left`, overdue: false };
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, c => ({
    '&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'
  }[c]));
}

function toLocalInput(dateStr) {
  const d = new Date(dateStr);
  const pad = n => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth()+1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

// ---------- THEME ----------
function initTheme() {
  const saved = localStorage.getItem(THEME_KEY) || 'light';
  document.documentElement.setAttribute('data-theme', saved);
}
function toggleTheme() {
  const current = document.documentElement.getAttribute('data-theme');
  const next = current === 'light' ? 'dark' : 'light';
  document.documentElement.setAttribute('data-theme', next);
  localStorage.setItem(THEME_KEY, next);
}

// ---------- RENDERING: TASKS ----------
function renderTasks() {
  const list = document.getElementById('taskList');
  const empty = document.getElementById('emptyState');
  list.innerHTML = '';
  if (state.tasks.length === 0) {
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');
  state.tasks.forEach(task => list.appendChild(renderTaskNode(task, null)));
}

function renderTaskNode(task, parentDeadline) {
  const ownDeadline = task.deadline || null;
  const effective = ownDeadline || parentDeadline;
  const inherited = !ownDeadline && !!parentDeadline;

  const el = document.createElement('div');
  el.className = 'task' + (task.completed ? ' completed' : '');
  el.dataset.id = task.id;

  const row = document.createElement('div');
  row.className = 'task-row';

  // checkbox
  const cb = document.createElement('div');
  cb.className = 'task-checkbox';
  cb.onclick = (e) => { e.stopPropagation(); toggleComplete(task.id); };

  // priority flag
  const flag = document.createElement('div');
  if (task.priority && task.priority !== 'none') {
    flag.className = 'task-flag ' + task.priority;
    flag.title = task.priority.charAt(0).toUpperCase() + task.priority.slice(1) + ' priority';
  }

  // title
  const title = document.createElement('div');
  title.className = 'task-title';
  title.textContent = task.title;
  title.onclick = () => openEditModal(task.id);

  // deadline badge
  if (effective) {
    const badge = document.createElement('div');
    badge.className = 'task-deadline';
    if (inherited) badge.classList.add('inherited');
    const isOverdue = new Date(effective) < new Date() && !task.completed;
    if (isOverdue) {
      badge.classList.add('overdue');
      badge.textContent = 'OVERDUE · ' + formatDateTime(effective);
    } else {
      badge.textContent = (inherited ? '↺ ' : '') + formatDateTime(effective);
    }
    badge.title = inherited ? 'Inherited from parent' : 'Own deadline';
    row.appendChild(badge);
  }

  // always-visible plus button (subtle)
  const plusBtn = document.createElement('button');
  plusBtn.className = 'add-subtask-inline';
  plusBtn.textContent = '+';
  plusBtn.title = 'Add subtask';
  plusBtn.onclick = (e) => { e.stopPropagation(); openAddModal(task.id); };

  // actions (edit, delete)
  const actions = document.createElement('div');
  actions.className = 'task-actions';
  const editBtn = document.createElement('button');
  editBtn.className = 'btn-icon';
  editBtn.textContent = '✎';
  editBtn.title = 'Edit';
  editBtn.onclick = (e) => { e.stopPropagation(); openEditModal(task.id); };
  const delBtn = document.createElement('button');
  delBtn.className = 'btn-icon';
  delBtn.textContent = '🗑';
  delBtn.title = 'Delete';
  delBtn.onclick = (e) => { e.stopPropagation(); confirmDeleteTask(task.id); };
  actions.appendChild(editBtn);
  actions.appendChild(delBtn);

  row.appendChild(cb);
  if (flag.className) row.appendChild(flag);
  row.appendChild(title);
  row.appendChild(plusBtn);
  row.appendChild(actions);
  el.appendChild(row);

  // children
  if (task.children && task.children.length) {
    const childrenWrap = document.createElement('div');
    childrenWrap.className = 'task-children';
    task.children.forEach(c => childrenWrap.appendChild(renderTaskNode(c, effective)));
    el.appendChild(childrenWrap);
  }

  return el;
}

// ---------- RENDERING: COUNTDOWNS ----------
function renderCountdowns() {
  const list = document.getElementById('countdownList');
  const empty = document.getElementById('countdownEmpty');
  list.innerHTML = '';

  const withDeadlines = state.tasks.filter(t => t.deadline);
  if (withDeadlines.length === 0) {
    empty.classList.remove('hidden');
    return;
  }
  empty.classList.add('hidden');

  withDeadlines.sort((a, b) => new Date(a.deadline) - new Date(b.deadline));

  withDeadlines.forEach(task => {
    const card = document.createElement('div');
    card.className = 'countdown-card';
    if (state.expandedCountdowns.has(task.id)) card.classList.add('expanded');

    const cd = formatCountdown(task.deadline);

    const title = document.createElement('div');
    title.className = 'countdown-title';
    if (task.priority && task.priority !== 'none') {
      const flag = document.createElement('span');
      flag.className = 'task-flag ' + task.priority;
      title.appendChild(flag);
    }
    const titleText = document.createElement('span');
    titleText.textContent = task.title;
    title.appendChild(titleText);

    const time = document.createElement('div');
    time.className = 'countdown-time' + (cd.overdue ? ' overdue' : '');
    time.textContent = cd.text;

    const date = document.createElement('div');
    date.className = 'countdown-date';
    date.textContent = formatDateTime(task.deadline);

    card.appendChild(title);
    card.appendChild(time);
    card.appendChild(date);

    card.ondblclick = () => {
      if (state.expandedCountdowns.has(task.id)) state.expandedCountdowns.delete(task.id);
      else state.expandedCountdowns.add(task.id);
      renderCountdowns();
    };

    if (state.expandedCountdowns.has(task.id)) {
      const descendants = getAllDescendants(task);
      const withDl = descendants.filter(d => d.deadline);
      if (withDl.length) {
        const childWrap = document.createElement('div');
        childWrap.className = 'countdown-children';
        withDl.forEach(d => {
          const ccd = formatCountdown(d.deadline);
          const row = document.createElement('div');
          row.className = 'countdown-child';
          row.innerHTML = `<div class="label">${escapeHtml(d.title)}</div><div class="time ${ccd.overdue ? 'overdue' : ''}">${ccd.text} · ${formatDateTime(d.deadline)}</div>`;
          childWrap.appendChild(row);
        });
        card.appendChild(childWrap);
      } else {
        const note = document.createElement('div');
        note.className = 'countdown-children';
        note.innerHTML = '<div style="color:var(--text-muted);font-size:12px;">No subtask deadlines set.</div>';
        card.appendChild(note);
      }
    }

    list.appendChild(card);
  });
}

// ---------- RENDERING: CALENDAR ----------
function renderCalendar() {
  const grid = document.getElementById('calendarGrid');
  const title = document.getElementById('calendarTitle');
  grid.innerHTML = '';

  const d = state.calendarDate;
  const year = d.getFullYear();
  const month = d.getMonth();
  title.textContent = d.toLocaleString(undefined, { month: 'long', year: 'numeric' });

  const dayNames = ['Sun','Mon','Tue','Wed','Thu','Fri','Sat'];
  dayNames.forEach(n => {
    const el = document.createElement('div');
    el.className = 'cal-day-name';
    el.textContent = n;
    grid.appendChild(el);
  });

  const all = flattenTasks();
  const tasksByDay = {};
  all.forEach(t => {
    if (!t.effectiveDeadline) return;
    const dl = new Date(t.effectiveDeadline);
    if (dl.getFullYear() !== year || dl.getMonth() !== month) return;
    const key = dl.getDate();
    if (!tasksByDay[key]) tasksByDay[key] = [];
    tasksByDay[key].push(t);
  });

  const firstDay = new Date(year, month, 1);
  const startWeekday = firstDay.getDay();
  const daysInMonth = new Date(year, month + 1, 0).getDate();
  const prevMonthDays = new Date(year, month, 0).getDate();

  const today = new Date();
  const isToday = (day, isOther) => !isOther && day === today.getDate() && month === today.getMonth() && year === today.getFullYear();

  for (let i = startWeekday - 1; i >= 0; i--) {
    grid.appendChild(makeCalDay(prevMonthDays - i, true, false, [], year, month - 1));
  }
  for (let day = 1; day <= daysInMonth; day++) {
    const tasks = tasksByDay[day] || [];
    grid.appendChild(makeCalDay(day, false, isToday(day, false), tasks, year, month));
  }
  const totalCells = startWeekday + daysInMonth;
  const trailing = (7 - (totalCells % 7)) % 7;
  for (let i = 1; i <= trailing; i++) {
    grid.appendChild(makeCalDay(i, true, false, [], year, month + 1));
  }
}

function makeCalDay(day, otherMonth, isToday, tasks, year, month) {
  const el = document.createElement('div');
  el.className = 'cal-day';
  if (otherMonth) el.classList.add('other-month');
  if (isToday) el.classList.add('today');
  if (state.selectedDay && !otherMonth && state.selectedDay.day === day && state.selectedDay.month === month) {
    el.classList.add('selected');
  }

  const num = document.createElement('div');
  num.className = 'cal-day-num';
  num.textContent = day;
  el.appendChild(num);

  if (tasks.length) {
    const wrap = document.createElement('div');
    wrap.className = 'cal-tasks';
    const maxShow = window.innerWidth <= 640 ? 2 : 3;
    tasks.slice(0, maxShow).forEach(t => {
      const dot = document.createElement('div');
      dot.className = 'cal-task-dot';
      if (t.priority && t.priority !== 'none') {
        const flag = document.createElement('span');
        flag.className = 'mini-flag task-flag ' + t.priority;
        dot.appendChild(flag);
      }
      const text = document.createElement('span');
      text.textContent = t.title;
      text.style.overflow = 'hidden';
      text.style.textOverflow = 'ellipsis';
      dot.appendChild(text);
      wrap.appendChild(dot);
    });
    if (tasks.length > maxShow) {
      const more = document.createElement('div');
      more.className = 'cal-task-dot';
      more.textContent = `+${tasks.length - maxShow} more`;
      more.style.background = 'var(--bg-soft)';
      more.style.color = 'var(--text-muted)';
      wrap.appendChild(more);
    }
    el.appendChild(wrap);
  }

  // THIS IS THE IMPORTANT PART FOR CLICKS:
  if (!otherMonth) {
    el.onclick = () => {
      state.selectedDay = { day, month, year };
      renderCalendar();
      renderDayDetails();
    };
    el.ondblclick = () => {
      const prefillDate = new Date(year, month, day, 9, 0);
      openAddModal(null, prefillDate);
    };
  }
  return el;
}

function renderDayDetails() {
  const box = document.getElementById('dayDetails');
  if (!state.selectedDay) { box.classList.add('hidden'); return; }
  const { day, month, year } = state.selectedDay;
  const all = flattenTasks();
  const tasks = all.filter(t => {
    if (!t.effectiveDeadline) return false;
    const d = new Date(t.effectiveDeadline);
    return d.getFullYear() === year && d.getMonth() === month && d.getDate() === day;
  });

  // Sort by priority: high > medium > low > none
  const sortedTasks = sortByPriority(tasks);

  if (!sortedTasks.length) {
    box.classList.add('hidden');
    return;
  }

  const dateObj = new Date(year, month, day);
  box.innerHTML = `<h3>${dateObj.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })}</h3>`;

  sortedTasks.forEach(t => {
    const item = document.createElement('div');
    item.className = 'day-details-item';
    const depthIndicator = '—'.repeat(t.depth);

    const content = document.createElement('div');
    content.style.flex = '1';

    let priorityBadge = '';
    if (t.priority && t.priority !== 'none') {
      const label = t.priority.charAt(0).toUpperCase() + t.priority.slice(1);
      priorityBadge = `<span class="priority-badge ${t.priority}">${label}</span>`;
    }

    content.innerHTML = `
      <div style="font-weight:500; display: flex; align-items: center; gap: 8px; flex-wrap: wrap;">
        <span>${depthIndicator} ${escapeHtml(t.title)}</span>
        ${priorityBadge}
        ${t.inherited ? '<span style="color:var(--text-muted);font-size:11px;">(inherited)</span>' : ''}
      </div>
      <div style="font-size:12px;color:var(--text-muted);margin-top:2px;">${formatDateTime(t.effectiveDeadline)}</div>
      ${t.description ? `<div style="font-size:13px;margin-top:6px;color:var(--text);">${escapeHtml(t.description)}</div>` : ''}
    `;

    item.appendChild(content);
    box.appendChild(item);
  });
  box.classList.remove('hidden');
}

// ---------- TASK OPERATIONS ----------
function toggleComplete(id) {
  const found = findTaskById(id);
  if (!found) return;
  found.task.completed = !found.task.completed;
  saveTasks();
  renderAll();
}

function confirmDeleteTask(id) {
  const found = findTaskById(id);
  if (!found) return;
  const descendantCount = getAllDescendants(found.task).length;
  const subtaskMsg = descendantCount > 0
    ? ` and its ${descendantCount} subtask${descendantCount > 1 ? 's' : ''}`
    : '';
  showConfirm(
    'Delete task',
    `This will permanently delete "<strong>${escapeHtml(found.task.title)}</strong>"${subtaskMsg}. This action cannot be undone.`,
    () => {
      const idx = found.siblings.indexOf(found.task);
      found.siblings.splice(idx, 1);
      saveTasks();
      renderAll();
    }
  );
}

function openAddModal(parentId = null, prefillDeadline = null) {
  state.editingTaskId = null;
  state.parentTaskId = parentId;
  state.selectedPriority = 'none';
  document.getElementById('modalTitle').textContent = parentId ? 'New Subtask' : 'New Task';
  document.getElementById('taskTitle').value = '';
  document.getElementById('taskDescription').value = '';
  if (prefillDeadline) {
    document.getElementById('taskDeadline').value = toLocalInput(prefillDeadline.toISOString());
  } else {
    document.getElementById('taskDeadline').value = '';
  }
  updatePriorityUI('none');
  showModal('taskModal');
}

function openEditModal(id) {
  const found = findTaskById(id);
  if (!found) return;
  state.editingTaskId = id;
  state.parentTaskId = null;
  state.selectedPriority = found.task.priority || 'none';
  document.getElementById('modalTitle').textContent = 'Edit Task';
  document.getElementById('taskTitle').value = found.task.title;
  document.getElementById('taskDescription').value = found.task.description || '';
  document.getElementById('taskDeadline').value = found.task.deadline ? toLocalInput(found.task.deadline) : '';
  updatePriorityUI(state.selectedPriority);
  showModal('taskModal');
}

function updatePriorityUI(priority) {
  state.selectedPriority = priority;
  document.querySelectorAll('#priorityPicker .priority-opt').forEach(btn => {
    btn.classList.toggle('active', btn.dataset.priority === priority);
  });
}

function showModal(id) {
  document.getElementById(id).classList.remove('hidden');
  if (id === 'taskModal') {
    setTimeout(() => document.getElementById('taskTitle').focus(), 50);
  }
}
function hideModal(id) {
  document.getElementById(id).classList.add('hidden');
}

function showConfirm(title, message, onConfirm) {
  document.getElementById('confirmTitle').textContent = title;
  document.getElementById('confirmMessage').innerHTML = message;
  state.confirmCallback = onConfirm;
  showModal('confirmModal');
}

function handleSaveTask(e) {
  e.preventDefault();
  const title = document.getElementById('taskTitle').value.trim();
  const description = document.getElementById('taskDescription').value.trim();
  const deadlineVal = document.getElementById('taskDeadline').value;
  const deadline = deadlineVal ? new Date(deadlineVal).toISOString() : null;
  const priority = state.selectedPriority || 'none';

  if (!title) return;

  if (state.editingTaskId) {
    const found = findTaskById(state.editingTaskId);
    if (!found) return;
    found.task.title = title;
    found.task.description = description;
    found.task.deadline = deadline;
    found.task.priority = priority;
  } else {
    const newTask = {
      id: uid(),
      title,
      description,
      deadline,
      priority,
      completed: false,
      children: [],
      createdAt: Date.now(),
    };
    if (state.parentTaskId) {
      const found = findTaskById(state.parentTaskId);
      if (!found) return;
      if (!found.task.children) found.task.children = [];
      found.task.children.push(newTask);
    } else {
      state.tasks.push(newTask);
    }
  }

  saveTasks();
  hideModal('taskModal');
  renderAll();
}

// ---------- VIEW SWITCHING ----------
function switchView(view) {
  state.currentView = view;
  document.querySelectorAll('.tab').forEach(t => t.classList.toggle('active', t.dataset.view === view));
  document.querySelectorAll('.view').forEach(v => v.classList.toggle('active', v.id === `view-${view}`));
  renderAll();
}

// ---------- RENDER ALL ----------
function renderAll() {
  if (state.currentView === 'tasks') renderTasks();
  else if (state.currentView === 'countdowns') renderCountdowns();
  else if (state.currentView === 'calendar') { renderCalendar(); renderDayDetails(); }
}

// ---------- INIT ----------
function init() {
  initTheme();

  document.querySelectorAll('.tab').forEach(t => {
    t.onclick = () => switchView(t.dataset.view);
  });

  document.getElementById('themeToggle').onclick = toggleTheme;
  document.getElementById('addMainTaskBtn').onclick = () => openAddModal(null);

  // Task modal
  document.getElementById('taskForm').onsubmit = handleSaveTask;
  document.querySelector('#taskModal .modal-close').onclick = () => hideModal('taskModal');
  document.querySelector('#taskModal .modal-cancel').onclick = () => hideModal('taskModal');
  document.getElementById('taskModal').onclick = (e) => {
    if (e.target.id === 'taskModal') hideModal('taskModal');
  };

  // Priority picker
  document.querySelectorAll('#priorityPicker .priority-opt').forEach(btn => {
    btn.onclick = () => updatePriorityUI(btn.dataset.priority);
  });

  // Confirm modal
  document.getElementById('confirmCancel').onclick = () => {
    state.confirmCallback = null;
    hideModal('confirmModal');
  };
  document.getElementById('confirmOk').onclick = () => {
    if (state.confirmCallback) state.confirmCallback();
    state.confirmCallback = null;
    hideModal('confirmModal');
  };
  document.getElementById('confirmModal').onclick = (e) => {
    if (e.target.id === 'confirmModal') {
      state.confirmCallback = null;
      hideModal('confirmModal');
    }
  };

  // Calendar nav
  document.getElementById('prevMonth').onclick = () => {
    state.calendarDate = new Date(state.calendarDate.getFullYear(), state.calendarDate.getMonth() - 1, 1);
    state.selectedDay = null;
    renderCalendar();
    renderDayDetails();
  };
  document.getElementById('nextMonth').onclick = () => {
    state.calendarDate = new Date(state.calendarDate.getFullYear(), state.calendarDate.getMonth() + 1, 1);
    state.selectedDay = null;
    renderCalendar();
    renderDayDetails();
  };

  // Keyboard: Escape closes modals
  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      if (!document.getElementById('confirmModal').classList.contains('hidden')) {
        state.confirmCallback = null;
        hideModal('confirmModal');
      } else if (!document.getElementById('taskModal').classList.contains('hidden')) {
        hideModal('taskModal');
      }
    }
  });

  setInterval(() => {
    if (state.currentView === 'countdowns') renderCountdowns();
  }, 60000);

  renderAll();
}

document.addEventListener('DOMContentLoaded', init);