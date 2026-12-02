/**
 * Life OS — 60fps Interruptible Motion Primitives (/animate, /choreograph)
 * Composite-only transforms + opacity + SVG stroke-dashoffset.
 */

const EASE_OUT_QUART = 'cubic-bezier(0.22, 1, 0.36, 1)';
const activeRingRafs = new WeakMap();
const activeFlipCleanups = new WeakMap();

export function prefersReducedMotion() {
  return Boolean(
    typeof window !== 'undefined' &&
      window.matchMedia &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}

/**
 * Smoothly animate the 52x52 SVG progress ring, percentage counter, and copy in-place
 * without destroying the <svg> DOM node. Interruptible on rapid taps.
 */
export function animateProgressCard(cardEl, { pct = 0, title = '', subtitle = '' } = {}) {
  if (!cardEl) return;

  const targetPct = Math.max(0, Math.min(100, Math.round(Number(pct) || 0)));
  const ringCircle = cardEl.querySelector('.ring-progress');
  const pctLabel = cardEl.querySelector('.progress-ring-label');
  const titleEl = cardEl.querySelector('.progress-title');
  const subEl = cardEl.querySelector('.progress-sub');

  if (titleEl && titleEl.textContent !== title) {
    titleEl.textContent = title;
  }
  if (subEl && subEl.textContent !== subtitle) {
    subEl.textContent = subtitle;
  }

  if (ringCircle) {
    const r = Number(ringCircle.getAttribute('r')) || 21;
    const circ = 2 * Math.PI * r;
    const offset = circ * (1 - targetPct / 100);
    ringCircle.setAttribute('stroke-dasharray', circ.toFixed(2));
    if (targetPct === 0) {
      ringCircle.setAttribute('stroke-dashoffset', circ.toFixed(2));
      ringCircle.setAttribute('opacity', '0');
    } else {
      ringCircle.removeAttribute('opacity');
      ringCircle.setAttribute('stroke-dashoffset', offset.toFixed(2));
    }
  }

  if (!pctLabel) return;

  const prevRaf = activeRingRafs.get(cardEl);
  if (prevRaf) {
    cancelAnimationFrame(prevRaf);
    activeRingRafs.delete(cardEl);
  }

  const parsedStart = parseInt(String(pctLabel.textContent || '0').replace(/[^\d-]/g, ''), 10);
  const startPct = Number.isFinite(parsedStart) ? parsedStart : targetPct;

  if (prefersReducedMotion() || startPct === targetPct) {
    pctLabel.textContent = `${targetPct}%`;
    return;
  }

  const duration = 360;
  const startTime = performance.now();

  const step = (now) => {
    const t = Math.min(1, (now - startTime) / duration);
    const eased = 1 - Math.pow(1 - t, 4);
    const current = Math.round(startPct + (targetPct - startPct) * eased);
    pctLabel.textContent = `${current}%`;
    if (t < 1) {
      const id = requestAnimationFrame(step);
      activeRingRafs.set(cardEl, id);
    } else {
      activeRingRafs.delete(cardEl);
    }
  };

  const id = requestAnimationFrame(step);
  activeRingRafs.set(cardEl, id);
}

/**
 * Trigger a replayable CSS keyframe class cleanly (safe against rapid repeated clicks).
 */
export function triggerClassAnim(el, className, cleanupMs = 460) {
  if (!el || prefersReducedMotion()) return;
  el.classList.remove(className);
  void el.offsetWidth;
  el.classList.add(className);
  const timerKey = `_animTimer_${className}`;
  if (el[timerKey]) clearTimeout(el[timerKey]);
  el[timerKey] = setTimeout(() => {
    el.classList.remove(className);
    el[timerKey] = null;
  }, cleanupMs);
}

/**
 * Smooth FLIP reorder for existing DOM rows inside a unified card.
 * Keeps nodes alive, measures deltaY, inverts transform, and glides to settle.
 */
export function flipReorderList(listEl, orderedNodes, { duration = 340 } = {}) {
  if (!listEl || !Array.isArray(orderedNodes) || orderedNodes.length === 0) return;

  const prevCleanup = activeFlipCleanups.get(listEl);
  if (prevCleanup) {
    prevCleanup();
    activeFlipCleanups.delete(listEl);
  }

  if (prefersReducedMotion()) {
    for (const node of orderedNodes) {
      listEl.appendChild(node);
    }
    return;
  }

  // First: measure starting vertical coordinates
  const firstTops = new Map();
  for (const node of orderedNodes) {
    node.style.transition = '';
    node.style.transform = '';
    firstTops.set(node, node.getBoundingClientRect().top);
  }

  // Last: reorder nodes in the DOM without recreating them
  for (const node of orderedNodes) {
    listEl.appendChild(node);
  }

  // Invert
  const moved = [];
  for (const node of orderedNodes) {
    const firstTop = firstTops.get(node);
    const lastTop = node.getBoundingClientRect().top;
    const dy = firstTop - lastTop;
    if (Math.abs(dy) > 0.5) {
      node.style.transition = 'none';
      node.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;
      moved.push(node);
    }
  }

  if (moved.length === 0) return;

  // Single layout flush before Play
  void listEl.offsetHeight;

  // Play
  for (const node of moved) {
    node.style.transition = `transform ${duration}ms ${EASE_OUT_QUART}`;
    node.style.transform = 'translate3d(0, 0, 0)';
  }

  let cleaned = false;
  const finish = () => {
    if (cleaned) return;
    cleaned = true;
    clearTimeout(timer);
    for (const node of moved) {
      node.style.transition = '';
      node.style.transform = '';
    }
    activeFlipCleanups.delete(listEl);
  };

  const timer = setTimeout(finish, duration + 40);
  activeFlipCleanups.set(listEl, finish);
}
