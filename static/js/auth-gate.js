/**
 * Life OS — Choreographed SplashScreen + One-Time PIN AuthGate (2612)
 */

const UNLOCK_STORAGE_KEY = 'lifeos_unlocked';
const VALID_PIN = '2612';

let initialized = false;
let digits = '';
let busy = false;
let errorFadeTimer = null;
let onUnlockedCallback = null;

export function isPinUnlocked() {
  try {
    return localStorage.getItem(UNLOCK_STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

export function setPinUnlocked(unlocked) {
  try {
    if (unlocked) {
      localStorage.setItem(UNLOCK_STORAGE_KEY, 'true');
    } else {
      localStorage.removeItem(UNLOCK_STORAGE_KEY);
    }
  } catch {
    // ignore storage errors
  }
}

function getEls() {
  return {
    splash: document.getElementById('splash-screen'),
    gate: document.getElementById('pin-gate'),
    dotsCard: document.getElementById('pin-dots-card'),
    dots: Array.from(document.querySelectorAll('[data-pin-dot]')),
    error: document.getElementById('pin-error'),
    hiddenInput: document.getElementById('pin-hidden-input'),
  };
}

function syncDots(state = 'default') {
  const { dots } = getEls();
  dots.forEach((dot, idx) => {
    const filled = idx < digits.length;
    dot.classList.toggle('is-filled', filled && state !== 'success');
    dot.classList.toggle('is-success', state === 'success');
  });
}

function clearError() {
  const { error } = getEls();
  if (errorFadeTimer) {
    clearTimeout(errorFadeTimer);
    errorFadeTimer = null;
  }
  if (error) {
    error.classList.remove('is-visible');
  }
}

function showError(message = 'Incorrect passcode') {
  const { error } = getEls();
  if (errorFadeTimer) {
    clearTimeout(errorFadeTimer);
    errorFadeTimer = null;
  }
  if (error) {
    error.textContent = message;
    error.classList.add('is-visible');
    errorFadeTimer = setTimeout(() => {
      error.classList.remove('is-visible');
    }, 2200);
  }
}

export function showPinGate() {
  const { gate, dotsCard, hiddenInput } = getEls();
  digits = '';
  busy = false;
  dotsCard?.classList.remove('is-shaking');
  if (hiddenInput) hiddenInput.value = '';
  clearError();
  syncDots('default');

  if (gate) {
    gate.classList.remove('is-unlocking');
    gate.hidden = false;
    document.body.classList.add('pin-gate-open');
  }
}

export function lockPinApp() {
  setPinUnlocked(false);
  showPinGate();
}

function validatePin() {
  const { gate, dotsCard, hiddenInput } = getEls();
  busy = true;

  if (digits === VALID_PIN) {
    clearError();
    syncDots('success');
    setPinUnlocked(true);

    setTimeout(() => {
      if (typeof onUnlockedCallback === 'function') {
        onUnlockedCallback();
      }
      gate?.classList.add('is-unlocking');
      setTimeout(() => {
        if (gate) {
          gate.hidden = true;
          gate.classList.remove('is-unlocking');
        }
        document.body.classList.remove('pin-gate-open');
        digits = '';
        if (hiddenInput) hiddenInput.value = '';
        syncDots('default');
        busy = false;
      }, 320);
    }, 260);
    return;
  }

  // Wrong passcode: 300ms horizontal shake + clear + discrete message
  dotsCard?.classList.remove('is-shaking');
  void dotsCard?.offsetWidth; // trigger fresh shake animation cleanly
  dotsCard?.classList.add('is-shaking');
  showError('Incorrect passcode');

  setTimeout(() => {
    dotsCard?.classList.remove('is-shaking');
    digits = '';
    if (hiddenInput) hiddenInput.value = '';
    syncDots('default');
    busy = false;
  }, 330);
}

function pushDigit(ch) {
  if (busy) return;
  const clean = String(ch || '').replace(/\D/g, '');
  if (!clean) return;
  clearError();
  for (const d of clean) {
    if (digits.length < 4) {
      digits += d;
    }
  }
  const { hiddenInput } = getEls();
  if (hiddenInput) hiddenInput.value = digits;
  syncDots('default');

  if (digits.length === 4) {
    validatePin();
  }
}

function popDigit() {
  if (busy || digits.length === 0) return;
  clearError();
  digits = digits.slice(0, -1);
  const { hiddenInput } = getEls();
  if (hiddenInput) hiddenInput.value = digits;
  syncDots('default');
}

export function initPinGate({ onUnlocked } = {}) {
  onUnlockedCallback = typeof onUnlocked === 'function' ? onUnlocked : null;
  if (initialized) return;
  initialized = true;

  const { gate, hiddenInput } = getEls();
  if (!gate) return;

  gate.querySelectorAll('[data-pin-digit]').forEach((btn) => {
    btn.addEventListener('click', () => {
      pushDigit(btn.getAttribute('data-pin-digit'));
    });
  });

  gate.querySelector('[data-pin-backspace]')?.addEventListener('click', () => {
    popDigit();
  });

  hiddenInput?.addEventListener('input', () => {
    if (busy) {
      hiddenInput.value = digits;
      return;
    }
    clearError();
    const cleaned = String(hiddenInput.value || '').replace(/\D/g, '').slice(0, 4);
    digits = cleaned;
    hiddenInput.value = cleaned;
    syncDots('default');
    if (digits.length === 4) {
      validatePin();
    }
  });

  document.addEventListener('keydown', (e) => {
    if (gate.hidden || busy) return;
    if (e.target === hiddenInput) return;
    if (/^[0-9]$/.test(e.key)) {
      e.preventDefault();
      pushDigit(e.key);
    } else if (e.key === 'Backspace') {
      e.preventDefault();
      popDigit();
    }
  });
}

export function runSplashScreen({ onBeforeExit } = {}) {
  const { splash } = getEls();
  if (!splash) {
    if (typeof onBeforeExit === 'function') onBeforeExit();
    return Promise.resolve();
  }

  const reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  const revealDelay = reduced ? 280 : 1420;
  const exitDuration = reduced ? 40 : 480;

  return new Promise((resolve) => {
    setTimeout(() => {
      if (typeof onBeforeExit === 'function') {
        try {
          onBeforeExit();
        } catch (err) {
          console.error('Error en pre-salida de Splash:', err);
        }
      }
      requestAnimationFrame(() => {
        splash.classList.add('is-exiting');
        setTimeout(() => {
          splash.hidden = true;
          resolve();
        }, exitDuration);
      });
    }, revealDelay);
  });
}
