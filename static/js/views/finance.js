/**
 * Life OS — Vista "Finanzas" (Asesor Semanal MXN · Mobile-First iOS)
 */

import {
  api,
  escapeHtml,
  formatDateShort,
  showToast,
  todayIso,
} from '/js/api.js';
import {
  formatMXN,
  renderBudgetProgressBar,
  renderCompactProgressRing,
  renderEmeraldBarChart,
  renderWeeklyFlowChart,
} from '/js/dataviz.js';
import { openSheet } from '/js/sheet.js';
import { triggerClassAnim } from '/js/motion.js';
import {
  getActiveProfile,
  refreshFinance,
  store,
} from '/js/state.js';

export const TX_CATEGORIES = [
  'Comida',
  'Transporte',
  'Suscripciones',
  'Ocio',
  'Educación',
  'Salario',
  'Freelance',
  'Otros',
];

function openTransactionSheet(existingTx = null) {
  const isEdit = Boolean(existingTx && existingTx.id);
  const initialType = existingTx?.type === 'ingreso' ? 'ingreso' : 'gasto';
  const initialCat = existingTx?.category || (initialType === 'ingreso' ? 'Salario' : 'Comida');
  const typeIdx = initialType === 'ingreso' ? 1 : 0;

  openSheet({
    title: isEdit ? 'Editar movimiento' : 'Registrar movimiento',
    subtitle: 'Control semanal en MXN',
    bodyHtml: `
      <form id="sheet-tx-form" class="ios-form">
        <div class="field-group">
          <span class="field-label">Tipo</span>
          <div class="segmented-control cols-2" id="stx-type-seg" style="--seg-index:${typeIdx};margin-bottom:0;">
            <div class="segmented-indicator" aria-hidden="true"></div>
            <button type="button" class="segmented-btn ${initialType === 'gasto' ? 'active' : ''}" data-stx-type="gasto" data-seg-idx="0">Gasto (−)</button>
            <button type="button" class="segmented-btn ${initialType === 'ingreso' ? 'active' : ''}" data-stx-type="ingreso" data-seg-idx="1">Ingreso (+)</button>
          </div>
          <input type="hidden" name="type" id="stx-type-input" value="${escapeHtml(initialType)}" />
        </div>

        <div class="form-grid-2">
          <div class="field-group">
            <label class="field-label" for="stx-amount">Monto (MXN)</label>
            <input
              id="stx-amount"
              name="amount"
              type="number"
              inputmode="decimal"
              class="ios-input tabular-nums"
              placeholder="0.00"
              min="0.01"
              step="0.01"
              value="${isEdit ? escapeHtml(existingTx.amount) : ''}"
              required
            />
          </div>
          <div class="field-group">
            <label class="field-label" for="stx-date">Fecha</label>
            <input
              id="stx-date"
              name="tx_date"
              type="date"
              class="ios-input tabular-nums"
              value="${escapeHtml(existingTx?.tx_date || todayIso())}"
              required
            />
          </div>
        </div>

        <div class="field-group">
          <label class="field-label" for="stx-cat">Categoría</label>
          <select id="stx-cat" name="category" class="ios-select">
            ${TX_CATEGORIES.map(
              (c) => `<option value="${escapeHtml(c)}" ${initialCat === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
            ).join('')}
          </select>
        </div>

        <div class="field-group">
          <label class="field-label" for="stx-note">Concepto / Nota</label>
          <input
            id="stx-note"
            name="note"
            type="text"
            class="ios-input"
            placeholder="Ej. Café, Súper, Nómina semanal..."
            value="${escapeHtml(existingTx?.note || '')}"
            autocomplete="off"
          />
        </div>

        <div class="sheet-actions">
          <button type="submit" class="btn-coral">${isEdit ? 'Guardar cambios' : 'Registrar movimiento'}</button>
          ${
            isEdit
              ? `<button type="button" class="btn-danger-soft" id="stx-delete-btn">Eliminar movimiento</button>`
              : ''
          }
        </div>
      </form>
    `,
    onMount(panel, close) {
      const seg = panel.querySelector('#stx-type-seg');
      const typeInput = panel.querySelector('#stx-type-input');
      const catSelect = panel.querySelector('#stx-cat');

      panel.querySelectorAll('[data-stx-type]').forEach((btn) => {
        btn.addEventListener('click', () => {
          const nextType = btn.getAttribute('data-stx-type') || 'gasto';
          const idx = btn.getAttribute('data-seg-idx') || '0';
          if (typeInput) typeInput.value = nextType;
          if (seg) seg.style.setProperty('--seg-index', idx);
          if (catSelect && !isEdit) {
            catSelect.value = nextType === 'ingreso' ? 'Salario' : 'Comida';
          }
          panel.querySelectorAll('[data-stx-type]').forEach((b) => b.classList.toggle('active', b === btn));
        });
      });

      panel.querySelector('#sheet-tx-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const amount = Number(fd.get('amount') || 0);
        if (!Number.isFinite(amount) || amount <= 0) {
          showToast('Ingresa un monto mayor a $0 MXN', 'warning');
          return;
        }
        const payload = {
          type: String(fd.get('type') || 'gasto'),
          amount,
          category: String(fd.get('category') || 'Otros'),
          tx_date: String(fd.get('tx_date') || todayIso()),
          note: String(fd.get('note') || '').trim(),
        };

        try {
          if (isEdit) {
            await api.updateTransaction(existingTx.id, payload);
          } else {
            await api.createTransaction(payload);
          }
          await refreshFinance();
          close();
        } catch {
          // handled
        }
      });

      panel.querySelector('#stx-delete-btn')?.addEventListener('click', async () => {
        if (!existingTx?.id) return;
        try {
          await api.deleteTransaction(existingTx.id);
          await refreshFinance();
          close();
        } catch {
          // handled
        }
      });

      if (!isEdit) {
        setTimeout(() => panel.querySelector('#stx-amount')?.focus(), 140);
      }
    },
  });
}

function openCategoryBudgetSheet(budget) {
  if (!budget || !budget.id) return;
  openSheet({
    title: `Presupuesto: ${budget.category}`,
    subtitle: `Gastado esta semana: ${formatMXN(budget.spent || 0)}`,
    bodyHtml: `
      <form id="sheet-budget-form" class="ios-form">
        <div class="field-group">
          <label class="field-label" for="sb-limit">Límite semanal (MXN)</label>
          <input
            id="sb-limit"
            name="weekly_limit"
            type="number"
            inputmode="decimal"
            class="ios-input tabular-nums"
            min="0"
            step="50"
            value="${escapeHtml(budget.weekly_limit ?? 0)}"
            required
          />
        </div>
        <div class="sheet-actions">
          <button type="submit" class="btn-coral">Guardar límite</button>
        </div>
      </form>
    `,
    onMount(panel, close) {
      panel.querySelector('#sheet-budget-form')?.addEventListener('submit', async (e) => {
        e.preventDefault();
        const fd = new FormData(e.currentTarget);
        const val = Number(fd.get('weekly_limit') || 0);
        if (!Number.isFinite(val) || val < 0) return;
        try {
          await api.updateBudget(budget.id, { weekly_limit: val });
          await refreshFinance();
          close();
        } catch {
          // handled
        }
      });
    },
  });
}

function getFilteredTransactions() {
  const f = store.filters.transactions;
  return [...(store.transactions || [])]
    .filter((tx) => {
      if (f.type !== 'all' && tx.type !== f.type) return false;
      return true;
    })
    .sort((a, b) => {
      const d = String(b.tx_date || '').localeCompare(String(a.tx_date || ''));
      if (d !== 0) return d;
      return Number(b.id || 0) - Number(a.id || 0);
    });
}

export function renderFinance(container) {
  const fin = store.finance || {};
  const profile = getActiveProfile();
  const transactions = getFilteredTransactions();
  const txFilterType = store.filters.transactions.type || 'all';

  const weekRangeLabel = fin.week_range_label || 'Semana actual (Lun–Dom)';
  const weeklySalary = Number(fin.weekly_salary ?? profile.weekly_salary ?? 2500);
  const weeklyLimit = Number(fin.weekly_budget_limit ?? profile.weekly_budget_limit ?? 1500);
  const weeklySavingsGoal = Number(fin.weekly_savings_goal ?? profile.weekly_savings_goal ?? 500);

  const weekIncome = Number(fin.week_income ?? 0);
  const weekExpense = Number(fin.week_expense ?? 0);
  const budgetRemaining = Number(fin.budget_remaining ?? weeklyLimit - weekExpense);
  const budgetUsedPct = Number(
    fin.budget_used_pct ?? (weeklyLimit > 0 ? Math.round((weekExpense / weeklyLimit) * 1000) / 10 : 0)
  );
  const dailySafeSpend = Number(fin.daily_safe_spend ?? 0);
  const projectedSavings = Number(fin.projected_weekly_savings ?? fin.net_weekly_savings ?? 0);
  const hormigaCurrent = Number(fin.hormiga_current ?? 0);
  const hormigaCount = Number(fin.hormiga_count ?? 0);

  const period = store.chartPeriod === 'monthly' ? 'monthly' : 'weekly';
  const flowSeries = Array.isArray(fin.flow?.[period]) ? fin.flow[period] : [];

  const byCategory = Array.isArray(fin.by_category) ? fin.by_category : [];
  const categoryBars = byCategory.map((c) => ({
    label: c.category,
    value: Number(c.spent || 0),
  }));

  const advisor = fin.advisor || { health_score: 75, status_label: 'Saludable', alerts: [] };
  const alerts = Array.isArray(advisor.alerts) ? advisor.alerts : [];
  const healthScore = Number(advisor.health_score ?? 75);

  const budgetsByCat = new Map((store.budgets || []).map((b) => [b.category, b]));
  const mergedBudgets = byCategory.map((c) => {
    const bObj = budgetsByCat.get(c.category);
    const limitVal = Number(bObj?.weekly_limit ?? c.weekly_limit ?? 0);
    const spentVal = Number(c.spent ?? 0);
    const pct = limitVal > 0 ? Math.round((spentVal / limitVal) * 100) : 0;
    return {
      id: bObj?.id ?? c.id,
      category: c.category,
      spent: spentVal,
      weekly_limit: limitVal,
      pct,
    };
  });

  const seg = store.financeSegment || 'summary';
  const segIndex = seg === 'transactions' ? 1 : seg === 'budgets' ? 2 : 0;

  const buildTxListHtml = () => {
    const filtered = getFilteredTransactions();
    return filtered.length === 0
      ? `<div class="unified-card empty-card">
           <p class="empty-title">Sin movimientos registrados</p>
           <p class="empty-sub">Toca "Registrar movimiento" para agregar uno.</p>
         </div>`
      : `<div class="unified-card">
           ${filtered
             .map((tx) => {
               const isIncome = tx.type === 'ingreso';
               const title = (tx.note || '').trim() || tx.category || 'Movimiento';
               const meta = `${formatDateShort(tx.tx_date)} · ${tx.category || 'Otros'}`;
               return `
                 <div class="list-row no-check is-interactive" data-tx-open="${tx.id}" role="button" tabindex="0">
                   <div class="row-content">
                     <div class="row-title truncate">${escapeHtml(title)}</div>
                     <div class="row-meta truncate">${escapeHtml(meta)}</div>
                   </div>
                   <div class="row-trailing">
                     <span class="row-amount tabular-nums ${isIncome ? 'income' : 'expense'}">
                       ${isIncome ? '+' : '−'}${escapeHtml(formatMXN(tx.amount).replace(' MXN', ''))}
                     </span>
                   </div>
                 </div>
               `;
             })
             .join('')}
         </div>`;
  };

  const buildFinanceSlotHtml = (activeSeg) => {
    const curPeriod = store.chartPeriod === 'monthly' ? 'monthly' : 'weekly';
    const curSeries = Array.isArray(fin.flow?.[curPeriod]) ? fin.flow[curPeriod] : [];
    const curTxType = store.filters.transactions.type || 'all';
    const curTxIdx = curTxType === 'gasto' ? 1 : curTxType === 'ingreso' ? 2 : 0;

    if (activeSeg === 'summary') {
      return `
        <div class="metric-grid-2">
          <div class="metric-tile">
            <span class="metric-label">Ingresos semana</span>
            <strong class="metric-value is-positive tabular-nums truncate">${escapeHtml(formatMXN(weekIncome || weeklySalary))}</strong>
            <span class="metric-sub truncate">Base: ${escapeHtml(formatMXN(weeklySalary))}</span>
          </div>
          <div class="metric-tile">
            <span class="metric-label">Gastos semana</span>
            <strong class="metric-value is-accent tabular-nums truncate">${escapeHtml(formatMXN(weekExpense))}</strong>
            <span class="metric-sub truncate">Límite: ${escapeHtml(formatMXN(weeklyLimit))}</span>
          </div>
          <div class="metric-tile">
            <span class="metric-label">Ahorro proyectado</span>
            <strong class="metric-value tabular-nums truncate">${escapeHtml(formatMXN(projectedSavings))}</strong>
            <span class="metric-sub truncate">Meta: ${escapeHtml(formatMXN(weeklySavingsGoal))}</span>
          </div>
          <div class="metric-tile">
            <span class="metric-label">Gasto hormiga</span>
            <strong class="metric-value tabular-nums truncate">${escapeHtml(formatMXN(hormigaCurrent))}</strong>
            <span class="metric-sub truncate">${hormigaCount} movimientos</span>
          </div>
        </div>

        <button type="button" class="add-row-card" id="finance-quick-add-btn">
          <span class="add-row-icon" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </span>
          <span class="add-row-label">Registrar movimiento</span>
        </button>

        <div class="section-kicker">Asesor inteligente semanal · Salud ${healthScore}/100</div>
        <div class="unified-card">
          ${
            alerts.length === 0
              ? `<div class="empty-card"><p class="empty-sub">Tus finanzas semanales están en orden.</p></div>`
              : alerts
                  .slice(0, 4)
                  .map((al) => {
                    const sev = al.severity || 'info';
                    const dotColor =
                      sev === 'danger' ? '#D9383A' : sev === 'warning' ? '#F59E0B' : sev === 'success' ? '#16A34A' : '#8E8E93';
                    return `
                      <div class="advisor-alert-row">
                        <span class="advisor-dot" style="background:${dotColor};" aria-hidden="true"></span>
                        <div class="advisor-text">
                          <strong>${escapeHtml(al.title || 'Diagnóstico')}</strong>
                          ${al.message ? `<div style="color:var(--text-secondary);margin-top:2px;">${escapeHtml(al.message)}</div>` : ''}
                        </div>
                      </div>
                    `;
                  })
                  .join('')
          }
        </div>

        <div class="section-kicker">Evolución en MXN</div>
        <article class="unified-card card-padded">
          <div class="segmented-control cols-2" id="finance-period-ctrl" style="--seg-index:${curPeriod === 'monthly' ? 1 : 0};margin-bottom:14px;">
            <div class="segmented-indicator" aria-hidden="true"></div>
            <button type="button" class="segmented-btn ${curPeriod === 'weekly' ? 'active' : ''}" data-chart-period="weekly">Semanal</button>
            <button type="button" class="segmented-btn ${curPeriod === 'monthly' ? 'active' : ''}" data-chart-period="monthly">Mensual</button>
          </div>
          <div id="finance-flow-chart-wrap">
            ${renderWeeklyFlowChart(curSeries, { primaryLabel: 'Ingresos', secondaryLabel: 'Gastos' })}
          </div>
        </article>
      `;
    }

    if (activeSeg === 'transactions') {
      return `
        <button type="button" class="add-row-card" id="finance-quick-add-btn">
          <span class="add-row-icon" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round">
              <line x1="12" y1="5" x2="12" y2="19" />
              <line x1="5" y1="12" x2="19" y2="12" />
            </svg>
          </span>
          <span class="add-row-label">Registrar movimiento</span>
        </button>

        <div class="segmented-control" id="finance-tx-type-ctrl" style="--seg-index:${curTxIdx};margin-bottom:14px;">
          <div class="segmented-indicator" aria-hidden="true"></div>
          <button type="button" class="segmented-btn ${curTxType === 'all' ? 'active' : ''}" data-tx-type-filter="all">Todos</button>
          <button type="button" class="segmented-btn ${curTxType === 'gasto' ? 'active' : ''}" data-tx-type-filter="gasto">Gastos</button>
          <button type="button" class="segmented-btn ${curTxType === 'ingreso' ? 'active' : ''}" data-tx-type-filter="ingreso">Ingresos</button>
        </div>

        <div id="finance-tx-list-slot">
          ${buildTxListHtml()}
        </div>
      `;
    }

    return `
      <div class="section-kicker">Esquema semanal MXN</div>
      <article class="unified-card card-padded">
        <form id="finance-weekly-config-form" class="ios-form">
          <div class="field-group">
            <label class="field-label" for="fw-salary">Salario semanal (MXN)</label>
            <input id="fw-salary" name="weekly_salary" type="number" inputmode="decimal" class="ios-input tabular-nums" value="${escapeHtml(weeklySalary)}" min="0" step="50" />
          </div>
          <div class="form-grid-2">
            <div class="field-group">
              <label class="field-label" for="fw-limit">Límite semanal</label>
              <input id="fw-limit" name="weekly_budget_limit" type="number" inputmode="decimal" class="ios-input tabular-nums" value="${escapeHtml(weeklyLimit)}" min="100" step="50" />
            </div>
            <div class="field-group">
              <label class="field-label" for="fw-savings">Meta ahorro</label>
              <input id="fw-savings" name="weekly_savings_goal" type="number" inputmode="decimal" class="ios-input tabular-nums" value="${escapeHtml(weeklySavingsGoal)}" min="0" step="50" />
            </div>
          </div>
          <button type="submit" class="btn-coral">Guardar esquema semanal</button>
        </form>
      </article>

      ${
        categoryBars.length > 0
          ? `
            <div class="section-kicker">Gastos por categoría</div>
            <article class="unified-card card-padded">
              ${renderEmeraldBarChart(categoryBars, {
                valueFormatter: (v) => `$${Math.round(v).toLocaleString('en-US')}`,
                accent: 'coral',
                height: 190,
              })}
            </article>
          `
          : ''
      }

      <div class="section-kicker">Límites por categoría (toca para editar)</div>
      <div class="unified-card">
        ${
          mergedBudgets.length === 0
            ? `<div class="empty-card"><p class="empty-sub">No hay presupuestos configurados.</p></div>`
            : mergedBudgets
                .map(
                  (b) => `
                    <div class="budget-row" data-budget-open="${b.id || ''}" role="button" tabindex="0">
                      <div class="budget-row-top">
                        <span class="budget-cat-name truncate">${escapeHtml(b.category)}</span>
                        <span class="budget-amounts tabular-nums">
                          <strong>${escapeHtml(formatMXN(b.spent).replace(' MXN', ''))}</strong> / ${escapeHtml(formatMXN(b.weekly_limit).replace(' MXN', ''))}
                        </span>
                      </div>
                      ${renderBudgetProgressBar(b.pct, '#D9383A')}
                    </div>
                  `
                )
                .join('')
        }
      </div>
    `;
  };

  container.innerHTML = `
    <div class="finance-view">
      <header class="ios-header">
        <div class="ios-header-copy">
          <p class="ios-date truncate">${escapeHtml(weekRangeLabel)}</p>
          <h1 class="ios-title truncate">Finanzas</h1>
        </div>
      </header>

      <section class="progress-card" aria-label="Resumen de presupuesto semanal">
        ${renderCompactProgressRing(budgetUsedPct, {
          accent: budgetUsedPct >= 100 ? '#D9383A' : budgetUsedPct >= 80 ? '#F59E0B' : '#D9383A',
        })}
        <div class="progress-copy">
          <h2 class="progress-title truncate tabular-nums">${escapeHtml(formatMXN(budgetRemaining))} disponible</h2>
          <p class="progress-sub truncate tabular-nums">Tope diario: ${escapeHtml(formatMXN(dailySafeSpend))} · Salud ${healthScore}/100</p>
        </div>
      </section>

      <div class="segmented-control" id="finance-seg-ctrl" role="tablist" aria-label="Secciones financieras" style="--seg-index:${segIndex};">
        <div class="segmented-indicator" aria-hidden="true"></div>
        <button type="button" class="segmented-btn ${seg === 'summary' ? 'active' : ''}" data-fin-seg="summary">Resumen</button>
        <button type="button" class="segmented-btn ${seg === 'transactions' ? 'active' : ''}" data-fin-seg="transactions">Movimientos</button>
        <button type="button" class="segmented-btn ${seg === 'budgets' ? 'active' : ''}" data-fin-seg="budgets">Límites</button>
      </div>

      <div id="finance-slot">
        ${buildFinanceSlotHtml(seg)}
      </div>
    </div>
  `;

  const finSlot = container.querySelector('#finance-slot');
  const finSegCtrl = container.querySelector('#finance-seg-ctrl');

  const bindTxRows = (rootEl) => {
    rootEl.querySelectorAll('[data-tx-open]').forEach((el) => {
      const open = () => {
        const id = Number(el.getAttribute('data-tx-open'));
        const tx = (store.transactions || []).find((t) => Number(t.id) === id);
        if (tx) openTransactionSheet(tx);
      };
      el.addEventListener('click', open);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      });
    });
  };

  const bindFinanceSlot = () => {
    if (!finSlot) return;

    finSlot.querySelector('#finance-quick-add-btn')?.addEventListener('click', () => {
      openTransactionSheet(null);
    });

    const periodCtrl = finSlot.querySelector('#finance-period-ctrl');
    const chartWrap = finSlot.querySelector('#finance-flow-chart-wrap');
    finSlot.querySelectorAll('[data-chart-period]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const p = btn.getAttribute('data-chart-period');
        if (!p || store.chartPeriod === p) return;
        store.chartPeriod = p;
        periodCtrl?.style.setProperty('--seg-index', p === 'monthly' ? '1' : '0');
        finSlot.querySelectorAll('[data-chart-period]').forEach((b) => b.classList.toggle('active', b === btn));
        if (chartWrap) {
          const nextSeries = Array.isArray(fin.flow?.[p]) ? fin.flow[p] : [];
          chartWrap.innerHTML = renderWeeklyFlowChart(nextSeries, {
            primaryLabel: 'Ingresos',
            secondaryLabel: 'Gastos',
          });
          triggerClassAnim(chartWrap, 'panel-swap-in', 260);
        }
      });
    });

    const txTypeCtrl = finSlot.querySelector('#finance-tx-type-ctrl');
    const txListSlot = finSlot.querySelector('#finance-tx-list-slot');
    finSlot.querySelectorAll('[data-tx-type-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const nextType = btn.getAttribute('data-tx-type-filter') || 'all';
        if (store.filters.transactions.type === nextType) return;
        store.filters.transactions.type = nextType;
        const idx = nextType === 'gasto' ? 1 : nextType === 'ingreso' ? 2 : 0;
        txTypeCtrl?.style.setProperty('--seg-index', String(idx));
        finSlot.querySelectorAll('[data-tx-type-filter]').forEach((b) => b.classList.toggle('active', b === btn));
        if (txListSlot) {
          txListSlot.innerHTML = buildTxListHtml();
          triggerClassAnim(txListSlot, 'panel-swap-in', 260);
          bindTxRows(txListSlot);
        }
      });
    });

    bindTxRows(finSlot);

    finSlot.querySelector('#finance-weekly-config-form')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const fd = new FormData(e.currentTarget);
      try {
        await api.updateBudgetLimit({
          weekly_salary: Number(fd.get('weekly_salary') || 2500),
          weekly_budget_limit: Number(fd.get('weekly_budget_limit') || 1500),
          weekly_savings_goal: Number(fd.get('weekly_savings_goal') || 500),
        });
        await refreshFinance();
      } catch {
        // handled
      }
    });

    finSlot.querySelectorAll('[data-budget-open]').forEach((el) => {
      const open = () => {
        const id = Number(el.getAttribute('data-budget-open'));
        if (!id) return;
        const b = mergedBudgets.find((item) => Number(item.id) === id);
        if (b) openCategoryBudgetSheet(b);
      };
      el.addEventListener('click', open);
      el.addEventListener('keydown', (e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          open();
        }
      });
    });
  };

  container.querySelectorAll('[data-fin-seg]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const next = btn.getAttribute('data-fin-seg');
      if (!next || store.financeSegment === next) return;
      store.financeSegment = next;
      const idx = next === 'transactions' ? 1 : next === 'budgets' ? 2 : 0;
      finSegCtrl?.style.setProperty('--seg-index', String(idx));
      container.querySelectorAll('[data-fin-seg]').forEach((b) => b.classList.toggle('active', b === btn));
      if (finSlot) {
        finSlot.innerHTML = buildFinanceSlotHtml(next);
        triggerClassAnim(finSlot, 'panel-swap-in', 260);
        bindFinanceSlot();
      }
    });
  });

  bindFinanceSlot();
}
