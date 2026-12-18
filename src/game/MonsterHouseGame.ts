import * as THREE from 'three';
import { GAME, MAX_HEARTS, WAVES } from './config';
import type { Sfx } from './audio';
import { Effects } from './fx';
import { Monster, type HoldSlot, type HoldTarget } from './monsters';
import { PreviewFists } from './previewFist';
import {
  PREVIEW_CAMERA,
  PREVIEW_LOOK_AT,
  PREVIEW_PLAYER,
  createPreviewRoom,
  type PreviewRoom,
} from './room';
import { XRHands, type XRFireEvent, type XRGripEvent, type XRHandEvents, type XRStrikeEvent } from './xrHands';
import { XrHud } from './xrHud';
import { XRRoom } from './xrRoom';
import type {
  BannerState,
  EndStats,
  GameCallbacks,
  GamePhase,
  HudState,
  Mode,
  MonsterType,
} from './types';

const MONSTER_COLORS: Record<MonsterType, number> = {
  gloop: 0x8f5df2,
  zib: 0x35c4ae,
  crumb: 0xfb8b3c,
};

const BONK_WORDS = ['BONK!', 'POW!', 'BOP!', 'BOOP!', 'BAP!', 'SLAP!'];
const BEST_KEY = 'monster-house-best';

// Preview room bounds (see room.ts): HALF_W 4.7, BACK_Z -4.6, FRONT_Z 4.95.
const PREVIEW_WALL_X = 4.55;
const PREVIEW_WALL_BACK = -4.45;
const PREVIEW_WALL_FRONT = 4.8;
const ROOM_CEILING = 3.15;

function previewFov(aspect: number): number {
  const targetH = THREE.MathUtils.degToRad(74);
  const vForH = 2 * Math.atan(Math.tan(targetH / 2) / Math.max(0.3, aspect));
  return Math.min(90, Math.max(58, THREE.MathUtils.radToDeg(vForH)));
}

interface PreviewGrab {
  monster: Monster;
  pointerId: number;
  downAt: number;
  startX: number;
  startY: number;
  moved: boolean;
  holdPos: THREE.Vector3;
  rayDir: THREE.Vector3;
}

/**
 * Owns the renderer, the cartoon room, monsters, waves, XR session and inputs.
 * The DOM layer (main.ts) only forwards button presses and shows callbacks.
 */
export class MonsterHouseGame {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly previewBg = new THREE.Color(0x15242d);

  private readonly previewRoom: PreviewRoom;
  private readonly previewFists: PreviewFists;
  private readonly monsterLayer = new THREE.Group();
  private readonly fx: Effects;

  private readonly xrLights = new THREE.Group();
  private readonly xrRoom: XRRoom;
  private readonly xrHands: XRHands;
  private readonly xrHud: XrHud;
  private xrSession: XRSession | null = null;

  private readonly raycaster = new THREE.Raycaster();
  private readonly headPos = new THREE.Vector3();
  private readonly headQuat = new THREE.Quaternion();

  // --- Game state -----------------------------------------------------------
  private mode: Mode = 'idle';
  private phase: GamePhase = 'menu';
  private monsters: Monster[] = [];
  private nextMonsterId = 1;
  private waveIndex = -1;
  private waveActive = false;
  private spawnQueue: MonsterType[] = [];
  private spawnTimer = 0;
  private nextWaveDelay = 0;
  private anchorCursor = 0;
  private hearts = MAX_HEARTS;
  private score = 0;
  private combo = 0;
  private comboTimer = 0;
  private bonks = 0;
  private roundTime = 0;
  private shake = 0;
  private ammo: number = GAME.startAmmo;

  // --- Banner + toast timers -------------------------------------------------
  private bannerTimer = 0;
  private bannerShown = false;

  // --- Preview fire button ---------------------------------------------------
  private previewFireCooldown = 0;

  // --- Grab and throw ----------------------------------------------------------
  private heldMonsters: Partial<Record<'left' | 'right', Monster>> = {};
  private previewGrab: PreviewGrab | null = null;
  private xrWallRadius = 4.2;

  // --- XR-specific state -------------------------------------------------------
  private xrScanElapsed = 0;
  private scanBannerT = 0;
  private scanBannerKey = '';
  private readonly xrPlayerFloor = new THREE.Vector3();
  private readonly xrForward = new THREE.Vector3(0, 0, -1);
  private xrRestartT = 0;
  private xrLastCountdown = -1;
  private xrEndStats: EndStats | null = null;
  private scanHandsSeen = false;

  private lastNow = -1;
  private disposed = false;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly callbacks: GameCallbacks,
    private readonly sfx: Sfx,
  ) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      antialias: true,
      alpha: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setClearColor(this.previewBg, 1);
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.NoToneMapping;
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.xr.enabled = false;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    this.scene.background = this.previewBg;
    this.camera = new THREE.PerspectiveCamera(62, 1, 0.05, 80);
    this.scene.add(this.camera);

    this.previewRoom = createPreviewRoom();
    this.scene.add(this.previewRoom.group);
    this.scene.add(this.monsterLayer);

    this.fx = new Effects(this.scene);
    this.previewFists = new PreviewFists(this.camera);
    this.xrHud = new XrHud(this.camera);

    // XR-only lights
    const hemi = new THREE.HemisphereLight(0xfff1dc, 0x5b4d6a, 2.1);
    const dir = new THREE.DirectionalLight(0xffffff, 1.7);
    dir.position.set(1.5, 3.5, 2.5);
    this.xrLights.add(hemi, dir);
    this.xrLights.visible = false;
    this.scene.add(this.xrLights);

    this.xrRoom = new XRRoom(this.scene);
    this.xrHands = new XRHands(this.scene);
    this.xrRoom.group.visible = false;

    window.addEventListener('resize', this.onResize);
    this.onResize();
    this.applyIdleCamera(0);
    this.renderer.setAnimationLoop(this.tick);
  }

  // ==========================================================================
  // Public API (used by main.ts)
  // ==========================================================================

  async enterPreview(): Promise<void> {
    if (this.xrSession) await this.exitToMenu();
    this.mode = 'preview';
    this.phase = 'playing';
    this.scene.background = this.previewBg;
    this.renderer.setClearAlpha(1);
    this.xrLights.visible = false;
    this.xrRoom.group.visible = false;
    this.xrHands.group.visible = false;
    this.xrHud.setVisible(false);
    this.previewRoom.group.visible = true;
    this.previewRoom.reset();
    this.previewFists.setEnabled(true);
    this.applyPreviewCamera(0, 1 / 60);
    this.startRound();
  }

  async enterXR(): Promise<void> {
    if (this.mode === 'xr') return;
    if (!navigator.xr) {
      throw new Error('WebXR is not available in this browser.');
    }
    if (this.xrSession) await this.exitToMenu();
    this.sfx.unlock();

    const session = await navigator.xr.requestSession('immersive-ar', {
      requiredFeatures: ['local-floor'],
      optionalFeatures: ['hand-tracking', 'plane-detection'],
    });
    this.xrSession = session;
    session.addEventListener('end', this.onXrSessionEnd, { once: true });

    try {
      this.renderer.xr.enabled = true;
      this.renderer.xr.setReferenceSpaceType('local-floor');
      await this.renderer.xr.setSession(session);
    } catch (error) {
      session.removeEventListener('end', this.onXrSessionEnd);
      this.xrSession = null;
      this.renderer.xr.enabled = false;
      try {
        await session.end();
      } catch {
        /* ignore */
      }
      throw error;
    }

    // From here on the headset drives the camera.
    this.mode = 'xr';
    this.phase = 'scan';
    this.scene.background = null;
    this.renderer.setClearAlpha(0);
    this.previewRoom.group.visible = false;
    this.previewRoom.reset();
    this.previewFists.setEnabled(false);
    this.xrLights.visible = true;
    this.xrRoom.group.visible = true;
    this.xrHands.group.visible = true;

    this.clearMonsters();
    this.cancelPreviewGrab();
    this.fx.clear();
    this.clearBanner();
    this.xrRoom.reset();
    this.xrHands.reset();
    this.xrScanElapsed = 0;
    this.scanBannerT = 0;
    this.scanBannerKey = '';
    this.scanHandsSeen = false;
    this.xrRestartT = 0;
    this.xrLastCountdown = -1;
    this.xrEndStats = null;
    this.xrPlayerFloor.set(0, 0, 0);
    this.xrForward.set(0, 0, -1);
    this.xrWallRadius = 4.2;
    this.bannerShown = false;
    this.bannerTimer = 0;

    this.xrHud.setVisible(true);
    this.xrHud.hideHud();
    this.xrHud.setBanner({
      kicker: 'ROOM SCAN',
      title: 'SCANNING...',
      subtitle: 'Look at the floor, walls and furniture.\nMonsters will use what I find.',
      progress: 0,
    });
  }

  async exitToMenu(): Promise<void> {
    if (this.xrSession) {
      const session = this.xrSession;
      try {
        await session.end();
      } catch {
        this.onXrSessionEnd();
      }
      return;
    }
    this.returnToIdle();
    this.callbacks.onXrEnded();
  }

  /** Restart the flat-screen preview round. */
  restartPreview(): void {
    if (this.mode !== 'preview') return;
    this.clearBanner();
    this.startRound();
  }

  /** Preview: slap the nearest monster in reach (PUNCH button / Space). */
  previewPunchNearest(): void {
    if (this.mode !== 'preview' || this.phase !== 'playing') return;
    let best: Monster | null = null;
    let bestDist = Infinity;
    for (const m of this.monsters) {
      if (!m.hittable) continue;
      const d = Math.hypot(m.group.position.x - PREVIEW_PLAYER.x, m.group.position.z - PREVIEW_PLAYER.z);
      if (d <= GAME.previewReach && d < bestDist) {
        best = m;
        bestDist = d;
      }
    }
    if (best) {
      this.previewPunchMonster(best);
    } else {
      this.previewFists.punch(null);
      this.sfx.play('whiff');
      this.callbacks.onToast('No monster in reach. Let them come closer to slap!', 'info');
    }
  }

  // --- Preview pointer: tap = slap, press + drag + let go = grab + throw -------

  /** Start a grab on a monster under the pointer. Returns true if grabbed. */
  previewPointerDown(clientX: number, clientY: number, pointerId: number): boolean {
    if (this.mode !== 'preview' || this.phase !== 'playing') return false;
    if (this.previewGrab) return true;
    const monster = this.pickMonsterAt(clientX, clientY);
    if (!monster) return false;
    const dist = Math.hypot(
      monster.group.position.x - PREVIEW_PLAYER.x,
      monster.group.position.z - PREVIEW_PLAYER.z,
    );
    if (dist > GAME.previewReach) {
      this.previewFists.punch(monster.center);
      this.sfx.play('whiff');
      this.callbacks.onToast('Too far! Let them come closer, then tap or grab.', 'info');
      return false;
    }
    if (!monster.grab('preview')) return false;
    this.previewGrab = {
      monster,
      pointerId,
      downAt: performance.now() / 1000,
      startX: clientX,
      startY: clientY,
      moved: false,
      holdPos: monster.center.clone(),
      rayDir: new THREE.Vector3(0, 0, -1),
    };
    this.updatePreviewGrabPoint(clientX, clientY);
    this.sfx.play('grab');
    return true;
  }

  previewPointerMove(clientX: number, clientY: number, pointerId: number): void {
    const grab = this.previewGrab;
    if (!grab || grab.pointerId !== pointerId) return;
    if (Math.hypot(clientX - grab.startX, clientY - grab.startY) > 10) grab.moved = true;
    this.updatePreviewGrabPoint(clientX, clientY);
  }

  previewPointerUp(clientX: number, clientY: number, pointerId: number): void {
    const grab = this.previewGrab;
    if (!grab || grab.pointerId !== pointerId) return;
    this.updatePreviewGrabPoint(clientX, clientY);
    this.previewGrab = null;
    const monster = grab.monster;
    if (!monster.heldState) return;
    const elapsed = performance.now() / 1000 - grab.downAt;
    if (!grab.moved && elapsed < 0.26) {
      // A quick tap is a slap.
      monster.letGo();
      this.previewPunchMonster(monster);
      return;
    }
    // Let go with a throw along the pointer ray.
    const dir = grab.rayDir.clone();
    if (dir.lengthSq() < 0.5) dir.set(0, 0, -1);
    dir.normalize();
    dir.y = Math.max(dir.y, 0) + 0.1;
    dir.normalize();
    monster.launch('preview', dir.multiplyScalar(GAME.previewThrowSpeed));
    this.sfx.play('throw');
    this.shake = Math.max(this.shake, 0.18);
  }

  previewPointerCancel(pointerId: number): void {
    const grab = this.previewGrab;
    if (!grab || grab.pointerId !== pointerId) return;
    this.previewGrab = null;
    if (grab.monster.heldState) grab.monster.letGo();
  }

  /** Preview: tap the FIREBALL button (or press F) to shoot one fireball. */
  previewFire(): void {
    if (this.mode !== 'preview' || this.phase !== 'playing') return;
    if (this.previewFireCooldown > 0) return;
    if (this.ammo <= 0) {
      this.sfx.play('empty');
      this.callbacks.onToast('Out of fireballs! Slap monsters to earn more.', 'warn');
      return;
    }
    this.ammo--;
    this.previewFireCooldown = GAME.fireballCooldown;
    this.castPreviewFireball();
    this.pushHud();
  }

  dispose(): void {
    this.disposed = true;
    window.removeEventListener('resize', this.onResize);
    this.renderer.setAnimationLoop(null);
    if (this.xrSession) void this.xrSession.end().catch(() => undefined);
    this.clearMonsters();
    this.fx.clear();
    this.renderer.dispose();
  }

  // ==========================================================================
  // Main loop
  // ==========================================================================

  private readonly tick = (_timeMs: number, frameArg?: XRFrame): void => {
    if (this.disposed) return;
    const now = performance.now() / 1000;
    let dt = this.lastNow < 0 ? 1 / 60 : now - this.lastNow;
    this.lastNow = now;
    dt = Math.min(0.05, Math.max(0.0005, dt));
    const frame = frameArg ?? null;

    if (this.mode === 'xr') {
      this.updateXR(dt, now, frame);
    } else {
      this.updateFlat(dt, now);
    }

    if (this.bannerShown && this.bannerTimer > 0) {
      this.bannerTimer -= dt;
      if (this.bannerTimer <= 0) this.clearBanner();
    }

    this.fx.update(dt, this.camera);
    this.renderer.render(this.scene, this.camera);
  };

  private updateFlat(dt: number, time: number): void {
    this.previewRoom.update(dt, time);

    if (this.mode === 'idle') {
      this.applyIdleCamera(time);
      this.previewFists.update(dt);
      return;
    }

    // preview
    this.applyPreviewCamera(dt, time);
    if (this.phase === 'playing') this.updatePlaying(dt, time);

    const held: Partial<Record<HoldSlot, HoldTarget>> = {};
    if (this.previewGrab) {
      const grab = this.previewGrab;
      const dir = new THREE.Vector3().subVectors(grab.holdPos, PREVIEW_CAMERA);
      dir.y = 0;
      if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
      dir.normalize();
      held.preview = { pos: grab.holdPos, dir };
      if (!grab.monster.heldState) this.previewGrab = null;
    }

    if (this.phase === 'playing' || this.phase === 'ended') {
      this.updateMonsters(dt, time, PREVIEW_PLAYER, this.phase === 'ended', this.phase === 'playing', held);
      this.updateThrownMonsters();
    }
    this.previewFists.update(dt);
  }

  private updateXR(dt: number, now: number, frame: XRFrame | null): void {
    const refSpace = this.renderer.xr.getReferenceSpace();
    let havePose = false;
    if (frame && refSpace) {
      const viewer = frame.getViewerPose(refSpace);
      if (viewer) {
        const p = viewer.transform.position;
        const q = viewer.transform.orientation;
        this.headPos.set(p.x, p.y, p.z);
        this.headQuat.set(q.x, q.y, q.z, q.w);
        havePose = true;
      }
    }
    if (!havePose) {
      this.camera.getWorldPosition(this.headPos);
      this.camera.getWorldQuaternion(this.headQuat);
    }
    this.xrPlayerFloor.set(this.headPos.x, 0, this.headPos.z);
    this.xrForward.set(0, 0, -1).applyQuaternion(this.headQuat);
    this.xrForward.y = 0;
    if (this.xrForward.lengthSq() < 1e-4) this.xrForward.set(0, 0, -1);
    this.xrForward.normalize();

    let hands: XRHandEvents = {
      punches: [],
      fires: [],
      grips: [],
      releases: [],
      palms: {},
      tracked: 0,
    };
    if (frame && refSpace) {
      hands = this.xrHands.update(frame, refSpace, this.headPos, now, dt, this.ammo);
    }

    if (this.phase === 'scan') {
      if (frame && refSpace) this.xrRoom.processFrame(frame, refSpace);
      if (hands.tracked > 0) this.scanHandsSeen = true;
      this.xrScanElapsed += dt;
      this.updateScanBanner(dt);
      this.xrHud.update(dt);
      if (this.xrScanElapsed >= GAME.scanTime) this.finishScan();
      this.xrRoom.update(dt, now, this.camera);
      return;
    }

    if (this.phase === 'playing') {
      this.processXrHands(hands);
      if (this.phase === 'playing') this.updatePlaying(dt, now);
    }

    const held = this.buildXrHeld(hands.palms);
    if (this.phase === 'playing' || this.phase === 'ended') {
      this.updateMonsters(
        dt,
        now,
        this.xrPlayerFloor,
        this.phase === 'ended',
        this.phase === 'playing' && this.hearts > 0,
        held,
      );
      this.updateThrownMonsters();
    }

    if (this.phase === 'ended') this.updateXrEnded(dt);

    this.xrRoom.update(dt, now, this.camera);
    this.xrHud.update(dt);
  }

  // ==========================================================================
  // Camera helpers
  // ==========================================================================

  private onResize = (): void => {
    if (this.mode === 'xr' || this.xrSession) return;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.setSize(w, h, false);
    const aspect = w / Math.max(1, h);
    this.camera.aspect = aspect;
    this.camera.fov = previewFov(aspect);
    this.camera.updateProjectionMatrix();
  };

  private applyIdleCamera(time: number): void {
    if (this.mode === 'xr') return;
    this.camera.position.set(
      PREVIEW_CAMERA.x + Math.sin(time * 0.24) * 0.22,
      PREVIEW_CAMERA.y + Math.sin(time * 0.31) * 0.025,
      PREVIEW_CAMERA.z,
    );
    this.camera.lookAt(
      PREVIEW_LOOK_AT.x + Math.sin(time * 0.19) * 0.12,
      PREVIEW_LOOK_AT.y + 0.02,
      PREVIEW_LOOK_AT.z,
    );
    this.camera.updateMatrixWorld();
  }

  private applyPreviewCamera(dt: number, _time: number): void {
    this.shake = Math.max(0, this.shake - dt * 2.3);
    this.camera.position.copy(PREVIEW_CAMERA);
    this.camera.lookAt(PREVIEW_LOOK_AT);
    if (this.shake > 0.001) {
      const s = this.shake * 0.06;
      this.camera.position.x += (Math.random() - 0.5) * s;
      this.camera.position.y += (Math.random() - 0.5) * s;
      this.camera.position.z += (Math.random() - 0.5) * s * 0.5;
    }
    this.camera.updateMatrixWorld();
  }

  // ==========================================================================
  // Rounds, waves, HUD state
  // ==========================================================================

  private startRound(intro?: { state: BannerState; duration: number }): void {
    this.clearMonsters();
    this.cancelPreviewGrab();
    this.fx.clear();
    this.hearts = MAX_HEARTS;
    this.score = 0;
    this.ammo = GAME.startAmmo;
    this.combo = 0;
    this.comboTimer = 0;
    this.bonks = 0;
    this.roundTime = 0;
    this.waveIndex = -1;
    this.waveActive = false;
    this.spawnQueue = [];
    this.spawnTimer = 0;
    this.nextWaveDelay = 0.8;
    this.anchorCursor = 0;
    this.shake = 0;
    this.previewFireCooldown = 0;
    this.heldMonsters = {};
    this.phase = 'playing';
    this.xrRestartT = 0;
    this.xrEndStats = null;
    this.bannerTimer = 0;
    this.bannerShown = false;

    if (this.mode === 'preview') {
      this.callbacks.onBanner(null);
    } else if (this.mode === 'xr') {
      this.xrHud.setVisible(true);
      this.xrHud.setBanner(null);
    }

    if (intro) {
      this.showBanner(intro.state, intro.duration);
      this.nextWaveDelay = intro.duration + 0.1;
    }

    this.pushHud();
  }

  private startNextWave(): void {
    this.waveIndex++;
    if (this.waveIndex >= WAVES.length) return;
    this.waveActive = true;
    this.spawnQueue = [...WAVES[this.waveIndex]];
    this.spawnTimer = 0.3;
    const waveNo = this.waveIndex + 1;
    this.showBanner(
      {
        kicker: `WAVE ${waveNo} OF ${WAVES.length}`,
        title: `WAVE ${waveNo}`,
        subtitle:
          waveNo === 1
            ? 'Slap with your hands. Grab + throw!\nFinger gun = fireball (5 shots)!'
            : waveNo === 2
              ? 'More monsters! Keep your combo alive.'
              : 'Last wave! Clear the house!',
      },
      1.5,
    );
    this.sfx.play('wave');
    this.pushHud();
  }

  private spawnNextMonster(): void {
    const type = this.spawnQueue.shift();
    if (!type) return;
    const anchors =
      this.mode === 'xr' && this.xrRoom.anchors.length > 0
        ? this.xrRoom.anchors
        : this.previewRoom.anchors;
    if (anchors.length === 0) return;
    const anchor = anchors[this.anchorCursor % anchors.length];
    this.anchorCursor++;
    const target = this.mode === 'xr' ? this.xrPlayerFloor : PREVIEW_PLAYER;
    const yaw = Math.atan2(target.x - anchor.floor.x, target.z - anchor.floor.z);
    const monster = new Monster(this.nextMonsterId++, type, this.monsterLayer);
    monster.spawn(anchor.portal, anchor.floor, yaw);
    this.monsters.push(monster);
    if (this.mode === 'preview') {
      if (anchor.previewProp) this.previewRoom.trigger(anchor.previewProp);
    } else {
      this.xrRoom.pulsePortal(anchor.id);
    }
    this.sfx.play('spawn');
    this.pushHud();
  }

  private updatePlaying(dt: number, _time: number): void {
    this.roundTime += dt;

    if (this.comboTimer > 0) {
      this.comboTimer -= dt;
      if (this.comboTimer <= 0) {
        this.comboTimer = 0;
        this.combo = 0;
        this.pushHud();
      }
    }

    if (this.previewFireCooldown > 0) {
      this.previewFireCooldown = Math.max(0, this.previewFireCooldown - dt);
    }

    this.updateFireballs();

    if (!this.waveActive) {
      this.nextWaveDelay -= dt;
      if (this.nextWaveDelay <= 0) this.startNextWave();
      return;
    }

    if (this.spawnQueue.length > 0) {
      this.spawnTimer -= dt;
      if (this.spawnTimer <= 0) {
        this.spawnNextMonster();
        this.spawnTimer = Math.max(0.62, 1.08 - this.waveIndex * 0.09 + Math.random() * 0.2);
      }
    }

    if (this.spawnQueue.length === 0 && !this.monsters.some((m) => m.alive)) {
      this.waveActive = false;
      if (this.waveIndex >= WAVES.length - 1) {
        this.endRound(true);
        return;
      }
      this.nextWaveDelay = 1.5;
    }
  }

  private endRound(won: boolean): void {
    if (this.phase === 'ended') return;
    this.phase = 'ended';
    this.waveActive = false;
    this.spawnQueue = [];
    this.dropAllHeld();

    const prevBest = this.loadBest();
    const best = Math.max(prevBest, this.score);
    this.saveBest(best);
    const stats: EndStats = {
      won,
      score: this.score,
      bonks: this.bonks,
      timeSec: Math.round(this.roundTime * 10) / 10,
      best,
      wave: Math.max(1, this.waveIndex + 1),
      waveCount: WAVES.length,
    };
    this.sfx.play(won ? 'win' : 'lose');
    this.pushHud();

    if (this.mode === 'preview') {
      this.clearBanner();
      this.callbacks.onEnd(stats);
    } else {
      this.bannerShown = true;
      this.bannerTimer = -1;
      this.xrEndStats = stats;
      this.xrRestartT = GAME.xrRoundRestartDelay;
      this.xrLastCountdown = -1;
      this.updateXrEndBanner();
    }
  }

  private updateXrEnded(dt: number): void {
    if (!this.xrEndStats) return;
    this.xrRestartT = Math.max(0, this.xrRestartT - dt);
    const countdown = Math.ceil(this.xrRestartT);
    if (countdown !== this.xrLastCountdown) {
      this.xrLastCountdown = countdown;
      this.updateXrEndBanner();
    }
    if (this.xrRestartT <= 0) {
      this.xrRestartT = 0;
      this.startRound();
    }
  }

  private updateXrEndBanner(): void {
    const stats = this.xrEndStats;
    if (!stats) return;
    const n = Math.max(0, Math.ceil(this.xrRestartT));
    const title = stats.won ? 'HOUSE CLEARED!' : 'SNACK RAIDED!';
    const kicker = stats.won ? 'ROUND COMPLETE' : 'THE MONSTERS GOT YOU';
    const next = n > 0 ? `Next round starts in ${n}...` : 'Here they come again!';
    this.bannerShown = true;
    this.bannerTimer = -1;
    this.xrHud.setBanner({
      kicker,
      title,
      subtitle: `Score ${stats.score}  •  Bonks ${stats.bonks}\n${next}`,
    });
  }

  private pushHud(): void {
    const state = this.hudState();
    this.callbacks.onHud(state);
    if (this.mode === 'xr' && this.phase !== 'scan') this.xrHud.setHud(state);
  }

  private hudState(): HudState {
    return {
      score: this.score,
      wave: Math.max(1, Math.min(WAVES.length, this.waveIndex + 1)),
      waveCount: WAVES.length,
      monstersLeft: this.remainingThisWave(),
      hearts: this.hearts,
      maxHearts: MAX_HEARTS,
      combo: Math.max(1, this.combo),
      ammo: this.ammo,
      maxAmmo: GAME.maxAmmo,
    };
  }

  private remainingThisWave(): number {
    const alive = this.monsters.filter((m) => m.alive).length;
    if (this.waveIndex < 0) return WAVES[0].length;
    if (this.waveActive) return this.spawnQueue.length + alive;
    if (this.phase === 'playing') return 0;
    return alive;
  }

  private showBanner(state: BannerState, duration: number): void {
    this.bannerShown = true;
    this.bannerTimer = duration;
    if (this.mode === 'xr') this.xrHud.setBanner(state);
    else this.callbacks.onBanner(state);
  }

  private clearBanner(): void {
    this.bannerShown = false;
    this.bannerTimer = 0;
    if (this.mode === 'xr') this.xrHud.setBanner(null);
    else this.callbacks.onBanner(null);
  }

  private loadBest(): number {
    try {
      const raw = window.localStorage.getItem(BEST_KEY);
      const n = raw ? Number.parseInt(raw, 10) : 0;
      return Number.isFinite(n) && n > 0 ? n : 0;
    } catch {
      return 0;
    }
  }

  private saveBest(value: number): void {
    try {
      window.localStorage.setItem(BEST_KEY, String(value));
    } catch {
      /* storage may be blocked; ignore */
    }
  }

  // ==========================================================================
  // Monster updates + combat
  // ==========================================================================

  private updateMonsters(
    dt: number,
    time: number,
    target: THREE.Vector3,
    frozen: boolean,
    playerAlive: boolean,
    held: Partial<Record<HoldSlot, HoldTarget>> = {},
  ): void {
    if (this.monsters.length === 0) return;
    const ctx = { target, others: this.monsters, playerAlive, frozen, held };
    for (const monster of this.monsters) {
      const events = monster.update(dt, time, ctx);
      if (events.attacked) this.damagePlayer();
    }
    let write = 0;
    for (const monster of this.monsters) {
      if (monster.state === 'gone') monster.dispose();
      else this.monsters[write++] = monster;
    }
    this.monsters.length = write;
  }

  private damagePlayer(): void {
    if (this.phase !== 'playing' || this.hearts <= 0) return;
    this.hearts--;
    this.combo = 0;
    this.comboTimer = 0;
    this.shake = Math.max(this.shake, 0.5);
    this.sfx.play('hurt');
    this.callbacks.onHurt();
    if (this.mode === 'xr') this.xrHud.flashHurt();
    else this.callbacks.onToast('Ouch! A monster bonked you!', 'warn');
    this.pushHud();
    if (this.hearts <= 0) this.endRound(false);
  }

  private hitMonster(
    monster: Monster,
    direction: THREE.Vector3,
    damage: number,
    power: number,
    source: 'punch' | 'fireball' | 'throw',
  ): boolean {
    const res = monster.hit(damage, direction, power);
    if (!res.hit) return false;
    const center = monster.center.clone();
    if (source === 'fireball') {
      this.fx.fireImpact(center);
    } else if (source === 'punch') {
      this.fx.punchSparks(center, 0xffe169);
      this.fx.bonk(
        center.clone().add(new THREE.Vector3(0, 0.3, 0)),
        BONK_WORDS[Math.floor(Math.random() * BONK_WORDS.length)],
        '#ffe169',
      );
    }
    if (source !== 'throw') this.sfx.play(res.died ? 'poof' : 'hit');
    if (res.died) this.registerKill(monster);
    return true;
  }

  private registerKill(monster: Monster): void {
    const base = monster.def.score;
    this.combo = this.comboTimer > 0 ? Math.min(5, this.combo + 1) : 1;
    this.comboTimer = GAME.comboWindow;
    const points = base * this.combo;
    this.score += points;
    this.bonks++;
    this.fx.poof(monster.center.clone(), MONSTER_COLORS[monster.type]);
    this.fx.popText(
      monster.center.clone().add(new THREE.Vector3(0, 0.64, 0)),
      `+${points}`,
      { color: '#9df5c0', height: 0.27, rise: 0.65, life: 1.0 },
    );
    if (this.ammo < GAME.maxAmmo) {
      this.ammo = Math.min(GAME.maxAmmo, this.ammo + GAME.ammoPerKill);
      this.fx.popText(
        monster.center.clone().add(new THREE.Vector3(0, 1.0, 0)),
        '+1 FIREBALL',
        { color: '#ffb13b', height: 0.2, rise: 0.6, life: 0.95 },
      );
    }
    this.callbacks.onHitConfirmed(points, this.combo, monster.def.name);
    this.pushHud();
  }

  private previewPunchMonster(monster: Monster): void {
    this.sfx.play('punch');
    this.previewFists.punch(monster.center.clone());
    this.shake = Math.max(this.shake, 0.28);
    const dir = new THREE.Vector3(
      monster.group.position.x - PREVIEW_PLAYER.x,
      0,
      monster.group.position.z - PREVIEW_PLAYER.z,
    );
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
    dir.normalize();
    this.hitMonster(monster, dir, GAME.punchDamage, GAME.punchKnockback, 'punch');
  }

  // ==========================================================================
  // Preview pointer + fireballs
  // ==========================================================================

  private pickMonsterAt(clientX: number, clientY: number): Monster | null {
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.camera.updateMatrixWorld();
    this.raycaster.setFromCamera(new THREE.Vector2(nx, ny), this.camera);
    const hits = this.raycaster.intersectObjects(this.monsterLayer.children, true);
    for (const hit of hits) {
      let obj: THREE.Object3D | null = hit.object;
      let id: number | undefined;
      while (obj) {
        if (obj.userData.monsterId !== undefined) {
          id = obj.userData.monsterId as number;
          break;
        }
        obj = obj.parent;
      }
      if (id === undefined) continue;
      const monster = this.monsters.find((m) => m.id === id);
      if (monster && monster.hittable) return monster;
    }
    return null;
  }

  private updatePreviewGrabPoint(clientX: number, clientY: number): void {
    const grab = this.previewGrab;
    if (!grab) return;
    const rect = this.canvas.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const nx = ((clientX - rect.left) / rect.width) * 2 - 1;
    const ny = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.camera.updateMatrixWorld();
    const origin = new THREE.Vector3().setFromMatrixPosition(this.camera.matrixWorld);
    const dir = new THREE.Vector3(nx, ny, 0.5).unproject(this.camera).sub(origin).normalize();
    grab.rayDir.copy(dir);
    // Hold the monster on a vertical plane in front of the player.
    const planeZ = PREVIEW_PLAYER.z - GAME.previewGrabPlaneOffset;
    let t = dir.z < -0.05 ? (planeZ - origin.z) / dir.z : 1.6;
    t = THREE.MathUtils.clamp(t, 0.6, 4.5);
    const p = origin.clone().addScaledVector(dir, t);
    p.x = THREE.MathUtils.clamp(p.x, -4.3, 4.3);
    p.y = THREE.MathUtils.clamp(p.y, 0.35, 2.7);
    p.z = THREE.MathUtils.clamp(p.z, PREVIEW_WALL_BACK + 0.35, PREVIEW_PLAYER.z - 0.45);
    grab.holdPos.copy(p);
  }

  private cancelPreviewGrab(): void {
    const grab = this.previewGrab;
    this.previewGrab = null;
    if (grab && grab.monster.heldState) grab.monster.letGo();
  }

  private dropAllHeld(): void {
    this.cancelPreviewGrab();
    for (const hand of ['left', 'right'] as const) {
      const m = this.heldMonsters[hand];
      if (m && m.heldState) m.letGo();
    }
    this.heldMonsters = {};
  }

  private castPreviewFireball(): void {
    this.camera.updateMatrixWorld();
    const camPos = new THREE.Vector3().setFromMatrixPosition(this.camera.matrixWorld);
    const forward = new THREE.Vector3(0, 0, -1).applyQuaternion(this.camera.quaternion).normalize();

    // Aim at the monster nearest the centre of the view.
    let target: Monster | null = null;
    let bestDot: number = GAME.previewFireAimCos;
    for (const m of this.monsters) {
      if (!m.hittable) continue;
      const to = m.center.clone().sub(camPos);
      const dist = to.length();
      if (dist > GAME.previewFireRange + 1) continue;
      const dot = to.normalize().dot(forward);
      if (dot > bestDot) {
        bestDot = dot;
        target = m;
      }
    }

    const origin = new THREE.Vector3(0.26, -0.22, -0.62).applyMatrix4(this.camera.matrixWorld);
    const dir = target ? target.center.clone().sub(origin).normalize() : forward.clone();
    this.previewFists.punch(null);
    this.sfx.play('pew');
    this.shake = Math.max(this.shake, 0.16);
    this.fx.punchSparks(origin.clone().addScaledVector(dir, 0.08), 0xffb13b);
    this.fx.spawnFireball(
      origin.clone().addScaledVector(dir, 0.1),
      dir,
      GAME.fireballSpeed,
      GAME.fireballRange,
    );
  }

  private updateFireballs(): void {
    const balls = this.fx.fireballs.slice();
    if (balls.length === 0) return;
    const player = this.mode === 'xr' ? this.xrPlayerFloor : PREVIEW_PLAYER;
    const seg = new THREE.Vector3();
    const toCenter = new THREE.Vector3();
    const closest = new THREE.Vector3();
    for (const fb of balls) {
      if (fb.dead) continue;
      for (const m of this.monsters) {
        if (!m.hittable) continue;
        seg.subVectors(fb.pos, fb.prev);
        const segLen2 = seg.lengthSq();
        toCenter.subVectors(m.center, fb.prev);
        const t = segLen2 > 1e-8 ? THREE.MathUtils.clamp(toCenter.dot(seg) / segLen2, 0, 1) : 0;
        closest.copy(fb.prev).addScaledVector(seg, t);
        if (closest.distanceTo(m.center) > m.def.hitRadius + GAME.fireballRadius) continue;
        const knock = new THREE.Vector3(fb.vel.x, 0, fb.vel.z);
        if (knock.lengthSq() < 1e-4) {
          knock.set(m.group.position.x - player.x, 0, m.group.position.z - player.z);
        }
        if (knock.lengthSq() < 1e-4) knock.set(0, 0, -1);
        knock.normalize();
        const hitAt = closest.clone();
        this.fx.killFireball(fb);
        this.fx.fireImpact(hitAt);
        this.sfx.play('hit');
        this.shake = Math.max(this.shake, 0.22);
        this.hitMonster(m, knock, GAME.fireballDamage, GAME.fireballKnockback, 'fireball');
        break;
      }
    }
  }

  /** Resolve thrown monsters hitting other monsters, walls or the floor. */
  private updateThrownMonsters(): void {
    if (this.monsters.length === 0) return;
    const player = this.mode === 'xr' ? this.xrPlayerFloor : PREVIEW_PLAYER;
    const others = this.monsters.slice();
    for (const m of others) {
      if (m.state !== 'thrown') continue;
      const c = m.center;

      // --- Hit another monster ------------------------------------------------
      let collided = false;
      for (const other of others) {
        if (other === m || !other.hittable) continue;
        const dx = other.center.x - c.x;
        const dy = other.center.y - c.y;
        const dz = other.center.z - c.z;
        const reach = m.def.hitRadius + other.def.hitRadius + 0.16;
        if (dx * dx + dy * dy + dz * dz > reach * reach) continue;
        const dir = new THREE.Vector3(dx, 0, dz);
        if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
        dir.normalize();
        this.fx.bonk(other.center.clone().add(new THREE.Vector3(0, 0.34, 0)), 'KAPOW!', '#ffb13b');
        this.fx.punchSparks(other.center.clone(), 0xffe169);
        this.fx.ring(other.center.clone(), 0xffb13b, 0.2, 1.1, 0.3, true);
        this.sfx.play('smack');
        this.shake = Math.max(this.shake, 0.45);
        this.hitMonster(other, dir, GAME.throwHitDamage, GAME.throwKnockback, 'throw');
        this.hitMonster(m, dir.clone().multiplyScalar(-1), GAME.throwHitDamage, 3.5, 'throw');
        collided = true;
        break;
      }
      if (collided || m.state !== 'thrown') continue;

      // --- Hit a wall or the ceiling -------------------------------------------
      const v = m.velocity;
      const hitDir = new THREE.Vector3(v.x, 0, v.z);
      const p = m.group.position;
      let hitWall = false;
      if (this.mode === 'preview') {
        hitWall =
          p.x < -PREVIEW_WALL_X ||
          p.x > PREVIEW_WALL_X ||
          p.z < PREVIEW_WALL_BACK ||
          p.z > PREVIEW_WALL_FRONT ||
          c.y > ROOM_CEILING;
      } else {
        const dx = c.x - player.x;
        const dz = c.z - player.z;
        const dist = Math.hypot(dx, dz);
        hitWall = dist > this.xrWallRadius || c.y > ROOM_CEILING;
        if (hitWall && dist > 1e-3) hitDir.set(dx, 0, dz);
      }
      if (hitWall) {
        if (hitDir.lengthSq() < 1e-4) hitDir.set(0, 0, -1);
        hitDir.normalize();
        this.fx.punchSparks(c.clone(), 0xffe169);
        this.fx.ring(c.clone(), 0xffe169, 0.2, 1.0, 0.28, true);
        this.fx.bonk(c.clone().add(new THREE.Vector3(0, 0.34, 0)), 'THUD!', '#ffe169');
        this.sfx.play('smack');
        this.shake = Math.max(this.shake, 0.35);
        this.hitMonster(m, hitDir.clone().multiplyScalar(-1), GAME.throwWallDamage, 3.5, 'throw');
        continue;
      }

      // --- Slowed down: land and go back to chasing ----------------------------
      if (m.throwSpeed < 1.6) m.letGo();
    }
  }

  // ==========================================================================
  // XR hands, scanning, round loop
  // ==========================================================================

  private updateScanBanner(dt: number): void {
    this.scanBannerT -= dt;
    if (this.scanBannerT > 0) return;
    this.scanBannerT = 0.12;
    const summary = this.xrRoom.summary;
    const progress = Math.min(1, this.xrScanElapsed / GAME.scanTime);
    let subtitle: string;
    if (summary.planeCount > 0) {
      const spots = summary.furnitureCount + summary.wallCount;
      subtitle = `Found ${summary.planeCount} surfaces and ${spots} monster spots.\nKeep looking at the floor, walls and furniture.`;
    } else {
      subtitle = 'Look at the floor, walls and furniture to help me find your room.';
    }
    if (this.xrScanElapsed > 1.6 && !this.scanHandsSeen) {
      subtitle += '\nNo hands seen — check Hand Tracking is on in Settings.';
    }
    const key = `${subtitle}|${Math.round(progress * 60)}`;
    if (key === this.scanBannerKey) return;
    this.scanBannerKey = key;
    this.xrHud.setBanner({
      kicker: 'ROOM SCAN',
      title: `SCANNING ${Math.round(progress * 100)}%`,
      subtitle,
      progress,
    });
  }

  private finishScan(): void {
    const summary = this.xrRoom.finishScan(this.xrPlayerFloor, this.xrForward);
    // Thrown monsters count as hitting a wall once they pass the room spots.
    let maxDist = 0;
    for (const a of this.xrRoom.anchors) {
      maxDist = Math.max(
        maxDist,
        Math.hypot(a.floor.x - this.xrPlayerFloor.x, a.floor.z - this.xrPlayerFloor.z),
      );
    }
    this.xrWallRadius = THREE.MathUtils.clamp(maxDist + 1.5, 3.4, 6.5);
    this.xrHands.reset();
    this.scanBannerKey = '';
    this.startRound({
      state: {
        kicker: 'ROOM READY',
        title: "LET'S GO!",
        subtitle: summary.usingFallback
          ? `Surfaces found: ${summary.planeCount}. Using magic monster doors around you.`
          : `Surfaces found: ${summary.planeCount} • Monster spots: ${this.xrRoom.anchors.length}`,
      },
      duration: 1.15,
    });
  }

  private buildXrHeld(palms: XRHandEvents['palms']): Partial<Record<HoldSlot, HoldTarget>> {
    const held: Partial<Record<HoldSlot, HoldTarget>> = {};
    for (const hand of ['left', 'right'] as const) {
      const m = this.heldMonsters[hand];
      if (!m) continue;
      if (!m.heldState) {
        delete this.heldMonsters[hand];
        continue;
      }
      const palm = palms[hand];
      if (!palm) continue;
      const dir = new THREE.Vector3().subVectors(palm, this.headPos);
      dir.y = 0;
      if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
      dir.normalize();
      const pos = palm.clone().add(new THREE.Vector3(0, 0.07, 0)).addScaledVector(dir, 0.2);
      held[hand] = { pos, dir };
    }
    return held;
  }

  private processXrHands(events: XRHandEvents): void {
    // 1. Close a hand near a monster to grab it.
    const grippedHands = new Set<'left' | 'right'>();
    for (const grip of events.grips) {
      grippedHands.add(grip.hand);
      if (this.heldMonsters[grip.hand]) continue;
      const target = this.findGrabTarget(grip.origin);
      if (target && target.grab(grip.hand)) {
        this.heldMonsters[grip.hand] = target;
        this.sfx.play('grab');
      }
    }

    // 2. Open the hand to throw what it holds.
    for (const release of events.releases) {
      const m = this.heldMonsters[release.hand];
      if (!m) continue;
      delete this.heldMonsters[release.hand];
      if (!m.heldState) continue;
      const v = this.throwVelocity(release);
      m.launch(release.hand, v);
      this.sfx.play('throw');
      this.shake = Math.max(this.shake, 0.18);
    }

    // 3. Slaps and punches: any fast hand that is not holding a monster.
    for (const punch of events.punches) {
      if (this.heldMonsters[punch.hand] || grippedHands.has(punch.hand)) continue;
      this.handleXrStrike(punch);
    }

    // 4. Finger-gun shots.
    for (const fire of events.fires) this.handleXrFireball(fire);
  }

  private findGrabTarget(origin: THREE.Vector3): Monster | null {
    let best: Monster | null = null;
    let bestDist = Infinity;
    for (const m of this.monsters) {
      if (!m.hittable) continue;
      const dist = m.center.distanceTo(origin);
      if (dist > GAME.xrGrabReach + m.def.hitRadius * 0.5) continue;
      if (dist < bestDist) {
        best = m;
        bestDist = dist;
      }
    }
    return best;
  }

  private throwVelocity(release: XRGripEvent): THREE.Vector3 {
    const speed = release.velocity.length();
    let v: THREE.Vector3;
    if (speed >= GAME.throwMinHandSpeed) {
      v = release.velocity.clone().setLength(
        THREE.MathUtils.clamp(speed * GAME.throwGain, GAME.throwMinSpeed, GAME.throwMaxSpeed),
      );
    } else {
      // Soft drop when the hand opens without a swing.
      const fwd = release.outward.clone();
      fwd.y = 0;
      if (fwd.lengthSq() < 0.01) fwd.set(0, 0, -1);
      fwd.normalize();
      v = fwd.multiplyScalar(GAME.throwDropSpeed);
    }
    v.y = Math.max(v.y, 0) + 1.4;
    return v;
  }

  private handleXrStrike(event: XRStrikeEvent): void {
    let best: Monster | null = null;
    let bestDist = Infinity;
    for (const m of this.monsters) {
      if (!m.hittable) continue;
      const to = m.center.clone().sub(event.origin);
      const dist = to.length();
      const reach = GAME.xrPunchRadius + m.def.hitRadius * 0.45;
      if (dist > reach) continue;
      // Do not hit monsters behind the striking hand.
      if (dist > 1e-4 && to.clone().normalize().dot(event.direction) < -0.4) continue;
      if (dist < bestDist) {
        best = m;
        bestDist = dist;
      }
    }
    if (!best) {
      this.sfx.play('whiff');
      return;
    }
    this.sfx.play('punch');
    const dir = new THREE.Vector3(
      best.group.position.x - this.xrPlayerFloor.x,
      0,
      best.group.position.z - this.xrPlayerFloor.z,
    );
    if (dir.lengthSq() < 1e-4) dir.set(event.direction.x, 0, event.direction.z);
    if (dir.lengthSq() < 1e-4) dir.set(0, 0, -1);
    dir.normalize();
    this.hitMonster(best, dir, GAME.punchDamage, GAME.punchKnockback, 'punch');
  }

  private handleXrFireball(event: XRFireEvent): void {
    const dir = event.direction.clone().normalize();
    if (this.ammo <= 0) {
      this.sfx.play('empty');
      this.fx.popText(
        event.origin.clone().add(new THREE.Vector3(0, 0.12, 0)),
        'CLICK!',
        { color: '#ffb0b0', height: 0.17, rise: 0.4, life: 0.6 },
      );
      return;
    }
    this.ammo--;
    const origin = event.origin.clone().addScaledVector(dir, 0.06);
    this.fx.punchSparks(origin, 0xffb13b);
    this.fx.spawnFireball(origin, dir, GAME.fireballSpeed, GAME.fireballRange);
    this.sfx.play('pew');
    this.shake = Math.max(this.shake, 0.16);
    this.pushHud();
  }

  // ==========================================================================
  // Session end / idle cleanup
  // ==========================================================================

  private readonly onXrSessionEnd = (): void => {
    if (!this.xrSession) return;
    this.xrSession = null;
    this.returnToIdle();
    this.callbacks.onXrEnded();
  };

  private returnToIdle(): void {
    this.mode = 'idle';
    this.phase = 'menu';
    this.renderer.xr.enabled = false;
    this.scene.background = this.previewBg;
    this.renderer.setClearAlpha(1);
    this.xrLights.visible = false;
    this.xrHands.reset();
    this.xrHands.group.visible = false;
    this.xrRoom.reset();
    this.xrRoom.group.visible = false;
    this.xrHud.setVisible(false);
    this.xrHud.hideHud();
    this.xrHud.setBanner(null);
    this.previewRoom.group.visible = true;
    this.previewRoom.reset();
    this.previewFists.setEnabled(false);
    this.dropAllHeld();
    this.clearMonsters();
    this.fx.clear();
    this.bannerShown = false;
    this.bannerTimer = 0;
    this.callbacks.onBanner(null);
    this.xrRestartT = 0;
    this.xrEndStats = null;
    this.previewFireCooldown = 0;
    this.applyIdleCamera(0);
  }

  private clearMonsters(): void {
    this.dropAllHeld();
    for (const m of this.monsters) m.dispose();
    this.monsters = [];
    this.spawnQueue = [];
  }

  /** Used only for debugging in the console. */
  debugState(): Record<string, unknown> {
    return {
      mode: this.mode,
      phase: this.phase,
      wave: this.waveIndex + 1,
      score: this.score,
      hearts: this.hearts,
      ammo: this.ammo,
      held: Object.entries(this.heldMonsters)
        .filter(([, m]) => m)
        .map(([hand, m]) => `${hand}:${m!.type}`),
      previewGrab: this.previewGrab ? this.previewGrab.monster.type : null,
      fireballs: this.fx.fireballs.length,
      monsters: this.monsters.map((m) => ({
        type: m.type,
        state: m.state,
        hp: m.hp,
        x: Number(m.group.position.x.toFixed(2)),
        z: Number(m.group.position.z.toFixed(2)),
      })),
      anchors: this.mode === 'xr' ? this.xrRoom.anchors.length : this.previewRoom.anchors.length,
      xr: this.xrSession !== null,
    };
  }
}
