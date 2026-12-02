/**
 * Life OS — Vista "Perfil" (Jaziel Valenzuela + Esquema Semanal MXN + Telegram 07:30 AM)
 */

import {
  api,
  escapeHtml,
  getInitials,
  showToast,
} from '/js/api.js';
import { formatMXN } from '/js/dataviz.js';
import {
  getActiveProfile,
  refreshNotifications,
  refreshProfile,
  store,
} from '/js/state.js';

const AVATAR_COLORS = [
  '#D9383A',
  '#141414',
  '#16A34A',
  '#0284C7',
  '#D97706',
  '#52525B',
];

const DAY_LABELS_SHORT = ['D-6', 'D-5', 'D-4', 'D-3', 'D-2', 'Ayer', 'Hoy'];

function asBool(val) {
  if (typeof val === 'boolean') return val;
  return String(val || '').toLowerCase() === 'true' || val === '1' || val === 1;
}

export function renderProfile(container) {
  const profileData = store.profileData || {};
  const profile = getActiveProfile();
  const stats = profileData.stats || {};
  const streakHistory = Array.isArray(profileData.streak_history) ? profileData.streak_history : [];

  const fullName = profile.full_name || 'Jaziel Valenzuela';
  const roleTitle = profile.role_title || 'Personal Life OS';
  const email = profile.email || 'jaziel.valenzuela@lifeos.local';
  const location = profile.location || 'México';
  const avatarUrl = profile.avatar_url || '';
  const avatarColor = profile.avatar_color || '#D9383A';

  const weeklySalary = Number(profile.weekly_salary ?? store.finance?.weekly_salary ?? 2500);
  const weeklyBudgetLimit = Number(profile.weekly_budget_limit ?? store.finance?.weekly_budget_limit ?? 1500);
  const weeklySavingsGoal = Number(profile.weekly_savings_goal ?? store.finance?.weekly_savings_goal ?? 500);

  const tasksCompleted = Number(
    stats.total_tasks_completed ?? store.tasks.filter((t) => t.completed).length
  );
  const bestStreak = Number(
    stats.best_streak ?? store.routines.reduce((m, r) => Math.max(m, Number(r.streak || 0)), 0)
  );
  const projectedWeekSavings = Number(
    stats.current_week_savings ?? store.finance?.projected_weekly_savings ?? store.finance?.net_weekly_savings ?? 0
  );
  const dailyScore = Number(stats.daily_score ?? store.dashboard?.score?.total ?? 0);

  const notifPayload = store.notifSettings || {};
  const settings = notifPayload.settings || notifPayload;
  const runtime = notifPayload.runtime || notifPayload.status || {};
  const notifTime = settings.daily_notification_time || runtime.daily_notification_time || '07:30';
  const telegramEnabled = asBool(settings.telegram_enabled ?? runtime.telegram_enabled ?? 'false');
  const telegramConfigured = Boolean(runtime.telegram_configured);
  const tokenSet = Boolean(runtime.telegram_bot_token_set || settings.telegram_bot_token_set);
  const tokenMasked = runtime.telegram_bot_token_masked || settings.telegram_bot_token_masked || '';
  const chatId = runtime.telegram_chat_id ?? settings.telegram_chat_id ?? '';

  // Compute aggregate 7-day strip from streakHistory
  const aggregateDays = Array.from({ length: 7 }, (_, i) => {
    if (streakHistory.length === 0) return false;
    return streakHistory.some((r) => Array.isArray(r.last_7_days) && r.last_7_days[i]);
  });

  container.innerHTML = `
    <div class="profile-view">
      <header class="ios-header">
        <div class="ios-header-copy">
          <p class="ios-date truncate">Configuración y cuenta</p>
          <h1 class="ios-title truncate">Perfil</h1>
        </div>
      </header>

      <!-- Identity Card (Zero distortion circular avatar) -->
      <section class="profile-hero" aria-label="Identidad">
        <div class="profile-avatar" style="background:${avatarUrl ? 'transparent' : escapeHtml(avatarColor)};">
          ${
            avatarUrl
              ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(fullName)}" />`
              : `<span>${escapeHtml(getInitials(fullName))}</span>`
          }
        </div>
        <div class="profile-hero-copy">
          <h2 class="profile-name truncate">${escapeHtml(fullName)}</h2>
          <p class="profile-role truncate">${escapeHtml(roleTitle)} · ${escapeHtml(location)}</p>
          <p class="profile-email break-anywhere">${escapeHtml(email)}</p>
        </div>
      </section>

      <!-- Compact Stats -->
      <div class="metric-grid-2">
        <div class="metric-tile">
          <span class="metric-label">Score hoy</span>
          <strong class="metric-value is-accent tabular-nums">${dailyScore}%</strong>
          <span class="metric-sub truncate">${tasksCompleted} tareas hechas</span>
        </div>
        <div class="metric-tile">
          <span class="metric-label">Mejor racha</span>
          <strong class="metric-value tabular-nums">🔥 ${bestStreak}d</strong>
          <span class="metric-sub truncate tabular-nums">Ahorro: ${escapeHtml(formatMXN(projectedWeekSavings))}</span>
        </div>
      </div>

      <!-- 7-Day Streak Strip -->
      <div class="section-kicker">Constancia últimos 7 días</div>
      <article class="unified-card card-padded">
        <div class="streak-strip">
          ${aggregateDays
            .map(
              (done, idx) => `
                <div class="streak-day">
                  <span class="streak-dot ${done ? 'is-active' : ''}">${done ? '✓' : '·'}</span>
                  <span class="streak-label">${escapeHtml(DAY_LABELS_SHORT[idx])}</span>
                </div>
              `
            )
            .join('')}
        </div>
      </article>

      <!-- Personal & Weekly Settings -->
      <div class="section-kicker">Datos personales y presupuesto</div>
      <article class="unified-card card-padded">
        <form id="profile-edit-form" class="ios-form">
          <div class="field-group">
            <span class="field-label">Color de avatar</span>
            <div class="swatch-row">
              ${AVATAR_COLORS.map(
                (color) => `
                  <button
                    type="button"
                    class="swatch-btn ${avatarColor.toLowerCase() === color.toLowerCase() ? 'active' : ''}"
                    style="background:${escapeHtml(color)};"
                    data-avatar-color="${escapeHtml(color)}"
                    aria-label="Color ${escapeHtml(color)}"
                  ></button>
                `
              ).join('')}
            </div>
          </div>

          <div class="field-group">
            <label class="field-label" for="prof-name">Nombre completo</label>
            <input id="prof-name" name="full_name" type="text" class="ios-input" value="${escapeHtml(fullName)}" required />
          </div>

          <div class="form-grid-2">
            <div class="field-group">
              <label class="field-label" for="prof-role">Rol</label>
              <input id="prof-role" name="role_title" type="text" class="ios-input" value="${escapeHtml(roleTitle)}" />
            </div>
            <div class="field-group">
              <label class="field-label" for="prof-loc">Ubicación</label>
              <input id="prof-loc" name="location" type="text" class="ios-input" value="${escapeHtml(location)}" />
            </div>
          </div>

          <div class="field-group">
            <label class="field-label" for="prof-email">Correo</label>
            <input id="prof-email" name="email" type="email" class="ios-input" value="${escapeHtml(email)}" />
          </div>

          <div class="form-grid-2">
            <div class="field-group">
              <label class="field-label" for="prof-salary">Salario semanal</label>
              <input id="prof-salary" name="weekly_salary" type="number" inputmode="decimal" class="ios-input tabular-nums" value="${escapeHtml(weeklySalary)}" min="0" step="50" />
            </div>
            <div class="field-group">
              <label class="field-label" for="prof-limit">Límite semanal</label>
              <input id="prof-limit" name="weekly_budget_limit" type="number" inputmode="decimal" class="ios-input tabular-nums" value="${escapeHtml(weeklyBudgetLimit)}" min="100" step="50" />
            </div>
          </div>

          <div class="field-group">
            <label class="field-label" for="prof-savings">Meta ahorro semanal (MXN)</label>
            <input id="prof-savings" name="weekly_savings_goal" type="number" inputmode="decimal" class="ios-input tabular-nums" value="${escapeHtml(weeklySavingsGoal)}" min="0" step="50" />
          </div>

          <button type="submit" class="btn-coral">Guardar perfil</button>
        </form>
      </article>

      <!-- Telegram Daily Alerts -->
      <div class="section-kicker">Telegram diario · ${telegramConfigured ? 'Conectado' : 'Pendiente'}</div>
      <article class="unified-card card-padded">
        <form id="telegram-settings-form" class="ios-form">
          <div class="switch-row">
            <div>
              <strong style="font-size:15px;">Resumen matutino automático</strong>
              <div style="font-size:12px;color:var(--text-secondary);">Envío diario a tu chat (CDMX)</div>
            </div>
            <label class="ios-switch">
              <input type="checkbox" id="toggle-telegram-enabled" name="telegram_enabled" ${telegramEnabled ? 'checked' : ''} />
              <span class="ios-switch-track"></span>
            </label>
          </div>

          <div class="field-group">
            <label class="field-label" for="input-telegram-time">Hora de envío</label>
            <input
              id="input-telegram-time"
              name="daily_notification_time"
              type="time"
              class="ios-input tabular-nums"
              value="${escapeHtml(notifTime)}"
            />
          </div>

          <div class="field-group">
            <label class="field-label" for="input-telegram-token">
              Bot Token ${tokenSet ? `(${escapeHtml(tokenMasked || 'Guardado')})` : ''}
            </label>
            <input
              id="input-telegram-token"
              name="telegram_bot_token"
              type="password"
              class="ios-input"
              autocomplete="off"
              placeholder="${tokenSet ? 'Guardado (pega uno nuevo para cambiar)' : '123456789:AAH...'}"
            />
          </div>

          <div class="field-group">
            <label class="field-label" for="input-telegram-chat-id">Chat ID</label>
            <input
              id="input-telegram-chat-id"
              name="telegram_chat_id"
              type="text"
              class="ios-input tabular-nums"
              autocomplete="off"
              value="${escapeHtml(chatId)}"
              placeholder="Ej. 8592347896"
            />
          </div>

          <div class="sheet-actions-row">
            <button type="submit" class="btn-coral">Guardar</button>
            <button type="button" class="btn-soft" id="btn-test-telegram">Probar envío</button>
          </div>
        </form>
      </article>

      <div class="section-kicker">Seguridad</div>
      <div class="unified-card card-padded">
        <button type="button" class="btn-soft" id="profile-pin-lock-btn">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
            <rect x="3" y="11" width="18" height="11" rx="2" ry="2" />
            <path d="M7 11V7a5 5 0 0 1 10 0v4" />
          </svg>
          <span>Lock App</span>
        </button>
      </div>

      ${
        store.authRequired
          ? `
            <div style="margin-top:8px;">
              <button type="button" class="btn-danger-soft" id="profile-logout-btn">Bloquear sesión</button>
            </div>
          `
          : ''
      }
    </div>
  `;

  bindProfileEvents(container);
}

function bindProfileEvents(container) {
  container.querySelector('#profile-edit-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const full_name = String(fd.get('full_name') || '').trim();
    if (!full_name) {
      showToast('El nombre no puede quedar vacío', 'warning');
      return;
    }
    try {
      await api.updateProfile({
        full_name,
        role_title: String(fd.get('role_title') || '').trim(),
        email: String(fd.get('email') || '').trim(),
        location: String(fd.get('location') || '').trim(),
        weekly_salary: Number(fd.get('weekly_salary') || 2500),
        weekly_budget_limit: Number(fd.get('weekly_budget_limit') || 1500),
        weekly_savings_goal: Number(fd.get('weekly_savings_goal') || 500),
      });
      await Promise.all([refreshProfile(), refreshNotifications()]);
    } catch {
      // handled
    }
  });

  container.querySelectorAll('[data-avatar-color]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const color = btn.getAttribute('data-avatar-color');
      if (!color) return;
      try {
        await api.updateProfile({ avatar_color: color });
        await refreshProfile();
      } catch {
        // handled
      }
    });
  });

  container.querySelector('#telegram-settings-form')?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const enabled = Boolean(container.querySelector('#toggle-telegram-enabled')?.checked);
    const timeVal = container.querySelector('#input-telegram-time')?.value || '07:30';
    const tokenVal = container.querySelector('#input-telegram-token')?.value.trim() || '';
    const chatIdVal = container.querySelector('#input-telegram-chat-id')?.value.trim() || '';

    const payload = {
      telegram_enabled: enabled ? 'true' : 'false',
      daily_notification_time: timeVal,
      telegram_chat_id: chatIdVal,
    };
    if (tokenVal) payload.telegram_bot_token = tokenVal;

    try {
      await api.updateNotifSettings(payload);
      await refreshNotifications();
    } catch {
      // handled
    }
  });

  container.querySelector('#btn-test-telegram')?.addEventListener('click', async () => {
    const btn = container.querySelector('#btn-test-telegram');
    const tokenVal = container.querySelector('#input-telegram-token')?.value.trim() || '';
    const chatIdVal = container.querySelector('#input-telegram-chat-id')?.value.trim() || '';
    const payload = {};
    if (tokenVal) payload.telegram_bot_token = tokenVal;
    if (chatIdVal) payload.telegram_chat_id = chatIdVal;

    if (btn) btn.disabled = true;
    try {
      const res = await api.testTelegramNotification(payload);
      const tgRes = res?.results?.telegram || res?.telegram || res;
      if (!(tgRes?.ok || res?.ok)) {
        showToast(tgRes?.error || tgRes?.message || 'Verifica Bot Token y Chat ID.', 'warning');
      }
      await refreshNotifications();
    } catch {
      // handled
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  container.querySelector('#profile-pin-lock-btn')?.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('lifeos:lock-pin'));
  });

  container.querySelector('#profile-logout-btn')?.addEventListener('click', () => {
    window.dispatchEvent(new CustomEvent('lifeos:logout'));
  });
}
