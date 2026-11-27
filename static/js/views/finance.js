/**
 * Life OS — Vista "Asesor Financiero Semanal" (Lun–Dom · MXN · 100% inline editable)
 */

import { api, escapeHtml, showToast, todayIso } from '/js/api.js';
import { store, setChartPeriod, refreshFinance, getActiveProfile } from '/js/state.js';
import {
  formatMXN,
  renderWeeklyFlowChart,
  renderEmeraldBarChart,
  renderBudgetProgressBar,
} from '/js/dataviz.js';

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

let quickTxType = 'gasto';

function getFilteredTransactions() {
  const f = store.filters.transactions;
  const q = (f.query || '').trim().toLowerCase();

  return [...(store.transactions || [])]
    .filter((tx) => {
      if (f.type !== 'all' && tx.type !== f.type) return false;
      if (f.category !== 'all' && tx.category !== f.category) return false;
      if (q) {
        const hay = `${tx.note || ''} ${tx.category || ''} ${tx.type || ''} ${tx.amount || ''} ${tx.tx_date || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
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
  const f = store.filters.transactions;

  const weekRangeLabel = fin.week_range_label || 'Semana actual (Lun–Dom)';
  const weeklySalary = Number(fin.weekly_salary ?? profile.weekly_salary ?? 2500);
  const weeklyLimit = Number(fin.weekly_budget_limit ?? profile.weekly_budget_limit ?? 1500);
  const weeklySavingsGoal = Number(fin.weekly_savings_goal ?? profile.weekly_savings_goal ?? 500);

  const weekExpense = Number(fin.week_expense ?? 0);
  const balance = Number(fin.balance ?? 0);
  const budgetRemaining = Number(fin.budget_remaining ?? weeklyLimit - weekExpense);
  const budgetUsedPct = Number(
    fin.budget_used_pct ?? (weeklyLimit > 0 ? Math.round((weekExpense / weeklyLimit) * 1000) / 10 : 0)
  );
  const dailySafeSpend = Number(fin.daily_safe_spend ?? 0);
  const projectedSavings = Number(fin.projected_weekly_savings ?? fin.net_weekly_savings ?? 0);
  const savingsGoalPct = Number(
    fin.savings_goal_pct ?? (weeklySavingsGoal > 0 ? Math.round((Math.max(0, projectedSavings) / weeklySavingsGoal) * 1000) / 10 : 0)
  );

  const hormigaCurrent = Number(fin.hormiga_current ?? 0);
  const hormigaDelta = Number(fin.hormiga_delta_pct ?? 0);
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
  const healthLabel = advisor.status_label || 'Saludable';
  const healthCls = healthScore >= 75 ? 'healthy' : healthScore >= 50 ? 'warning' : 'danger';

  const budgetsByCat = new Map((store.budgets || []).map((b) => [b.category, b]));
  const mergedBudgets =
    byCategory.length > 0
      ? byCategory.map((c) => ({
          id: c.id ?? budgetsByCat.get(c.category)?.id ?? null,
          category: c.category,
          spent: Number(c.spent || 0),
          weekly_limit: Number(
            c.weekly_limit ?? budgetsByCat.get(c.category)?.weekly_limit ?? 0
          ),
          pct: Number(c.pct || 0),
          color: c.color || budgetsByCat.get(c.category)?.color || '#10b981',
        }))
      : (store.budgets || []).map((b) => ({
          id: b.id,
          category: b.category,
          spent: 0,
          weekly_limit: Number(b.weekly_limit || 0),
          pct: 0,
          color: b.color || '#10b981',
        }));

  container.innerHTML = `
    <div class="finance-view">
      <!-- Week Header Strip -->
      <div class="section-header">
        <div>
          <span class="eyebrow">ESQUEMA SEMANAL · MXN</span>
          <h2 class="card-title" style="font-size:1.25rem;">Asesor Financiero Semanal</h2>
        </div>
        <span class="badge badge-emerald tabular-nums">Semana actual: ${escapeHtml(weekRangeLabel)}</span>
      </div>

      <!-- 4 Weekly KPI Cards -->
      <div class="weekly-kpi-grid">
        <article class="kpi-card">
          <span class="kpi-label">Disponible esta semana</span>
          <strong class="kpi-value tabular-nums ${budgetRemaining < 0 ? 'text-danger' : 'text-emerald'}">
            ${escapeHtml(formatMXN(budgetRemaining))}
          </strong>
          <span class="kpi-sub tabular-nums">~${escapeHtml(formatMXN(dailySafeSpend))}/día hasta el domingo</span>
        </article>

        <article class="kpi-card">
          <span class="kpi-label">Gastado (Lun–Dom)</span>
          <strong class="kpi-value tabular-nums">${escapeHtml(formatMXN(weekExpense))}</strong>
          <span class="kpi-sub tabular-nums">${budgetUsedPct.toFixed(1)}% de tu límite semanal</span>
        </article>

        <article class="kpi-card">
          <span class="kpi-label">Ahorro Semanal Proyectado</span>
          <strong class="kpi-value tabular-nums ${projectedSavings >= weeklySavingsGoal ? 'text-emerald' : 'text-amber'}">
            ${escapeHtml(formatMXN(projectedSavings))}
          </strong>
          <span class="kpi-sub tabular-nums">${savingsGoalPct.toFixed(0)}% de tu meta semanal</span>
        </article>

        <article class="kpi-card">
          <span class="kpi-label">Balance Acumulado</span>
          <strong class="kpi-value tabular-nums">${escapeHtml(formatMXN(balance))}</strong>
          <span class="kpi-sub tabular-nums">Salario semanal: ${escapeHtml(formatMXN(weeklySalary))}</span>
        </article>
      </div>

      <!-- Quick-Add Movimiento Bar -->
      <article class="card">
        <div class="card-header">
          <div>
            <span class="eyebrow">REGISTRO RÁPIDO MXN</span>
            <h2 class="card-title">Agregar Gasto o Ingreso</h2>
          </div>
          <div class="tx-type-toggle" role="group" aria-label="Tipo de movimiento">
            <button
              type="button"
              class="tx-type-btn gasto ${quickTxType === 'gasto' ? 'active' : ''}"
              data-quick-tx-type="gasto"
            >− Gasto</button>
            <button
              type="button"
              class="tx-type-btn ingreso ${quickTxType === 'ingreso' ? 'active' : ''}"
              data-quick-tx-type="ingreso"
            >+ Ingreso</button>
          </div>
        </div>

        <form class="quick-tx-bar" id="finance-quick-tx-form">
          <input type="hidden" name="type" value="${escapeHtml(quickTxType)}" id="quick-tx-type-input" />
          <div class="tx-amount-input-wrap">
            <span class="tx-currency-prefix">$</span>
            <input
              type="number"
              name="amount"
              class="input tabular-nums"
              placeholder="0.00"
              min="0.01"
              step="0.01"
              required
              aria-label="Monto en MXN"
            />
            <span class="tx-currency-suffix">MXN</span>
          </div>

          <select name="category" class="select" id="quick-tx-category" aria-label="Categoría">
            ${TX_CATEGORIES.map(
              (c) =>
                `<option value="${escapeHtml(c)}" ${(quickTxType === 'ingreso' ? c === 'Salario' : c === 'Comida') ? 'selected' : ''}>${escapeHtml(c)}</option>`
            ).join('')}
          </select>

          <input
            type="date"
            name="tx_date"
            class="input tabular-nums"
            value="${todayIso()}"
            required
            aria-label="Fecha del movimiento"
          />

          <input
            type="text"
            name="note"
            class="input"
            style="flex:2 1 190px;"
            placeholder="Concepto o nota (ej. Café, Supermercado, Nómina semanal...)"
            autocomplete="off"
          />

          <button type="submit" class="btn btn-primary">+ Guardar</button>
        </form>
      </article>

      <!-- Configuración Semanal Inline (Editable al instante) -->
      <article class="card">
        <div class="card-header">
          <div>
            <span class="eyebrow">CONFIGURACIÓN SEMANAL · EDITABLE EN LÍNEA</span>
            <h2 class="card-title">Salario, Límite y Meta Semanal (MXN)</h2>
          </div>
          <span class="badge ${budgetUsedPct >= 95 ? 'badge-danger' : budgetUsedPct >= 75 ? 'badge-amber' : 'badge-emerald'} tabular-nums">
            ${budgetUsedPct.toFixed(1)}% del límite usado
          </span>
        </div>

        <div class="finance-budget-grid">
          <div class="finance-metric-box">
            <span class="metric-caption">Salario semanal (clic para editar)</span>
            <div class="inline-money-edit">
              <span>$</span>
              <input
                type="number"
                class="inline-editable money-input tabular-nums"
                id="input-weekly-salary"
                data-original="${escapeHtml(weeklySalary)}"
                value="${escapeHtml(weeklySalary)}"
                min="0"
                step="100"
                aria-label="Salario semanal MXN"
              />
              <span class="text-muted">MXN</span>
            </div>
            <span class="metric-sub">Gasto hormiga semanal (${hormigaCount}): <strong class="${hormigaDelta > 5 ? 'text-danger' : 'text-emerald'}">${escapeHtml(formatMXN(hormigaCurrent))}</strong> (${hormigaDelta >= 0 ? '+' : ''}${hormigaDelta.toFixed(0)}%)</span>
          </div>

          <div class="finance-metric-box">
            <span class="metric-caption">Límite de gasto semanal</span>
            <div class="inline-money-edit">
              <span>$</span>
              <input
                type="number"
                class="inline-editable money-input tabular-nums"
                id="input-weekly-budget-limit"
                data-original="${escapeHtml(weeklyLimit)}"
                value="${escapeHtml(weeklyLimit)}"
                min="100"
                step="50"
                aria-label="Límite de gasto semanal MXN"
              />
              <span class="text-muted">MXN</span>
            </div>
            <div class="metric-sub tabular-nums">
              Restante: <strong class="${budgetRemaining < 0 ? 'text-danger' : 'text-emerald'}">${escapeHtml(formatMXN(budgetRemaining))}</strong>
            </div>
            ${renderBudgetProgressBar(budgetUsedPct, '#10b981')}
          </div>

          <div class="finance-metric-box">
            <span class="metric-caption">Meta de ahorro semanal</span>
            <div class="inline-money-edit">
              <span>$</span>
              <input
                type="number"
                class="inline-editable money-input tabular-nums"
                id="input-weekly-savings-goal"
                data-original="${escapeHtml(weeklySavingsGoal)}"
                value="${escapeHtml(weeklySavingsGoal)}"
                min="0"
                step="50"
                aria-label="Meta de ahorro semanal MXN"
              />
              <span class="text-muted">MXN</span>
            </div>
            <div class="metric-sub tabular-nums">
              Proyectado: <strong class="text-emerald">${escapeHtml(formatMXN(projectedSavings))}</strong> (${savingsGoalPct.toFixed(0)}%)
            </div>
            ${renderBudgetProgressBar(savingsGoalPct, '#10b981', { isGoal: true })}
          </div>
        </div>
      </article>

      <!-- Dark Minimalist Charts Row -->
      <div class="charts-row">
        <article class="card">
          <div class="card-header">
            <div>
              <span class="eyebrow">EVOLUCIÓN MXN</span>
              <h2 class="card-title">Flujo Semanal (Ingresos vs. Gastos)</h2>
            </div>
            <div class="chart-period-pills" role="group" aria-label="Periodo del gráfico">
              <button
                type="button"
                class="chart-pill-btn ${period === 'weekly' ? 'active' : ''}"
                data-chart-period="weekly"
              >Semanal</button>
              <button
                type="button"
                class="chart-pill-btn ${period === 'monthly' ? 'active' : ''}"
                data-chart-period="monthly"
              >Mensual</button>
            </div>
          </div>
          ${renderWeeklyFlowChart(flowSeries, {
            primaryLabel: 'Ingresos',
            secondaryLabel: 'Gastos',
          })}
        </article>

        <article class="card">
          <div class="card-header">
            <div>
              <span class="eyebrow">ESTA SEMANA</span>
              <h2 class="card-title">Gastos por Categoría</h2>
            </div>
            <span class="badge badge-muted tabular-nums">${escapeHtml(formatMXN(weekExpense))}</span>
          </div>
          ${renderEmeraldBarChart(categoryBars, {
            valueFormatter: (v) => `$${Math.round(v).toLocaleString('en-US')}`,
            accent: 'emerald',
          })}
        </article>
      </div>

      <!-- Asesor Inteligente Semanal + Presupuestos Semanales por Categoría -->
      <div class="summary-grid">
        <article class="card advisor-card">
          <div class="card-header" style="margin-bottom:0;">
            <div>
              <span class="eyebrow">DIAGNÓSTICO AUTOMÁTICO</span>
              <h2 class="card-title">Asesor Inteligente Semanal</h2>
            </div>
            <span class="health-score-badge ${healthCls}">
              Salud ${healthScore}/100 · ${escapeHtml(healthLabel)}
            </span>
          </div>

          <div class="advisor-alerts-list">
            ${
              alerts.length === 0
                ? `<div class="empty-state empty-state-sm"><p>Tus finanzas semanales están en orden. Agrega movimientos para ver análisis.</p></div>`
                : alerts
                    .map((al) => {
                      const sev = al.severity || 'info';
                      const icon = sev === 'danger' ? '⚠' : sev === 'warning' ? '⚡' : sev === 'success' ? '✓' : '·';
                      return `
                        <div class="advisor-alert ${escapeHtml(sev)}">
                          <span class="advisor-alert-icon" aria-hidden="true">${icon}</span>
                          <div class="advisor-alert-body">
                            <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;">
                              <div class="advisor-alert-title">${escapeHtml(al.title || 'Diagnóstico')}</div>
                              ${al.metric ? `<span class="badge badge-muted tabular-nums">${escapeHtml(al.metric)}</span>` : ''}
                            </div>
                            <p class="advisor-alert-text">${escapeHtml(al.message || '')}</p>
                          </div>
                        </div>
                      `;
                    })
                    .join('')
            }
          </div>
        </article>

        <article class="card">
          <div class="card-header">
            <div>
              <span class="eyebrow">LÍMITES SEMANALES POR CATEGORÍA</span>
              <h2 class="card-title">Presupuestos Semanales (Editables)</h2>
            </div>
            <span class="form-hint">Clic en el límite para editar</span>
          </div>

          <div class="budgets-list">
            ${
              mergedBudgets.length === 0
                ? `<div class="empty-state empty-state-sm"><p>No hay presupuestos configurados.</p></div>`
                : mergedBudgets
                    .map(
                      (b) => `
                        <div class="budget-bar-row">
                          <div class="budget-bar-header">
                            <div class="budget-cat-name">
                              <span class="dot" style="background:${escapeHtml(b.color || '#10b981')}"></span>
                              <span>${escapeHtml(b.category)}</span>
                              <span class="badge ${b.pct >= 100 ? 'badge-danger' : b.pct >= 75 ? 'badge-amber' : 'badge-muted'} tabular-nums">
                                ${b.pct.toFixed(0)}%
                              </span>
                            </div>
                            <div class="budget-limit-edit tabular-nums">
                              <strong>${escapeHtml(formatMXN(b.spent))}</strong>
                              <span>/ $</span>
                              ${
                                b.id
                                  ? `<input
                                      type="number"
                                      class="inline-editable budget-limit-input"
                                      data-budget-id="${b.id}"
                                      data-original="${escapeHtml(b.weekly_limit)}"
                                      value="${escapeHtml(b.weekly_limit)}"
                                      min="0"
                                      step="50"
                                      aria-label="Límite semanal para ${escapeHtml(b.category)}"
                                    />`
                                  : `<span>${escapeHtml(b.weekly_limit)}</span>`
                              }
                            </div>
                          </div>
                          ${renderBudgetProgressBar(b.pct, '#10b981')}
                        </div>
                      `
                    )
                    .join('')
            }
          </div>
        </article>
      </div>

      <!-- Full Editable Transactions History -->
      <article class="card card-flush">
        <div class="card-header">
          <div>
            <span class="eyebrow">HISTORIAL COMPLETO · 100% EDITABLE EN LÍNEA</span>
            <h2 class="card-title">Transacciones (${transactions.length})</h2>
          </div>

          <div class="filter-controls">
            <div class="tabs" role="tablist">
              <button type="button" class="tab-btn ${f.type === 'all' ? 'active' : ''}" data-tx-filter-type="all">Todos</button>
              <button type="button" class="tab-btn ${f.type === 'gasto' ? 'active' : ''}" data-tx-filter-type="gasto">Gastos</button>
              <button type="button" class="tab-btn ${f.type === 'ingreso' ? 'active' : ''}" data-tx-filter-type="ingreso">Ingresos</button>
            </div>

            <select id="tx-filter-category" class="select" aria-label="Filtrar por categoría">
              <option value="all" ${f.category === 'all' ? 'selected' : ''}>Categoría: Todas</option>
              ${TX_CATEGORIES.map(
                (c) => `<option value="${escapeHtml(c)}" ${f.category === c ? 'selected' : ''}>${escapeHtml(c)}</option>`
              ).join('')}
            </select>

            <input
              type="search"
              id="tx-filter-query"
              class="input filter-search"
              placeholder="Filtrar nota o categoría..."
              value="${escapeHtml(f.query || '')}"
              aria-label="Filtrar transacciones"
            />
          </div>
        </div>

        <div class="table-wrap">
          <table class="data-table tx-table">
            <thead>
              <tr>
                <th style="width:12%;">Tipo</th>
                <th style="width:30%;">Concepto / Nota</th>
                <th style="width:17%;">Categoría</th>
                <th style="width:16%;">Fecha</th>
                <th style="width:18%;text-align:right;">Monto (MXN)</th>
                <th style="width:7%;text-align:center;"></th>
              </tr>
            </thead>
            <tbody>
              ${
                transactions.length === 0
                  ? `<tr><td colspan="6" class="text-muted" style="text-align:center;padding:28px;">No hay transacciones que coincidan con tus filtros.</td></tr>`
                  : transactions
                      .map((tx) => {
                        const isIncome = tx.type === 'ingreso';
                        return `
                          <tr class="tx-row" data-tx-id="${tx.id}">
                            <td>
                              <select
                                class="inline-select"
                                style="font-weight:700;color:${isIncome ? '#34d399' : '#f87171'};"
                                data-tx-field="type"
                                data-tx-id="${tx.id}"
                                aria-label="Tipo de transacción"
                              >
                                <option value="gasto" ${!isIncome ? 'selected' : ''}>Gasto</option>
                                <option value="ingreso" ${isIncome ? 'selected' : ''}>Ingreso</option>
                              </select>
                            </td>
                            <td>
                              <input
                                type="text"
                                class="inline-editable"
                                style="width:100%;font-weight:500;"
                                data-tx-field="note"
                                data-tx-id="${tx.id}"
                                data-original="${escapeHtml(tx.note || '')}"
                                value="${escapeHtml(tx.note || '')}"
                                placeholder="Sin nota..."
                                aria-label="Nota del movimiento"
                              />
                            </td>
                            <td>
                              <select
                                class="inline-select"
                                data-tx-field="category"
                                data-tx-id="${tx.id}"
                                aria-label="Categoría del movimiento"
                              >
                                ${TX_CATEGORIES.map(
                                  (cat) =>
                                    `<option value="${escapeHtml(cat)}" ${tx.category === cat ? 'selected' : ''}>${escapeHtml(cat)}</option>`
                                ).join('')}
                              </select>
                            </td>
                            <td>
                              <input
                                type="date"
                                class="inline-editable tabular-nums"
                                data-tx-field="tx_date"
                                data-tx-id="${tx.id}"
                                data-original="${escapeHtml(tx.tx_date || '')}"
                                value="${escapeHtml(tx.tx_date || '')}"
                                aria-label="Fecha del movimiento"
                              />
                            </td>
                            <td style="text-align:right;">
                              <div style="display:inline-flex;align-items:center;gap:2px;">
                                <span class="tx-amount ${isIncome ? 'ingreso' : 'gasto'}">${isIncome ? '+' : '−'}$</span>
                                <input
                                  type="number"
                                  class="inline-editable tx-amount ${isIncome ? 'ingreso' : 'gasto'}"
                                  style="width:100px;text-align:right;"
                                  data-tx-field="amount"
                                  data-tx-id="${tx.id}"
                                  data-original="${escapeHtml(tx.amount)}"
                                  value="${escapeHtml(tx.amount)}"
                                  min="0.01"
                                  step="0.01"
                                  aria-label="Monto en MXN"
                                />
                              </div>
                            </td>
                            <td style="text-align:center;">
                              <button
                                type="button"
                                class="btn btn-danger btn-icon btn-xs"
                                data-tx-delete="${tx.id}"
                                title="Eliminar transacción"
                                aria-label="Eliminar transacción"
                              >✕</button>
                            </td>
                          </tr>
                        `;
                      })
                      .join('')
              }
            </tbody>
          </table>
        </div>
      </article>
    </div>
  `;

  bindFinanceEvents(container);
}

function bindFinanceEvents(container) {
  container.querySelectorAll('[data-quick-tx-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      quickTxType = btn.getAttribute('data-quick-tx-type') || 'gasto';
      const hidden = container.querySelector('#quick-tx-type-input');
      if (hidden) hidden.value = quickTxType;
      const catSelect = container.querySelector('#quick-tx-category');
      if (catSelect) {
        catSelect.value = quickTxType === 'ingreso' ? 'Salario' : 'Comida';
      }
      container.querySelectorAll('[data-quick-tx-type]').forEach((b) => {
        b.classList.toggle('active', b.getAttribute('data-quick-tx-type') === quickTxType);
      });
    });
  });

  const form = container.querySelector('#finance-quick-tx-form');
  form?.addEventListener('submit', async (e) => {
    e.preventDefault();
    const fd = new FormData(form);
    const amount = Number(fd.get('amount') || 0);
    if (!Number.isFinite(amount) || amount <= 0) {
      showToast('Ingresa un monto mayor a $0 MXN', 'warning');
      return;
    }
    const type = String(fd.get('type') || quickTxType || 'gasto');
    try {
      await api.createTransaction({
        type,
        amount,
        category: String(fd.get('category') || 'Otros'),
        tx_date: String(fd.get('tx_date') || todayIso()),
        note: String(fd.get('note') || '').trim(),
      });
      showToast(type === 'ingreso' ? 'Ingreso registrado en MXN ✓' : 'Gasto registrado · Asesor semanal actualizado', 'success');
      await refreshFinance();
    } catch {
      // handled
    }
  });

  const bindWeeklySetting = (selector, fieldName, label) => {
    const input = container.querySelector(selector);
    if (!input) return;
    const save = async () => {
      const original = input.getAttribute('data-original') || '';
      const val = Number(input.value);
      if (!Number.isFinite(val) || val < 0) {
        input.value = original;
        return;
      }
      if (String(val) === original) return;
      input.setAttribute('data-original', String(val));
      try {
        await api.updateBudgetLimit({ [fieldName]: val });
        showToast(`${label} actualizado a ${formatMXN(val)}`, 'success');
        await refreshFinance();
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
    input.addEventListener('blur', save);
  };

  bindWeeklySetting('#input-weekly-salary', 'weekly_salary', 'Salario semanal');
  bindWeeklySetting('#input-weekly-budget-limit', 'weekly_budget_limit', 'Límite semanal');
  bindWeeklySetting('#input-weekly-savings-goal', 'weekly_savings_goal', 'Meta semanal de ahorro');

  container.querySelectorAll('[data-chart-period]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.getAttribute('data-chart-period');
      if (p) setChartPeriod(p);
    });
  });

  container.querySelectorAll('[data-budget-id]').forEach((input) => {
    const id = Number(input.getAttribute('data-budget-id'));
    const save = async () => {
      const original = input.getAttribute('data-original') || '';
      const val = Number(input.value);
      if (!Number.isFinite(val) || val < 0) {
        input.value = original;
        return;
      }
      if (String(val) === original) return;
      input.setAttribute('data-original', String(val));
      try {
        await api.updateBudget(id, { weekly_limit: val });
        showToast('Límite semanal de categoría actualizado ✓', 'success');
        await refreshFinance();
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
    input.addEventListener('blur', save);
  });

  container.querySelectorAll('[data-tx-filter-type]').forEach((btn) => {
    btn.addEventListener('click', () => {
      store.filters.transactions.type = btn.getAttribute('data-tx-filter-type') || 'all';
      renderFinance(container);
    });
  });

  container.querySelector('#tx-filter-category')?.addEventListener('change', (e) => {
    store.filters.transactions.category = e.target.value;
    renderFinance(container);
  });

  container.querySelector('#tx-filter-query')?.addEventListener('input', (e) => {
    const pos = e.target.selectionStart;
    store.filters.transactions.query = e.target.value;
    renderFinance(container);
    const nextInput = container.querySelector('#tx-filter-query');
    if (nextInput) {
      nextInput.focus();
      if (typeof pos === 'number') nextInput.setSelectionRange(pos, pos);
    }
  });

  container.querySelectorAll('[data-tx-field]').forEach((el) => {
    const field = el.getAttribute('data-tx-field');
    const id = Number(el.getAttribute('data-tx-id'));

    const save = async () => {
      const original = el.getAttribute('data-original');
      const rawVal = el.value.trim();
      if (field === 'amount') {
        const num = Number(rawVal);
        if (!Number.isFinite(num) || num <= 0) {
          el.value = original || '';
          return;
        }
        if (original !== null && String(num) === original) return;
        el.setAttribute('data-original', String(num));
        try {
          await api.updateTransaction(id, { amount: num });
          showToast('Monto actualizado · Asesor recalculado', 'success');
          await refreshFinance();
        } catch {
          el.value = original || '';
          el.setAttribute('data-original', original || '');
        }
        return;
      }

      if (original !== null && rawVal === original) return;
      el.setAttribute('data-original', rawVal);
      try {
        await api.updateTransaction(id, { [field]: rawVal });
        showToast('Movimiento actualizado', 'success');
        await refreshFinance();
      } catch {
        if (original !== null) {
          el.value = original;
          el.setAttribute('data-original', original);
        }
      }
    };

    if (el.tagName === 'SELECT' || el.type === 'date') {
      el.addEventListener('change', save);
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
      el.addEventListener('blur', save);
    }
  });

  container.querySelectorAll('[data-tx-delete]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      const id = Number(btn.getAttribute('data-tx-delete'));
      try {
        await api.deleteTransaction(id);
        showToast('Movimiento eliminado', 'info');
        await refreshFinance();
      } catch {
        // handled
      }
    });
  });
}
