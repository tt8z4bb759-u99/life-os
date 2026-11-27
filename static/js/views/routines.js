/**
 * Life OS (Argon) — Vista "Rutinas" (100% inline editable + rachas)
 */

import { api, escapeHtml, showToast } from '/js/api.js';
import { store, refreshRoutines } from '/js/state.js';
import { renderBudgetProgressBar } from '/js/dataviz.js';

const ROUTINE_CATEGORIES = ['Salud', 'Enfoque', 'Lectura', 'Finanzas', 'Bienestar', 'Personal'];
const ALL_DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function parseDays(days) {
  if (Array.isArray(days)) return days;
  if (typeof days === 'string') {
    try {
      const parsed = JSON.parse(days);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return days.split(',').map((d) => d.trim()).filter(Boolean);
    }
  }
  return [...ALL_DAYS];
}

function isCompletedToday(routine) {
  return Boolean(routine.completed_today ?? routine.done_today ?? routine.completed);
}

export function renderRoutines(container) {
  const routines = store.routines || [];
  const total = routines.length;
  const doneToday = routines.filter(isCompletedToday).length;
  const pct = total > 0 ? Math.round((doneToday / total) * 100) : 100;
  const longestStreak = routines.reduce((max, r) => Math.max(max, Number(r.streak || 0)), 0);

  container.innerHTML = `
    <div class="routines-view">
      <!-- Progress & Quick Add Routine Card -->
      <article class="card">
        <div class="card-header">
          <div>
            <span class="eyebrow">HÁBITOS DIARIOS</span>
            <h2 class="card-title">Progreso de Hoy: ${doneToday} / ${total} cumplidas (${pct}%)</h2>
          </div>
          <span class="streak-badge tabular-nums">🔥 Mejor racha: ${longestStreak} ${longestStreak === 1 ? 'día' : 'días'}</span>
        </div>

        <div style="margin-bottom:18px;">
          ${renderBudgetProgressBar(pct, '#10b981', { isGoal: true })}
        </div>

        <form id="routine-add-form" class="routine-add-form">
          <div class="routine-add-row">
            <input
              type="text"
              name="title"
              class="input"
              placeholder="+ Nueva rutina diaria (ej. Bloque de enfoque 90 min, Entrenamiento 45 min)"
              required
              autocomplete="off"
            />
            <select name="category" class="select" aria-label="Categoría">
              ${ROUTINE_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
            </select>
            <input
              type="time"
              name="schedule_time"
              class="input agenda-time-input tabular-nums"
              value="08:00"
              aria-label="Hora programada"
            />
            <button type="submit" class="btn btn-primary">+ Crear Rutina</button>
          </div>

          <div class="routine-add-days">
            <span class="form-label">Días activos:</span>
            <div class="day-pills" id="new-routine-days">
              ${ALL_DAYS.map(
                (day) => `
                  <button type="button" class="day-pill active" data-new-day="${escapeHtml(day)}">
                    ${escapeHtml(day)}
                  </button>
                `
              ).join('')}
            </div>
            <span class="form-hint" style="margin-left:auto;">Haz clic en cualquier título, hora o día para editarlo en línea.</span>
          </div>
        </form>
      </article>

      <!-- Routines Grid -->
      <div class="routines-grid">
        ${
          routines.length === 0
            ? `<div class="card empty-state" style="grid-column:1/-1;"><p>Todavía no tienes rutinas. Crea tu primer hábito arriba.</p></div>`
            : routines
                .map((r) => {
                  const done = isCompletedToday(r);
                  const activeDays = parseDays(r.days);
                  const streak = Number(r.streak || 0);
                  return `
                    <article class="routine-card ${done ? 'done-today' : ''}" data-routine-id="${r.id}">
                      <div class="routine-card-top">
                        <button
                          type="button"
                          class="habit-check ${done ? 'checked' : ''}"
                          data-routine-toggle="${r.id}"
                          aria-pressed="${done ? 'true' : 'false'}"
                          title="${done ? 'Desmarcar hábito de hoy' : 'Marcar cumplido hoy'}"
                        >${done ? '✓' : ''}</button>

                        <div class="routine-card-main">
                          <input
                            type="text"
                            class="inline-editable routine-title-input"
                            data-routine-field="title"
                            data-routine-id="${r.id}"
                            data-original="${escapeHtml(r.title)}"
                            value="${escapeHtml(r.title)}"
                            aria-label="Título de rutina"
                          />

                          <div class="routine-meta-row">
                            <select
                              class="inline-select"
                              data-routine-field="category"
                              data-routine-id="${r.id}"
                              aria-label="Categoría de rutina"
                            >
                              ${ROUTINE_CATEGORIES.map(
                                (cat) =>
                                  `<option value="${escapeHtml(cat)}" ${(r.category || 'Personal') === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`
                              ).join('')}
                            </select>

                            <input
                              type="time"
                              class="inline-editable routine-time-input agenda-time-input tabular-nums"
                              data-routine-field="schedule_time"
                              data-routine-id="${r.id}"
                              data-original="${escapeHtml(r.schedule_time || '08:00')}"
                              value="${escapeHtml(r.schedule_time || '08:00')}"
                              aria-label="Horario"
                            />

                            <span class="streak-badge tabular-nums">
                              🔥 ${streak} ${streak === 1 ? 'día' : 'días'}
                            </span>
                          </div>
                        </div>

                        <button
                          type="button"
                          class="btn btn-danger btn-icon btn-xs"
                          data-routine-delete="${r.id}"
                          title="Eliminar rutina"
                          aria-label="Eliminar rutina"
                        >✕</button>
                      </div>

                      <div class="routine-card-footer">
                        <div class="day-pills" data-routine-days="${r.id}">
                          ${ALL_DAYS.map((day) => {
                            const isActive = activeDays.includes(day);
                            return `
                              <button
                                type="button"
                                class="day-pill ${isActive ? 'active' : ''}"
                                data-toggle-day="${escapeHtml(day)}"
                                data-routine-id="${r.id}"
                                aria-pressed="${isActive ? 'true' : 'false'}"
                              >${escapeHtml(day)}</button>
                            `;
                          }).join('')}
                        </div>
                        <span class="routine-status-text ${done ? 'text-emerald' : 'text-muted'}">
                          ${done ? '✓ Cumplida hoy' : 'Pendiente hoy'}
                        </span>
                      </div>
                    </article>
                  `;
                })
                .join('')
        }
      </div>
    </div>
  `;

  bindRoutinesEvents(container);
}

function bindRoutinesEvents(container) {
  container.querySelectorAll('[data-new-day]').forEach((btn) => {
    btn.addEventListener('click', () => {
      btn.classList.toggle('active');
    });
  });

  const form = container.querySelector('#routine-add-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const title = String(fd.get('title') || '').trim();
    if (!title) return;

    const selectedDays = Array.from(container.querySelectorAll('[data-new-day].active')).map((b) =>
      b.getAttribute('data-new-day')
    );

    try {
      await api.createRoutine({
        title,
        category: String(fd.get('category') || 'Personal'),
        schedule_time: String(fd.get('schedule_time') || '08:00'),
        days: selectedDays.length > 0 ? selectedDays : [...ALL_DAYS],
      });
      showToast('Rutina creada', 'success');
      await refreshRoutines();
    } catch {
      // handled
    }
  });

  container.querySelectorAll('[data-routine-toggle]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-routine-toggle'));
      try {
        const res = await api.toggleRoutine(id);
        const nowDone = Boolean(res?.completed_today ?? res?.done_today ?? !btn.classList.contains('checked'));
        showToast(
          nowDone ? '¡Rutina cumplida! Racha y Score actualizados 🔥' : 'Rutina desmarcada para hoy',
          nowDone ? 'success' : 'info'
        );
        await refreshRoutines();
      } catch {
        // handled
      }
    });
  });

  container.querySelectorAll('[data-routine-field]').forEach((el) => {
    const field = el.getAttribute('data-routine-field');
    const id = Number(el.getAttribute('data-routine-id'));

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
        await api.updateRoutine(id, { [field]: nextVal });
        showToast('Rutina actualizada', 'success');
        await refreshRoutines();
      } catch {
        if (original !== null) {
          el.value = original;
          el.setAttribute('data-original', original);
        }
      }
    };

    if (el.tagName === 'SELECT' || el.type === 'time') {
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

  container.querySelectorAll('[data-toggle-day]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-routine-id'));
      const group = container.querySelector(`[data-routine-days="${id}"]`);
      if (!group) return;

      btn.classList.toggle('active');
      const days = Array.from(group.querySelectorAll('[data-toggle-day].active')).map((b) =>
        b.getAttribute('data-toggle-day')
      );
      if (days.length === 0) {
        btn.classList.add('active');
        showToast('Selecciona al menos un día para la rutina', 'warning');
        return;
      }
      try {
        await api.updateRoutine(id, { days });
        showToast('Días de rutina guardados', 'success');
        await refreshRoutines();
      } catch {
        btn.classList.toggle('active');
      }
    });
  });

  container.querySelectorAll('[data-routine-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-routine-delete'));
      try {
        await api.deleteRoutine(id);
        showToast('Rutina eliminada', 'info');
        await refreshRoutines();
      } catch {
        // handled
      }
    });
  });
}
