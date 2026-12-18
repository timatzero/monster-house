import '@fontsource/fredoka/500.css';
import '@fontsource/fredoka/600.css';
import '@fontsource/fredoka/700.css';
import '@fontsource/nunito/600.css';
import '@fontsource/nunito/700.css';
import '@fontsource/nunito/800.css';
import './styles.css';

import { Sfx } from './game/audio';
import { MonsterHouseGame } from './game/MonsterHouseGame';
import type { BannerState, EndStats, GameCallbacks, HudState } from './game/types';

type AppMode = 'landing' | 'preview' | 'xr';

function el<T extends HTMLElement>(id: string): T {
  const node = document.getElementById(id);
  if (!node) throw new Error(`Missing element #${id}`);
  return node as T;
}

// --- DOM handles -------------------------------------------------------------
const app = el<HTMLDivElement>('app');
const canvas = el<HTMLCanvasElement>('scene');
const landing = el<HTMLElement>('landing');
const hud = el<HTMLDivElement>('hud');
const endOverlay = el<HTMLElement>('endOverlay');
const hurtVignette = el<HTMLDivElement>('hurtVignette');

const soundToggle = el<HTMLButtonElement>('soundToggle');
const soundLabel = el<HTMLSpanElement>('soundLabel');
const enterXrBtn = el<HTMLButtonElement>('enterXrBtn');
const xrBtnTitle = el<HTMLElement>('xrBtnTitle');
const xrBtnSub = el<HTMLElement>('xrBtnSub');
const xrNote = el<HTMLParagraphElement>('xrNote');
const landingError = el<HTMLParagraphElement>('landingError');
const playPreviewBtn = el<HTMLButtonElement>('playPreviewBtn');

const heartsEl = el<HTMLDivElement>('hearts');
const ammoPips = el<HTMLSpanElement>('ammoPips');
const waveLabel = el<HTMLSpanElement>('waveLabel');
const leftLabel = el<HTMLSpanElement>('leftLabel');
const scoreValue = el<HTMLElement>('scoreValue');
const comboBadge = el<HTMLDivElement>('comboBadge');
const waveBanner = el<HTMLDivElement>('waveBanner');
const bannerKicker = waveBanner.querySelector<HTMLElement>('.wave-banner__kicker')!;
const bannerTitle = waveBanner.querySelector<HTMLElement>('.wave-banner__title')!;
const bannerSub = waveBanner.querySelector<HTMLElement>('.wave-banner__sub')!;
const toast = el<HTMLDivElement>('toast');
const punchBtn = el<HTMLButtonElement>('punchBtn');
const fireWrap = el<HTMLDivElement>('fireWrap');
const ammoPill = el<HTMLDivElement>('ammoPill');
const fireBtn = el<HTMLButtonElement>('fireBtn');
const fireBtnSub = el<HTMLSpanElement>('fireBtnSub');

const endCard = el<HTMLDivElement>('endCard');
const endKicker = el<HTMLParagraphElement>('endKicker');
const endTitle = el<HTMLHeadingElement>('endTitle');
const endSub = el<HTMLParagraphElement>('endSub');
const endScore = el<HTMLElement>('endScore');
const endBest = el<HTMLElement>('endBest');
const endBonks = el<HTMLElement>('endBonks');
const endWave = el<HTMLElement>('endWave');
const endTime = el<HTMLElement>('endTime');
const retryBtn = el<HTMLButtonElement>('retryBtn');
const menuBtn = el<HTMLButtonElement>('menuBtn');

// --- App state ----------------------------------------------------------------
const sfx = new Sfx();
let game: MonsterHouseGame;
let appMode: AppMode = 'landing';
let xrAvailable = false;
let xrAnySupported = false;
let questBrowser = false;
let xrBusy = false;
let muted = false;
let bannerHideTimer: number | undefined;
let toastHideTimer: number | undefined;
let hurtTimer: number | undefined;

const MUTE_KEY = 'monster-house-muted';
const HEART_PATH =
  'M16 28C11 23.8 4 18.6 4 11.8 4 7.5 7.2 5 10.6 5c2.1 0 4.1 1.1 5.4 3 1.3-1.9 3.3-3 5.4-3C24.8 5 28 7.5 28 11.8 28 18.6 21 23.8 16 28Z';

// ============================================================================
// Callbacks from the game
// ============================================================================

const callbacks: GameCallbacks = {
  onHud(state: HudState) {
    scoreValue.textContent = String(state.score).padStart(4, '0');
    waveLabel.textContent = `WAVE ${state.wave} / ${state.waveCount}`;
    leftLabel.textContent = state.monstersLeft === 1 ? '1 LEFT' : `${state.monstersLeft} LEFT`;
    renderHearts(state.hearts, state.maxHearts);
    renderAmmo(state.ammo, state.maxAmmo);
    if (state.combo > 1) {
      comboBadge.hidden = false;
      comboBadge.textContent = `COMBO x${state.combo}`;
    } else {
      comboBadge.hidden = true;
    }
  },

  onBanner(state: BannerState | null) {
    if (appMode !== 'preview') return;
    window.clearTimeout(bannerHideTimer);
    if (!state) {
      waveBanner.classList.remove('is-visible');
      return;
    }
    bannerKicker.textContent = state.kicker;
    bannerTitle.textContent = state.title;
    bannerSub.textContent = state.subtitle;
    waveBanner.classList.add('is-visible');
    bannerHideTimer = window.setTimeout(() => waveBanner.classList.remove('is-visible'), 1750);
  },

  onToast(message: string, tone: 'info' | 'good' | 'warn' = 'info') {
    if (appMode !== 'preview') return;
    window.clearTimeout(toastHideTimer);
    toast.textContent = message;
    toast.classList.remove('is-good', 'is-warn');
    if (tone === 'good') toast.classList.add('is-good');
    if (tone === 'warn') toast.classList.add('is-warn');
    toast.classList.add('is-visible');
    toastHideTimer = window.setTimeout(() => toast.classList.remove('is-visible'), 2100);
  },

  onEnd(stats: EndStats) {
    if (appMode !== 'preview') return;
    showEndOverlay(stats);
  },

  onHurt() {
    if (appMode !== 'preview') return;
    hurtVignette.classList.add('is-active');
    window.clearTimeout(hurtTimer);
    hurtTimer = window.setTimeout(() => hurtVignette.classList.remove('is-active'), 300);
    heartsEl.classList.remove('is-hit');
    void heartsEl.offsetWidth;
    heartsEl.classList.add('is-hit');
    window.setTimeout(() => heartsEl.classList.remove('is-hit'), 420);
  },

  onHitConfirmed(_points: number, combo: number) {
    if (appMode !== 'preview' || combo <= 1) return;
    comboBadge.classList.remove('is-pop');
    void comboBadge.offsetWidth;
    comboBadge.classList.add('is-pop');
  },

  onXrEnded() {
    showLanding();
  },
};

// ============================================================================
// UI helpers
// ============================================================================

function renderHearts(hearts: number, max: number): void {
  let html = '';
  for (let i = 0; i < max; i++) {
    html += `<svg class="${i < hearts ? 'heart' : 'heart heart--lost'}" viewBox="0 0 32 32" aria-hidden="true"><path d="${HEART_PATH}" fill="#ff5e68" stroke="#2a1738" stroke-width="2.8" stroke-linejoin="round"/></svg>`;
  }
  heartsEl.innerHTML = html;
  heartsEl.setAttribute('aria-label', `${hearts} of ${max} hearts remaining`);
}

function renderAmmo(ammo: number, maxAmmo: number): void {
  let html = '';
  for (let i = 0; i < maxAmmo; i++) {
    html += `<span class="ammo-pip${i < ammo ? '' : ' ammo-pip--empty'}"></span>`;
  }
  ammoPips.innerHTML = html;
  ammoPill.setAttribute('aria-label', `${ammo} fireballs remaining`);
  fireBtnSub.textContent = ammo <= 0 ? 'EMPTY' : `×${ammo}`;
  fireWrap.classList.toggle('is-empty', ammo <= 0);
}

function updateSoundUi(): void {
  soundToggle.setAttribute('aria-pressed', String(!muted));
  soundLabel.textContent = muted ? 'Sound off' : 'Sound on';
}

function showLandingError(message: string): void {
  landingError.textContent = message;
  landingError.hidden = false;
}

function hideLandingError(): void {
  landingError.hidden = true;
  landingError.textContent = '';
}

function updateXrUi(): void {
  enterXrBtn.disabled = !xrAvailable || xrBusy;
  if (xrBusy) {
    xrBtnTitle.textContent = 'STARTING MIXED REALITY…';
    xrBtnSub.textContent = 'Check your headset';
  } else {
    xrBtnTitle.textContent = 'ENTER MIXED REALITY';
    xrBtnSub.textContent = xrAvailable ? 'Meta Quest · hands only' : 'Open in Meta Quest Browser';
  }

  xrNote.classList.toggle('is-ready', xrAvailable);
  if (xrAvailable) {
    xrNote.textContent =
      'Headset ready. Put your controllers down and allow hand tracking — Monster House uses hands only.';
  } else if (xrAnySupported && !questBrowser) {
    xrNote.textContent =
      'Mixed Reality runs in Meta Quest Browser on Quest 2, 3, 3S or Pro. On this device, try the Preview Room.';
  } else if (!window.isSecureContext) {
    xrNote.textContent =
      'Mixed Reality needs an HTTPS link. Open this page in Meta Quest Browser. The Preview Room still works here.';
  } else {
    xrNote.textContent =
      'Mixed Reality needs Meta Quest Browser on Quest 2, 3, 3S or Pro. On this device, try the Preview Room.';
  }
}

async function detectXR(): Promise<void> {
  questBrowser = /OculusBrowser|Quest/i.test(navigator.userAgent);
  xrAnySupported = false;
  if (navigator.xr) {
    try {
      xrAnySupported = await navigator.xr.isSessionSupported('immersive-ar');
    } catch {
      xrAnySupported = false;
    }
  }
  xrAvailable = xrAnySupported && questBrowser && window.isSecureContext;
  updateXrUi();
}

function describeXrError(error: unknown): string {
  const name = error instanceof DOMException ? error.name : '';
  if (name === 'NotAllowedError') {
    return 'Permission was blocked. Allow hand tracking and room data in the headset, then try again.';
  }
  if (name === 'SecurityError') {
    return 'Mixed reality needs an HTTPS link. Open this page in Meta Quest Browser and try again.';
  }
  if (name === 'InvalidStateError') {
    return 'Another mixed reality session is still running. Close it, then try again.';
  }
  if (name === 'NotSupportedError') {
    return 'This headset could not start mixed reality. Check that hand tracking is on, then try again.';
  }
  return 'Could not start mixed reality. Make sure hand tracking is on, then try again. You can still play the Preview Room.';
}

function showEndOverlay(stats: EndStats): void {
  endCard.classList.toggle('is-lose', !stats.won);
  endKicker.textContent = stats.won ? 'ROUND COMPLETE' : 'GAME OVER';
  endTitle.textContent = stats.won ? 'HOUSE CLEARED!' : 'SNACK RAIDED!';
  endSub.textContent = stats.won
    ? 'Every last monster bounced back where it came from. Your house is safe… for now.'
    : 'The monsters got the snacks this time. Shake it off and go again!';
  endScore.textContent = String(stats.score);
  endBest.textContent = `Best ${stats.best}`;
  endBonks.textContent = String(stats.bonks);
  endWave.textContent = `Wave ${stats.wave} of ${stats.waveCount}`;
  endTime.textContent = `${Math.max(1, Math.round(stats.timeSec))}s`;
  endOverlay.hidden = false;
}

function resetPreviewUi(): void {
  window.clearTimeout(bannerHideTimer);
  window.clearTimeout(toastHideTimer);
  waveBanner.classList.remove('is-visible');
  toast.classList.remove('is-visible', 'is-good', 'is-warn');
  comboBadge.hidden = true;
  comboBadge.classList.remove('is-pop');
  hurtVignette.classList.remove('is-active');
  fireWrap.classList.remove('is-empty');
  fireBtn.classList.remove('is-pressed');
  endOverlay.hidden = true;
}

function showLanding(): void {
  appMode = 'landing';
  xrBusy = false;
  app.classList.remove('is-in-preview');
  landing.hidden = false;
  hud.hidden = true;
  endOverlay.hidden = true;
  window.clearTimeout(bannerHideTimer);
  window.clearTimeout(toastHideTimer);
  waveBanner.classList.remove('is-visible');
  toast.classList.remove('is-visible');
  hurtVignette.classList.remove('is-active');
  resetPreviewUi();
  updateXrUi();
  void detectXR();
}

// ============================================================================
// Actions
// ============================================================================

async function startPreview(): Promise<void> {
  if (appMode === 'preview') return;
  hideLandingError();
  sfx.unlock();
  resetPreviewUi();
  landing.hidden = true;
  hud.hidden = false;
  app.classList.add('is-in-preview');
  appMode = 'preview';
  try {
    await game.enterPreview();
  } catch (error) {
    console.error(error);
    appMode = 'landing';
    showLanding();
    showLandingError('The 3D view could not start on this device. Reload the page and try again.');
  }
}

async function startXR(): Promise<void> {
  if (!xrAvailable || xrBusy) return;
  xrBusy = true;
  hideLandingError();
  updateXrUi();
  try {
    sfx.unlock();
    await game.enterXR();
    appMode = 'xr';
    xrBusy = false;
    landing.hidden = true;
    hud.hidden = true;
    endOverlay.hidden = true;
    app.classList.remove('is-in-preview');
  } catch (error) {
    console.warn('XR start failed', error);
    xrBusy = false;
    appMode = 'landing';
    updateXrUi();
    showLandingError(describeXrError(error));
  }
}

function shootFireball(): void {
  if (appMode !== 'preview') return;
  fireBtn.classList.add('is-pressed');
  window.setTimeout(() => fireBtn.classList.remove('is-pressed'), 110);
  game.previewFire();
}

// ============================================================================
// Event wiring
// ============================================================================

function wireEvents(): void {
  soundToggle.addEventListener('click', () => {
    sfx.unlock();
    muted = !muted;
    sfx.setMuted(muted);
    updateSoundUi();
    try {
      window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
    } catch {
      /* ignore */
    }
    if (!muted) sfx.play('chargeReady');
  });

  enterXrBtn.addEventListener('click', () => {
    void startXR();
  });

  playPreviewBtn.addEventListener('click', () => {
    void startPreview();
  });

  retryBtn.addEventListener('click', () => {
    endOverlay.hidden = true;
    appMode = 'preview';
    resetPreviewUi();
    game.restartPreview();
  });

  menuBtn.addEventListener('click', () => {
    endOverlay.hidden = true;
    void game.exitToMenu();
  });

  // --- Preview: tap a monster to slap; press, drag and let go to throw ------
  canvas.addEventListener('pointerdown', (event: PointerEvent) => {
    if (appMode !== 'preview') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    if (game.previewPointerDown(event.clientX, event.clientY, event.pointerId)) {
      try {
        canvas.setPointerCapture(event.pointerId);
      } catch {
        /* ignore */
      }
    }
  });
  canvas.addEventListener('pointermove', (event: PointerEvent) => {
    if (appMode !== 'preview') return;
    game.previewPointerMove(event.clientX, event.clientY, event.pointerId);
  });
  canvas.addEventListener('pointerup', (event: PointerEvent) => {
    if (appMode !== 'preview') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    game.previewPointerUp(event.clientX, event.clientY, event.pointerId);
  });
  canvas.addEventListener('pointercancel', (event: PointerEvent) => {
    if (appMode !== 'preview') return;
    game.previewPointerCancel(event.pointerId);
  });
  canvas.addEventListener('contextmenu', (event) => event.preventDefault());

  // --- Preview: SLAP button / Space ------------------------------------------
  punchBtn.addEventListener('click', () => {
    if (appMode !== 'preview') return;
    game.previewPunchNearest();
  });
  punchBtn.addEventListener('contextmenu', (event) => event.preventDefault());

  // --- Preview: FIREBALL button (one tap = one shot) -------------------------
  fireBtn.addEventListener('pointerdown', (event: PointerEvent) => {
    if (appMode !== 'preview') return;
    if (event.pointerType === 'mouse' && event.button !== 0) return;
    event.preventDefault();
    shootFireball();
  });
  fireBtn.addEventListener('contextmenu', (event) => event.preventDefault());

  // --- Keyboard (desktop preview) ---------------------------------------------
  window.addEventListener('keydown', (event: KeyboardEvent) => {
    if (appMode !== 'preview' || event.repeat) return;
    const target = event.target as HTMLElement | null;
    const tag = target?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA') return;
    if (event.code === 'Space') {
      event.preventDefault();
      game.previewPunchNearest();
    } else if (event.code === 'KeyF') {
      event.preventDefault();
      shootFireball();
    } else if (event.code === 'Escape') {
      event.preventDefault();
      void game.exitToMenu();
    }
  });
}

// ============================================================================
// Boot
// ============================================================================

async function preloadFonts(): Promise<void> {
  if (!document.fonts) return;
  try {
    await Promise.all([
      document.fonts.load('700 64px Fredoka'),
      document.fonts.load('600 32px Fredoka'),
      document.fonts.load('800 32px Nunito'),
      document.fonts.load('700 32px Nunito'),
    ]);
    await document.fonts.ready;
  } catch {
    /* fall back to system fonts */
  }
}

async function boot(): Promise<void> {
  muted = (() => {
    try {
      return window.localStorage.getItem(MUTE_KEY) === '1';
    } catch {
      return false;
    }
  })();
  sfx.setMuted(muted);
  updateSoundUi();
  renderHearts(3, 3);

  // Dev-only: try headset mode in a desktop browser with ?xr=emu.
  if (import.meta.env.DEV && new URLSearchParams(window.location.search).get('xr') === 'emu') {
    const { installXrEmulator } = await import('./dev/xrEmulator');
    await installXrEmulator();
  }

  await preloadFonts();

  try {
    game = new MonsterHouseGame(canvas, callbacks, sfx);
  } catch (error) {
    console.error(error);
    showLandingError(
      'The 3D view could not start on this browser. Try Chrome, Firefox, Edge or Meta Quest Browser.',
    );
    return;
  }

  wireEvents();
  await detectXR();

  // Handy for debugging from the browser console during development.
  (window as unknown as { __monsterHouse?: unknown }).__monsterHouse = {
    game,
    debug: () => game.debugState(),
  };
}

void boot();
