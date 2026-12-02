/**
 * Life OS — Native iOS Bottom Sheet with 1:1 Pointer Gesture Tracking
 */

import { escapeHtml } from '/js/api.js';

let activeCleanup = null;
let closingTimer = null;

export function closeSheet() {
  const root = document.getElementById('sheet-root');
  if (!root || !root.firstElementChild) {
    document.body.classList.remove('sheet-open');
    return;
  }

  const backdrop = root.querySelector('.sheet-backdrop');
  const panel = root.querySelector('.sheet-panel');

  if (closingTimer) {
    clearTimeout(closingTimer);
    closingTimer = null;
  }

  if (backdrop) {
    backdrop.style.backgroundColor = '';
    backdrop.classList.remove('is-open');
  }

  if (panel) {
    panel.classList.add('is-settling');
    panel.style.transform = 'translate3d(0, 100%, 0)';
  }

  if (activeCleanup) {
    try {
      activeCleanup();
    } catch {
      // ignore cleanup error
    }
    activeCleanup = null;
  }

  closingTimer = setTimeout(() => {
    if (root) root.innerHTML = '';
    document.body.classList.remove('sheet-open');
    closingTimer = null;
  }, 360);
}

export function openSheet({
  title = '',
  subtitle = '',
  bodyHtml = '',
  onMount = null,
  onClose = null,
} = {}) {
  const root = document.getElementById('sheet-root');
  if (!root) return null;

  if (closingTimer) {
    clearTimeout(closingTimer);
    closingTimer = null;
  }
  if (activeCleanup) {
    try {
      activeCleanup();
    } catch {
      // ignore
    }
    activeCleanup = null;
  }
  root.innerHTML = '';

  const backdrop = document.createElement('div');
  backdrop.className = 'sheet-backdrop';
  backdrop.innerHTML = `
    <div class="sheet-panel" role="dialog" aria-modal="true" aria-labelledby="sheet-title">
      <div class="sheet-drag-zone">
        <div class="sheet-grabber" aria-hidden="true"></div>
        <div class="sheet-header-row">
          <div class="sheet-title-wrap">
            <h3 class="sheet-title truncate" id="sheet-title">${escapeHtml(title)}</h3>
            ${subtitle ? `<p class="sheet-subtitle truncate">${escapeHtml(subtitle)}</p>` : ''}
          </div>
          <button type="button" class="sheet-close-btn" aria-label="Cerrar panel">
            <svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round">
              <line x1="18" y1="6" x2="6" y2="18" />
              <line x1="6" y1="6" x2="18" y2="18" />
            </svg>
          </button>
        </div>
      </div>
      <div class="sheet-body">${bodyHtml}</div>
    </div>
  `;

  root.appendChild(backdrop);
  document.body.classList.add('sheet-open');

  const panel = backdrop.querySelector('.sheet-panel');
  const dragZone = backdrop.querySelector('.sheet-drag-zone');
  const sheetBody = backdrop.querySelector('.sheet-body');
  const closeBtn = backdrop.querySelector('.sheet-close-btn');

  backdrop.addEventListener('click', (e) => {
    if (e.target === backdrop) closeSheet();
  });
  closeBtn?.addEventListener('click', closeSheet);

  // 1:1 Pointer Drag Gesture on drag zone (and top of scrollable body)
  let dragging = false;
  let startY = 0;
  let startTime = 0;
  let lastDy = 0;

  const startDrag = (e) => {
    if (!panel || e.button > 0) return;
    if (e.target.closest('button, input, select, textarea, a')) return;
    dragging = true;
    startY = e.clientY;
    startTime = performance.now();
    lastDy = 0;
    panel.classList.remove('is-settling');
    try {
      dragZone?.setPointerCapture(e.pointerId);
    } catch {
      // ignore if unsupported
    }
  };

  const moveDrag = (e) => {
    if (!dragging || !panel) return;
    const rawDy = e.clientY - startY;
    const dy = rawDy < 0 ? -Math.pow(Math.abs(rawDy), 0.72) * 0.45 : rawDy;
    lastDy = rawDy;
    panel.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;
    if (rawDy > 0) {
      const alpha = Math.max(0.06, 0.36 * (1 - rawDy / 380));
      backdrop.style.backgroundColor = `rgba(20, 20, 20, ${alpha.toFixed(3)})`;
    } else {
      backdrop.style.backgroundColor = 'rgba(20, 20, 20, 0.36)';
    }
  };

  const endDrag = () => {
    if (!dragging || !panel) return;
    dragging = false;
    const elapsed = Math.max(1, performance.now() - startTime);
    const velocity = lastDy / elapsed;

    if (lastDy >= 100 || velocity > 0.11) {
      closeSheet();
    } else {
      panel.classList.add('is-settling');
      panel.style.transform = 'translate3d(0, 0, 0)';
      backdrop.style.backgroundColor = '';
    }
  };

  dragZone?.addEventListener('pointerdown', startDrag);
  dragZone?.addEventListener('pointermove', moveDrag);
  dragZone?.addEventListener('pointerup', endDrag);
  dragZone?.addEventListener('pointercancel', endDrag);

  // Pull down when scrolled to top inside sheet-body
  let touchStartY = 0;
  let bodyPulling = false;
  sheetBody?.addEventListener(
    'touchstart',
    (e) => {
      if (sheetBody.scrollTop <= 0 && e.touches.length === 1) {
        touchStartY = e.touches[0].clientY;
        startTime = performance.now();
        bodyPulling = true;
        lastDy = 0;
      } else {
        bodyPulling = false;
      }
    },
    { passive: true }
  );

  sheetBody?.addEventListener(
    'touchmove',
    (e) => {
      if (!bodyPulling || !panel || e.touches.length !== 1) return;
      const dy = e.touches[0].clientY - touchStartY;
      if (dy > 4 && sheetBody.scrollTop <= 0) {
        panel.classList.remove('is-settling');
        lastDy = dy;
        panel.style.transform = `translate3d(0, ${dy.toFixed(1)}px, 0)`;
        const alpha = Math.max(0.06, 0.36 * (1 - dy / 380));
        backdrop.style.backgroundColor = `rgba(20, 20, 20, ${alpha.toFixed(3)})`;
      }
    },
    { passive: true }
  );

  sheetBody?.addEventListener('touchend', () => {
    if (!bodyPulling || !panel) return;
    bodyPulling = false;
    if (lastDy <= 0) return;
    const elapsed = Math.max(1, performance.now() - startTime);
    const velocity = lastDy / elapsed;
    if (lastDy >= 100 || velocity > 0.11) {
      closeSheet();
    } else {
      panel.classList.add('is-settling');
      panel.style.transform = 'translate3d(0, 0, 0)';
      backdrop.style.backgroundColor = '';
    }
    lastDy = 0;
  });

  activeCleanup = typeof onClose === 'function' ? onClose : null;

  requestAnimationFrame(() => {
    requestAnimationFrame(() => {
      backdrop.classList.add('is-open');
      if (panel) {
        panel.classList.add('is-settling');
        panel.style.transform = 'translate3d(0, 0, 0)';
      }
    });
  });

  if (typeof onMount === 'function' && panel) {
    onMount(panel, closeSheet);
  }

  return panel;
}
