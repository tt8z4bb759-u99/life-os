/**
 * Life OS — Dark Minimalist Masculine SVG Data Visualizations
 * Pure offline ES6 module. Zero external dependencies. Matte black + Emerald accent.
 */

let _svgUid = 0;
function uid(prefix) {
  _svgUid += 1;
  return `${prefix}-${_svgUid}`;
}

function clamp(val, min = 0, max = 100) {
  const n = Number(val);
  if (!Number.isFinite(n)) return min;
  return Math.max(min, Math.min(max, n));
}

function escapeHtml(str) {
  return String(str ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function getLocalTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

/**
 * 1. Format MXN currency cleanly: "$1,200 MXN" or "$2,450.50 MXN".
 */
export function formatMXN(amount) {
  const num = Number(amount);
  if (!Number.isFinite(num)) return '$0 MXN';
  const abs = Math.abs(num);
  const hasCents = Math.abs(abs - Math.round(abs)) > 0.004;
  const formatted = abs.toLocaleString('en-US', {
    minimumFractionDigits: hasCents ? 2 : 0,
    maximumFractionDigits: hasCents ? 2 : 0,
  });
  return `${num < 0 ? '-' : ''}$${formatted} MXN`;
}

function formatAxisCompact(val) {
  const n = Number(val) || 0;
  const abs = Math.abs(n);
  if (abs >= 1000000) return `$${(n / 1000000).toFixed(1).replace(/\.0$/, '')}M`;
  if (abs >= 1000) return `$${(n / 1000).toFixed(1).replace(/\.0$/, '')}k`;
  return `$${Math.round(n)}`;
}

/**
 * Monotonic-safe Catmull-Rom to cubic-bezier path builder.
 */
function buildSmoothPath(points, baselineY) {
  if (!points || points.length === 0) return '';
  if (points.length === 1) return `M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`;
  const d = [`M ${points[0].x.toFixed(1)} ${points[0].y.toFixed(1)}`];
  for (let i = 0; i < points.length - 1; i += 1) {
    const p0 = points[Math.max(0, i - 1)];
    const p1 = points[i];
    const p2 = points[i + 1];
    const p3 = points[Math.min(points.length - 1, i + 2)];

    const cp1x = p1.x + (p2.x - p0.x) / 6;
    let cp1y = p1.y + (p2.y - p0.y) / 6;
    const cp2x = p2.x - (p3.x - p1.x) / 6;
    let cp2y = p2.y - (p3.y - p1.y) / 6;

    const minY = Math.min(p1.y, p2.y);
    const maxY = Math.max(p1.y, p2.y);
    cp1y = Math.min(baselineY, Math.max(minY - 10, Math.min(maxY + 10, cp1y)));
    cp2y = Math.min(baselineY, Math.max(minY - 10, Math.min(maxY + 10, cp2y)));

    d.push(
      `C ${cp1x.toFixed(1)} ${cp1y.toFixed(1)}, ${cp2x.toFixed(1)} ${cp2y.toFixed(1)}, ${p2.x.toFixed(1)} ${p2.y.toFixed(1)}`
    );
  }
  return d.join(' ');
}

/**
 * 2. Clean matte-dark vertical rounded-top bar chart with Emerald gradient.
 *    Handles 7-day performance scores OR weekly category expenses cleanly.
 */
export function renderEmeraldBarChart(
  items = [],
  { valueFormatter = null, maxVal = null, accent = 'emerald', height = 240 } = {}
) {
  const safeItems = Array.isArray(items) ? items : [];
  if (safeItems.length === 0) {
    return `
      <div class="empty-state empty-state-sm">
        <p>Sin datos registrados todavía para graficar.</p>
      </div>
    `;
  }

  const todayIso = getLocalTodayIso();
  const parsed = safeItems.map((it, idx) => {
    const rawLabel = String(it?.label ?? it?.category ?? it?.day ?? it?.name ?? `#${idx + 1}`);
    const val = Number(it?.value ?? it?.score ?? it?.spent ?? it?.amount ?? 0) || 0;
    const isToday =
      Boolean(it?.is_today) ||
      (it?.date && String(it.date).slice(0, 10) === todayIso);
    return {
      fullLabel: rawLabel,
      shortLabel: rawLabel.length > 8 ? `${rawLabel.slice(0, 7)}…` : rawLabel,
      val: Math.max(0, val),
      isToday,
      tasksDone: it?.tasks_done,
      routinesDone: it?.routines_done,
    };
  });

  // If items look like 7-day history with dates and none matched todayIso explicitly, highlight last
  let activeIdx = parsed.findIndex((p) => p.isToday);
  if (activeIdx === -1 && safeItems.length > 0 && safeItems[safeItems.length - 1]?.date) {
    activeIdx = safeItems.length - 1;
  }

  const highest = Math.max(...parsed.map((p) => p.val), 1);
  const ceiling =
    Number.isFinite(Number(maxVal)) && Number(maxVal) > 0
      ? Number(maxVal)
      : highest <= 100 && parsed.every((p) => p.val <= 100) && !valueFormatter
      ? 100
      : Math.ceil(highest / 100) * 100 || highest;

  const fmt =
    typeof valueFormatter === 'function'
      ? valueFormatter
      : (v) => (ceiling === 100 ? `${Math.round(v)}%` : formatAxisCompact(v));

  const vbW = 440;
  const vbH = Math.max(200, Number(height) || 240);
  const padL = 48;
  const padR = 16;
  const padT = 34;
  const padB = 36;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;

  const gradMain = uid('em-bar');
  const gradActive = uid('em-bar-active');

  const palettes = {
    emerald: { top: '#34d399', mid: '#10b981', bot: '#059669', hiTop: '#6ee7b7', hiBot: '#10b981' },
    slate: { top: '#94a3b8', mid: '#64748b', bot: '#475569', hiTop: '#34d399', hiBot: '#059669' },
    amber: { top: '#fbbf24', mid: '#f59e0b', bot: '#d97706', hiTop: '#fde68a', hiBot: '#f59e0b' },
  };
  const pal = palettes[accent] || palettes.emerald;

  const yTicks = [1, 0.5, 0];
  const gridMarkup = yTicks
    .map((ratio) => {
      const y = padT + plotH * (1 - ratio);
      const tickVal = ceiling * ratio;
      return `
        <line
          x1="${padL}"
          y1="${y.toFixed(1)}"
          x2="${vbW - padR}"
          y2="${y.toFixed(1)}"
          stroke="${ratio === 0 ? '#3f3f46' : '#27272a'}"
          stroke-width="1"
          ${ratio === 0 ? '' : 'stroke-dasharray="3 4"'}
        />
        <text
          x="${padL - 9}"
          y="${(y + 3.5).toFixed(1)}"
          text-anchor="end"
          fill="#71717a"
          font-size="10.5"
          style="font-variant-numeric: tabular-nums;"
        >${escapeHtml(fmt(tickVal))}</text>
      `;
    })
    .join('');

  const slotW = plotW / Math.max(parsed.length, 1);
  const barW = Math.min(28, Math.max(14, slotW * 0.46));

  const barsMarkup = parsed
    .map((item, idx) => {
      const cx = padL + slotW * idx + slotW / 2;
      const x = cx - barW / 2;
      const pct = clamp((item.val / ceiling) * 100, 0, 100);
      const barH = Math.max(item.val > 0 ? 6 : 2, (plotH * pct) / 100);
      const y = padT + plotH - barH;
      const r = Math.min(6, barW / 2, barH / 2);
      const isHi = idx === activeIdx;
      const formattedVal = fmt(item.val);

      const tipParts = [`${item.fullLabel}: ${formattedVal}`];
      if (item.tasksDone !== undefined) tipParts.push(`Tareas: ${item.tasksDone}`);
      if (item.routinesDone !== undefined) tipParts.push(`Rutinas: ${item.routinesDone}`);

      const pathD = `
        M ${x.toFixed(1)} ${(padT + plotH).toFixed(1)}
        L ${x.toFixed(1)} ${(y + r).toFixed(1)}
        Q ${x.toFixed(1)} ${y.toFixed(1)} ${(x + r).toFixed(1)} ${y.toFixed(1)}
        L ${(x + barW - r).toFixed(1)} ${y.toFixed(1)}
        Q ${(x + barW).toFixed(1)} ${y.toFixed(1)} ${(x + barW).toFixed(1)} ${(y + r).toFixed(1)}
        L ${(x + barW).toFixed(1)} ${(padT + plotH).toFixed(1)}
        Z
      `;

      return `
        <g class="emerald-bar-group${isHi ? ' is-active' : ''}">
          <title>${escapeHtml(tipParts.join(' · '))}</title>
          <rect
            x="${x.toFixed(1)}"
            y="${padT}"
            width="${barW.toFixed(1)}"
            height="${plotH}"
            rx="5"
            fill="rgba(255,255,255,0.025)"
          />
          <path d="${pathD}" fill="url(#${isHi ? gradActive : gradMain})" />
          <text
            x="${cx.toFixed(1)}"
            y="${Math.max(15, y - 8).toFixed(1)}"
            text-anchor="middle"
            fill="${isHi ? '#fafafa' : '#a1a1aa'}"
            font-size="10.5"
            font-weight="${isHi ? '700' : '600'}"
            style="font-variant-numeric: tabular-nums;"
          >${escapeHtml(formattedVal)}</text>
          <text
            x="${cx.toFixed(1)}"
            y="${vbH - 12}"
            text-anchor="middle"
            fill="${isHi ? '#34d399' : '#a1a1aa'}"
            font-size="10.5"
            font-weight="${isHi ? '700' : '500'}"
          >${escapeHtml(item.shortLabel)}</text>
        </g>
      `;
    })
    .join('');

  return `
    <div class="emerald-bar-chart">
      <svg
        class="chart-svg"
        viewBox="0 0 ${vbW} ${vbH}"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Gráfica de barras de rendimiento"
      >
        <defs>
          <linearGradient id="${gradMain}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${pal.top}" />
            <stop offset="55%" stop-color="${pal.mid}" />
            <stop offset="100%" stop-color="${pal.bot}" />
          </linearGradient>
          <linearGradient id="${gradActive}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${pal.hiTop}" />
            <stop offset="100%" stop-color="${pal.hiBot}" />
          </linearGradient>
        </defs>
        ${gridMarkup}
        ${barsMarkup}
      </svg>
    </div>
  `;
}

/**
 * 3. Dark minimalist cubic-bezier SVG line/area chart on #121214.
 *    Emerald #10b981 for Ingresos + subtle Crimson #ef4444 for Gastos.
 */
export function renderWeeklyFlowChart(
  series = [],
  { primaryLabel = 'Ingresos', secondaryLabel = 'Gastos' } = {}
) {
  const safeSeries = Array.isArray(series) ? series : [];
  if (safeSeries.length === 0) {
    return `
      <div class="empty-state empty-state-sm">
        <p>Registra ingresos o gastos para visualizar tu flujo semanal en MXN.</p>
      </div>
    `;
  }

  const normalized = safeSeries.map((it, idx) => {
    const label = String(it?.label ?? it?.name ?? it?.day ?? it?.week ?? it?.month ?? `S${idx + 1}`);
    const pVal = Number(it?.income ?? it?.ingresos ?? it?.primary ?? it?.value ?? 0) || 0;
    const rawSec = it?.expense ?? it?.gastos ?? it?.secondary;
    const hasSec = rawSec !== undefined && rawSec !== null;
    const sVal = hasSec ? Number(rawSec) || 0 : null;
    return { label, pVal: Math.max(0, pVal), sVal: sVal === null ? null : Math.max(0, sVal) };
  });

  const hasSecondary = normalized.some((d) => d.sVal !== null);
  const allVals = normalized.flatMap((d) => (d.sVal !== null ? [d.pVal, d.sVal] : [d.pVal]));
  const rawMax = Math.max(...allVals, 100);
  const mag = Math.pow(10, Math.floor(Math.log10(rawMax)));
  const niceMax = Math.ceil(rawMax / (mag / 2)) * (mag / 2) || 1000;

  const vbW = 620;
  const vbH = 254;
  const padL = 56;
  const padR = 20;
  const padT = 22;
  const padB = 36;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;
  const baselineY = padT + plotH;

  const areaId = uid('flow-em-area');
  const primaryColor = '#10b981';
  const secondaryColor = '#ef4444';

  const ySteps = 4;
  const gridMarkup = Array.from({ length: ySteps + 1 }, (_, idx) => {
    const ratio = idx / ySteps;
    const val = niceMax * (1 - ratio);
    const y = padT + plotH * ratio;
    return `
      <line
        x1="${padL}"
        y1="${y.toFixed(1)}"
        x2="${vbW - padR}"
        y2="${y.toFixed(1)}"
        stroke="${idx === ySteps ? '#3f3f46' : '#27272a'}"
        stroke-width="1"
        ${idx === ySteps ? '' : 'stroke-dasharray="3 4"'}
      />
      <text
        x="${padL - 10}"
        y="${(y + 3.5).toFixed(1)}"
        text-anchor="end"
        fill="#71717a"
        font-size="10.5"
        style="font-variant-numeric: tabular-nums;"
      >${escapeHtml(formatAxisCompact(val))}</text>
    `;
  }).join('');

  const n = normalized.length;
  const xFor = (idx) => (n === 1 ? padL + plotW / 2 : padL + (plotW * idx) / (n - 1));
  const yFor = (val) => padT + plotH * (1 - clamp((val / niceMax) * 100, 0, 100) / 100);

  const primaryPoints = normalized.map((d, i) => ({ x: xFor(i), y: yFor(d.pVal), val: d.pVal, label: d.label }));
  const secondaryPoints = hasSecondary
    ? normalized.map((d, i) => ({ x: xFor(i), y: yFor(d.sVal ?? 0), val: d.sVal ?? 0, label: d.label }))
    : [];

  const primaryLine = buildSmoothPath(primaryPoints, baselineY);
  const primaryArea =
    primaryPoints.length > 1
      ? `${primaryLine} L ${primaryPoints[primaryPoints.length - 1].x.toFixed(1)} ${baselineY.toFixed(1)} L ${primaryPoints[0].x.toFixed(1)} ${baselineY.toFixed(1)} Z`
      : '';
  const secondaryLine = hasSecondary ? buildSmoothPath(secondaryPoints, baselineY) : '';

  const xLabels = normalized
    .map(
      (d, i) => `
      <text
        x="${xFor(i).toFixed(1)}"
        y="${vbH - 12}"
        text-anchor="middle"
        fill="#a1a1aa"
        font-size="11"
        font-weight="500"
      >${escapeHtml(d.label.length > 9 ? `${d.label.slice(0, 8)}…` : d.label)}</text>`
    )
    .join('');

  const primaryDots = primaryPoints
    .map(
      (pt) => `
      <g>
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="10" fill="transparent">
          <title>${escapeHtml(`${pt.label} · ${primaryLabel}: ${formatMXN(pt.val)}`)}</title>
        </circle>
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.8" fill="#121214" stroke="${primaryColor}" stroke-width="2.4">
          <title>${escapeHtml(`${pt.label} · ${primaryLabel}: ${formatMXN(pt.val)}`)}</title>
        </circle>
      </g>`
    )
    .join('');

  const secondaryDots = secondaryPoints
    .map(
      (pt) => `
      <g>
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="10" fill="transparent">
          <title>${escapeHtml(`${pt.label} · ${secondaryLabel}: ${formatMXN(pt.val)}`)}</title>
        </circle>
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.6" fill="#121214" stroke="${secondaryColor}" stroke-width="2.2">
          <title>${escapeHtml(`${pt.label} · ${secondaryLabel}: ${formatMXN(pt.val)}`)}</title>
        </circle>
      </g>`
    )
    .join('');

  return `
    <div class="weekly-flow-chart">
      <div class="chart-legend">
        <span class="chart-legend-item">
          <span class="legend-dot" style="background:${primaryColor};"></span>
          ${escapeHtml(primaryLabel)}
        </span>
        ${
          hasSecondary
            ? `<span class="chart-legend-item">
                <span class="legend-dot" style="background:${secondaryColor};"></span>
                ${escapeHtml(secondaryLabel)}
              </span>`
            : ''
        }
      </div>
      <svg
        class="chart-svg"
        viewBox="0 0 ${vbW} ${vbH}"
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label="Flujo financiero de ${escapeHtml(primaryLabel)} y ${escapeHtml(secondaryLabel)}"
      >
        <defs>
          <linearGradient id="${areaId}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${primaryColor}" stop-opacity="0.24" />
            <stop offset="100%" stop-color="${primaryColor}" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridMarkup}
        ${primaryArea ? `<path d="${primaryArea}" fill="url(#${areaId})" />` : ''}
        <path
          d="${primaryLine}"
          fill="none"
          stroke="${primaryColor}"
          stroke-width="2.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        ${
          secondaryLine
            ? `<path
                d="${secondaryLine}"
                fill="none"
                stroke="${secondaryColor}"
                stroke-width="2.4"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-dasharray="5 4"
              />`
            : ''
        }
        ${secondaryDots}
        ${primaryDots}
        ${xLabels}
      </svg>
    </div>
  `;
}

/**
 * 4. Minimalist dark concentric rings:
 *    Outer: #10b981 (Score), Middle: #34d399 (Tareas), Inner: #64748b (Rutinas).
 */
export function renderScoreRings(opts = {}) {
  const {
    total = 0,
    tasksPct,
    tasks_pct,
    routinesPct,
    routines_pct,
    size = 164,
  } = opts || {};

  const scoreVal = Math.round(clamp(total, 0, 100));
  const tasksVal = Math.round(clamp(tasksPct ?? tasks_pct ?? 0, 0, 100));
  const routinesVal = Math.round(clamp(routinesPct ?? routines_pct ?? 0, 0, 100));

  const vb = 200;
  const cx = vb / 2;
  const cy = vb / 2;

  const rings = [
    { radius: 82, stroke: 11, pct: scoreVal, color: '#10b981', track: '#27272a' },
    { radius: 64, stroke: 9, pct: tasksVal, color: '#34d399', track: '#222226' },
    { radius: 48, stroke: 8, pct: routinesVal, color: '#64748b', track: '#1e1e22' },
  ];

  const circles = rings
    .map((r) => {
      const circ = 2 * Math.PI * r.radius;
      const offset = circ * (1 - r.pct / 100);
      return `
        <circle cx="${cx}" cy="${cy}" r="${r.radius}" fill="none" stroke="${r.track}" stroke-width="${r.stroke}" />
        <circle
          cx="${cx}"
          cy="${cy}"
          r="${r.radius}"
          fill="none"
          stroke="${r.color}"
          stroke-width="${r.stroke}"
          stroke-linecap="round"
          stroke-dasharray="${circ.toFixed(2)}"
          stroke-dashoffset="${r.pct > 0 ? offset.toFixed(2) : circ.toFixed(2)}"
          ${r.pct === 0 ? 'opacity="0"' : ''}
          transform="rotate(-90 ${cx} ${cy})"
          style="transition: stroke-dashoffset 0.65s cubic-bezier(0.22, 1, 0.36, 1);"
        />`;
    })
    .join('');

  return `
    <div class="score-rings-svg-wrap" style="width:${size}px;height:${size}px;">
      <svg
        width="${size}"
        height="${size}"
        viewBox="0 0 ${vb} ${vb}"
        role="img"
        aria-label="Score hoy ${scoreVal} por ciento. Tareas ${tasksVal} por ciento. Rutinas ${routinesVal} por ciento."
      >
        ${circles}
        <text
          x="${cx}"
          y="${cy - 2}"
          text-anchor="middle"
          dominant-baseline="central"
          fill="#fafafa"
          font-size="31"
          font-weight="700"
          style="font-variant-numeric: tabular-nums; letter-spacing: -0.03em;"
        >${scoreVal}<tspan font-size="14" font-weight="600" fill="#10b981">%</tspan></text>
        <text
          x="${cx}"
          y="${cy + 20}"
          text-anchor="middle"
          fill="#71717a"
          font-size="9"
          font-weight="700"
          letter-spacing="1.4"
        >SCORE HOY</text>
      </svg>
    </div>
  `;
}

/**
 * 5. Dark minimalist budget / goal progress bar.
 *    Set { isGoal: true } for positive savings/habit goals so >= 100% renders Emerald #10b981.
 */
export function renderBudgetProgressBar(pct = 0, color = '#10b981', { isGoal = false } = {}) {
  const rawPct = Math.max(0, Number(pct) || 0);
  const clamped = Math.min(100, rawPct);
  let fillColor = escapeHtml(color || '#10b981');
  let stateClass = 'normal';

  if (isGoal) {
    if (rawPct >= 100) {
      fillColor = '#10b981';
      stateClass = 'success';
    } else if (rawPct >= 50) {
      fillColor = escapeHtml(color || '#10b981');
      stateClass = 'normal';
    } else {
      fillColor = '#f59e0b';
      stateClass = 'warning';
    }
  } else {
    if (rawPct >= 100) {
      fillColor = '#ef4444';
      stateClass = 'danger';
    } else if (rawPct >= 80) {
      fillColor = '#f59e0b';
      stateClass = 'warning';
    }
  }

  return `
    <div class="budget-progress ${stateClass}" role="progressbar" aria-valuenow="${Math.round(rawPct)}" aria-valuemin="0" aria-valuemax="100">
      <div class="budget-progress-fill" style="width:${clamped.toFixed(1)}%;background:${fillColor};"></div>
    </div>
  `;
}

/**
 * 6. Dark minimalist semantic Spanish countdown pill badge.
 */
export function renderCountdownBadge(dueDateStr) {
  if (!dueDateStr || typeof dueDateStr !== 'string' || !dueDateStr.trim()) {
    return `<span class="countdown-badge muted">Sin fecha</span>`;
  }

  const trimmed = dueDateStr.trim();
  const datePart = trimmed.slice(0, 10);
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(datePart);

  let targetDate;
  if (match) {
    targetDate = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  } else {
    const parsed = new Date(trimmed);
    if (Number.isNaN(parsed.getTime())) {
      return `<span class="countdown-badge muted">Sin fecha</span>`;
    }
    targetDate = new Date(parsed.getFullYear(), parsed.getMonth(), parsed.getDate());
  }

  const now = new Date();
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const diffDays = Math.round((targetDate.getTime() - today.getTime()) / 86400000);

  if (diffDays < 0) {
    return `<span class="countdown-badge overdue" title="${escapeHtml(datePart)}">Vencida hace ${Math.abs(diffDays)}d</span>`;
  }
  if (diffDays === 0) {
    return `<span class="countdown-badge urgent" title="${escapeHtml(datePart)}">Hoy</span>`;
  }
  if (diffDays === 1) {
    return `<span class="countdown-badge urgent" title="${escapeHtml(datePart)}">Mañana</span>`;
  }
  if (diffDays <= 3) {
    return `<span class="countdown-badge soon" title="${escapeHtml(datePart)}">En ${diffDays} días</span>`;
  }
  return `<span class="countdown-badge normal" title="${escapeHtml(datePart)}">En ${diffDays} días</span>`;
}
