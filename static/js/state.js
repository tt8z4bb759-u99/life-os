/**
 * Life OS — Estado Reactivo Centralizado (iOS Mobile-First + Liquid Glass Dock)
 */

import { api, extractDueDatePart, todayIso } from '/js/api.js';

export const DEFAULT_TASK_CATEGORIES = [
  'Personal',
  'Trabajo',
  'Finanzas',
  'Salud',
  'Proyectos',
  'General',
];

const VIEW_TAB_INDEX = {
  dashboard: 0,
  tasks: 1,
  routines: 2,
  finance: 3,
  profile: 4,
};

export const store = {
  activeView: 'dashboard',
  todaySegment: 'today', // 'all' | 'today' | 'upcoming'
  tasksSegment: 'pending', // 'pending' | 'agenda' | 'done'
  financeSegment: 'summary', // 'summary' | 'transactions' | 'budgets'
  chartPeriod: 'weekly', // 'weekly' | 'monthly'
  initialized: false,
  authRequired: false,
  worstCaseMode: false,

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
      avatar_color: '#D9383A',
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
    tasks: { status: 'all', priority: 'all', subject: 'all', query: '' },
    transactions: { type: 'all', category: 'all', query: '' },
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
      avatar_color: '#D9383A',
      currency: 'MXN',
      weekly_salary: 2500,
      weekly_budget_limit: 1500,
      weekly_savings_goal: 500,
    }
  );
}

export function syncChrome() {
  const tabbar = document.getElementById('liquid-tabbar');
  if (tabbar) {
    const idx = VIEW_TAB_INDEX[store.activeView] ?? 0;
    tabbar.style.setProperty('--active-tab', String(idx));
  }

  const today = todayIso();
  const pendingTodayCount = (store.tasks || []).filter((t) => {
    if (t.completed) return false;
    const due = extractDueDatePart(t.due_date);
    return !due || due <= today;
  }).length;

  const tasksDot = document.getElementById('nav-tasks-dot');
  if (tasksDot) {
    tasksDot.hidden = pendingTodayCount === 0;
  }
}

export function setActiveView(viewName) {
  if (!viewName || !Object.prototype.hasOwnProperty.call(VIEW_TAB_INDEX, viewName)) return;
  store.activeView = viewName;
  notify('view');
}

export function setTodaySegment(seg) {
  if (seg !== 'all' && seg !== 'today' && seg !== 'upcoming') return;
  store.todaySegment = seg;
  notify('todaySegment');
}

export function setTasksSegment(seg) {
  if (seg !== 'pending' && seg !== 'agenda' && seg !== 'done') return;
  store.tasksSegment = seg;
  notify('tasksSegment');
}

export function setFinanceSegment(seg) {
  if (seg !== 'summary' && seg !== 'transactions' && seg !== 'budgets') return;
  store.financeSegment = seg;
  notify('financeSegment');
}

export function setChartPeriod(period) {
  if (period !== 'weekly' && period !== 'monthly') return;
  store.chartPeriod = period;
  notify('chartPeriod');
}

function applyWorstCaseFixture() {
  const today = todayIso();
  const d1 = new Date();
  d1.setDate(d1.getDate() + 2);
  const futureIso = `${d1.getFullYear()}-${String(d1.getMonth() + 1).padStart(2, '0')}-${String(d1.getDate()).padStart(2, '0')}`;

  store.worstCaseMode = true;
  store.tasks = [
    {
      id: 9901,
      title: 'Finalizar la presentación ejecutiva trimestral con todos los indicadores clave financieros en MXN y seguimiento de rutinas sin romper el ancho de 375px 🚀',
      priority: 'alta',
      subject: 'ProyectosEstratégicosDeIngenieríaYLargoPlazo',
      due_date: `${today}T17:00`,
      completed: false,
    },
    {
      id: 9902,
      title: 'TítuloSinNingúnEspacioParaProbarElTruncadoDeTextoExtremoEnPantallasPequeñasDeiPhoneMiniDe375PixelesSinScrollHorizontal',
      priority: 'media',
      subject: 'Trabajo',
      due_date: `${today}T18:30`,
      completed: false,
    },
    {
      id: 9903,
      title: 'A',
      priority: 'baja',
      subject: 'Personal',
      due_date: `${today}T20:00`,
      completed: true,
    },
    {
      id: 9904,
      title: 'Preparar auditoría semanal de gastos hormiga y metas de ahorro familiar 🇲🇽',
      priority: 'alta',
      subject: 'Finanzas',
      due_date: `${futureIso}T10:00`,
      completed: false,
    },
  ];

  store.routines = [
    {
      id: 9801,
      title: 'Bloque profundo de ingeniería sin distracciones de redes sociales ni teléfono por 90 minutos seguidos 🔥',
      category: 'Enfoque',
      schedule_time: '07:00',
      days: ['Lun', 'Mar', 'Mié', 'Jue', 'Vie', 'Sáb', 'Dom'],
      streak: 145,
      completed_today: true,
    },
    {
      id: 9802,
      title: 'Entrenamiento funcional + hidratación',
      category: 'Salud',
      schedule_time: '19:00',
      days: ['Lun', 'Mié', 'Vie'],
      streak: 12,
      completed_today: false,
    },
  ];

  store.events = [
    {
      id: 9701,
      title: 'Sesión de revisión semanal de producto con equipo distribuido internacional',
      start_time: '16:00',
      end_time: '17:30',
      category: 'Trabajo',
      event_date: today,
    },
  ];

  store.profileData = {
    profile: {
      full_name: 'Jaziel Valenzuela Hernández-Montesinos del Castillo',
      role_title: 'Lead Mobile Product Designer & Senior Engineer',
      email: 'jaziel.valenzuela.extremo.sin.espacios@subdominio.corporativo.lifeos.mx',
      location: 'Ciudad de México, México',
      bio: '',
      avatar_url: '',
      avatar_color: '#D9383A',
      currency: 'MXN',
      weekly_salary: 125000,
      weekly_budget_limit: 99500,
      weekly_savings_goal: 25500,
    },
    stats: {
      total_tasks_completed: 999,
      best_streak: 145,
      current_week_savings: 42350.5,
      daily_score: 88,
    },
    streak_history: (store.profileData?.streak_history?.length
      ? store.profileData.streak_history
      : [1, 1, 1, 1, 1, 1, 1]
    ),
  };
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

export async function refreshTasks({ silentRender = false } = {}) {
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
  notify(silentRender ? 'tasks-silent' : 'tasks');
  return store.tasks;
}

export async function refreshRoutines({ silentRender = false } = {}) {
  const [routinesRes, dashRes, profileRes] = await Promise.all([
    api.getRoutines(),
    api.getDashboard(),
    api.getProfile().catch(() => null),
  ]);
  store.routines = unwrapList(routinesRes, ['routines', 'items', 'data']);
  store.dashboard = dashRes;
  if (profileRes) store.profileData = profileRes;
  notify(silentRender ? 'routines-silent' : 'routines');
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

  if (typeof window !== 'undefined' && window.location.search.includes('data=worst')) {
    applyWorstCaseFixture();
  }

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
