/**
 * Life OS — Punto de Entrada Principal (Splash + PIN 2612 + Liquid Glass Dock)
 */

import {
  api,
  onUnauthorized,
  setAuthToken,
} from '/js/api.js';
import {
  initPinGate,
  isPinUnlocked,
  lockPinApp,
  runSplashScreen,
  showPinGate,
} from '/js/auth-gate.js';
import { triggerClassAnim } from '/js/motion.js';
import { closeSheet } from '/js/sheet.js';
import {
  refreshAll,
  setActiveView,
  store,
  subscribe,
  syncChrome,
} from '/js/state.js';
import { renderDashboard } from '/js/views/dashboard.js';
import { renderTasks } from '/js/views/tasks.js';
import { renderRoutines } from '/js/views/routines.js';
import { renderFinance } from '/js/views/finance.js';
import { renderProfile } from '/js/views/profile.js';

const VIEW_META = {
  dashboard: { title: 'Hoy', index: 0, render: renderDashboard },
  tasks: { title: 'Tareas', index: 1, render: renderTasks },
  routines: { title: 'Rutinas', index: 2, render: renderRoutines },
  finance: { title: 'Finanzas', index: 3, render: renderFinance },
  profile: { title: 'Perfil', index: 4, render: renderProfile },
};

let lastRenderedView = null;

function renderCurrentView() {
  const viewKey = VIEW_META[store.activeView] ? store.activeView : 'dashboard';
  const viewChanged = lastRenderedView !== null && lastRenderedView !== viewKey;
  lastRenderedView = viewKey;

  const meta = VIEW_META[viewKey];
  const container = document.getElementById('app-content');
  const tabbar = document.getElementById('liquid-tabbar');

  if (tabbar) {
    tabbar.style.setProperty('--active-tab', String(meta.index));
  }

  document.querySelectorAll('#liquid-tabbar [data-view]').forEach((navEl) => {
    const isActive = navEl.getAttribute('data-view') === viewKey;
    navEl.classList.toggle('active', isActive);
    navEl.setAttribute('aria-current', isActive ? 'page' : 'false');
  });

  if (container) {
    meta.render(container);
    if (viewChanged) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      if (container.firstElementChild) {
        triggerClassAnim(container.firstElementChild, 'panel-swap-in', 280);
      }
    }
  }
}

function bindGlobalNavigation() {
  document.querySelectorAll('#liquid-tabbar [data-view]').forEach((navEl) => {
    navEl.addEventListener('click', (e) => {
      e.preventDefault();
      const view = navEl.getAttribute('data-view');
      if (view && VIEW_META[view]) {
        setActiveView(view);
      }
    });
  });

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeSheet();
    }
  });
}

function showLockScreen(message = '') {
  const lockEl = document.getElementById('lock-screen');
  const errEl = document.getElementById('lock-error');
  const inputEl = document.getElementById('lock-password-input');
  if (lockEl) {
    lockEl.hidden = false;
    document.body.classList.add('modal-open');
  }
  if (errEl) {
    errEl.textContent = message;
    errEl.hidden = !message;
  }
  if (inputEl) {
    inputEl.value = '';
    setTimeout(() => inputEl.focus(), 60);
  }
}

function hideLockScreen() {
  const lockEl = document.getElementById('lock-screen');
  const errEl = document.getElementById('lock-error');
  if (lockEl) {
    lockEl.hidden = true;
    document.body.classList.remove('modal-open');
  }
  if (errEl) {
    errEl.textContent = '';
    errEl.hidden = true;
  }
}

async function performLogout() {
  try {
    await api.logout();
  } catch {
    // ignore
  }
  setAuthToken('');
  showLockScreen('');
}

function bindAuthControls() {
  const lockForm = document.getElementById('lock-form');
  const inputEl = document.getElementById('lock-password-input');
  const errEl = document.getElementById('lock-error');
  const submitBtn = document.getElementById('lock-submit-btn');

  onUnauthorized(() => {
    store.authRequired = true;
    showLockScreen('Tu sesión expiró. Ingresa tu PIN o contraseña.');
  });

  window.addEventListener('lifeos:logout', performLogout);
  window.addEventListener('lifeos:lock-pin', () => {
    closeSheet();
    lockPinApp();
  });

  lockForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pwd = String(inputEl?.value || '').trim();
    if (!pwd) return;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Verificando…';
    }
    if (errEl) errEl.hidden = true;

    try {
      const res = await api.login(pwd);
      if (res?.token) {
        setAuthToken(res.token);
      }
      hideLockScreen();
      await loadInitialData();
    } catch (err) {
      if (errEl) {
        errEl.textContent = err?.message || 'PIN o contraseña incorrecta.';
        errEl.hidden = false;
      }
      inputEl?.select();
    } finally {
      if (submitBtn) {
        submitBtn.disabled = false;
        submitBtn.textContent = 'Desbloquear';
      }
    }
  });
}

async function loadInitialData() {
  try {
    await refreshAll();
  } catch (err) {
    if (err?.status === 401) return;
    console.error('Error cargando datos iniciales:', err);
    renderCurrentView();
  }
}

async function checkServerAuthAndLoad() {
  try {
    const authStatus = await api.getAuthStatus();
    store.authRequired = Boolean(authStatus?.auth_required);
    if (store.authRequired && !authStatus?.authenticated) {
      showLockScreen('');
      return;
    }
  } catch {
    // Continue if auth status check is unavailable
  }
  await loadInitialData();
}

async function bootstrap() {
  syncChrome();
  bindGlobalNavigation();
  bindAuthControls();

  subscribe((_st, reason) => {
    if (reason === 'tasks-silent' || reason === 'routines-silent') return;
    renderCurrentView();
  });

  initPinGate({
    onUnlocked: () => {
      if (!store.initialized) {
        checkServerAuthAndLoad();
      }
    },
  });

  const unlocked = isPinUnlocked();
  if (unlocked) {
    // Pre-fetch in parallel while Splash Screen plays (~1.9s) so Hoy appears ready
    checkServerAuthAndLoad();
  }

  await runSplashScreen({
    onBeforeExit: () => {
      if (!isPinUnlocked()) {
        showPinGate();
      }
    },
  });
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
