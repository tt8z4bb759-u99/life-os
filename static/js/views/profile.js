/**
 * Life OS — Vista "Mi Perfil" (Jaziel Valenzuela + Esquema Semanal MXN + Telegram Exclusivo)
 */

import {
  api,
  escapeHtml,
  formatDateTimeShort,
  getInitials,
  showToast,
} from '/js/api.js';
import {
  store,
  getActiveProfile,
  refreshProfile,
  refreshNotifications,
} from '/js/state.js';
import { formatMXN } from '/js/dataviz.js';

const AVATAR_COLORS = [
  '#10b981',
  '#059669',
  '#0d9488',
  '#334155',
  '#475569',
  '#27272a',
  '#0284c7',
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
  const bio = profile.bio || '';
  const avatarUrl = profile.avatar_url || '';
  const avatarColor = profile.avatar_color || '#10b981';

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

  // Telegram-only notification settings
  const notifPayload = store.notifSettings || {};
  const settings = notifPayload.settings || notifPayload;
  const runtime = notifPayload.runtime || notifPayload.status || {};
  const logs = Array.isArray(notifPayload.logs) ? notifPayload.logs : [];
  const digest = store.notifDigest || {};

  const notifTime = settings.daily_notification_time || runtime.daily_notification_time || '07:30';
  const telegramEnabled = asBool(settings.telegram_enabled ?? runtime.telegram_enabled ?? 'false');
  const telegramConfigured = Boolean(runtime.telegram_configured);
  const tokenSet = Boolean(runtime.telegram_bot_token_set || settings.telegram_bot_token_set);
  const tokenMasked = runtime.telegram_bot_token_masked || settings.telegram_bot_token_masked || '';
  const chatId = runtime.telegram_chat_id ?? settings.telegram_chat_id ?? '';

  const topTasks = Array.isArray(digest.top_tasks) ? digest.top_tasks : [];
  const todayRoutines = Array.isArray(digest.today_routines)
    ? digest.today_routines
    : Array.isArray(digest.pending_routines)
      ? digest.pending_routines
      : [];
  const financeBrief = digest.finance_brief || null;

  container.innerHTML = `
    <div class="profile-view">
      <!-- Top 2-Column Profile Grid (1.55fr Edit Form + 0.95fr Identity Card) -->
      <div class="profile-grid">
        <!-- Left: Editable Datos Personales y Esquema Semanal -->
        <article class="card">
          <div class="card-header">
            <div>
              <span class="eyebrow">MI CUENTA PERSONAL</span>
              <h2 class="card-title">Datos Personales y Esquema Semanal</h2>
            </div>
            <span class="badge badge-muted">SQLite Local · MXN</span>
          </div>

          <form id="profile-edit-form" class="profile-form">
            <div class="form-grid">
              <div class="form-group">
                <label class="form-label" for="prof-full-name">Nombre completo</label>
                <input
                  id="prof-full-name"
                  name="full_name"
                  type="text"
                  class="input"
                  value="${escapeHtml(fullName)}"
                  required
                />
              </div>
              <div class="form-group">
                <label class="form-label" for="prof-role-title">Título / Rol</label>
                <input
                  id="prof-role-title"
                  name="role_title"
                  type="text"
                  class="input"
                  value="${escapeHtml(roleTitle)}"
                />
              </div>
            </div>

            <div class="form-group">
              <label class="form-label" for="prof-email">Correo personal</label>
              <input
                id="prof-email"
                name="email"
                type="email"
                class="input"
                value="${escapeHtml(email)}"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="prof-location">Ubicación</label>
              <input
                id="prof-location"
                name="location"
                type="text"
                class="input"
                value="${escapeHtml(location)}"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="prof-bio">Biografía / Enfoque actual</label>
              <textarea id="prof-bio" name="bio" class="textarea" rows="3">${escapeHtml(bio)}</textarea>
            </div>

            <div class="form-divider"></div>

            <span class="eyebrow">ESQUEMA FINANCIERO SEMANAL (MXN)</span>
            <div class="form-grid-3">
              <div class="form-group">
                <label class="form-label" for="prof-weekly-salary">Salario semanal (MXN)</label>
                <input
                  id="prof-weekly-salary"
                  name="weekly_salary"
                  type="number"
                  class="input tabular-nums"
                  value="${escapeHtml(weeklySalary)}"
                  min="0"
                  step="50"
                />
              </div>
              <div class="form-group">
                <label class="form-label" for="prof-weekly-budget">Límite semanal</label>
                <input
                  id="prof-weekly-budget"
                  name="weekly_budget_limit"
                  type="number"
                  class="input tabular-nums"
                  value="${escapeHtml(weeklyBudgetLimit)}"
                  min="0"
                  step="50"
                />
              </div>
              <div class="form-group">
                <label class="form-label" for="prof-weekly-savings">Meta ahorro semanal</label>
                <input
                  id="prof-weekly-savings"
                  name="weekly_savings_goal"
                  type="number"
                  class="input tabular-nums"
                  value="${escapeHtml(weeklySavingsGoal)}"
                  min="0"
                  step="50"
                />
              </div>
            </div>

            <div style="display:flex;justify-content:flex-end;margin-top:6px;">
              <button type="submit" class="btn btn-primary">Guardar cambios del perfil</button>
            </div>
          </form>
        </article>

        <!-- Right: Profile Identity Card + Avatar + Stats -->
        <article class="card profile-cover-card">
          <div class="profile-avatar-xl" style="background:${avatarUrl ? '#18181b' : escapeHtml(avatarColor)};">
            ${
              avatarUrl
                ? `<img src="${escapeHtml(avatarUrl)}" alt="${escapeHtml(fullName)}" />`
                : `<span>${escapeHtml(getInitials(fullName))}</span>`
            }
          </div>

          <div>
            <h3 class="profile-display-name">${escapeHtml(fullName)}</h3>
            <div class="profile-display-role">${escapeHtml(roleTitle)}</div>
            <div class="profile-location">${escapeHtml(location)}</div>
          </div>
          ${bio ? `<p class="profile-display-bio">${escapeHtml(bio)}</p>` : ''}

          <div class="profile-stats-row">
            <div class="profile-stat">
              <strong class="profile-stat-value">${tasksCompleted}</strong>
              <span class="profile-stat-label">Tareas hechas</span>
            </div>
            <div class="profile-stat">
              <strong class="profile-stat-value text-emerald">🔥 ${bestStreak}d</strong>
              <span class="profile-stat-label">Mejor racha</span>
            </div>
            <div class="profile-stat">
              <strong class="profile-stat-value ${projectedWeekSavings >= 0 ? 'text-emerald' : 'text-danger'}" style="font-size:14px;">
                ${escapeHtml(formatMXN(projectedWeekSavings))}
              </strong>
              <span class="profile-stat-label">Ahorro semanal</span>
            </div>
            <div class="profile-stat">
              <strong class="profile-stat-value text-emerald">${dailyScore}%</strong>
              <span class="profile-stat-label">Score Diario</span>
            </div>
          </div>

          <div class="avatar-customizer">
            <span class="form-label">Avatar</span>
            <div class="avatar-color-swatches">
              ${AVATAR_COLORS.map(
                (col) => `
                  <button
                    type="button"
                    class="color-swatch ${avatarColor.toLowerCase() === col.toLowerCase() ? 'active' : ''}"
                    data-avatar-color="${escapeHtml(col)}"
                    style="background:${escapeHtml(col)};"
                    title="Color ${escapeHtml(col)}"
                    aria-label="Color de avatar ${escapeHtml(col)}"
                  ></button>
                `
              ).join('')}
            </div>

            <div class="filter-controls">
              <label class="btn btn-xs" style="cursor:pointer;">
                Subir foto
                <input type="file" id="prof-avatar-file" accept="image/*" hidden />
              </label>
              ${
                avatarUrl
                  ? `<button type="button" class="btn btn-danger btn-xs" id="btn-clear-avatar">Quitar foto</button>`
                  : ''
              }
            </div>

            <div style="display:flex;gap:6px;">
              <input
                type="url"
                id="prof-avatar-url"
                class="input"
                style="flex:1;font-size:12px;padding:6px 9px;"
                placeholder="O pega URL de imagen..."
                value="${escapeHtml(avatarUrl.startsWith('data:') ? '' : avatarUrl)}"
              />
              <button type="button" class="btn btn-xs" id="btn-apply-avatar-url">Aplicar</button>
            </div>
          </div>
        </article>
      </div>

      <!-- Habit & Streak 7-Day History -->
      <article class="card">
        <div class="card-header">
          <div>
            <span class="eyebrow">CONSTANCIA SEMANAL</span>
            <h2 class="card-title">Historial de Rachas y Hábitos (Últimos 7 días)</h2>
          </div>
          <span class="streak-badge">🔥 Mejor racha: ${bestStreak} días</span>
        </div>

        <div class="streak-history-grid">
          ${
            streakHistory.length === 0
              ? `<div class="empty-state empty-state-sm"><p>Crea rutinas en la sección Rutinas para ver tu historial de 7 días aquí.</p></div>`
              : streakHistory
                  .map((r) => {
                    const days = Array.isArray(r.last_7_days) ? r.last_7_days : [];
                    return `
                      <div class="streak-history-row">
                        <div class="streak-history-info">
                          <strong>${escapeHtml(r.title)}</strong>
                          <span class="badge badge-muted">${escapeHtml(r.category || 'Hábito')}</span>
                        </div>
                        <div class="streak-dots-group" aria-label="Últimos 7 días">
                          ${days
                            .map(
                              (done, idx) => `
                                <span
                                  class="streak-dot ${done ? 'done' : 'miss'}"
                                  title="${DAY_LABELS_SHORT[idx] || `Día ${idx + 1}`}: ${done ? 'Cumplida' : 'Sin registro'}"
                                >${done ? '✓' : '·'}</span>
                              `
                            )
                            .join('')}
                        </div>
                        <span class="streak-badge">🔥 ${Number(r.streak || 0)}d</span>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>
      </article>

      <!-- EXCLUSIVO TELEGRAM: Notificaciones Diarias (07:30 AM) -->
      <article id="profile-notifications-section" class="card">
        <div class="card-header">
          <div>
            <span class="eyebrow">EXCLUSIVO TELEGRAM · RESUMEN MATUTINO</span>
            <h2 class="card-title">Notificaciones Diarias vía Telegram (${escapeHtml(notifTime)})</h2>
          </div>
          <span class="badge ${telegramConfigured ? 'badge-emerald' : 'badge-amber'}">
            ${telegramConfigured ? 'Telegram conectado ✓' : 'Configura tu bot'}
          </span>
        </div>

        <div class="telegram-grid">
          <!-- Left: Simple Telegram Config Form -->
          <form id="telegram-settings-form" class="telegram-panel">
            <div class="notif-row-setting">
              <div>
                <strong style="color:var(--text-primary);font-size:13.5px;">Activar resumen diario automático</strong>
                <div class="form-hint">Envía tu resumen cada mañana a tu chat de Telegram</div>
              </div>
              <label class="toggle-switch">
                <input type="checkbox" id="toggle-telegram-enabled" name="telegram_enabled" ${telegramEnabled ? 'checked' : ''} />
                <span class="toggle-slider"></span>
              </label>
            </div>

            <div class="notif-row-setting">
              <div>
                <strong style="color:var(--text-primary);font-size:13.5px;">Hora de envío diario</strong>
                <div class="form-hint">Hora local programada (por defecto 07:30)</div>
              </div>
              <input
                type="time"
                id="input-telegram-time"
                name="daily_notification_time"
                class="input agenda-time-input tabular-nums"
                value="${escapeHtml(notifTime)}"
                aria-label="Hora diaria de Telegram"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="input-telegram-token">
                TELEGRAM_BOT_TOKEN ${tokenSet ? `<span class="text-emerald">(${escapeHtml(tokenMasked || 'Guardado')})</span>` : ''}
              </label>
              <input
                type="password"
                id="input-telegram-token"
                name="telegram_bot_token"
                class="input"
                autocomplete="off"
                placeholder="${tokenSet ? 'Bot ya configurado (pega uno nuevo para reemplazar)' : 'Ej. 123456789:AAH...'}"
              />
            </div>

            <div class="form-group">
              <label class="form-label" for="input-telegram-chat-id">TELEGRAM_CHAT_ID</label>
              <input
                type="text"
                id="input-telegram-chat-id"
                name="telegram_chat_id"
                class="input tabular-nums"
                autocomplete="off"
                value="${escapeHtml(chatId)}"
                placeholder="Ej. 123456789"
              />
            </div>

            <div class="filter-controls">
              <button type="submit" class="btn btn-primary btn-sm">Guardar configuración</button>
              <button type="button" class="btn btn-sm" id="btn-test-telegram">Enviar mensaje de prueba</button>
            </div>

            <details class="accordion">
              <summary>Cómo conectar Telegram en 3 pasos ▾</summary>
              <div class="accordion-body">
                <ol>
                  <li>Abre Telegram, busca <strong>@BotFather</strong>, envía <code>/newbot</code> y copia el <strong>Token</strong>. Luego escríbele "Hola" a tu nuevo bot.</li>
                  <li>Busca <strong>@userinfobot</strong> en Telegram para obtener tu número de <strong>Chat ID</strong>.</li>
                  <li>Pega ambos arriba, pulsa <strong>"Guardar configuración"</strong> y prueba con <strong>"Enviar mensaje de prueba"</strong>.</li>
                </ol>
              </div>
            </details>
          </form>

          <!-- Right: Live Morning Digest Preview -->
          <div class="digest-preview-dark">
            <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;">
              <div>
                <h3 class="card-title" style="font-size:14.5px;">Vista previa del mensaje diario (${escapeHtml(notifTime)})</h3>
                <p class="card-subtitle">${escapeHtml(digest.greeting || `☀️ Buenos días, ${fullName}`)}</p>
              </div>
              <button type="button" class="btn btn-ghost btn-xs" id="btn-refresh-digest">↻ Actualizar</button>
            </div>

            <div class="digest-block">
              <div class="form-label">Top 3 tareas prioritarias</div>
              ${
                topTasks.length === 0
                  ? `<p class="form-hint">Sin tareas pendientes.</p>`
                  : `<div style="display:flex;flex-direction:column;gap:5px;margin-top:4px;">${topTasks
                      .slice(0, 3)
                      .map(
                        (t) => `
                          <div style="display:flex;align-items:center;gap:7px;font-size:12.5px;">
                            <span class="priority-pill ${escapeHtml(t.priority || 'media')}">${escapeHtml(t.priority || 'media')}</span>
                            <span>${escapeHtml(t.title || t)}</span>
                          </div>
                        `
                      )
                      .join('')}</div>`
              }
            </div>

            <div class="digest-block">
              <div class="form-label">Rutinas de hoy (${todayRoutines.length})</div>
              ${
                todayRoutines.length === 0
                  ? `<p class="form-hint">Todas las rutinas de hoy cumplidas.</p>`
                  : todayRoutines
                      .slice(0, 4)
                      .map((r) => `<div style="font-size:12.5px;margin-top:3px;">• ${escapeHtml(r.schedule_time || '')} ${escapeHtml(r.title || '')}</div>`)
                      .join('')
              }
            </div>

            <div class="digest-block">
              <div class="form-label">Resumen financiero semanal (MXN)</div>
              ${
                financeBrief
                  ? `
                    <div style="font-size:12.5px;display:flex;flex-direction:column;gap:4px;margin-top:4px;">
                      <div>Disponible: <strong class="text-emerald tabular-nums">${escapeHtml(formatMXN(financeBrief.budget_remaining ?? 0))}</strong> (~${escapeHtml(formatMXN(financeBrief.daily_safe_spend ?? 0))}/día)</div>
                      <div>Gastado: <strong class="tabular-nums">${escapeHtml(formatMXN(financeBrief.week_expense ?? 0))}</strong> / ${escapeHtml(formatMXN(financeBrief.weekly_budget_limit ?? 0))} (${Number(financeBrief.budget_used_pct ?? 0).toFixed(0)}%)</div>
                      ${financeBrief.top_tip ? `<div class="text-muted">${escapeHtml(financeBrief.top_tip)}</div>` : ''}
                    </div>
                  `
                  : `<p class="form-hint">Resumen semanal disponible al registrar movimientos.</p>`
              }
            </div>

            ${
              digest.plain_text
                ? `
                  <details class="accordion">
                    <summary>Ver texto exacto de Telegram ▾</summary>
                    <div class="accordion-body">
                      <pre class="code-box">${escapeHtml(digest.plain_text)}</pre>
                    </div>
                  </details>
                `
                : ''
            }
          </div>
        </div>

        <!-- Recent Telegram Logs -->
        <div style="margin-top:18px;padding-top:16px;border-top:1px solid var(--border-subtle);">
          <div class="card-header" style="margin-bottom:10px;">
            <div>
              <span class="eyebrow">HISTORIAL</span>
              <h3 class="card-title" style="font-size:14px;">Últimos envíos de Telegram</h3>
            </div>
            <span class="badge badge-muted tabular-nums">${logs.length} registros</span>
          </div>

          <div class="log-list">
            ${
              logs.length === 0
                ? `<div class="empty-state empty-state-sm"><p>Todavía no se han enviado mensajes por Telegram.</p></div>`
                : logs
                    .map((log) => {
                      const okStatus = ['sent', 'ok', 'delivered'].includes(
                        String(log.status || '').toLowerCase()
                      );
                      return `
                        <div class="log-item">
                          <div class="filter-controls" style="flex:1;min-width:200px;">
                            <span class="badge badge-emerald">Telegram</span>
                            <strong>${escapeHtml(log.title || 'Resumen Matutino')}</strong>
                            <span class="text-muted">${escapeHtml(log.details || (log.body ? log.body.slice(0, 85) : ''))}</span>
                          </div>
                          <div class="filter-controls">
                            <span class="badge ${okStatus ? 'badge-emerald' : 'badge-danger'}">${escapeHtml(log.status || '—')}</span>
                            <span class="text-muted tabular-nums">${escapeHtml(formatDateTimeShort(log.sent_at))}</span>
                          </div>
                        </div>
                      `;
                    })
                    .join('')
            }
          </div>
        </div>
      </article>
    </div>
  `;

  bindProfileEvents(container);
}

function bindProfileEvents(container) {
  // Save personal + weekly finance profile
  const form = container.querySelector('#profile-edit-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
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
        bio: String(fd.get('bio') || '').trim(),
        weekly_salary: Number(fd.get('weekly_salary') || 2500),
        weekly_budget_limit: Number(fd.get('weekly_budget_limit') || 1500),
        weekly_savings_goal: Number(fd.get('weekly_savings_goal') || 500),
      });
      showToast('Perfil y esquema semanal guardados ✓', 'success');
      await Promise.all([refreshProfile(), refreshNotifications()]);
    } catch {
      // handled
    }
  });

  // Avatar color swatches
  container.querySelectorAll('[data-avatar-color]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const color = btn.getAttribute('data-avatar-color');
      if (!color) return;
      try {
        await api.updateProfile({ avatar_color: color });
        showToast('Color de avatar actualizado', 'success');
        await refreshProfile();
      } catch {
        // handled
      }
    });
  });

  // Avatar local file upload via FileReader
  container.querySelector('#prof-avatar-file')?.addEventListener('change', (e) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (file.size > 1.5 * 1024 * 1024) {
      showToast('Usa una imagen menor a 1.5 MB para guardarla en SQLite.', 'warning');
      return;
    }
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = String(reader.result || '');
      if (!dataUrl) return;
      try {
        await api.updateProfile({ avatar_url: dataUrl });
        showToast('Foto de perfil actualizada ✓', 'success');
        await refreshProfile();
      } catch {
        // handled
      }
    };
    reader.readAsDataURL(file);
  });

  container.querySelector('#btn-apply-avatar-url')?.addEventListener('click', async () => {
    const url = container.querySelector('#prof-avatar-url')?.value.trim() || '';
    if (!url) {
      showToast('Pega primero una URL de imagen válida', 'warning');
      return;
    }
    try {
      await api.updateProfile({ avatar_url: url });
      showToast('Avatar actualizado ✓', 'success');
      await refreshProfile();
    } catch {
      // handled
    }
  });

  container.querySelector('#btn-clear-avatar')?.addEventListener('click', async () => {
    try {
      await api.updateProfile({ avatar_url: '' });
      showToast('Foto removida · Mostrando iniciales', 'info');
      await refreshProfile();
    } catch {
      // handled
    }
  });

  // Save Telegram settings
  const tgForm = container.querySelector('#telegram-settings-form');
  tgForm?.addEventListener('submit', async (e) => {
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
    if (tokenVal) {
      payload.telegram_bot_token = tokenVal;
    }

    try {
      await api.updateNotifSettings(payload);
      showToast('Configuración de Telegram guardada ✓', 'success');
      await refreshNotifications();
    } catch {
      // handled
    }
  });

  // Test Telegram notification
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
      if (tgRes?.ok || res?.ok) {
        showToast('Mensaje de prueba enviado a Telegram ✓', 'success');
      } else {
        showToast(
          tgRes?.error || tgRes?.message || res?.error || 'Verifica tu Bot Token y Chat ID de Telegram.',
          'warning',
          5000
        );
      }
      await refreshNotifications();
    } catch {
      // handled
    } finally {
      if (btn) btn.disabled = false;
    }
  });

  container.querySelector('#btn-refresh-digest')?.addEventListener('click', async () => {
    await refreshNotifications();
    showToast('Vista previa del mensaje actualizada', 'info');
  });
}
