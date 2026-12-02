/**
 * Life OS — Vista "Rutinas" (Mobile-First iOS + Bottom Sheet + Rendimiento 7 Días)
 */

import {
  api,
  escapeHtml,
  formatSpanishDateCompact,
  formatTime12h,
  showToast,
} from '/js/api.js';
import { renderCompactProgressRing, renderEmeraldBarChart } from '/js/dataviz.js';
import { animateProgressCard, triggerClassAnim } from '/js/motion.js';
import { openSheet } from '/js/sheet.js';
import { notify, refreshRoutines, store } from '/js/state.js';

const ROUTINE_CATEGORIES = ['Salud', 'Enfoque', 'Lectura', 'Finanzas', 'Bienestar', 'Personal'];
const ALL_DAYS = ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'];

function parseDays(days) {
  if (Array.isArray(days)) return days;
  if (typeof days === 'string') {
    try {
      const parsed = JSON.parse(days);
      if (Array.isArray(parsed)) return parsed;
    } catch {
      return days
        .split(',')
        .map((d) => d.trim())
        .filter(Boolean);
    }
  }
  return [...ALL_DAYS];
}

function isCompletedToday(routine) {
  return Boolean(routine?.completed_today ?? routine?.done_today ?? routine?.completed);
}

function openRoutineSheet(existingRoutine = null) {
  const isEdit = Boolean(existingRoutine && existingRoutine.id);
  const activeDays = isEdit ? parseDays(existingRoutine.days) : [...ALL_DAYS];
  const initialCategory = String(existingRoutine?.category || 'Salud');
  const initialTime = String(existingRoutine?.schedule_time || '08:00');

  openSheet({
    title: isEdit ? 'Editar rutina' : 'Nueva rutina diaria',
    subtitle: isEdit ? 'Ajusta horario, días activos o categoría' : 'Construye consistencia con hábitos simples',
    bodyHtml: `
      <form id="sheet-routine-form" class="ios-form">
        <div class="field-group">
          <label class="field-label" for="sr-title">Nombre del hábito</label>
          <input
            id="sr-title"
            name="title"
            type="text"
            class="ios-input"
            placeholder="Ej. Bloque de enfoque 90 min, Entrenamiento..."
            value="${escapeHtml(existingRoutine?.title || '')}"
            required
            autocomplete="off"
          />
        </div>

        <div class="form-grid-2">
          <div class="field-group">
            <label class="field-label" for="sr-cat">Categoría</label>
            <select id="sr-cat" name="category" class="ios-select">
              ${ROUTINE_CATEGORIES.map(
                (c) => `<option value="${escapeHtml(c)}" ${initialCategory === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
              ).join('')}
            </select>
          </div>
          <div class="field-group">
            <label class="field-label" for="sr-time">Horario</label>
            <input
              id="sr-time"
              name="schedule_time"
              type="time"
              class="ios-input tabular-nums"
              value="${escapeHtml(initialTime)}"
            />
          </div>
        </div>

        <div class="field-group">
          <span class="field-label">Días activos</span>
          <div class="day-pills" id="sr-days-group">
            ${ALL_DAYS.map((day) => {
              const on = activeDays.includes(day);
              return `
                <button
                  type="button"
                  class="day-pill ${on ? 'active' : ''}"
                  data-sr-day="${escapeHtml(day)}"
                  aria-pressed="${on ? 'true' : 'false'}"
                >${escapeHtml(day)}</button>
              `;
            }).join('')}
          </div>
        </div>

        <div class="sheet-actions">
          <button type="submit" class="btn-coral" id="sr-submit-btn">
            ${isEdit ? 'Guardar cambios' : 'Crear rutina'}
          </button>
          ${
            isEdit
              ? `<button type="button" class="btn-danger-soft" id="sr-delete-btn">Eliminar rutina</button>`
              : ''
          }
        </div>
      </form>
    `,
    onMount(panel, close) {
      panel.querySelectorAll('[data-sr-day]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const active = btn.classList.toggle('active');
          btn.setAttribute('aria-pressed', active ? 'true' : 'false');
        });
      });

      panel.querySelector('#sheet-routine-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const title = String(fd.get('title') || '').trim();
        if (!title) return;

        const days = Array.from(panel.querySelectorAll('[data-sr-day].active')).map((b) =>
          b.getAttribute('data-sr-day')
        );
        if (days.length === 0) {
          showToast('Selecciona al menos un día activo', 'warning');
          return;
        }

        const payload = {
          title,
          category: String(fd.get('category') || 'Personal'),
          schedule_time: String(fd.get('schedule_time') || '08:00'),
          days,
        };

        try {
          if (isEdit) {
            if (store.worstCaseMode && existingRoutine.id >= 9000) {
              Object.assign(existingRoutine, payload);
              notify('routines');
              close();
              return;
            }
            await api.updateRoutine(existingRoutine.id, payload);
          } else {
            await api.createRoutine(payload);
          }
          await refreshRoutines();
          close();
        } catch {
          // handled
        }
      });

      panel.querySelector('#sr-delete-btn')?.addEventListener('click', async () => {
        if (!existingRoutine?.id) return;
        try {
          if (store.worstCaseMode && existingRoutine.id >= 9000) {
            store.routines = store.routines.filter((r) => r.id !== existingRoutine.id);
            notify('routines');
            close();
            return;
          }
          await api.deleteRoutine(existingRoutine.id);
          await refreshRoutines();
          close();
        } catch {
          // handled
        }
      });

      if (!isEdit) {
        setTimeout(() => panel.querySelector('#sr-title')?.focus(), 140);
      }
    },
  });
}

export function renderRoutines(container) {
  const routines = store.routines || [];
  const total = routines.length;
  const doneToday = routines.filter(isCompletedToday).length;
  const pct = total > 0 ? Math.round((doneToday / total) * 100) : 0;
  const longestStreak = routines.reduce((max, r) => Math.max(max, Number(r.streak || 0)), 0);

  const dash = store.dashboard || {};
  const weeklyPerfRaw = Array.isArray(dash.weekly_performance)
    ? dash.weekly_performance
    : Array.isArray(dash.weekly_history)
      ? dash.weekly_history
      : [];
  const weeklyBarItems = weeklyPerfRaw.map((d) => ({
    label: d.label || d.day || '',
    value: Number(d.score ?? d.value ?? 0),
    date: d.date || '',
  }));

  container.innerHTML = `
    <div class="routines-view">
      <header class="ios-header">
        <div class="ios-header-copy">
          <p class="ios-date truncate">${escapeHtml(formatSpanishDateCompact(new Date()))}</p>
          <h1 class="ios-title truncate">Rutinas</h1>
        </div>
      </header>

      <!-- Progress Card -->
      <section class="progress-card" id="routines-progress-card" aria-label="Progreso diario de rutinas">
        ${renderCompactProgressRing(pct)}
        <div class="progress-copy">
          <h2 class="progress-title truncate">${total > 0 ? `${doneToday} de ${total} cumplidas` : 'Sin rutinas aún'}</h2>
          <p class="progress-sub truncate">Mejor racha activa: ${longestStreak} ${longestStreak === 1 ? 'día' : 'días'}</p>
        </div>
      </section>

      <!-- Unified Routines Card -->
      ${
        routines.length === 0
          ? `<div class="unified-card empty-card">
               <p class="empty-title">Crea tu primera rutina</p>
               <p class="empty-sub">Los hábitos diarios aparecen aquí con su racha.</p>
             </div>`
          : `<div class="unified-card" aria-label="Lista de rutinas">
               ${routines
                 .map((r) => {
                   const done = isCompletedToday(r);
                   const streak = Number(r.streak || 0);
                   const timeStr = r.schedule_time ? formatTime12h(r.schedule_time) : 'Sin hora';
                   const meta = `${timeStr} · ${r.category || 'Personal'} · Racha ${streak}d`;
                   return `
                     <div class="list-row is-interactive ${done ? 'is-done' : ''}" data-routine-row="${r.id}">
                       <button
                         type="button"
                         class="check-hitbox"
                         data-routine-toggle="${r.id}"
                         aria-pressed="${done ? 'true' : 'false'}"
                         aria-label="${done ? 'Desmarcar rutina de hoy' : 'Marcar rutina cumplida hoy'}"
                       >
                         <span class="check-circle ${done ? 'checked' : ''}">
                           <svg class="check-mark" viewBox="0 0 14 14" aria-hidden="true">
                             <polyline points="2.5 7.5 5.5 10.5 11.5 3.5" />
                           </svg>
                         </span>
                       </button>
                       <div class="row-content" data-routine-open="${r.id}" role="button" tabindex="0">
                         <div class="row-title truncate"><span class="row-title-inner">${escapeHtml(r.title || '')}</span></div>
                         <div class="row-meta truncate" data-routine-meta>${escapeHtml(meta)}</div>
                       </div>
                       <div class="row-trailing">
                         ${streak >= 7 ? '<span class="priority-dot" style="background:#D9383A;" title="Racha destacada"></span>' : ''}
                       </div>
                     </div>
                   `;
                 })
                 .join('')}
             </div>`
      }

      <button type="button" class="add-row-card" id="routines-add-btn">
        <span class="add-row-icon" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
            <line x1="12" y1="5" x2="12" y2="19" />
            <line x1="5" y1="12" x2="19" y2="12" />
          </svg>
        </span>
        <span class="add-row-label">Agregar rutina</span>
      </button>

      ${
        weeklyBarItems.length > 0
          ? `
            <div class="section-kicker">Rendimiento semanal</div>
            <article class="unified-card card-padded">
              <div class="chart-card-head">
                <h3 class="chart-card-title">Consistencia últimos 7 días</h3>
              </div>
              ${renderEmeraldBarChart(weeklyBarItems, {
                valueFormatter: (v) => `${Math.round(v)}%`,
                maxVal: 100,
                accent: 'coral',
                height: 195,
              })}
            </article>
          `
          : ''
      }
    </div>
  `;

  container.querySelector('#routines-add-btn')?.addEventListener('click', () => {
    openRoutineSheet(null);
  });

  const progressCard = container.querySelector('#routines-progress-card');

  container.querySelectorAll('[data-routine-toggle]').forEach((btn) => {
    btn.addEventListener('click', async (e) => {
      e.stopPropagation();
      const id = Number(btn.getAttribute('data-routine-toggle'));
      const routine = routines.find((r) => Number(r.id) === id);
      if (!routine) return;
      const nextDone = !isCompletedToday(routine);

      routine.completed_today = nextDone;
      routine.done_today = nextDone;
      routine.streak = Math.max(0, Number(routine.streak || 0) + (nextDone ? 1 : -1));

      const circle = btn.querySelector('.check-circle');
      const row = btn.closest('[data-routine-row]');
      const metaEl = row?.querySelector('[data-routine-meta]');

      circle?.classList.toggle('checked', nextDone);
      triggerClassAnim(circle, nextDone ? 'anim-check' : 'anim-uncheck', 420);
      if (nextDone) triggerClassAnim(row, 'anim-flash', 460);
      row?.classList.toggle('is-done', nextDone);
      btn.setAttribute('aria-pressed', nextDone ? 'true' : 'false');

      if (metaEl) {
        const timeStr = routine.schedule_time ? formatTime12h(routine.schedule_time) : 'Sin hora';
        metaEl.textContent = `${timeStr} · ${routine.category || 'Personal'} · Racha ${routine.streak}d`;
      }

      const nextTotal = routines.length;
      const nextDoneCount = routines.filter(isCompletedToday).length;
      const nextPct = nextTotal > 0 ? Math.round((nextDoneCount / nextTotal) * 100) : 0;
      const nextLongest = routines.reduce((m, r) => Math.max(m, Number(r.streak || 0)), 0);

      animateProgressCard(progressCard, {
        pct: nextPct,
        title: nextTotal > 0 ? `${nextDoneCount} de ${nextTotal} cumplidas` : 'Sin rutinas aún',
        subtitle: `Mejor racha activa: ${nextLongest} ${nextLongest === 1 ? 'día' : 'días'}`,
      });

      if (store.worstCaseMode && id >= 9000) {
        return;
      }

      try {
        await api.toggleRoutine(id);
        if (isCompletedToday(routine) === nextDone) {
          await refreshRoutines({ silentRender: true });
        }
      } catch {
        if (isCompletedToday(routine) === nextDone) {
          await refreshRoutines();
        }
      }
    });
  });

  container.querySelectorAll('[data-routine-open]').forEach((el) => {
    const open = () => {
      const id = Number(el.getAttribute('data-routine-open'));
      const routine = routines.find((r) => Number(r.id) === id);
      if (routine) openRoutineSheet(routine);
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
