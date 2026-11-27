/**
 * Life OS — Cliente API REST (Finanzas Semanales MXN + Telegram Exclusivo)
 */

export function escapeHtml(value) {
  if (value === null || value === undefined) return '';
  return String(value)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function todayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatSpanishDateLong(date = new Date()) {
  try {
    const formatted = new Intl.DateTimeFormat('es-MX', {
      weekday: 'long',
      day: 'numeric',
      month: 'long',
      year: 'numeric',
    }).format(date);
    return formatted.charAt(0).toUpperCase() + formatted.slice(1);
  } catch {
    return todayIso();
  }
}

export function formatDateShort(isoStr) {
  if (!isoStr) return 'Sin fecha';
  const match = String(isoStr).match(/^(\d{4})-(\d{2})-(\d{2})/);
  if (!match) return String(isoStr);
  const [, y, m, d] = match;
  const date = new Date(Number(y), Number(m) - 1, Number(d));
  try {
    return new Intl.DateTimeFormat('es-MX', {
      day: 'numeric',
      month: 'short',
    }).format(date);
  } catch {
    return `${d}/${m}/${y}`;
  }
}

export function formatDateTimeShort(isoStr) {
  if (!isoStr) return '—';
  const dt = new Date(isoStr);
  if (Number.isNaN(dt.getTime())) return String(isoStr);
  try {
    return new Intl.DateTimeFormat('es-MX', {
      day: '2-digit',
      month: 'short',
      hour: '2-digit',
      minute: '2-digit',
    }).format(dt);
  } catch {
    return String(isoStr);
  }
}

export function getInitials(fullName = 'Jaziel Valenzuela') {
  const parts = String(fullName || 'JV')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  if (parts.length === 0) return 'JV';
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}

export function showToast(message, type = 'info', duration = 3500) {
  const root = document.getElementById('toast-root');
  if (!root) return;

  const icons = {
    success: '✓',
    error: '✕',
    warning: '!',
    info: 'i',
  };

  const toast = document.createElement('div');
  toast.className = `toast toast-${type}`;
  toast.setAttribute('role', 'status');
  toast.innerHTML = `
    <span class="toast-icon" aria-hidden="true">${icons[type] || icons.info}</span>
    <span class="toast-message">${escapeHtml(message)}</span>
    <button type="button" class="toast-close" aria-label="Cerrar aviso">×</button>
  `;

  const removeToast = () => {
    if (!toast.isConnected) return;
    toast.classList.add('toast-leaving');
    setTimeout(() => toast.remove(), 220);
  };

  toast.querySelector('.toast-close')?.addEventListener('click', removeToast);
  root.appendChild(toast);

  if (duration > 0) {
    setTimeout(removeToast, duration);
  }
}

let activeModalCleanup = null;

export function closeModal() {
  const root = document.getElementById('modal-root');
  if (activeModalCleanup) {
    try {
      activeModalCleanup();
    } catch {
      // ignore cleanup error
    }
    activeModalCleanup = null;
  }
  if (root) {
    root.innerHTML = '';
  }
  document.body.classList.remove('modal-open');
}

export function openModal({ title = '', subtitle = '', bodyHtml = '', size = 'md', onMount = null, onClose = null }) {
  closeModal();
  const root = document.getElementById('modal-root');
  if (!root) return null;

  const backdrop = document.createElement('div');
  backdrop.className = 'modal-backdrop';
  backdrop.innerHTML = `
    <div class="modal modal-${escapeHtml(size)}" role="dialog" aria-modal="true" aria-labelledby="modal-title">
      <div class="modal-header">
        <div>
          <h3 class="modal-title" id="modal-title">${escapeHtml(title)}</h3>
          ${subtitle ? `<p class="modal-subtitle">${escapeHtml(subtitle)}</p>` : ''}
        </div>
        <button type="button" class="btn btn-ghost btn-icon modal-close-btn" aria-label="Cerrar">✕</button>
      </div>
      <div class="modal-body">${bodyHtml}</div>
    </div>
  `;

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeModal();
  });
  backdrop.querySelector('.modal-close-btn')?.addEventListener('click', closeModal);

  root.appendChild(backdrop);
  document.body.classList.add('modal-open');
  activeModalCleanup = onClose || null;

  const modalEl = backdrop.querySelector('.modal');
  if (typeof onMount === 'function' && modalEl) {
    onMount(modalEl, closeModal);
  }
  return modalEl;
}

const AUTH_TOKEN_KEY = 'lifeos_auth_token';

export function getAuthToken() {
  try {
    return localStorage.getItem(AUTH_TOKEN_KEY) || '';
  } catch {
    return '';
  }
}

export function setAuthToken(token) {
  try {
    if (token) {
      localStorage.setItem(AUTH_TOKEN_KEY, token);
    } else {
      localStorage.removeItem(AUTH_TOKEN_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

let unauthorizedHandler = null;
export function onUnauthorized(callback) {
  unauthorizedHandler = typeof callback === 'function' ? callback : null;
}

export async function apiFetch(path, options = {}) {
  const { silent = false, headers = {}, body, ...rest } = options;
  const authHeaders = {};
  const savedToken = getAuthToken();
  if (savedToken) {
    authHeaders.Authorization = `Bearer ${savedToken}`;
  }
  const fetchOptions = {
    credentials: 'same-origin',
    ...rest,
    headers: {
      Accept: 'application/json',
      ...authHeaders,
      ...headers,
    },
  };

  if (body !== undefined && body !== null) {
    if (typeof body === 'string') {
      fetchOptions.body = body;
      if (!fetchOptions.headers['Content-Type']) {
        fetchOptions.headers['Content-Type'] = 'application/json';
      }
    } else {
      fetchOptions.body = JSON.stringify(body);
      fetchOptions.headers['Content-Type'] = 'application/json';
    }
  }

  let response;
  try {
    response = await fetch(path, fetchOptions);
  } catch (err) {
    if (!silent) {
      showToast('No se pudo conectar con el servidor de Life OS.', 'error');
    }
    throw err;
  }

  const contentType = response.headers.get('content-type') || '';
  let data = null;
  if (contentType.includes('application/json')) {
    try {
      data = await response.json();
    } catch {
      data = null;
    }
  } else {
    const text = await response.text();
    data = text ? { message: text } : null;
  }

  if (!response.ok) {
    if (response.status === 401 && path !== '/api/auth/login') {
      setAuthToken('');
      if (unauthorizedHandler) unauthorizedHandler();
    }
    const errorMsg =
      (data && (data.error || data.message || data.detail)) ||
      `Error del servidor (${response.status})`;
    if (!silent && !(response.status === 401 && path !== '/api/auth/login')) {
      showToast(errorMsg, 'error');
    }
    const err = new Error(errorMsg);
    err.status = response.status;
    err.data = data;
    throw err;
  }

  return data;
}

function buildQuery(params = {}) {
  const qs = new URLSearchParams();
  for (const [key, value] of Object.entries(params || {})) {
    if (value !== undefined && value !== null && value !== '' && value !== 'all') {
      qs.set(key, String(value));
    }
  }
  const str = qs.toString();
  return str ? `?${str}` : '';
}

export const api = {
  getHealth: () => apiFetch('/api/health', { silent: true }),
  getAuthStatus: () => apiFetch('/api/auth/status', { silent: true }),
  login: (password) => apiFetch('/api/auth/login', { method: 'POST', body: { password }, silent: true }),
  logout: () => apiFetch('/api/auth/logout', { method: 'POST', body: {}, silent: true }),
  getDashboard: () => apiFetch('/api/dashboard'),

  // Tareas
  getTasks: () => apiFetch('/api/tasks'),
  createTask: (payload) => apiFetch('/api/tasks', { method: 'POST', body: payload }),
  updateTask: (id, payload) => apiFetch(`/api/tasks/${id}`, { method: 'PATCH', body: payload }),
  deleteTask: (id) => apiFetch(`/api/tasks/${id}`, { method: 'DELETE' }),

  // Rutinas
  getRoutines: () => apiFetch('/api/routines'),
  createRoutine: (payload) => apiFetch('/api/routines', { method: 'POST', body: payload }),
  updateRoutine: (id, payload) => apiFetch(`/api/routines/${id}`, { method: 'PATCH', body: payload }),
  toggleRoutine: (id) => apiFetch(`/api/routines/${id}/toggle`, { method: 'POST', body: {} }),
  deleteRoutine: (id) => apiFetch(`/api/routines/${id}`, { method: 'DELETE' }),

  // Agenda / Eventos
  getEvents: (date = '') =>
    apiFetch(date ? `/api/events?date=${encodeURIComponent(date)}` : '/api/events'),
  createEvent: (payload) => apiFetch('/api/events', { method: 'POST', body: payload }),
  updateEvent: (id, payload) => apiFetch(`/api/events/${id}`, { method: 'PATCH', body: payload }),
  deleteEvent: (id) => apiFetch(`/api/events/${id}`, { method: 'DELETE' }),

  // Finanzas Semanales (MXN)
  getFinanceSummary: () => apiFetch('/api/finance/summary'),
  getTransactions: (params = {}) => apiFetch(`/api/transactions${buildQuery(params)}`),
  createTransaction: (payload) => apiFetch('/api/transactions', { method: 'POST', body: payload }),
  updateTransaction: (id, payload) =>
    apiFetch(`/api/transactions/${id}`, { method: 'PATCH', body: payload }),
  deleteTransaction: (id) => apiFetch(`/api/transactions/${id}`, { method: 'DELETE' }),
  getBudgets: () => apiFetch('/api/budgets'),
  updateBudget: (id, payload) => apiFetch(`/api/budgets/${id}`, { method: 'PATCH', body: payload }),
  updateBudgetLimit: (payload) =>
    apiFetch('/api/finance/budget-limit', { method: 'PATCH', body: payload }),

  // Perfil de Usuario (Jaziel Valenzuela)
  getProfile: () => apiFetch('/api/profile'),
  updateProfile: (payload) => apiFetch('/api/profile', { method: 'PATCH', body: payload }),

  // Notificaciones Diarias — Exclusivo Telegram (07:30 AM)
  getNotificationDigest: () => apiFetch('/api/notifications/digest'),
  getNotificationSettings: () => apiFetch('/api/notifications/settings'),
  updateNotifSettings: (payload) =>
    apiFetch('/api/notifications/settings', { method: 'PATCH', body: payload }),
  testTelegramNotification: (payload = {}) =>
    apiFetch('/api/notifications/test', { method: 'POST', body: payload }),
};
