/**
 * Life OS — Light Minimalist SVG Data Visualizations (iOS Coral & Paper Theme)
 * Pure offline ES6 module. Zero external dependencies.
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
 * Format MXN currency cleanly: "$1,200 MXN" or "$2,450.50 MXN".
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
 * Compact 52x52 SVG progress ring with coral stroke (#D9383A) on #FCEBEB track.
 */
export function renderCompactProgressRing(
  percentage = 0,
  { size = 52, strokeWidth = 5, accent = '#D9383A', track = '#FCEBEB' } = {}
) {
  const pct = Math.round(clamp(percentage, 0, 100));
  const r = (size - strokeWidth) / 2;
  const cx = size / 2;
  const cy = size / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ * (1 - pct / 100);

  return `
    <div class="progress-ring-box" style="width:${size}px;height:${size}px;" aria-label="${pct}% completado">
      <svg class="progress-ring-svg" width="${size}" height="${size}" viewBox="0 0 ${size} ${size}" aria-hidden="true">
        <circle
          cx="${cx}"
          cy="${cy}"
          r="${r.toFixed(2)}"
          fill="none"
          stroke="${escapeHtml(track)}"
          stroke-width="${strokeWidth}"
        />
        <circle
          class="ring-progress"
          cx="${cx}"
          cy="${cy}"
          r="${r.toFixed(2)}"
          fill="none"
          stroke="${escapeHtml(accent)}"
          stroke-width="${strokeWidth}"
          stroke-linecap="round"
          stroke-dasharray="${circ.toFixed(2)}"
          stroke-dashoffset="${pct > 0 ? offset.toFixed(2) : circ.toFixed(2)}"
          ${pct === 0 ? 'opacity="0"' : ''}
          transform="rotate(-90 ${cx} ${cy})"
        />
      </svg>
      <span class="progress-ring-label tabular-nums">${pct}%</span>
    </div>
  `;
}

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
 * Light-theme vertical rounded-top bar chart (7-day consistency or categories).
 */
export function renderEmeraldBarChart(
  items = [],
  { valueFormatter = null, maxVal = null, accent = 'coral', height = 210 } = {}
) {
  const safeItems = Array.isArray(items) ? items : [];
  if (safeItems.length === 0) {
    return `
      <div class="empty-card">
        <p class="empty-sub">Sin datos registrados todavía para graficar.</p>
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
      shortLabel: rawLabel.length > 7 ? `${rawLabel.slice(0, 6)}…` : rawLabel,
      val: Math.max(0, val),
      isToday,
      tasksDone: it?.tasks_done,
      routinesDone: it?.routines_done,
    };
  });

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

  const vbW = 390;
  const vbH = Math.max(185, Number(height) || 210);
  const padL = 44;
  const padR = 12;
  const padT = 28;
  const padB = 32;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;

  const gradMain = uid('ios-bar');
  const gradActive = uid('ios-bar-hi');

  const palettes = {
    coral: { top: '#FCA5A5', bot: '#F87171', hiTop: '#E54D4F', hiBot: '#D9383A' },
    emerald: { top: '#E54D4F', bot: '#D9383A', hiTop: '#D9383A', hiBot: '#B91C1C' },
    slate: { top: '#D4D4D8', bot: '#A1A1AA', hiTop: '#E54D4F', hiBot: '#D9383A' },
  };
  const pal = palettes[accent] || palettes.coral;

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
          stroke="${ratio === 0 ? '#E2E2DE' : '#F0F0EE'}"
          stroke-width="1"
          ${ratio === 0 ? '' : 'stroke-dasharray="3 4"'}
        />
        <text
          x="${padL - 8}"
          y="${(y + 3.5).toFixed(1)}"
          text-anchor="end"
          fill="#8E8E93"
          font-size="10.5"
          style="font-variant-numeric: tabular-nums;"
        >${escapeHtml(fmt(tickVal))}</text>
      `;
    })
    .join('');

  const slotW = plotW / Math.max(parsed.length, 1);
  const barW = Math.min(26, Math.max(14, slotW * 0.48));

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
        <g>
          <title>${escapeHtml(`${item.fullLabel}: ${formattedVal}`)}</title>
          <rect
            x="${x.toFixed(1)}"
            y="${padT}"
            width="${barW.toFixed(1)}"
            height="${plotH}"
            rx="6"
            fill="#F7F7F5"
          />
          <path d="${pathD}" fill="url(#${isHi ? gradActive : gradMain})" />
          <text
            x="${cx.toFixed(1)}"
            y="${Math.max(14, y - 7).toFixed(1)}"
            text-anchor="middle"
            fill="${isHi ? '#141414' : '#737373'}"
            font-size="10.5"
            font-weight="${isHi ? '700' : '600'}"
            style="font-variant-numeric: tabular-nums;"
          >${escapeHtml(formattedVal)}</text>
          <text
            x="${cx.toFixed(1)}"
            y="${vbH - 10}"
            text-anchor="middle"
            fill="${isHi ? '#D9383A' : '#737373'}"
            font-size="11"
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
        aria-label="Gráfica de barras"
      >
        <defs>
          <linearGradient id="${gradMain}" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stop-color="${pal.top}" />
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
 * Light minimalist cubic-bezier SVG line/area chart on #FFFFFF card.
 */
export function renderWeeklyFlowChart(
  series = [],
  { primaryLabel = 'Ingresos', secondaryLabel = 'Gastos' } = {}
) {
  const safeSeries = Array.isArray(series) ? series : [];
  if (safeSeries.length === 0) {
    return `
      <div class="empty-card">
        <p class="empty-sub">Registra ingresos o gastos para visualizar tu flujo en MXN.</p>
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

  const vbW = 400;
  const vbH = 210;
  const padL = 46;
  const padR = 14;
  const padT = 18;
  const padB = 32;
  const plotW = vbW - padL - padR;
  const plotH = vbH - padT - padB;
  const baselineY = padT + plotH;

  const areaId = uid('flow-ios-area');
  const primaryColor = '#16A34A';
  const secondaryColor = '#D9383A';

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
        stroke="${idx === ySteps ? '#E2E2DE' : '#F0F0EE'}"
        stroke-width="1"
        ${idx === ySteps ? '' : 'stroke-dasharray="3 4"'}
      />
      <text
        x="${padL - 8}"
        y="${(y + 3.5).toFixed(1)}"
        text-anchor="end"
        fill="#8E8E93"
        font-size="10"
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
        y="${vbH - 10}"
        text-anchor="middle"
        fill="#737373"
        font-size="10.5"
        font-weight="500"
      >${escapeHtml(d.label.length > 7 ? `${d.label.slice(0, 6)}…` : d.label)}</text>`
    )
    .join('');

  const primaryDots = primaryPoints
    .map(
      (pt) => `
      <g>
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.5" fill="#FFFFFF" stroke="${primaryColor}" stroke-width="2.2">
          <title>${escapeHtml(`${pt.label} · ${primaryLabel}: ${formatMXN(pt.val)}`)}</title>
        </circle>
      </g>`
    )
    .join('');

  const secondaryDots = secondaryPoints
    .map(
      (pt) => `
      <g>
        <circle cx="${pt.x.toFixed(1)}" cy="${pt.y.toFixed(1)}" r="3.5" fill="#FFFFFF" stroke="${secondaryColor}" stroke-width="2.2">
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
            <stop offset="0%" stop-color="${primaryColor}" stop-opacity="0.16" />
            <stop offset="100%" stop-color="${primaryColor}" stop-opacity="0.01" />
          </linearGradient>
        </defs>
        ${gridMarkup}
        ${primaryArea ? `<path d="${primaryArea}" fill="url(#${areaId})" />` : ''}
        <path
          d="${primaryLine}"
          fill="none"
          stroke="${primaryColor}"
          stroke-width="2.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
        ${
          secondaryLine
            ? `<path
                d="${secondaryLine}"
                fill="none"
                stroke="${secondaryColor}"
                stroke-width="2.2"
                stroke-linecap="round"
                stroke-linejoin="round"
                stroke-dasharray="4 4"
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

export function renderBudgetProgressBar(pct = 0, color = '#D9383A', { isGoal = false } = {}) {
  const rawPct = Math.max(0, Number(pct) || 0);
  const clamped = Math.min(100, rawPct);
  let fillColor = escapeHtml(color || '#D9383A');

  if (isGoal) {
    if (rawPct >= 100) fillColor = '#16A34A';
    else if (rawPct >= 50) fillColor = escapeHtml(color || '#D9383A');
    else fillColor = '#F59E0B';
  } else {
    if (rawPct >= 100) fillColor = '#D9383A';
    else if (rawPct >= 80) fillColor = '#F59E0B';
    else fillColor = '#141414';
  }

  return `
    <div class="budget-progress" role="progressbar" aria-valuenow="${Math.round(rawPct)}" aria-valuemin="0" aria-valuemax="100">
      <div class="budget-progress-fill" style="width:${clamped.toFixed(1)}%;background:${fillColor};"></div>
    </div>
  `;
}
