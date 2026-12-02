/**
 * Life OS — Vista "Tareas" + Componentes Reutilizables de Fila y Bottom Sheet de Tarea
 */

import {
  api,
  combineDueDateTime,
  escapeHtml,
  extractDueDatePart,
  extractDueTimePart,
  formatDateShort,
  formatSpanishDateCompact,
  formatTime12h,
  todayIso,
} from '/js/api.js';
import { openSheet } from '/js/sheet.js';
import { flipReorderList, triggerClassAnim } from '/js/motion.js';
import {
  DEFAULT_TASK_CATEGORIES,
  getTaskCategories,
  notify,
  refreshEvents,
  refreshTasks,
  store,
  syncChrome,
} from '/js/state.js';

const PRIORITY_ORDER = { alta: 0, media: 1, baja: 2 };
const EVENT_CATEGORIES = ['Trabajo', 'Personal', 'Finanzas', 'Salud', 'Enfoque', 'Reunión'];

export function isTaskForTodayFrontend(task, today = todayIso()) {
  const due = extractDueDatePart(task?.due_date);
  if (!due) return !task?.completed;
  if (due === today) return true;
  if (due < today) {
    if (!task?.completed) return true;
    const upd = String(task?.updated_at || '').slice(0, 10);
    return upd === today;
  }
  return false;
}

export function sortTasksForList(tasks = []) {
  return [...tasks].sort((a, b) => {
    if (Boolean(a.completed) !== Boolean(b.completed)) return a.completed ? 1 : -1;
    const ta = extractDueTimePart(a.due_date) || '99:99';
    const tb = extractDueTimePart(b.due_date) || '99:99';
    const da = extractDueDatePart(a.due_date) || '9999-12-31';
    const db = extractDueDatePart(b.due_date) || '9999-12-31';
    if (da !== db) return da.localeCompare(db);
    if (ta !== tb) return ta.localeCompare(tb);
    const pa = PRIORITY_ORDER[a.priority] ?? 1;
    const pb = PRIORITY_ORDER[b.priority] ?? 1;
    return pa - pb;
  });
}

function buildTaskMetaLine(task, showDateAlways = false) {
  const today = todayIso();
  const subject = String(task?.subject || 'Personal').trim() || 'Personal';
  const datePart = extractDueDatePart(task?.due_date);
  const timePart = extractDueTimePart(task?.due_date);
  const timeStr = timePart ? formatTime12h(timePart) : '';

  if (task?.completed) {
    return `Hecha · ${subject}`;
  }
  if (datePart && datePart < today) {
    return timeStr
      ? `Vencida ${formatDateShort(datePart)} ${timeStr} · ${subject}`
      : `Vencida ${formatDateShort(datePart)} · ${subject}`;
  }
  if (datePart === today) {
    return timeStr ? `${timeStr} · ${subject}` : `Hoy · ${subject}`;
  }
  if (datePart && datePart > today) {
    return timeStr
      ? `${formatDateShort(datePart)} · ${timeStr} · ${subject}`
      : `${formatDateShort(datePart)} · ${subject}`;
  }
  if (showDateAlways && timeStr) {
    return `${timeStr} · ${subject}`;
  }
  return `Sin fecha · ${subject}`;
}

export function renderTaskRow(task, { showDateAlways = false } = {}) {
  const done = Boolean(task?.completed);
  const priority = String(task?.priority || 'media').toLowerCase();
  const hasDot = priority === 'alta' || priority === 'media';
  const metaLine = buildTaskMetaLine(task, showDateAlways);

  return `
    <div class="list-row is-interactive ${done ? 'is-done' : ''}" data-task-row="${task.id}">
      <button
        type="button"
        class="check-hitbox"
        data-task-toggle="${task.id}"
        aria-pressed="${done ? 'true' : 'false'}"
        aria-label="${done ? 'Desmarcar tarea' : 'Completar tarea'}"
      >
        <span class="check-circle ${done ? 'checked' : ''}">
          <svg class="check-mark" viewBox="0 0 14 14" aria-hidden="true">
            <polyline points="2.5 7.5 5.5 10.5 11.5 3.5" />
          </svg>
        </span>
      </button>
      <div class="row-content" data-task-open="${task.id}" role="button" tabindex="0">
        <div class="row-title truncate"><span class="row-title-inner">${escapeHtml(task?.title || '')}</span></div>
        <div class="row-meta truncate" data-task-meta>${escapeHtml(metaLine)}</div>
      </div>
      <div class="row-trailing">
        ${hasDot ? `<span class="priority-dot priority-${escapeHtml(priority)}" aria-label="Prioridad ${escapeHtml(priority)}"></span>` : ''}
      </div>
    </div>
  `;
}

export function bindTaskRows(container, { showDateAlways = false, onAfterToggle = null } = {}) {
  container.querySelectorAll('[data-task-toggle]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = Number(btn.getAttribute('data-task-toggle'));
      const task = (store.tasks || []).find((t) => Number(t.id) === id);
      if (!task) return;
      const nextCompleted = !Boolean(task.completed);

      // Update state optimistically so all in-place animations & counters stay 100% consistent
      task.completed = nextCompleted;

      const circle = btn.querySelector('.check-circle');
      const row = btn.closest('[data-task-row]');
      const metaEl = row?.querySelector('[data-task-meta]');

      circle?.classList.toggle('checked', nextCompleted);
      triggerClassAnim(circle, nextCompleted ? 'anim-check' : 'anim-uncheck', 420);
      if (nextCompleted) {
        triggerClassAnim(row, 'anim-flash', 460);
      }
      row?.classList.toggle('is-done', nextCompleted);
      btn.setAttribute('aria-pressed', nextCompleted ? 'true' : 'false');
      if (metaEl) {
        metaEl.textContent = buildTaskMetaLine(task, showDateAlways);
      }

      syncChrome();
      if (typeof onAfterToggle === 'function') {
        onAfterToggle(task, nextCompleted, row);
      }

      if (store.worstCaseMode && id >= 9000) {
        return;
      }

      try {
        await api.updateTask(id, { completed: nextCompleted });
        if (task.completed === nextCompleted) {
          await refreshTasks({ silentRender: true });
        }
      } catch {
        if (task.completed === nextCompleted) {
          task.completed = !nextCompleted;
          circle?.classList.toggle('checked', !nextCompleted);
          row?.classList.toggle('is-done', !nextCompleted);
          btn.setAttribute('aria-pressed', !nextCompleted ? 'true' : 'false');
          if (metaEl) metaEl.textContent = buildTaskMetaLine(task, showDateAlways);
          await refreshTasks();
        }
      }
    });
  });

  container.querySelectorAll('[data-task-open]').forEach((el) => {
    const open = () => {
      const id = Number(el.getAttribute('data-task-open'));
      const task = (store.tasks || []).find((t) => Number(t.id) === id);
      if (task) openTaskSheet(task);
    };
    el.addEventListener('click', open);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });
}

export function openTaskSheet(existingTask = null, defaultDate = todayIso()) {
  const isEdit = Boolean(existingTask && existingTask.id);
  const categories = getTaskCategories();
  const initialDate = isEdit
    ? extractDueDatePart(existingTask.due_date)
    : defaultDate;
  const initialTime = isEdit ? extractDueTimePart(existingTask.due_date) : '';
  const initialPriority = String(existingTask?.priority || 'media').toLowerCase();
  const initialSubject = String(existingTask?.subject || 'Personal').trim() || 'Personal';
  const prioIndex = initialPriority === 'alta' ? 0 : initialPriority === 'baja' ? 2 : 1;

  openSheet({
    title: isEdit ? 'Detalle de tarea' : 'Nueva tarea',
    subtitle: isEdit ? 'Edita fecha, hora, prioridad o notas' : 'Organiza tu siguiente paso sin fricción',
    bodyHtml: `
      <form id="sheet-task-form" class="ios-form">
        <div class="field-group">
          <label class="field-label" for="st-title">Título</label>
          <input
            id="st-title"
            name="title"
            type="text"
            class="ios-input"
            placeholder="Ej. Enviar factura, Llamar al dentista..."
            value="${escapeHtml(existingTask?.title || '')}"
            required
            autocomplete="off"
          />
        </div>

        <div class="form-grid-2">
          <div class="field-group">
            <label class="field-label" for="st-date">Fecha</label>
            <input
              id="st-date"
              name="due_date_part"
              type="date"
              class="ios-input tabular-nums"
              value="${escapeHtml(initialDate)}"
            />
          </div>
          <div class="field-group">
            <label class="field-label" for="st-time">Hora (opcional)</label>
            <input
              id="st-time"
              name="due_time_part"
              type="time"
              class="ios-input tabular-nums"
              value="${escapeHtml(initialTime)}"
            />
          </div>
        </div>

        <div class="field-group">
          <span class="field-label">Prioridad</span>
          <div class="segmented-control" id="st-prio-seg" style="--seg-index:${prioIndex};margin-bottom:0;">
            <div class="segmented-indicator" aria-hidden="true"></div>
            <button type="button" class="segmented-btn ${initialPriority === 'alta' ? 'active' : ''}" data-st-prio="alta" data-seg-idx="0">Alta</button>
            <button type="button" class="segmented-btn ${initialPriority === 'media' ? 'active' : ''}" data-st-prio="media" data-seg-idx="1">Media</button>
            <button type="button" class="segmented-btn ${initialPriority === 'baja' ? 'active' : ''}" data-st-prio="baja" data-seg-idx="2">Baja</button>
          </div>
          <input type="hidden" name="priority" id="st-prio-input" value="${escapeHtml(initialPriority)}" />
        </div>

        <div class="field-group">
          <label class="field-label" for="st-subject">Categoría</label>
          <div class="chip-row" style="margin-bottom:4px;">
            ${DEFAULT_TASK_CATEGORIES.map(
              (cat) => `
                <button
                  type="button"
                  class="chip-btn ${initialSubject === cat ? 'active' : ''}"
                  data-st-cat="${escapeHtml(cat)}"
                >${escapeHtml(cat)}</button>
              `
            ).join('')}
          </div>
          <input
            id="st-subject"
            name="subject"
            type="text"
            class="ios-input"
            list="sheet-categories-datalist"
            value="${escapeHtml(initialSubject)}"
            placeholder="Personal, Trabajo..."
            autocomplete="off"
          />
          <datalist id="sheet-categories-datalist">
            ${categories.map((c) => `<option value="${escapeHtml(c)}"></option>`).join('')}
          </datalist>
        </div>

        <div class="field-group">
          <label class="field-label" for="st-desc">Notas</label>
          <textarea
            id="st-desc"
            name="description"
            class="ios-textarea"
            placeholder="Detalles adicionales, enlaces o contexto..."
          >${escapeHtml(existingTask?.description || '')}</textarea>
        </div>

        <div class="sheet-actions">
          <button type="submit" class="btn-coral" id="st-submit-btn">
            ${isEdit ? 'Guardar cambios' : 'Agregar tarea'}
          </button>
          ${
            isEdit
              ? `<button type="button" class="btn-danger-soft" id="st-delete-btn">Eliminar tarea</button>`
              : ''
          }
        </div>
      </form>
    `,
    onMount(panel, close) {
      const seg = panel.querySelector('#st-prio-seg');
      const prioInput = panel.querySelector('#st-prio-input');
      panel.querySelectorAll('[data-st-prio]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const val = btn.getAttribute('data-st-prio') || 'media';
          const idx = btn.getAttribute('data-seg-idx') || '1';
          if (prioInput) prioInput.value = val;
          if (seg) seg.style.setProperty('--seg-index', idx);
          panel.querySelectorAll('[data-st-prio]').forEach((b) => b.classList.toggle('active', b === btn));
        });
      });

      const subjInput = panel.querySelector('#st-subject');
      panel.querySelectorAll('[data-st-cat]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const cat = btn.getAttribute('data-st-cat') || 'Personal';
          if (subjInput) subjInput.value = cat;
          panel.querySelectorAll('[data-st-cat]').forEach((b) => b.classList.toggle('active', b === btn));
        });
      });

      panel.querySelector('#sheet-task-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const title = String(fd.get('title') || '').trim();
        if (!title) return;

        const due_date = combineDueDateTime(fd.get('due_date_part'), fd.get('due_time_part'));
        const payload = {
          title,
          priority: String(fd.get('priority') || 'media'),
          subject: String(fd.get('subject') || 'Personal').trim() || 'Personal',
          due_date,
          description: String(fd.get('description') || '').trim(),
        };

        const submitBtn = panel.querySelector('#st-submit-btn');
        if (submitBtn) submitBtn.disabled = true;

        try {
          if (isEdit) {
            if (store.worstCaseMode && existingTask.id >= 9000) {
              Object.assign(existingTask, payload);
              notify('tasks');
              close();
              return;
            }
            await api.updateTask(existingTask.id, payload);
          } else {
            await api.createTask(payload);
          }
          await refreshTasks();
          close();
        } catch {
          if (submitBtn) submitBtn.disabled = false;
        }
      });

      panel.querySelector('#st-delete-btn')?.addEventListener('click', async () => {
        if (!existingTask?.id) return;
        try {
          if (store.worstCaseMode && existingTask.id >= 9000) {
            store.tasks = store.tasks.filter((t) => t.id !== existingTask.id);
            notify('tasks');
            close();
            return;
          }
          await api.deleteTask(existingTask.id);
          await refreshTasks();
          close();
        } catch {
          // handled
        }
      });

      if (!isEdit) {
        setTimeout(() => panel.querySelector('#st-title')?.focus(), 140);
      }
    },
  });
}

function openEventSheet(existingEvent = null) {
  const isEdit = Boolean(existingEvent && existingEvent.id);
  const initialCat = String(existingEvent?.category || 'Trabajo');

  openSheet({
    title: isEdit ? 'Editar bloque' : 'Nuevo bloque de agenda',
    subtitle: 'Bloques horarios para hoy',
    bodyHtml: `
      <form id="sheet-event-form" class="ios-form">
        <div class="field-group">
          <label class="field-label" for="se-title">Actividad</label>
          <input
            id="se-title"
            name="title"
            type="text"
            class="ios-input"
            placeholder="Ej. Bloque Deep Work, Reunión con equipo..."
            value="${escapeHtml(existingEvent?.title || '')}"
            required
            autocomplete="off"
          />
        </div>

        <div class="form-grid-2">
          <div class="field-group">
            <label class="field-label" for="se-start">Inicio</label>
            <input
              id="se-start"
              name="start_time"
              type="time"
              class="ios-input tabular-nums"
              value="${escapeHtml(existingEvent?.start_time || '09:00')}"
              required
            />
          </div>
          <div class="field-group">
            <label class="field-label" for="se-end">Fin</label>
            <input
              id="se-end"
              name="end_time"
              type="time"
              class="ios-input tabular-nums"
              value="${escapeHtml(existingEvent?.end_time || '10:00')}"
            />
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="se-cat">Categoría</label>
          <select id="se-cat" name="category" class="ios-select">
            ${EVENT_CATEGORIES.map(
              (c) => `<option value="${escapeHtml(c)}" ${initialCat === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
            ).join('')}
          </select>
        </div>

        <div class="sheet-actions">
          <button type="submit" class="btn-coral">${isEdit ? 'Guardar cambios' : 'Agregar bloque'}</button>
          ${
            isEdit
              ? `<button type="button" class="btn-danger-soft" id="se-delete-btn">Eliminar bloque</button>`
              : ''
          }
        </div>
      </form>
    `,
    onMount(panel, close) {
      panel.querySelector('#sheet-event-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const title = String(fd.get('title') || '').trim();
        if (!title) return;

        const payload = {
          title,
          event_date: existingEvent?.event_date || todayIso(),
          start_time: String(fd.get('start_time') || '09:00'),
          end_time: String(fd.get('end_time') || ''),
          category: String(fd.get('category') || 'Personal'),
        };

        try {
          if (isEdit) {
            await api.updateEvent(existingEvent.id, payload);
          } else {
            await api.createEvent(payload);
          }
          await refreshEvents();
          close();
        } catch {
          // handled
        }
      });

      panel.querySelector('#se-delete-btn')?.addEventListener('click', async () => {
        if (!existingEvent?.id) return;
        try {
          await api.deleteEvent(existingEvent.id);
          await refreshEvents();
          close();
        } catch {
          // handled
        }
      });
    },
  });
}

function groupPendingTasks(tasks = []) {
  const today = todayIso();
  const next7Date = new Date();
  next7Date.setDate(next7Date.getDate() + 7);
  const next7Iso = `${next7Date.getFullYear()}-${String(next7Date.getMonth() + 1).padStart(2, '0')}-${String(next7Date.getDate()).padStart(2, '0')}`;

  const groups = [
    { key: 'overdue', title: 'Vencidas', items: [] },
    { key: 'today', title: 'Hoy', items: [] },
    { key: 'week', title: 'Próximos 7 días', items: [] },
    { key: 'later', title: 'Más adelante', items: [] },
    { key: 'unscheduled', title: 'Sin fecha', items: [] },
  ];

  for (const t of sortTasksForList(tasks)) {
    const due = extractDueDatePart(t.due_date);
    if (!due) groups[4].items.push(t);
    else if (due < today) groups[0].items.push(t);
    else if (due === today) groups[1].items.push(t);
    else if (due <= next7Iso) groups[2].items.push(t);
    else groups[3].items.push(t);
  }

  return groups.filter((g) => g.items.length > 0);
}

function buildTasksSlotHtml(seg) {
  const allTasks = store.tasks || [];
  const pending = allTasks.filter((t) => !t.completed);
  const done = sortTasksForList(allTasks.filter((t) => t.completed));
  const events = [...(store.events || [])].sort((a, b) =>
    String(a.start_time || '').localeCompare(String(b.start_time || ''))
  );
  const groups = groupPendingTasks(pending);

  if (seg === 'pending') {
    return `
      ${
        groups.length === 0
          ? `<div class="unified-card empty-card">
               <p class="empty-title">Sin tareas pendientes</p>
               <p class="empty-sub">Tu lista está despejada. Agrega una nueva abajo.</p>
             </div>`
          : groups
              .map(
                (g) => `
                  <div class="section-kicker">${escapeHtml(g.title)} · ${g.items.length}</div>
                  <div class="unified-card" data-tasks-group-card>
                    ${g.items.map((t) => renderTaskRow(t, { showDateAlways: true })).join('')}
                  </div>
                `
              )
              .join('')
      }
      <button type="button" class="add-row-card" id="tasks-add-btn">
        <span class="add-row-icon" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </span>
        <span class="add-row-label">Agregar tarea</span>
      </button>
    `;
  }

  if (seg === 'agenda') {
    return `
      <div class="section-kicker">Agenda de hoy · ${events.length} bloques</div>
      ${
        events.length === 0
          ? `<div class="unified-card empty-card">
               <p class="empty-title">Sin bloques en tu agenda</p>
               <p class="empty-sub">Reserva un horario de enfoque o reunión para hoy.</p>
             </div>`
          : `<div class="unified-card">
               ${events
                 .map((ev) => {
                   const start = formatTime12h(ev.start_time) || ev.start_time || '—';
                   const end = ev.end_time ? formatTime12h(ev.end_time) || ev.end_time : '';
                   const meta = `${start}${end ? ` – ${end}` : ''} · ${ev.category || 'Personal'}`;
                   return `
                     <div class="list-row no-check is-interactive" data-event-open="${ev.id}" role="button" tabindex="0">
                       <div class="row-content">
                         <div class="row-title truncate"><span class="row-title-inner">${escapeHtml(ev.title || '')}</span></div>
                         <div class="row-meta truncate">${escapeHtml(meta)}</div>
                       </div>
                       <div class="row-trailing">
                         <span class="priority-dot" style="background:#D9383A;" aria-hidden="true"></span>
                       </div>
                     </div>
                   `;
                 })
                 .join('')}
             </div>`
      }
      <button type="button" class="add-row-card" id="agenda-add-btn">
        <span class="add-row-icon" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </span>
        <span class="add-row-label">Agregar bloque</span>
      </button>
    `;
  }

  return `
    ${
      done.length === 0
        ? `<div class="unified-card empty-card">
             <p class="empty-title">Aún no hay tareas completadas</p>
             <p class="empty-sub">Marca tus pendientes al terminarlas para llevar registro.</p>
           </div>`
        : `<div class="section-kicker">Completadas · ${done.length}</div>
           <div class="unified-card" data-tasks-group-card>
             ${done.map((t) => renderTaskRow(t, { showDateAlways: true })).join('')}
           </div>`
    }
  `;
}

function updateTaskSegmentLabels(container) {
  const allTasks = store.tasks || [];
  const pendingCount = allTasks.filter((t) => !t.completed).length;
  const doneCount = allTasks.length - pendingCount;
  const eventsCount = (store.events || []).length;

  const pBtn = container.querySelector('[data-tasks-seg="pending"]');
  const aBtn = container.querySelector('[data-tasks-seg="agenda"]');
  const dBtn = container.querySelector('[data-tasks-seg="done"]');
  if (pBtn) pBtn.textContent = `Pendientes (${pendingCount})`;
  if (aBtn) aBtn.textContent = `Agenda (${eventsCount})`;
  if (dBtn) dBtn.textContent = `Hechas (${doneCount})`;
}

function bindTasksSlot(container, slotEl) {
  let reorderTimer = null;

  slotEl.querySelector('#tasks-add-btn')?.addEventListener('click', () => {
    openTaskSheet(null, todayIso());
  });

  slotEl.querySelector('#agenda-add-btn')?.addEventListener('click', () => {
    openEventSheet(null);
  });

  slotEl.querySelectorAll('[data-event-open]').forEach((el) => {
    const open = () => {
      const id = Number(el.getAttribute('data-event-open'));
      const ev = (store.events || []).find((item) => Number(item.id) === id);
      if (ev) openEventSheet(ev);
    };
    el.addEventListener('click', open);
    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        open();
      }
    });
  });

  bindTaskRows(slotEl, {
    showDateAlways: true,
    onAfterToggle: (_task, _nextCompleted, row) => {
      updateTaskSegmentLabels(container);
      const cardEl = row?.closest('[data-tasks-group-card]');
      if (!cardEl) return;
      if (reorderTimer) clearTimeout(reorderTimer);
      reorderTimer = setTimeout(() => {
        if (!cardEl.isConnected) return;
        const rows = Array.from(cardEl.querySelectorAll('[data-task-row]'));
        const rowMap = new Map(rows.map((r) => [Number(r.getAttribute('data-task-row')), r]));
        const subset = rows
          .map((r) => (store.tasks || []).find((t) => Number(t.id) === Number(r.getAttribute('data-task-row'))))
          .filter(Boolean);
        const orderedNodes = sortTasksForList(subset)
          .map((t) => rowMap.get(Number(t.id)))
          .filter(Boolean);
        flipReorderList(cardEl, orderedNodes, { duration: 340 });
      }, 260);
    },
  });
}

export function renderTasks(container) {
  const allTasks = store.tasks || [];
  const pendingCount = allTasks.filter((t) => !t.completed).length;
  const doneCount = allTasks.length - pendingCount;
  const eventsCount = (store.events || []).length;

  const seg = store.tasksSegment || 'pending';
  const segIndex = seg === 'agenda' ? 1 : seg === 'done' ? 2 : 0;

  container.innerHTML = `
    <div class="tasks-view">
      <header class="ios-header">
        <div class="ios-header-copy">
          <p class="ios-date truncate">${escapeHtml(formatSpanishDateCompact(new Date()))}</p>
          <h1 class="ios-title truncate">Tareas</h1>
        </div>
      </header>

      <div class="segmented-control" id="tasks-seg-ctrl" role="tablist" aria-label="Filtrar tareas y agenda" style="--seg-index:${segIndex};">
        <div class="segmented-indicator" aria-hidden="true"></div>
        <button type="button" class="segmented-btn ${seg === 'pending' ? 'active' : ''}" data-tasks-seg="pending">
          Pendientes (${pendingCount})
        </button>
        <button type="button" class="segmented-btn ${seg === 'agenda' ? 'active' : ''}" data-tasks-seg="agenda">
          Agenda (${eventsCount})
        </button>
        <button type="button" class="segmented-btn ${seg === 'done' ? 'active' : ''}" data-tasks-seg="done">
          Hechas (${doneCount})
        </button>
      </div>

      <div id="tasks-slot">
        ${buildTasksSlotHtml(seg)}
      </div>
    </div>
  `;

  const segCtrl = container.querySelector('#tasks-seg-ctrl');
  const slotEl = container.querySelector('#tasks-slot');

  container.querySelectorAll('[data-tasks-seg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-tasks-seg');
      if (!next || store.tasksSegment === next) return;
      store.tasksSegment = next;
      const nextIdx = next === 'agenda' ? 1 : next === 'done' ? 2 : 0;
      segCtrl?.style.setProperty('--seg-index', String(nextIdx));
      container.querySelectorAll('[data-tasks-seg]').forEach((b) => b.classList.toggle('active', b === btn));
      if (slotEl) {
        slotEl.innerHTML = buildTasksSlotHtml(next);
        triggerClassAnim(slotEl, 'panel-swap-in', 260);
        bindTasksSlot(container, slotEl);
      }
    });
  });

  if (slotEl) {
    bindTasksSlot(container, slotEl);
  }
}
