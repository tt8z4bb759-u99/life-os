/**
 * Life OS — Vista "Dashboard" (Rendimiento Diario Primero · Finanzas Semanales Secundario)
 */

import {
  api,
  escapeHtml,
  showToast,
  todayIso,
} from '/js/api.js';
import {
  store,
  setActiveView,
  refreshTasks,
  refreshEvents,
} from '/js/state.js';
import {
  formatMXN,
  renderEmeraldBarChart,
  renderScoreRings,
  renderBudgetProgressBar,
  renderCountdownBadge,
} from '/js/dataviz.js';

const EVENT_CATEGORIES = ['Trabajo', 'Personal', 'Finanzas', 'Salud', 'Enfoque', 'Reunión'];

function getScoreData(dash) {
  const s = dash?.score || {};
  return {
    total: Number(s.total ?? 0),
    tasksPct: Number(s.tasks_pct ?? 0),
    routinesPct: Number(s.routines_pct ?? 0),
    tasksDone: Number(s.tasks_done ?? 0),
    tasksTotal: Number(s.tasks_total ?? 0),
    routinesDone: Number(s.routines_done ?? 0),
    routinesTotal: Number(s.routines_total ?? 0),
  };
}

export function renderDashboard(container) {
  const dash = store.dashboard || {};
  const score = getScoreData(dash);
  const wf = dash.weekly_finance || store.finance || {};

  const bestStreak = Number(
    dash.kpis?.routines_streak?.best_streak ??
      store.profileData?.stats?.best_streak ??
      store.routines.reduce((m, r) => Math.max(m, Number(r.streak || 0)), 0)
  );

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

  const urgentTasks = Array.isArray(dash.urgent_tasks) ? dash.urgent_tasks : [];
  const upcomingTasksCount = Number(dash.upcoming_tasks_count ?? 0);
  const todayEvents = Array.isArray(dash.today_events)
    ? dash.today_events
    : store.events || [];

  // Secondary Weekly Finance summary
  const weekRangeLabel = wf.week_range_label || 'Semana actual (Lun–Dom)';
  const weeklyLimit = Number(wf.weekly_budget_limit ?? 1500);
  const weekExpense = Number(wf.week_expense ?? 0);
  const budgetRemaining = Number(wf.budget_remaining ?? weeklyLimit - weekExpense);
  const budgetUsedPct = Number(
    wf.budget_used_pct ?? (weeklyLimit > 0 ? Math.round((weekExpense / weeklyLimit) * 1000) / 10 : 0)
  );
  const dailySafeSpend = Number(wf.daily_safe_spend ?? 0);
  const projectedSavings = Number(wf.projected_weekly_savings ?? wf.net_weekly_savings ?? 0);
  const weeklySavingsGoal = Number(wf.weekly_savings_goal ?? 500);
  const advisorTips = Array.isArray(wf.advisor_tips)
    ? wf.advisor_tips
    : Array.isArray(wf.advisor?.alerts)
      ? wf.advisor.alerts
      : [];

  container.innerHTML = `
    <div class="dashboard-view">
      <!-- SECTION 1 (TOP & LARGEST): Rendimiento Diario y Semanal -->
      <section class="perf-hero-grid" aria-label="Rendimiento diario y semanal">
        <article class="card score-card">
          <div class="card-header">
            <div>
              <span class="eyebrow">RENDIMIENTO HOY</span>
              <h2 class="card-title">Score Diario</h2>
            </div>
            <span class="badge ${score.total >= 75 ? 'badge-emerald' : score.total >= 45 ? 'badge-muted' : 'badge-amber'}">
              ${score.total >= 75 ? 'Excelente ritmo' : score.total >= 45 ? 'En marcha' : 'A impulsar'}
            </span>
          </div>

          <div class="score-hero-body">
            <div class="score-rings-wrap">
              ${renderScoreRings({
                total: score.total,
                tasksPct: score.tasksPct,
                routinesPct: score.routinesPct,
                size: 164,
              })}
            </div>

            <div class="perf-kpi-strip">
              <button type="button" class="perf-kpi-tile" data-nav-jump="tasks" style="text-align:left;cursor:pointer;">
                <span class="perf-kpi-label">Tareas hoy</span>
                <strong class="perf-kpi-value tabular-nums">${score.tasksDone} / ${score.tasksTotal}</strong>
                <span class="perf-kpi-sub tabular-nums">${score.tasksPct}% hecho</span>
              </button>

              <button type="button" class="perf-kpi-tile" data-nav-jump="routines" style="text-align:left;cursor:pointer;">
                <span class="perf-kpi-label">Rutinas hoy</span>
                <strong class="perf-kpi-value tabular-nums">${score.routinesDone} / ${score.routinesTotal}</strong>
                <span class="perf-kpi-sub tabular-nums">${score.routinesPct}% hoy</span>
              </button>

              <button type="button" class="perf-kpi-tile" data-nav-jump="routines" style="text-align:left;cursor:pointer;">
                <span class="perf-kpi-label">Mejor racha</span>
                <strong class="perf-kpi-value tabular-nums text-emerald">🔥 ${bestStreak}d</strong>
                <span class="perf-kpi-sub">seguidos</span>
              </button>
            </div>
          </div>
        </article>

        <article class="card">
          <div class="card-header">
            <div>
              <span class="eyebrow">CONSISTENCIA · 7 DÍAS</span>
              <h2 class="card-title">Rendimiento Semanal</h2>
            </div>
            <span class="badge badge-emerald tabular-nums">Hoy ${score.total}%</span>
          </div>
          ${renderEmeraldBarChart(weeklyBarItems, {
            valueFormatter: (v) => `${Math.round(v)}%`,
            maxVal: 100,
            accent: 'emerald',
          })}
        </article>
      </section>

      <!-- SECTION 2 (CORE DAILY EXECUTION): Prioridades Urgentes + Agenda de Hoy -->
      <section class="summary-grid" aria-label="Ejecución diaria">
        <!-- Prioridades Urgentes -->
        <article class="card">
          <div class="card-header">
            <div>
              <span class="eyebrow">EJECUCIÓN DIARIA</span>
              <h2 class="card-title">Prioridades Urgentes</h2>
            </div>
            <button type="button" class="btn btn-ghost btn-xs" data-nav-jump="tasks">Ver todas →</button>
          </div>

          <form class="dash-quick-form" id="dash-quick-task-form">
            <input
              type="text"
              name="title"
              class="input"
              placeholder="+ Agregar tarea rápida..."
              required
              autocomplete="off"
            />
            <select name="priority" class="select" aria-label="Prioridad">
              <option value="alta">Alta</option>
              <option value="media" selected>Media</option>
              <option value="baja">Baja</option>
            </select>
            <button type="submit" class="btn btn-primary btn-sm">Agregar</button>
          </form>

          <div class="dash-task-list">
            ${
              urgentTasks.length === 0
                ? upcomingTasksCount > 0
                  ? `<div class="empty-state empty-state-sm">
                      <p>¡Sin tareas pendientes para hoy! Tienes ${upcomingTasksCount} ${upcomingTasksCount === 1 ? 'tarea programada' : 'tareas programadas'} para próximos días en la pestaña Tareas.</p>
                      <button type="button" class="btn btn-ghost btn-xs" data-nav-jump="tasks">Ver en Tareas →</button>
                    </div>`
                  : `<div class="empty-state empty-state-sm"><p>¡Sin tareas pendientes para hoy! Buen ritmo.</p></div>`
                : urgentTasks
                    .map(
                      (task) => `
                  <div class="dash-task-row ${task.completed ? 'is-completed' : ''}" data-task-id="${task.id}">
                    <input
                      type="checkbox"
                      class="task-checkbox"
                      data-dash-task-toggle="${task.id}"
                      ${task.completed ? 'checked' : ''}
                      aria-label="Completar tarea"
                    />
                    <div class="dash-task-main">
                      <input
                        type="text"
                        class="inline-editable dash-task-title"
                        data-dash-task-title="${task.id}"
                        data-original="${escapeHtml(task.title)}"
                        value="${escapeHtml(task.title)}"
                        aria-label="Editar título de tarea"
                      />
                      <div class="dash-task-meta">
                        <span class="priority-pill ${escapeHtml(task.priority || 'media')}">${escapeHtml(task.priority || 'media')}</span>
                        <span class="badge badge-muted">${escapeHtml(task.subject || 'Personal')}</span>
                        ${task.due_date ? renderCountdownBadge(task.due_date) : ''}
                      </div>
                    </div>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </article>

        <!-- Agenda de Hoy (Unclipped Start & End Time Inputs) -->
        <article class="card">
          <div class="card-header">
            <div>
              <span class="eyebrow">BLOQUES DE HOY</span>
              <h2 class="card-title">Agenda de Hoy</h2>
            </div>
            <span class="badge badge-muted tabular-nums">${todayEvents.length} bloques</span>
          </div>

          <form class="agenda-add-form" id="dash-add-event-form">
            <div class="agenda-time-group">
              <input
                type="time"
                name="start_time"
                class="input agenda-time-input tabular-nums"
                value="10:00"
                required
                aria-label="Hora de inicio"
              />
              <span class="text-muted">–</span>
              <input
                type="time"
                name="end_time"
                class="input agenda-time-input tabular-nums"
                value="11:00"
                aria-label="Hora de fin"
              />
            </div>
            <input
              type="text"
              name="title"
              class="input agenda-add-title"
              placeholder="+ Nuevo bloque en la agenda..."
              required
              autocomplete="off"
            />
            <select name="category" class="select" aria-label="Categoría">
              ${EVENT_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
            </select>
            <input
              type="text"
              name="location"
              class="input"
              style="flex:1 1 120px;"
              placeholder="Lugar / Nota"
              autocomplete="off"
            />
            <button type="submit" class="btn btn-primary btn-sm">+ Agregar</button>
          </form>

          <div class="agenda-list">
            ${
              todayEvents.length === 0
                ? `<div class="empty-state empty-state-sm"><p>Tu agenda de hoy está libre. Agrega bloques arriba.</p></div>`
                : todayEvents
                    .map(
                      (ev) => `
                  <div class="agenda-item" data-event-id="${ev.id}">
                    <div class="agenda-time-group">
                      <input
                        type="time"
                        class="inline-editable agenda-time-input tabular-nums"
                        data-event-field="start_time"
                        data-event-id="${ev.id}"
                        data-original="${escapeHtml(ev.start_time || '')}"
                        value="${escapeHtml(ev.start_time || '')}"
                        aria-label="Hora de inicio"
                      />
                      <span class="agenda-time-sep">–</span>
                      <input
                        type="time"
                        class="inline-editable agenda-time-input tabular-nums"
                        data-event-field="end_time"
                        data-event-id="${ev.id}"
                        data-original="${escapeHtml(ev.end_time || '')}"
                        value="${escapeHtml(ev.end_time || '')}"
                        aria-label="Hora de fin"
                      />
                    </div>
                    <input
                      type="text"
                      class="inline-editable agenda-title-input"
                      data-event-field="title"
                      data-event-id="${ev.id}"
                      data-original="${escapeHtml(ev.title)}"
                      value="${escapeHtml(ev.title)}"
                      aria-label="Título del evento"
                    />
                    <select
                      class="inline-select agenda-cat-select"
                      data-event-field="category"
                      data-event-id="${ev.id}"
                      aria-label="Categoría del evento"
                    >
                      ${EVENT_CATEGORIES.map(
                        (cat) =>
                          `<option value="${escapeHtml(cat)}" ${(ev.category || 'Personal') === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`
                      ).join('')}
                    </select>
                    <input
                      type="text"
                      class="inline-editable agenda-loc-input"
                      data-event-field="location"
                      data-event-id="${ev.id}"
                      data-original="${escapeHtml(ev.location || '')}"
                      value="${escapeHtml(ev.location || '')}"
                      placeholder="Ubicación..."
                      aria-label="Ubicación del evento"
                    />
                    <button
                      type="button"
                      class="btn btn-danger btn-icon btn-xs"
                      data-event-delete="${ev.id}"
                      title="Eliminar evento"
                      aria-label="Eliminar evento"
                    >✕</button>
                  </div>
                `
                    )
                    .join('')
            }
          </div>
        </article>
      </section>

      <!-- SECTION 3 (SECONDARY BLOCK): Resumen Financiero Semanal (MXN) -->
      <article class="card secondary-finance-card">
        <div class="card-header">
          <div>
            <span class="eyebrow">FINANZAS SEMANALES · ${escapeHtml(weekRangeLabel)}</span>
            <h2 class="card-title">Resumen Financiero Semanal (MXN)</h2>
          </div>
          <button type="button" class="btn btn-ghost btn-sm" data-nav-jump="finance">Abrir Asesor →</button>
        </div>

        <div class="secondary-finance-metrics">
          <div class="secondary-metric-box">
            <span class="form-label">Disponible esta semana</span>
            <strong class="tabular-nums ${budgetRemaining < 0 ? 'text-danger' : 'text-emerald'}" style="font-size:1.3rem;">
              ${escapeHtml(formatMXN(budgetRemaining))}
            </strong>
            <span class="form-hint tabular-nums">~${escapeHtml(formatMXN(dailySafeSpend))}/día hasta el domingo</span>
          </div>

          <div class="secondary-metric-box">
            <span class="form-label">Gastado Lun–Dom</span>
            <strong class="tabular-nums" style="font-size:1.15rem;color:var(--text-primary);">
              ${escapeHtml(formatMXN(weekExpense))} <span class="text-muted" style="font-size:0.85rem;font-weight:500;">/ ${escapeHtml(formatMXN(weeklyLimit))}</span>
            </strong>
            ${renderBudgetProgressBar(budgetUsedPct, '#10b981')}
          </div>

          <div class="secondary-metric-box">
            <span class="form-label">Ahorro semanal proyectado</span>
            <strong class="tabular-nums ${projectedSavings >= weeklySavingsGoal ? 'text-emerald' : 'text-amber'}" style="font-size:1.2rem;">
              ${escapeHtml(formatMXN(projectedSavings))}
            </strong>
            <span class="form-hint tabular-nums">Meta semanal: ${escapeHtml(formatMXN(weeklySavingsGoal))}</span>
          </div>
        </div>

        ${
          advisorTips.length > 0
            ? `
              <div class="advisor-alerts-list">
                ${advisorTips
                  .slice(0, 2)
                  .map((tip) => {
                    const sev = tip.severity || 'info';
                    const icon = sev === 'danger' ? '⚠' : sev === 'warning' ? '⚡' : sev === 'success' ? '✓' : '·';
                    return `
                      <div class="advisor-alert ${escapeHtml(sev)}">
                        <span class="advisor-alert-icon" aria-hidden="true">${icon}</span>
                        <div class="advisor-alert-body">
                          <div class="advisor-alert-title">${escapeHtml(tip.title || 'Consejo semanal')}</div>
                          <p class="advisor-alert-text">${escapeHtml(tip.message || '')}</p>
                        </div>
                      </div>
                    `;
                  })
                  .join('')}
              </div>
            `
            : ''
        }
      </article>
    </div>
  `;

  bindDashboardEvents(container);
}

function bindDashboardEvents(container) {
  container.querySelectorAll('[data-nav-jump]').forEach((el) => {
    el.addEventListener('click', () => {
      const target = el.getAttribute('data-nav-jump');
      if (target) setActiveView(target);
    });
  });

  const quickTaskForm = container.querySelector('#dash-quick-task-form');
  quickTaskForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(quickTaskForm);
    const title = String(fd.get('title') || '').trim();
    if (!title) return;
    try {
      await api.createTask({
        title,
        priority: String(fd.get('priority') || 'media'),
        subject: 'Personal',
        due_date: todayIso(),
      });
      showToast('Tarea agregada a tu día', 'success');
      await refreshTasks();
    } catch {
      // handled
    }
  });

  container.querySelectorAll('[data-dash-task-toggle]').forEach((checkbox) => {
    checkbox.addEventListener('change', async () => {
      const id = Number(checkbox.getAttribute('data-dash-task-toggle'));
      try {
        await api.updateTask(id, { completed: checkbox.checked ? 1 : 0 });
        showToast(checkbox.checked ? 'Tarea completada ✓' : 'Tarea marcada como pendiente', 'success');
        await refreshTasks();
      } catch {
        checkbox.checked = !checkbox.checked;
      }
    });
  });

  container.querySelectorAll('[data-dash-task-title]').forEach((input) => {
    const saveTitle = async () => {
      const id = Number(input.getAttribute('data-dash-task-title'));
      const original = input.getAttribute('data-original') || '';
      const nextVal = input.value.trim();
      if (!nextVal) {
        input.value = original;
        return;
      }
      if (nextVal === original) return;
      input.setAttribute('data-original', nextVal);
      try {
        await api.updateTask(id, { title: nextVal });
        showToast('Título actualizado', 'success');
        await refreshTasks();
      } catch {
        input.value = original;
        input.setAttribute('data-original', original);
      }
    };

    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        input.blur();
      } else if (e.key === 'Escape') {
        input.value = input.getAttribute('data-original') || '';
        input.blur();
      }
    });
    input.addEventListener('blur', saveTitle);
  });

  const addEventForm = container.querySelector('#dash-add-event-form');
  addEventForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(addEventForm);
    const title = String(fd.get('title') || '').trim();
    if (!title) return;
    try {
      await api.createEvent({
        title,
        event_date: todayIso(),
        start_time: String(fd.get('start_time') || '09:00'),
        end_time: String(fd.get('end_time') || ''),
        category: String(fd.get('category') || 'Personal'),
        location: String(fd.get('location') || '').trim(),
      });
      showToast('Bloque agregado a tu agenda', 'success');
      await refreshEvents();
    } catch {
      // handled
    }
  });

  container.querySelectorAll('[data-event-field]').forEach((el) => {
    const field = el.getAttribute('data-event-field');
    const id = Number(el.getAttribute('data-event-id'));
    const saveField = async () => {
      const original = el.getAttribute('data-original');
      const nextVal = el.value.trim();
      if (field === 'title' && !nextVal) {
        el.value = original || '';
        return;
      }
      if (original !== null && nextVal === original) return;
      el.setAttribute('data-original', nextVal);
      try {
        await api.updateEvent(id, { [field]: nextVal });
        showToast('Agenda actualizada', 'success');
        await refreshEvents();
      } catch {
        if (original !== null) {
          el.value = original;
          el.setAttribute('data-original', original);
        }
      }
    };

    if (el.tagName === 'SELECT' || el.type === 'time') {
      el.addEventListener('change', saveField);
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
      el.addEventListener('blur', saveField);
    }
  });

  container.querySelectorAll('[data-event-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-event-delete'));
      try {
        await api.deleteEvent(id);
        showToast('Bloque eliminado de la agenda', 'info');
        await refreshEvents();
      } catch {
        // handled
      }
    });
  });
}
