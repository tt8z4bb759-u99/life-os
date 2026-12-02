/**
 * Life OS — Vista Principal "Hoy" (Mobile-First iOS Minimalist + 60fps FLIP)
 */

import {
  api,
  escapeHtml,
  extractDueDatePart,
  extractDueTimePart,
  formatSpanishDateCompact,
  formatTime12h,
  showToast,
  todayIso,
} from '/js/api.js';
import { formatMXN, renderCompactProgressRing } from '/js/dataviz.js';
import { animateProgressCard, flipReorderList, triggerClassAnim } from '/js/motion.js';
import { openSheet } from '/js/sheet.js';
import { formatNotifTimeLabel, refreshNotifications, store } from '/js/state.js';
import {
  bindTaskRows,
  isTaskForTodayFrontend,
  openTaskSheet,
  renderTaskRow,
  sortTasksForList,
} from '/js/views/tasks.js';

export function openTelegramDigestSheet() {
  const digest = store.notifDigest || {};
  const notifTime =
    store.notifSettings?.settings?.daily_notification_time ||
    store.notifSettings?.runtime?.daily_notification_time ||
    store.dashboard?.next_notification_time ||
    '07:30';
  const telegramConfigured = Boolean(store.notifSettings?.runtime?.telegram_configured);
  const topTasks = Array.isArray(digest.top_tasks) ? digest.top_tasks : [];
  const todayRoutines = Array.isArray(digest.today_routines)
    ? digest.today_routines
    : Array.isArray(digest.pending_routines)
      ? digest.pending_routines
      : [];
  const financeBrief = digest.finance_brief || null;

  openSheet({
    title: 'Resumen diario Telegram',
    subtitle: `Programado a las ${formatNotifTimeLabel(notifTime)} (CDMX)`,
    bodyHtml: `
      <div class="ios-form">
        <div class="digest-box">
          <div class="digest-section-title">Top prioridades</div>
          ${
            topTasks.length === 0
              ? `<p class="digest-item" style="color:var(--text-secondary);">Sin tareas pendientes prioritarias.</p>`
              : topTasks
                  .slice(0, 3)
                  .map((t) => `<p class="digest-item">• ${escapeHtml(t.title || t)}</p>`)
                  .join('')
          }
        </div>

        <div class="digest-box">
          <div class="digest-section-title">Rutinas de hoy (${todayRoutines.length})</div>
          ${
            todayRoutines.length === 0
              ? `<p class="digest-item" style="color:var(--text-secondary);">Todas las rutinas completadas.</p>`
              : todayRoutines
                  .slice(0, 4)
                  .map(
                    (r) =>
                      `<p class="digest-item">• ${escapeHtml(r.schedule_time ? `${formatTime12h(r.schedule_time)} · ` : '')}${escapeHtml(r.title || '')}</p>`
                  )
                  .join('')
          }
        </div>

        ${
          financeBrief
            ? `<div class="digest-box">
                 <div class="digest-section-title">Finanzas semanales</div>
                 <p class="digest-item">Disponible: <strong class="tabular-nums">${escapeHtml(formatMXN(financeBrief.budget_remaining ?? 0))}</strong> (~${escapeHtml(formatMXN(financeBrief.daily_safe_spend ?? 0))}/día)</p>
                 <p class="digest-item" style="color:var(--text-secondary);">Gastado: ${escapeHtml(formatMXN(financeBrief.week_expense ?? 0))} / ${escapeHtml(formatMXN(financeBrief.weekly_budget_limit ?? 0))}</p>
               </div>`
            : ''
        }

        <div class="sheet-actions">
          <button type="button" class="btn-coral" id="sheet-send-telegram-btn">
            ${telegramConfigured ? 'Enviar resumen ahora a Telegram' : 'Probar envío a Telegram'}
          </button>
        </div>
      </div>
    `,
    onMount(panel, close) {
      panel.querySelector('#sheet-send-telegram-btn')?.addEventListener('click', async () => {
        const btn = panel.querySelector('#sheet-send-telegram-btn');
        if (btn) {
          btn.disabled = true;
          btn.textContent = 'Enviando…';
        }
        try {
          const res = await api.testTelegramNotification({});
          const tgRes = res?.results?.telegram || res?.telegram || res;
          if (tgRes?.ok || res?.ok) {
            await refreshNotifications();
            close();
          } else {
            showToast(
              tgRes?.error || tgRes?.message || 'Revisa tu configuración de Telegram en Perfil.',
              'warning'
            );
          }
        } catch {
          // handled
        } finally {
          if (btn) {
            btn.disabled = false;
            btn.textContent = 'Enviar resumen ahora a Telegram';
          }
        }
      });
    },
  });
}

function computeTodayStats() {
  const today = todayIso();
  const allTasks = store.tasks || [];
  const todayTasks = sortTasksForList(allTasks.filter((t) => isTaskForTodayFrontend(t, today)));
  const totalToday = todayTasks.length;
  const doneToday = todayTasks.filter((t) => Boolean(t.completed)).length;
  const leftToday = totalToday - doneToday;
  const pct = totalToday > 0 ? Math.round((doneToday / totalToday) * 100) : 0;

  const nextTimed = todayTasks.find((t) => !t.completed && extractDueTimePart(t.due_date));
  const nextTimeStr = nextTimed ? formatTime12h(extractDueTimePart(nextTimed.due_date)) : '';

  let progressTitle = `${doneToday} de ${totalToday} hechas`;
  let progressSub = '';
  if (totalToday === 0) {
    progressTitle = 'Sin tareas para hoy';
    progressSub = 'Toca "Agregar tarea" para planear tu día';
  } else if (leftToday === 0) {
    progressSub = 'Todo completado por hoy';
  } else if (nextTimeStr) {
    progressSub = `${leftToday} ${leftToday === 1 ? 'pendiente' : 'pendientes'} hoy, siguiente ${nextTimeStr}`;
  } else {
    progressSub = `${leftToday} ${leftToday === 1 ? 'pendiente' : 'pendientes'} para hoy`;
  }

  return { today, allTasks, todayTasks, totalToday, doneToday, leftToday, pct, progressTitle, progressSub };
}

function getVisibleTasksForSegment(seg) {
  const { today, allTasks, todayTasks } = computeTodayStats();
  if (seg === 'all') return sortTasksForList(allTasks);
  if (seg === 'upcoming') {
    return sortTasksForList(
      allTasks.filter((t) => {
        const due = extractDueDatePart(t.due_date);
        return due && due > today;
      })
    );
  }
  return todayTasks;
}

function buildTodaySlotHtml(seg) {
  const visibleTasks = getVisibleTasksForSegment(seg);
  return `
    ${
      visibleTasks.length === 0
        ? `<div class="unified-card empty-card">
             <p class="empty-title">${seg === 'upcoming' ? 'Sin tareas próximas' : 'Sin tareas en esta vista'}</p>
             <p class="empty-sub">${seg === 'upcoming' ? 'Las tareas con fecha futura aparecerán aquí.' : 'Agrega una tarea para empezar.'}</p>
           </div>`
        : `<div class="unified-card" id="today-task-card" aria-label="Lista de tareas">
             ${visibleTasks.map((t) => renderTaskRow(t, { showDateAlways: seg !== 'today' })).join('')}
           </div>`
    }

    <button type="button" class="add-row-card" id="today-add-task-btn">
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

export function renderDashboard(container) {
  const stats = computeTodayStats();
  const seg = store.todaySegment || 'today';
  const segIndex = seg === 'all' ? 0 : seg === 'upcoming' ? 2 : 1;
  const telegramConfigured = Boolean(store.notifSettings?.runtime?.telegram_configured);
  const hasBellDot = stats.leftToday > 0 || telegramConfigured;

  container.innerHTML = `
    <div class="today-view">
      <!-- 1. Minimalist Mobile Header -->
      <header class="ios-header">
        <div class="ios-header-copy">
          <p class="ios-date truncate">${escapeHtml(formatSpanishDateCompact(new Date()))}</p>
          <h1 class="ios-title truncate">Hoy</h1>
        </div>
        <button
          type="button"
          class="ios-bell-btn"
          id="today-bell-btn"
          aria-label="Resumen diario y alertas de Telegram"
        >
          <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9" />
            <path d="M13.73 21a2 2 0 0 1-3.46 0" />
          </svg>
          <span class="ios-bell-dot" id="today-bell-dot" ${hasBellDot ? '' : 'hidden'} aria-hidden="true"></span>
        </button>
      </header>

      <!-- 2. Compact Progress Card (kept mounted for live SVG stroke + counter animations) -->
      <section class="progress-card" id="today-progress-card" aria-label="Progreso de hoy">
        ${renderCompactProgressRing(stats.pct)}
        <div class="progress-copy">
          <h2 class="progress-title truncate">${escapeHtml(stats.progressTitle)}</h2>
          <p class="progress-sub truncate">${escapeHtml(stats.progressSub)}</p>
        </div>
      </section>

      <!-- 3. Animated Segmented Control (kept mounted for smooth sliding pill) -->
      <div class="segmented-control" id="today-seg-ctrl" role="tablist" aria-label="Filtro de tareas" style="--seg-index:${segIndex};">
        <div class="segmented-indicator" aria-hidden="true"></div>
        <button type="button" class="segmented-btn ${seg === 'all' ? 'active' : ''}" data-today-seg="all">
          Todas
        </button>
        <button type="button" class="segmented-btn ${seg === 'today' ? 'active' : ''}" data-today-seg="today">
          Hoy
        </button>
        <button type="button" class="segmented-btn ${seg === 'upcoming' ? 'active' : ''}" data-today-seg="upcoming">
          Próximas
        </button>
      </div>

      <!-- 4. Task List & CTA Slot -->
      <div id="today-list-slot">
        ${buildTodaySlotHtml(seg)}
      </div>
    </div>
  `;

  container.querySelector('#today-bell-btn')?.addEventListener('click', openTelegramDigestSheet);

  const segCtrl = container.querySelector('#today-seg-ctrl');
  const listSlot = container.querySelector('#today-list-slot');
  const progressCard = container.querySelector('#today-progress-card');
  const bellDot = container.querySelector('#today-bell-dot');

  let flipTimer = null;

  const bindSlot = () => {
    if (!listSlot) return;
    const currentSeg = store.todaySegment || 'today';

    listSlot.querySelector('#today-add-task-btn')?.addEventListener('click', () => {
      let defaultDate = todayIso();
      if (currentSeg === 'upcoming') {
        const tmr = new Date();
        tmr.setDate(tmr.getDate() + 1);
        defaultDate = `${tmr.getFullYear()}-${String(tmr.getMonth() + 1).padStart(2, '0')}-${String(tmr.getDate()).padStart(2, '0')}`;
      }
      openTaskSheet(null, defaultDate);
    });

    bindTaskRows(listSlot, {
      showDateAlways: currentSeg !== 'today',
      onAfterToggle: () => {
        const nextStats = computeTodayStats();
        animateProgressCard(progressCard, {
          pct: nextStats.pct,
          title: nextStats.progressTitle,
          subtitle: nextStats.progressSub,
        });
        if (bellDot) {
          bellDot.hidden = !(nextStats.leftToday > 0 || telegramConfigured);
        }

        const cardEl = listSlot.querySelector('#today-task-card');
        if (!cardEl) return;

        if (flipTimer) clearTimeout(flipTimer);
        flipTimer = setTimeout(() => {
          if (!cardEl.isConnected) return;
          const orderedTasks = getVisibleTasksForSegment(store.todaySegment || 'today');
          const rowMap = new Map(
            Array.from(cardEl.querySelectorAll('[data-task-row]')).map((r) => [
              Number(r.getAttribute('data-task-row')),
              r,
            ])
          );
          const orderedNodes = orderedTasks
            .map((t) => rowMap.get(Number(t.id)))
            .filter(Boolean);
          flipReorderList(cardEl, orderedNodes, { duration: 340 });
        }, 260);
      },
    });
  };

  container.querySelectorAll('[data-today-seg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-today-seg');
      if (!next || store.todaySegment === next) return;
      if (flipTimer) {
        clearTimeout(flipTimer);
        flipTimer = null;
      }
      store.todaySegment = next;
      const nextIdx = next === 'all' ? 0 : next === 'upcoming' ? 2 : 1;
      segCtrl?.style.setProperty('--seg-index', String(nextIdx));
      container.querySelectorAll('[data-today-seg]').forEach((b) => b.classList.toggle('active', b === btn));
      if (listSlot) {
        listSlot.innerHTML = buildTodaySlotHtml(next);
        triggerClassAnim(listSlot, 'panel-swap-in', 260);
        bindSlot();
      }
    });
  });

  bindSlot();
}
