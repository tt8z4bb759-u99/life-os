/**
 * Life OS (Argon) — Vista "Tareas" (100% inline editable)
 */

import { api, escapeHtml, showToast, todayIso } from '/js/api.js';
import { store, refreshTasks, getTaskCategories } from '/js/state.js';
import { renderCountdownBadge } from '/js/dataviz.js';

const PRIORITY_ORDER = { alta: 0, media: 1, baja: 2 };

function getFilteredTasks() {
  const f = store.filters.tasks;
  const q = (f.query || '').trim().toLowerCase();

  return [...(store.tasks || [])]
    .filter((task) => {
      if (f.status === 'pending' && task.completed) return false;
      if (f.status === 'completed' && !task.completed) return false;
      if (f.priority !== 'all' && (task.priority || 'media') !== f.priority) return false;
      if (f.subject !== 'all' && (task.subject || 'Personal') !== f.subject) return false;
      if (q) {
        const hay = `${task.title || ''} ${task.subject || ''} ${task.description || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    })
    .sort((a, b) => {
      if (Boolean(a.completed) !== Boolean(b.completed)) return a.completed ? 1 : -1;
      const pa = PRIORITY_ORDER[a.priority] ?? 1;
      const pb = PRIORITY_ORDER[b.priority] ?? 1;
      if (pa !== pb) return pa - pb;
      return (a.due_date || '9999-12-31').localeCompare(b.due_date || '9999-12-31');
    });
}

export function renderTasks(container) {
  const tasks = getFilteredTasks();
  const categories = getTaskCategories();
  const f = store.filters.tasks;
  const totalCount = store.tasks.length;
  const completedCount = store.tasks.filter((t) => t.completed).length;
  const pendingCount = totalCount - completedCount;

  container.innerHTML = `
    <div class="tasks-view">
      <!-- Quick-Add Bar -->
      <article class="card">
        <div class="card-header">
          <div>
            <span class="eyebrow">NUEVA ACCIÓN</span>
            <h2 class="card-title">Agregar Tarea</h2>
          </div>
          <span class="badge badge-emerald tabular-nums">${completedCount} / ${totalCount} completadas</span>
        </div>

        <form class="quick-add-bar" id="tasks-quick-add-form">
          <input
            type="text"
            name="title"
            class="input quick-add-title"
            placeholder="Escribe una nueva tarea (ej. Revisar presupuesto mensual, Organizar semana)..."
            required
            autocomplete="off"
          />
          <select name="priority" class="select" aria-label="Prioridad">
            <option value="alta">Alta</option>
            <option value="media" selected>Media</option>
            <option value="baja">Baja</option>
          </select>
          <input
            type="text"
            name="subject"
            class="input"
            style="width:165px;"
            list="tasks-categories-datalist"
            placeholder="Categoría / Área"
            value="Personal"
            autocomplete="off"
            aria-label="Categoría"
          />
          <input
            type="date"
            name="due_date"
            class="input tabular-nums"
            value="${todayIso()}"
            aria-label="Fecha límite"
          />
          <button type="submit" class="btn btn-primary">+ Agregar</button>
        </form>
        <datalist id="tasks-categories-datalist">
          ${categories.map((c) => `<option value="${escapeHtml(c)}"></option>`).join('')}
        </datalist>
      </article>

      <!-- Tasks Table Card -->
      <article class="card">
        <div class="card-header">
          <div class="tabs" role="tablist" aria-label="Estado de tareas">
            <button type="button" class="tab-btn ${f.status === 'all' ? 'active' : ''}" data-task-status="all">
              Todas (${totalCount})
            </button>
            <button type="button" class="tab-btn ${f.status === 'pending' ? 'active' : ''}" data-task-status="pending">
              Pendientes (${pendingCount})
            </button>
            <button type="button" class="tab-btn ${f.status === 'completed' ? 'active' : ''}" data-task-status="completed">
              Completadas (${completedCount})
            </button>
          </div>

          <div class="filter-controls">
            <select id="task-filter-priority" class="select" aria-label="Filtrar por prioridad">
              <option value="all" ${f.priority === 'all' ? 'selected' : ''}>Prioridad: Todas</option>
              <option value="alta" ${f.priority === 'alta' ? 'selected' : ''}>Alta</option>
              <option value="media" ${f.priority === 'media' ? 'selected' : ''}>Media</option>
              <option value="baja" ${f.priority === 'baja' ? 'selected' : ''}>Baja</option>
            </select>

            <select id="task-filter-subject" class="select" aria-label="Filtrar por categoría">
              <option value="all" ${f.subject === 'all' ? 'selected' : ''}>Área: Todas</option>
              ${categories
                .map(
                  (c) =>
                    `<option value="${escapeHtml(c)}" ${f.subject === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
                )
                .join('')}
            </select>

            <input
              type="search"
              id="task-filter-query"
              class="input"
              style="min-width:190px;"
              placeholder="Buscar tarea..."
              value="${escapeHtml(f.query || '')}"
              aria-label="Buscar tarea"
            />
          </div>
        </div>

        <div class="task-list">
          ${
            tasks.length === 0
              ? `<div class="empty-state empty-state-sm"><p>No hay tareas que coincidan con tus filtros actuales.</p></div>`
              : tasks
                  .map(
                    (task) => `
                <div class="task-item ${task.completed ? 'completed' : ''}" data-task-id="${task.id}">
                  <input
                    type="checkbox"
                    class="task-checkbox"
                    data-task-toggle="${task.id}"
                    ${task.completed ? 'checked' : ''}
                    aria-label="Marcar tarea como completada"
                  />

                  <div class="task-main">
                    <input
                      type="text"
                      class="inline-editable task-title-input"
                      data-task-field="title"
                      data-task-id="${task.id}"
                      data-original="${escapeHtml(task.title)}"
                      value="${escapeHtml(task.title)}"
                      aria-label="Título de la tarea"
                    />
                    <div class="task-meta">
                      ${!task.completed && task.due_date ? renderCountdownBadge(task.due_date) : ''}
                    </div>
                  </div>

                  <div class="task-controls">
                    <select
                      class="inline-select priority-pill ${escapeHtml(task.priority || 'media')}"
                      data-task-field="priority"
                      data-task-id="${task.id}"
                      aria-label="Prioridad de tarea"
                    >
                      <option value="alta" ${(task.priority || 'media') === 'alta' ? 'selected' : ''}>Alta</option>
                      <option value="media" ${(task.priority || 'media') === 'media' ? 'selected' : ''}>Media</option>
                      <option value="baja" ${(task.priority || 'media') === 'baja' ? 'selected' : ''}>Baja</option>
                    </select>

                    <input
                      type="text"
                      class="inline-editable task-subject-input"
                      list="tasks-categories-datalist"
                      data-task-field="subject"
                      data-task-id="${task.id}"
                      data-original="${escapeHtml(task.subject || 'Personal')}"
                      value="${escapeHtml(task.subject || 'Personal')}"
                      aria-label="Categoría de la tarea"
                    />

                    <div class="task-date-wrap">
                      <input
                        type="date"
                        class="inline-editable task-date-input tabular-nums"
                        data-task-field="due_date"
                        data-task-id="${task.id}"
                        data-original="${escapeHtml(task.due_date || '')}"
                        value="${escapeHtml(task.due_date || '')}"
                        aria-label="Fecha límite"
                      />
                    </div>

                    <button
                      type="button"
                      class="btn btn-danger btn-icon btn-xs"
                      data-task-delete="${task.id}"
                      title="Eliminar tarea"
                      aria-label="Eliminar tarea"
                    >✕</button>
                  </div>
                </div>
              `
                  )
                  .join('')
          }
        </div>
      </article>
    </div>
  `;

  bindTasksEvents(container);
}

function bindTasksEvents(container) {
  const form = container.querySelector('#tasks-quick-add-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const title = String(fd.get('title') || '').trim();
    if (!title) return;

    try {
      await api.createTask({
        title,
        priority: String(fd.get('priority') || 'media'),
        subject: String(fd.get('subject') || 'Personal').trim() || 'Personal',
        due_date: String(fd.get('due_date') || ''),
      });
      showToast('Tarea creada correctamente', 'success');
      await refreshTasks();
    } catch {
      // handled
    }
  });

  container.querySelectorAll('[data-task-status]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.filters.tasks.status = btn.getAttribute('data-task-status') || 'all';
      renderTasks(container);
    });
  });

  container.querySelector('#task-filter-priority')?.addEventListener('change', (e) => {
    store.filters.tasks.priority = e.target.value;
    renderTasks(container);
  });

  container.querySelector('#task-filter-subject')?.addEventListener('change', (e) => {
    store.filters.tasks.subject = e.target.value;
    renderTasks(container);
  });

  const searchInput = container.querySelector('#task-filter-query');
  searchInput?.addEventListener('input', (e) => {
    const pos = e.target.selectionStart;
    store.filters.tasks.query = e.target.value;
    renderTasks(container);
    const nextInput = container.querySelector('#task-filter-query');
    if (nextInput) {
      nextInput.focus();
      if (typeof pos === 'number') nextInput.setSelectionRange(pos, pos);
    }
  });

  container.querySelectorAll('[data-task-toggle]').forEach((checkbox) => {
    checkbox.addEventListener('change', async () => {
      const id = Number(checkbox.getAttribute('data-task-toggle'));
      try {
        await api.updateTask(id, { completed: checkbox.checked ? 1 : 0 });
        showToast(checkbox.checked ? '¡Tarea completada! Score actualizado' : 'Tarea reabierta', 'success');
        await refreshTasks();
      } catch {
        checkbox.checked = !checkbox.checked;
      }
    });
  });

  container.querySelectorAll('[data-task-field]').forEach((el) => {
    const field = el.getAttribute('data-task-field');
    const id = Number(el.getAttribute('data-task-id'));

    const save = async () => {
      const original = el.getAttribute('data-original');
      const nextVal = el.value.trim();
      if (field === 'title' && !nextVal) {
        el.value = original || '';
        return;
      }
      if (original !== null && nextVal === original) return;
      el.setAttribute('data-original', nextVal);
      try {
        await api.updateTask(id, {
          [field]: field === 'subject' ? nextVal || 'Personal' : nextVal,
        });
        showToast('Tarea guardada', 'success');
        await refreshTasks();
      } catch {
        if (original !== null) {
          el.value = original;
          el.setAttribute('data-original', original);
        }
      }
    };

    if (el.tagName === 'SELECT' || el.type === 'date') {
      el.addEventListener('change', save);
    } else {
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') {
          e.preventDefault();
          el.blur();
        } else if (e.key === 'Escape') {
          el.value = el.getAttribute('data-original') || '';
          el.blur();
        }
      });
      el.addEventListener('blur', save);
    }
  });

  container.querySelectorAll('[data-task-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-task-delete'));
      try {
        await api.deleteTask(id);
        showToast('Tarea eliminada', 'info');
        await refreshTasks();
      } catch {
        // handled
      }
    });
  });
}
