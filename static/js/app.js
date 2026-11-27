/**
 * Life OS — Punto de entrada principal (SPA Dark Minimalista · Finanzas Semanales · Telegram)
 */

import {
  api,
  closeModal,
  escapeHtml,
  formatDateShort,
  onUnauthorized,
  openModal,
  setAuthToken,
  showToast,
  todayIso,
} from '/js/api.js';
import {
  store,
  subscribe,
  syncChrome,
  setActiveView,
  refreshAll,
  refreshTasks,
  refreshFinance,
  getTaskCategories,
} from '/js/state.js';
import { renderDashboard } from '/js/views/dashboard.js';
import { renderTasks } from '/js/views/tasks.js';
import { renderRoutines } from '/js/views/routines.js';
import { renderFinance, TX_CATEGORIES } from '/js/views/finance.js';
import { renderProfile } from '/js/views/profile.js';

const VIEW_META = {
  dashboard: { title: 'Dashboard', render: renderDashboard },
  tasks: { title: 'Tareas', render: renderTasks },
  routines: { title: 'Rutinas', render: renderRoutines },
  finance: { title: 'Asesor Financiero', render: renderFinance },
  profile: { title: 'Mi Perfil', render: renderProfile },
};

let lastRenderedView = null;

function renderCurrentView() {
  const viewKey = VIEW_META[store.activeView] ? store.activeView : 'dashboard';
  const viewChanged = lastRenderedView !== null && lastRenderedView !== viewKey;
  lastRenderedView = viewKey;
  const meta = VIEW_META[viewKey];
  const container = document.getElementById('app-content');

  document.querySelectorAll('[data-view]').forEach((navEl) => {
    const isActive = navEl.getAttribute('data-view') === viewKey;
    navEl.classList.toggle('active', isActive);
    navEl.setAttribute('aria-current', isActive ? 'page' : 'false');
  });

  if (container) {
    meta.render(container);

    const scrollTarget = store._pendingScrollTarget;
    if (scrollTarget) {
      store._pendingScrollTarget = null;
      requestAnimationFrame(() => {
        const el = document.querySelector(scrollTarget);
        if (el) {
          el.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    } else if (viewChanged) {
      window.scrollTo({ top: 0, behavior: 'instant' });
      container.scrollTop = 0;
    }
  }
}

function openQuickAddModal(defaultTab = 'task') {
  const categories = getTaskCategories();
  openModal({
    title: 'Registro Rápido',
    subtitle: 'Agrega una tarea o un movimiento financiero en MXN sin salir de tu vista.',
    size: 'md',
    bodyHtml: `
      <div class="tabs" role="tablist" style="margin-bottom:4px;">
        <button type="button" class="tab-btn ${defaultTab === 'task' ? 'active' : ''}" data-qa-tab="task">
          ✓ Nueva Tarea
        </button>
        <button type="button" class="tab-btn ${defaultTab === 'tx' ? 'active' : ''}" data-qa-tab="tx">
          $ Nuevo Gasto / Ingreso
        </button>
      </div>

      <!-- Tab 1: Nueva Tarea -->
      <form id="modal-quick-task-form" class="modal-form" data-qa-panel="task" ${defaultTab !== 'task' ? 'hidden style="display:none;"' : ''}>
        <div class="form-group">
          <label class="form-label" for="mqt-title">Título de la tarea</label>
          <input
            id="mqt-title"
            name="title"
            type="text"
            class="input"
            placeholder="Ej. Revisar presupuesto semanal, Terminar reporte..."
            required
            autocomplete="off"
          />
        </div>
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label" for="mqt-priority">Prioridad</label>
            <select id="mqt-priority" name="priority" class="select">
              <option value="alta">Alta</option>
              <option value="media" selected>Media</option>
              <option value="baja">Baja</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="mqt-due">Fecha límite</label>
            <input id="mqt-due" name="due_date" type="date" class="input" value="${todayIso()}" />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="mqt-subject">Área / Categoría</label>
          <input
            id="mqt-subject"
            name="subject"
            type="text"
            class="input"
            list="modal-categories-datalist"
            value="Personal"
            autocomplete="off"
          />
          <datalist id="modal-categories-datalist">
            ${categories.map((c) => `<option value="${escapeHtml(c)}"></option>`).join('')}
          </datalist>
        </div>
        <div class="modal-footer" style="margin:6px -22px -20px;">
          <button type="button" class="btn" data-close-modal>Cancelar</button>
          <button type="submit" class="btn btn-primary">+ Guardar Tarea</button>
        </div>
      </form>

      <!-- Tab 2: Nuevo Gasto / Ingreso -->
      <form id="modal-quick-tx-form" class="modal-form" data-qa-panel="tx" ${defaultTab !== 'tx' ? 'hidden style="display:none;"' : ''}>
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label" for="mqtx-type">Tipo</label>
            <select id="mqtx-type" name="type" class="select">
              <option value="gasto" selected>Gasto (−)</option>
              <option value="ingreso">Ingreso (+)</option>
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="mqtx-amount">Monto (MXN)</label>
            <input
              id="mqtx-amount"
              name="amount"
              type="number"
              class="input tabular-nums"
              placeholder="0.00"
              min="0.01"
              step="0.01"
              required
            />
          </div>
        </div>
        <div class="form-grid">
          <div class="form-group">
            <label class="form-label" for="mqtx-category">Categoría</label>
            <select id="mqtx-category" name="category" class="select">
              ${TX_CATEGORIES.map((c) => `<option value="${escapeHtml(c)}">${escapeHtml(c)}</option>`).join('')}
            </select>
          </div>
          <div class="form-group">
            <label class="form-label" for="mqtx-date">Fecha</label>
            <input id="mqtx-date" name="tx_date" type="date" class="input" value="${todayIso()}" required />
          </div>
        </div>
        <div class="form-group">
          <label class="form-label" for="mqtx-note">Concepto / Nota</label>
          <input
            id="mqtx-note"
            name="note"
            type="text"
            class="input"
            placeholder="Ej. Café, Supermercado, Nómina semanal..."
            autocomplete="off"
          />
        </div>
        <div class="modal-footer" style="margin:6px -22px -20px;">
          <button type="button" class="btn" data-close-modal>Cancelar</button>
          <button type="submit" class="btn btn-primary">+ Registrar Movimiento</button>
        </div>
      </form>
    `,
    onMount(modalEl, close) {
      modalEl.querySelectorAll('[data-close-modal]').forEach((btn) => btn.addEventListener('click', close));

      modalEl.querySelectorAll('[data-qa-tab]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const tab = btn.getAttribute('data-qa-tab');
          modalEl.querySelectorAll('[data-qa-tab]').forEach((b) => b.classList.toggle('active', b === btn));
          modalEl.querySelectorAll('[data-qa-panel]').forEach((panel) => {
            const show = panel.getAttribute('data-qa-panel') === tab;
            panel.hidden = !show;
            panel.style.display = show ? 'flex' : 'none';
          });
        });
      });

      const typeSel = modalEl.querySelector('#mqtx-type');
      const catSel = modalEl.querySelector('#mqtx-category');
      typeSel?.addEventListener('change', () => {
        if (catSel) catSel.value = typeSel.value === 'ingreso' ? 'Salario' : 'Comida';
      });

      modalEl.querySelector('#modal-quick-task-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const title = String(fd.get('title') || '').trim();
        if (!title) return;
        const due_date = String(fd.get('due_date') || '');
        try {
          await api.createTask({
            title,
            priority: String(fd.get('priority') || 'media'),
            subject: String(fd.get('subject') || 'Personal').trim() || 'Personal',
            due_date,
          });
          if (due_date && due_date > todayIso()) {
            showToast(`Tarea programada para ${formatDateShort(due_date)} (visible en Tareas) ✓`, 'success');
          } else {
            showToast('Tarea agregada para hoy ✓', 'success');
          }
          await refreshTasks();
          close();
        } catch {
          // handled
        }
      });

      modalEl.querySelector('#modal-quick-tx-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const amount = Number(fd.get('amount') || 0);
        if (!Number.isFinite(amount) || amount <= 0) {
          showToast('Ingresa un monto válido en MXN', 'warning');
          return;
        }
        try {
          await api.createTransaction({
            type: String(fd.get('type') || 'gasto'),
            amount,
            category: String(fd.get('category') || 'Otros'),
            tx_date: String(fd.get('tx_date') || todayIso()),
            note: String(fd.get('note') || '').trim(),
          });
          showToast('Movimiento registrado en MXN ✓', 'success');
          await refreshFinance();
          close();
        } catch {
          // handled
        }
      });

      if (defaultTab === 'tx') {
        modalEl.querySelector('#mqtx-amount')?.focus();
      } else {
        modalEl.querySelector('#mqt-title')?.focus();
      }
    },
  });
}

function bindGlobalNavigation() {
  const sidebar = document.getElementById('sidebar');
  const backdrop = document.getElementById('sidebar-backdrop');
  const mobileBtn = document.getElementById('mobile-menu-btn');
  const closeBtn = document.getElementById('sidebar-close-btn');

  const closeSidebarMobile = () => {
    sidebar?.classList.remove('open');
    backdrop?.classList.remove('open');
    document.body.classList.remove('sidebar-open');
  };

  const toggleSidebarMobile = () => {
    const isOpen = sidebar?.classList.toggle('open');
    backdrop?.classList.toggle('open', Boolean(isOpen));
    document.body.classList.toggle('sidebar-open', Boolean(isOpen));
  };

  mobileBtn?.addEventListener('click', toggleSidebarMobile);
  closeBtn?.addEventListener('click', closeSidebarMobile);
  backdrop?.addEventListener('click', closeSidebarMobile);

  document.querySelectorAll('[data-view]').forEach((navEl) => {
    navEl.addEventListener('click', (e) => {
      e.preventDefault();
      const view = navEl.getAttribute('data-view');
      if (view && VIEW_META[view]) {
        setActiveView(view);
        closeSidebarMobile();
      }
    });
  });

  document.getElementById('quick-add-btn')?.addEventListener('click', () => {
    openQuickAddModal(store.activeView === 'finance' ? 'tx' : 'task');
  });

  const goProfile = () => {
    setActiveView('profile');
    closeSidebarMobile();
  };

  document.getElementById('header-profile-btn')?.addEventListener('click', goProfile);
  document.getElementById('sidebar-user-card')?.addEventListener('click', goProfile);

  document.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') {
      closeModal();
      closeSidebarMobile();
    }
  });
}

let authRequired = false;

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
    setTimeout(() => inputEl.focus(), 40);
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

function bindAuthControls() {
  const lockForm = document.getElementById('lock-form');
  const inputEl = document.getElementById('lock-password-input');
  const errEl = document.getElementById('lock-error');
  const submitBtn = document.getElementById('lock-submit-btn');
  const logoutBtn = document.getElementById('logout-btn');

  onUnauthorized(() => {
    authRequired = true;
    if (logoutBtn) logoutBtn.hidden = false;
    showLockScreen('Tu sesión expiró. Ingresa tu PIN o contraseña.');
  });

  lockForm?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const pwd = String(inputEl?.value || '').trim();
    if (!pwd) return;
    if (submitBtn) {
      submitBtn.disabled = true;
      submitBtn.textContent = 'Verificando...';
    }
    if (errEl) errEl.hidden = true;
    try {
      const res = await api.login(pwd);
      if (res?.token) {
        setAuthToken(res.token);
      }
      hideLockScreen();
      if (logoutBtn) logoutBtn.hidden = !authRequired;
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

  logoutBtn?.addEventListener('click', async () => {
    try {
      await api.logout();
    } catch {
      // ignore
    }
    setAuthToken('');
    showLockScreen('');
    showToast('Sesión bloqueada', 'info');
  });
}

async function loadInitialData() {
  const container = document.getElementById('app-content');
  if (container) {
    container.innerHTML = `
      <div class="card empty-state">
        <p>Cargando Life OS...</p>
      </div>
    `;
  }

  try {
    await refreshAll();
  } catch (err) {
    if (err?.status === 401) return;
    console.error('Error cargando datos iniciales:', err);
    renderCurrentView();
  }
}

async function bootstrap() {
  syncChrome();
  bindGlobalNavigation();
  bindAuthControls();

  subscribe(() => {
    renderCurrentView();
  });

  try {
    const authStatus = await api.getAuthStatus();
    authRequired = Boolean(authStatus?.auth_required);
    const logoutBtn = document.getElementById('logout-btn');
    if (logoutBtn) logoutBtn.hidden = !authRequired;

    if (authRequired && !authStatus?.authenticated) {
      showLockScreen('');
      return;
    }
  } catch {
    // Si falla el chequeo inicial, continuar e intentar cargar normalmente
  }

  await loadInitialData();
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', bootstrap);
} else {
  bootstrap();
}
