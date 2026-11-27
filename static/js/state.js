/**
 * Life OS — Estado reactivo centralizado (Modo Oscuro Minimalista + Finanzas Semanales MXN + Telegram)
 */

import { api, escapeHtml, formatSpanishDateLong, getInitials, todayIso } from '/js/api.js';

export const DEFAULT_TASK_CATEGORIES = [
  'Personal',
  'Trabajo',
  'Finanzas',
  'Salud',
  'Proyectos',
  'General',
];

export const store = {
  activeView: 'dashboard',
  initialized: false,
  chartPeriod: 'weekly', // 'weekly' | 'monthly' (Semanal por defecto)
  dashboard: null,
  tasks: [],
  routines: [],
  events: [],
  finance: null,
  transactions: [],
  budgets: [],
  profileData: {
    profile: {
      full_name: 'Jaziel Valenzuela',
      role_title: 'Personal Life OS',
      email: 'jaziel.valenzuela@lifeos.local',
      location: 'México',
      bio: '',
      avatar_url: '',
      avatar_color: '#10b981',
      currency: 'MXN',
      weekly_salary: 2500,
      weekly_budget_limit: 1500,
      weekly_savings_goal: 500,
    },
    stats: {},
    streak_history: [],
  },
  notifSettings: null,
  notifDigest: null,
  filters: {
    tasks: {
      status: 'all',
      priority: 'all',
      subject: 'all',
      query: '',
    },
    transactions: {
      type: 'all',
      category: 'all',
      query: '',
    },
  },
};

const listeners = new Set();

export function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function notify(reason = 'state') {
  syncChrome();
  for (const listener of listeners) {
    try {
      listener(store, reason);
    } catch (err) {
      console.error('Error en suscriptor de estado:', err);
    }
  }
}

function unwrapList(data, keys = []) {
  if (Array.isArray(data)) return data;
  if (data && typeof data === 'object') {
    for (const key of keys) {
      if (Array.isArray(data[key])) return data[key];
    }
  }
  return [];
}

export function formatNotifTimeLabel(hhmm) {
  const match = String(hhmm || '07:30').trim().match(/^(\d{1,2}):(\d{2})/);
  if (!match) return String(hhmm || '07:30');
  const h = Number(match[1]);
  const m = Number(match[2]);
  if (Number.isNaN(h) || Number.isNaN(m) || h < 0 || h > 23 || m < 0 || m > 59) {
    return String(hhmm);
  }
  const suffix = h >= 12 ? 'PM' : 'AM';
  const h12 = h % 12 || 12;
  return `${String(h12).padStart(2, '0')}:${String(m).padStart(2, '0')} ${suffix}`;
}

export function getActiveProfile() {
  return (
    store.profileData?.profile ||
    store.dashboard?.profile || {
      full_name: 'Jaziel Valenzuela',
      role_title: 'Personal Life OS',
      email: 'jaziel.valenzuela@lifeos.local',
      location: 'México',
      bio: '',
      avatar_url: '',
      avatar_color: '#10b981',
      currency: 'MXN',
      weekly_salary: 2500,
      weekly_budget_limit: 1500,
      weekly_savings_goal: 500,
    }
  );
}

function renderAvatarEl(el, profile) {
  if (!el) return;
  const fullName = profile.full_name || 'Jaziel Valenzuela';
  const color = profile.avatar_color || '#10b981';
  if (profile.avatar_url) {
    el.style.background = 'transparent';
    el.innerHTML = `<img src="${escapeHtml(profile.avatar_url)}" alt="${escapeHtml(fullName)}" />`;
  } else {
    el.style.background = color;
    el.textContent = getInitials(fullName);
  }
}

export function syncChrome() {
  const profile = getActiveProfile();
  const fullName = profile.full_name || 'Jaziel Valenzuela';

  const greetingEl = document.getElementById('header-greeting');
  if (greetingEl) {
    greetingEl.textContent = `Bienvenido, ${fullName}`;
  }

  const dateEl = document.getElementById('today-date');
  if (dateEl) {
    dateEl.textContent = formatSpanishDateLong(new Date());
  }

  const headerName = document.getElementById('header-user-name');
  if (headerName) headerName.textContent = fullName;

  const sidebarName = document.getElementById('sidebar-user-name');
  if (sidebarName) sidebarName.textContent = fullName;

  renderAvatarEl(document.getElementById('header-avatar'), profile);
  renderAvatarEl(document.getElementById('sidebar-avatar'), profile);

  const pendingTasks = store.tasks.filter((t) => !t.completed).length;
  const tasksBadge = document.getElementById('nav-tasks-count');
  if (tasksBadge) {
    tasksBadge.textContent = pendingTasks > 0 ? String(pendingTasks) : '';
    tasksBadge.hidden = pendingTasks === 0;
  }

  const notifTime =
    store.notifSettings?.settings?.daily_notification_time ||
    store.notifSettings?.runtime?.daily_notification_time ||
    store.dashboard?.next_notification_time ||
    '07:30';
  const sidebarNotifSummary = document.getElementById('sidebar-notif-summary');
  if (sidebarNotifSummary) {
    sidebarNotifSummary.textContent = `Telegram · ${formatNotifTimeLabel(notifTime)}`;
  }
}

export function setActiveView(viewName, options = {}) {
  if (!viewName) return;
  store.activeView = viewName;
  store._pendingScrollTarget = options.scrollTo || null;
  notify('view');
}

export function setChartPeriod(period) {
  if (period !== 'weekly' && period !== 'monthly') return;
  store.chartPeriod = period;
  notify('chartPeriod');
}

export async function refreshDashboard() {
  const data = await api.getDashboard();
  store.dashboard = data;
  if (Array.isArray(data?.today_events)) {
    store.events = data.today_events;
  }
  notify('dashboard');
  return data;
}

export async function refreshTasks() {
  const [tasksRes, dashRes, profileRes, digestRes] = await Promise.all([
    api.getTasks(),
    api.getDashboard(),
    api.getProfile().catch(() => null),
    api.getNotificationDigest().catch(() => null),
  ]);
  store.tasks = unwrapList(tasksRes, ['tasks', 'items', 'data']);
  store.dashboard = dashRes;
  if (profileRes) store.profileData = profileRes;
  if (digestRes) store.notifDigest = digestRes;
  notify('tasks');
  return store.tasks;
}

export async function refreshRoutines() {
  const [routinesRes, dashRes, profileRes] = await Promise.all([
    api.getRoutines(),
    api.getDashboard(),
    api.getProfile().catch(() => null),
  ]);
  store.routines = unwrapList(routinesRes, ['routines', 'items', 'data']);
  store.dashboard = dashRes;
  if (profileRes) store.profileData = profileRes;
  notify('routines');
  return store.routines;
}

export async function refreshEvents(date = todayIso()) {
  const [eventsRes, dashRes] = await Promise.all([api.getEvents(date), api.getDashboard()]);
  store.events = unwrapList(eventsRes, ['events', 'items', 'data']);
  store.dashboard = dashRes;
  notify('events');
  return store.events;
}

export async function refreshFinance() {
  const [summaryRes, txRes, budgetsRes, dashRes, profileRes] = await Promise.all([
    api.getFinanceSummary(),
    api.getTransactions(),
    api.getBudgets(),
    api.getDashboard(),
    api.getProfile().catch(() => null),
  ]);
  store.finance = summaryRes;
  store.transactions = unwrapList(txRes, ['transactions', 'items', 'data']);
  store.budgets = unwrapList(budgetsRes, ['budgets', 'items', 'data']);
  store.dashboard = dashRes;
  if (profileRes) store.profileData = profileRes;
  notify('finance');
  return store.finance;
}

export async function refreshProfile() {
  const [profileRes, dashRes, finRes] = await Promise.all([
    api.getProfile(),
    api.getDashboard(),
    api.getFinanceSummary().catch(() => null),
  ]);
  store.profileData = profileRes;
  store.dashboard = dashRes;
  if (finRes) store.finance = finRes;
  notify('profile');
  return store.profileData;
}

export async function refreshNotifications() {
  const [settingsRes, digestRes] = await Promise.all([
    api.getNotificationSettings(),
    api.getNotificationDigest(),
  ]);
  store.notifSettings = settingsRes;
  store.notifDigest = digestRes;
  notify('notifications');
  return { settings: settingsRes, digest: digestRes };
}

export async function refreshAll() {
  const results = await Promise.allSettled([
    api.getDashboard(),
    api.getTasks(),
    api.getRoutines(),
    api.getEvents(todayIso()),
    api.getFinanceSummary(),
    api.getTransactions(),
    api.getBudgets(),
    api.getProfile(),
    api.getNotificationSettings(),
    api.getNotificationDigest(),
  ]);

  if (results[0].status === 'fulfilled') store.dashboard = results[0].value;
  if (results[1].status === 'fulfilled')
    store.tasks = unwrapList(results[1].value, ['tasks', 'items', 'data']);
  if (results[2].status === 'fulfilled')
    store.routines = unwrapList(results[2].value, ['routines', 'items', 'data']);
  if (results[3].status === 'fulfilled')
    store.events = unwrapList(results[3].value, ['events', 'items', 'data']);
  if (results[4].status === 'fulfilled') store.finance = results[4].value;
  if (results[5].status === 'fulfilled')
    store.transactions = unwrapList(results[5].value, ['transactions', 'items', 'data']);
  if (results[6].status === 'fulfilled')
    store.budgets = unwrapList(results[6].value, ['budgets', 'items', 'data']);
  if (results[7].status === 'fulfilled') store.profileData = results[7].value;
  if (results[8].status === 'fulfilled') store.notifSettings = results[8].value;
  if (results[9].status === 'fulfilled') store.notifDigest = results[9].value;

  store.initialized = true;
  notify('all');
}

export function getTaskCategories() {
  const names = new Set(DEFAULT_TASK_CATEGORIES);
  for (const task of store.tasks || []) {
    if (task?.subject) names.add(task.subject);
  }
  return Array.from(names);
}
