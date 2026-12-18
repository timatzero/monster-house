import * as THREE from 'three';
import { GAME, MONSTER_DEFS } from './config';
import { OUTLINE_MAT, addOutline, toon } from './materials';
import { makeTextSprite } from './sprites';
import type { MonsterType } from './types';

export type MonsterState =
  | 'spawning'
  | 'chase'
  | 'windup'
  | 'recover'
  | 'hit'
  | 'held'
  | 'thrown'
  | 'dead'
  | 'gone';

/** Who is holding a grabbed monster. */
export type HoldSlot = 'left' | 'right' | 'preview';

export interface HoldTarget {
  /** Where the monster centre should sit (the hand or pointer point). */
  pos: THREE.Vector3;
  /** Flat direction from the player toward the hold point. */
  dir: THREE.Vector3;
}

export interface MonsterUpdateContext {
  /** Player floor position. Monsters run toward this point. */
  target: THREE.Vector3;
  others: Monster[];
  playerAlive: boolean;
  /** When true (round ended) monsters idle and do not attack. */
  frozen: boolean;
  /** Where monsters held by a hand or the preview pointer should sit. */
  held: Partial<Record<HoldSlot, HoldTarget>>;
}

export interface MonsterUpdateEvents {
  attacked: boolean;
  gone: boolean;
}

export interface HitResult {
  hit: boolean;
  died: boolean;
}

interface MonsterRig {
  bodyPivot: THREE.Group;
  armL: THREE.Group;
  armR: THREE.Group;
  footL: THREE.Mesh;
  footR: THREE.Mesh;
  footBaseL: THREE.Vector3;
  footBaseR: THREE.Vector3;
  mouth: THREE.Mesh | null;
  mouthBaseY: number;
  mats: THREE.MeshToonMaterial[];
  bubble: THREE.Sprite | null;
  hasAntenna: boolean;
  height: number;
}

type PartOptions = { outline?: number; shadow?: boolean; receive?: boolean };

function part(
  parent: THREE.Object3D,
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  x: number,
  y: number,
  z: number,
  opts: PartOptions = {},
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = opts.shadow ?? true;
  mesh.receiveShadow = opts.receive ?? false;
  if (opts.outline) addOutline(mesh, opts.outline);
  parent.add(mesh);
  return mesh;
}

function makeArm(
  parent: THREE.Object3D,
  side: -1 | 1,
  shoulderX: number,
  shoulderY: number,
  armLen: number,
  thick: number,
  handRadius: number,
  armMat: THREE.Material,
  handMat: THREE.Material,
  outAngle: number,
): THREE.Group {
  const pivot = new THREE.Group();
  pivot.position.set(side * shoulderX, shoulderY, 0.01);
  parent.add(pivot);

  const arm = part(
    pivot,
    new THREE.CapsuleGeometry(thick, armLen, 5, 10),
    armMat,
    0,
    -(armLen * 0.5 + thick * 0.7),
    0,
    { outline: 1.07 },
  );
  arm.name = 'arm';
  part(
    pivot,
    new THREE.SphereGeometry(handRadius, 14, 10),
    handMat,
    0,
    -(armLen + thick * 1.5),
    0.005,
    { outline: 1.07 },
  );
  pivot.rotation.z = side * outAngle;
  return pivot;
}

function makeEye(
  parent: THREE.Object3D,
  x: number,
  y: number,
  z: number,
  radius: number,
  whiteMat: THREE.Material,
  pupilMat: THREE.Material,
  lookX = 0,
  lookY = 0,
): void {
  const white = part(parent, new THREE.SphereGeometry(radius, 18, 14), whiteMat, x, y, z, {
    shadow: false,
  });
  white.scale.set(1, 1.08, 0.62);
  const pupil = part(
    parent,
    new THREE.SphereGeometry(radius * 0.45, 12, 10),
    pupilMat,
    x + lookX,
    y + lookY,
    z + radius * 0.62,
    { shadow: false },
  );
  pupil.scale.z = 0.72;
  part(
    parent,
    new THREE.SphereGeometry(radius * 0.15, 8, 6),
    whiteMat,
    x + lookX - radius * 0.16,
    y + lookY + radius * 0.18,
    z + radius * 0.82,
    { shadow: false },
  );
}

function makeBubble(rig: MonsterRig, text: string, y: number): void {
  const bubble = makeTextSprite(text, {
    height: 0.25,
    color: '#2a1738',
    strokeWidth: 0,
    bg: '#fff8e8',
    border: '#2a1738',
    tail: true,
  });
  bubble.position.set(0, y, 0);
  bubble.renderOrder = 5;
  rig.bodyPivot.add(bubble);
  rig.bubble = bubble;
}

function buildGloop(mats: THREE.MeshToonMaterial[]): MonsterRig {
  const mat = (color: THREE.ColorRepresentation) => {
    const m = toon(color, { cached: false });
    mats.push(m);
    return m;
  };
  const purple = mat(0x8f5df2);
  const light = mat(0xc8a7ff);
  const horn = mat(0xffd566);
  const mouthDark = mat(0x2d153f);
  const teeth = toon(0xfff6df, { cached: true });
  const white = new THREE.MeshBasicMaterial({ color: 0xfffbf2 });
  const pupil = new THREE.MeshBasicMaterial({ color: 0x1c112c });

  const bodyPivot = new THREE.Group();
  const rig = {
    bodyPivot,
    mats,
    mouth: null,
    mouthBaseY: 0.75,
    bubble: null,
    hasAntenna: false,
    height: 0.72,
  } as unknown as MonsterRig;

  const body = part(bodyPivot, new THREE.SphereGeometry(0.27, 26, 20), purple, 0, 0.37, 0, {
    outline: 1.06,
  });
  body.scale.set(1, 0.98, 0.9);
  const belly = part(bodyPivot, new THREE.SphereGeometry(0.18, 18, 12), light, 0, 0.32, 0.185, {
    shadow: false,
  });
  belly.scale.set(1, 0.95, 0.55);

  // Horns
  for (const side of [-1, 1] as const) {
    const h = part(bodyPivot, new THREE.ConeGeometry(0.058, 0.2, 10), horn, side * 0.15, 0.66, 0.02, {
      outline: 1.08,
    });
    h.rotation.z = side * -0.34;
  }

  // Eyes and brows
  for (const side of [-1, 1] as const) {
    makeEye(bodyPivot, side * 0.098, 0.455, 0.213, 0.085, white, pupil);
    const brow = part(
      bodyPivot,
      new THREE.BoxGeometry(0.115, 0.03, 0.035),
      mat(0x2a173c),
      side * 0.1,
      0.562,
      0.252,
      { shadow: false },
    );
    brow.rotation.z = side * 0.3;
  }

  // Mouth
  const mouth = part(bodyPivot, new THREE.SphereGeometry(0.085, 16, 12), mouthDark, 0, 0.285, 0.232, {
    shadow: false,
  });
  mouth.scale.set(1.35, 0.75, 0.42);
  rig.mouth = mouth;
  rig.mouthBaseY = 0.75;
  for (const side of [-1, 1] as const) {
    part(bodyPivot, new THREE.BoxGeometry(0.034, 0.052, 0.026), teeth, side * 0.038, 0.305, 0.272, {
      shadow: false,
    });
  }

  // Cheeks
  for (const side of [-1, 1] as const) {
    const cheek = part(bodyPivot, new THREE.SphereGeometry(0.04, 12, 8), mat(0xff9bc8), side * 0.185, 0.33, 0.195, {
      shadow: false,
    });
    cheek.scale.set(1, 0.65, 0.4);
  }

  rig.armL = makeArm(bodyPivot, -1, 0.255, 0.43, 0.13, 0.052, 0.075, purple, light, 0.3);
  rig.armR = makeArm(bodyPivot, 1, 0.255, 0.43, 0.13, 0.052, 0.075, purple, light, 0.3);
  makeBubble(rig, 'SNACK TIME!', 1.0);
  return rig;
}

function buildZib(mats: THREE.MeshToonMaterial[]): MonsterRig {
  const mat = (color: THREE.ColorRepresentation) => {
    const m = toon(color, { cached: false });
    mats.push(m);
    return m;
  };
  const teal = mat(0x35c4ae);
  const bellyMat = mat(0xcdf6df);
  const dark = mat(0x1e7b79);
  const mouthDark = mat(0x142f3a);
  const bulb = mat(0xffe27a);
  const teeth = toon(0xfff6df, { cached: true });
  const white = new THREE.MeshBasicMaterial({ color: 0xfffbf2 });
  const pupil = new THREE.MeshBasicMaterial({ color: 0x14232c });

  const bodyPivot = new THREE.Group();
  const rig = {
    bodyPivot,
    mats,
    mouth: null,
    mouthBaseY: 0.62,
    bubble: null,
    hasAntenna: true,
    height: 1.02,
  } as unknown as MonsterRig;

  const body = part(bodyPivot, new THREE.CapsuleGeometry(0.2, 0.31, 10, 22), teal, 0, 0.455, 0, {
    outline: 1.055,
  });
  body.scale.set(1.05, 1, 0.9);

  const belly = part(bodyPivot, new THREE.CapsuleGeometry(0.125, 0.17, 8, 16), bellyMat, 0, 0.405, 0.138, {
    shadow: false,
  });
  belly.scale.set(1, 1, 0.42);

  // Spots
  for (const [sx, sy, sz, r] of [
    [-0.18, 0.62, 0.07, 0.035],
    [0.17, 0.5, 0.09, 0.028],
    [-0.13, 0.3, 0.13, 0.024],
  ] as const) {
    const spot = part(bodyPivot, new THREE.SphereGeometry(r, 10, 8), dark, sx, sy, sz, { shadow: false });
    spot.scale.set(1, 1, 0.35);
  }

  // Single big eye
  const eyeWhite = part(bodyPivot, new THREE.SphereGeometry(0.115, 22, 16), white, 0, 0.625, 0.165, {
    shadow: false,
  });
  eyeWhite.scale.set(1, 1.02, 0.62);
  const pupilMesh = part(bodyPivot, new THREE.SphereGeometry(0.052, 14, 12), pupil, 0, 0.622, 0.222, {
    shadow: false,
  });
  pupilMesh.scale.z = 0.72;
  part(bodyPivot, new THREE.SphereGeometry(0.017, 8, 6), white, -0.018, 0.645, 0.262, {
    shadow: false,
  });

  const browMat = new THREE.MeshBasicMaterial({ color: 0x15424a });
  const brow = part(bodyPivot, new THREE.BoxGeometry(0.21, 0.034, 0.04), browMat, 0, 0.772, 0.188, {
    shadow: false,
  });
  brow.rotation.z = -0.13;

  // Mouth with bottom fangs
  const mouth = part(bodyPivot, new THREE.SphereGeometry(0.085, 18, 12), mouthDark, 0, 0.425, 0.182, {
    shadow: false,
  });
  mouth.scale.set(1.48, 0.62, 0.36);
  rig.mouth = mouth;
  rig.mouthBaseY = 0.62;
  for (const side of [-1, 1] as const) {
    const fang = part(bodyPivot, new THREE.ConeGeometry(0.026, 0.075, 8), teeth, side * 0.06, 0.43, 0.215, {
      shadow: false,
    });
    fang.rotation.x = 0.1;
    part(bodyPivot, new THREE.BoxGeometry(0.03, 0.036, 0.022), teeth, side * 0.03, 0.45, 0.218, {
      shadow: false,
    });
  }

  // Antenna
  part(bodyPivot, new THREE.CylinderGeometry(0.012, 0.018, 0.17, 8), dark, 0, 0.925, 0, {
    shadow: false,
  });
  part(bodyPivot, new THREE.SphereGeometry(0.048, 14, 10), bulb, 0, 1.022, 0, {
    outline: 1.08,
    shadow: false,
  });

  rig.armL = makeArm(bodyPivot, -1, 0.21, 0.55, 0.21, 0.045, 0.068, teal, bellyMat, 0.27);
  rig.armR = makeArm(bodyPivot, 1, 0.21, 0.55, 0.21, 0.045, 0.068, teal, bellyMat, 0.27);
  makeBubble(rig, 'BOO!', 1.3);
  return rig;
}

function buildCrumb(mats: THREE.MeshToonMaterial[]): MonsterRig {
  const mat = (color: THREE.ColorRepresentation) => {
    const m = toon(color, { cached: false });
    mats.push(m);
    return m;
  };
  const orange = mat(0xfb8b3c);
  const light = mat(0xffc37a);
  const bellyMat = mat(0xffe7c2);
  const mouthDark = mat(0x3a1a10);
  const teeth = toon(0xfff6df, { cached: true });
  const white = new THREE.MeshBasicMaterial({ color: 0xfffbf2 });
  const pupil = new THREE.MeshBasicMaterial({ color: 0x26120a });

  const bodyPivot = new THREE.Group();
  const rig = {
    bodyPivot,
    mats,
    mouth: null,
    mouthBaseY: 0.56,
    bubble: null,
    hasAntenna: false,
    height: 0.6,
  } as unknown as MonsterRig;

  const body = part(bodyPivot, new THREE.SphereGeometry(0.215, 24, 18), orange, 0, 0.32, 0, {
    outline: 1.065,
  });
  body.scale.set(1.08, 1, 0.95);
  const belly = part(bodyPivot, new THREE.SphereGeometry(0.135, 16, 12), bellyMat, 0, 0.28, 0.162, {
    shadow: false,
  });
  belly.scale.set(1, 0.9, 0.5);

  // Big pointed ears
  for (const side of [-1, 1] as const) {
    const ear = part(bodyPivot, new THREE.ConeGeometry(0.085, 0.2, 12), orange, side * 0.155, 0.5, -0.01, {
      outline: 1.07,
    });
    ear.rotation.z = side * -0.58;
    const inner = part(bodyPivot, new THREE.ConeGeometry(0.045, 0.11, 10), mat(0xffb0a0), side * 0.165, 0.505, 0.025, {
      shadow: false,
    });
    inner.rotation.z = side * -0.58;
  }

  for (const side of [-1, 1] as const) {
    makeEye(bodyPivot, side * 0.082, 0.39, 0.17, 0.064, white, pupil, side * 0.008, 0.006);
  }

  // Tiny mischievous brows
  for (const side of [-1, 1] as const) {
    const browMat = new THREE.MeshBasicMaterial({ color: 0x4a2412 });
    const brow = part(bodyPivot, new THREE.BoxGeometry(0.075, 0.022, 0.028), browMat, side * 0.082, 0.462, 0.19, {
      shadow: false,
    });
    brow.rotation.z = side * 0.32;
  }

  const mouth = part(bodyPivot, new THREE.SphereGeometry(0.072, 16, 12), mouthDark, 0, 0.245, 0.19, {
    shadow: false,
  });
  mouth.scale.set(1.5, 0.56, 0.4);
  rig.mouth = mouth;
  rig.mouthBaseY = 0.56;
  for (const side of [-1, 1] as const) {
    part(bodyPivot, new THREE.BoxGeometry(0.034, 0.048, 0.022), teeth, side * 0.032, 0.265, 0.226, {
      shadow: false,
    });
  }

  // Puff tail
  part(bodyPivot, new THREE.SphereGeometry(0.06, 12, 10), bellyMat, 0, 0.31, -0.205, {
    outline: 1.08,
    shadow: false,
  });

  rig.armL = makeArm(bodyPivot, -1, 0.205, 0.34, 0.075, 0.04, 0.055, orange, light, 0.55);
  rig.armR = makeArm(bodyPivot, 1, 0.205, 0.34, 0.075, 0.04, 0.055, orange, light, 0.55);
  makeBubble(rig, 'ZOOM!', 0.9);
  return rig;
}

const BUILDERS: Record<MonsterType, (mats: THREE.MeshToonMaterial[]) => MonsterRig> = {
  gloop: buildGloop,
  zib: buildZib,
  crumb: buildCrumb,
};

function easeOutBack(t: number): number {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  const u = t - 1;
  return 1 + c3 * u * u * u + c1 * u * u;
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(t: number): number {
  const x = clamp01(t);
  return x * x * (3 - 2 * x);
}

function dampAngle(current: number, target: number, factor: number): number {
  let delta = target - current;
  while (delta > Math.PI) delta -= Math.PI * 2;
  while (delta < -Math.PI) delta += Math.PI * 2;
  return current + delta * factor;
}

export class Monster {
  readonly id: number;
  readonly type: MonsterType;
  readonly group = new THREE.Group();
  readonly def: (typeof MONSTER_DEFS)[MonsterType];

  hp: number;
  state: MonsterState = 'gone';
  /** Centre used for raycasts and fire hits. */
  readonly center = new THREE.Vector3();

  private rig: MonsterRig;
  private readonly spawnStart = new THREE.Vector3();
  private readonly spawnDest = new THREE.Vector3();
  private floorY = 0;
  private stateTimer = 0;
  private deathT = 0;
  private attackCooldown = 0;
  private runPhase = 0;
  private age = 0;
  private flash = 0;
  private squash = 0;
  private flashArmed = false;
  private readonly knock = new THREE.Vector3();
  private vy = 0;
  private bubbleT = 0;
  private yaw = 0;
  private heldBy: HoldSlot | null = null;
  private readonly throwVel = new THREE.Vector3();
  private throwSpin = 0;
  private readonly bubbleSprite: THREE.Sprite;
  private readonly baseOutAngle: number;

  constructor(id: number, type: MonsterType, parent: THREE.Object3D) {
    this.id = id;
    this.type = type;
    this.def = MONSTER_DEFS[type];
    this.hp = this.def.hp;
    const mats: THREE.MeshToonMaterial[] = [];
    this.rig = BUILDERS[type](mats);
    this.bubbleSprite = this.rig.bubble as THREE.Sprite;
    this.baseOutAngle = type === 'crumb' ? 0.55 : type === 'zib' ? 0.27 : 0.3;
    this.group.add(this.rig.bodyPivot);
    this.group.visible = false;
    this.group.userData.monsterId = id;
    parent.add(this.group);

    // Feet are separate from the bobbing body so they can do a run cycle.
    const footMat = toon(type === 'gloop' ? 0x5c2bb3 : type === 'zib' ? 0x1e7b79 : 0xb8531e, {
      cached: true,
    });
    const footRadius = type === 'zib' ? 0.08 : type === 'crumb' ? 0.075 : 0.09;
    const footX = type === 'zib' ? 0.1 : type === 'crumb' ? 0.1 : 0.12;
    const footY = type === 'zib' ? 0.065 : type === 'crumb' ? 0.058 : 0.07;
    const footGeo = new THREE.SphereGeometry(footRadius, 14, 10);
    this.rig.footL = new THREE.Mesh(footGeo, footMat);
    this.rig.footR = new THREE.Mesh(footGeo, footMat);
    for (const f of [this.rig.footL, this.rig.footR]) {
      f.scale.set(1.08, 0.62, 1.4);
      f.castShadow = true;
      addOutline(f, 1.06);
      this.group.add(f);
    }
    this.rig.footL.position.set(-footX, footY, 0.045);
    this.rig.footR.position.set(footX, footY, 0.045);
    this.rig.footBaseL = this.rig.footL.position.clone();
    this.rig.footBaseR = this.rig.footR.position.clone();

    // Invisible, generous tap target for the flat-screen preview.
    const proxyMat = new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      colorWrite: false,
    });
    proxyMat.visible = false;
    const proxy = new THREE.Mesh(new THREE.SphereGeometry(1, 10, 8), proxyMat);
    proxy.position.set(0, this.def.centerHeight, 0);
    proxy.scale.setScalar(this.def.hitRadius + 0.14);
    proxy.userData.hitProxy = true;
    this.group.add(proxy);
  }

  get alive(): boolean {
    return this.state !== 'dead' && this.state !== 'gone';
  }

  get hittable(): boolean {
    return (
      this.state !== 'spawning' &&
      this.state !== 'held' &&
      this.state !== 'thrown' &&
      this.state !== 'dead' &&
      this.state !== 'gone'
    );
  }

  get heldState(): boolean {
    return this.state === 'held';
  }

  get thrownState(): boolean {
    return this.state === 'thrown';
  }

  /** Current speed of a thrown monster (m/s). */
  get throwSpeed(): number {
    return this.throwVel.length();
  }

  /** Current velocity of a thrown monster (do not change it directly). */
  get velocity(): THREE.Vector3 {
    return this.throwVel;
  }

  /** Close the hand on this monster. */
  grab(slot: HoldSlot): boolean {
    if (!this.hittable) return false;
    this.state = 'held';
    this.heldBy = slot;
    this.knock.set(0, 0, 0);
    this.throwVel.set(0, 0, 0);
    this.vy = 0;
    this.stateTimer = 0;
    this.bubbleSprite.visible = false;
    this.group.rotation.set(0, this.yaw, 0);
    this.group.scale.set(1, 1, 1);
    return true;
  }

  /** Let a held monster fly with the given world velocity. */
  launch(slot: HoldSlot, velocity: THREE.Vector3): void {
    if (this.state !== 'held' || this.heldBy !== slot) return;
    this.heldBy = null;
    this.state = 'thrown';
    this.throwVel.copy(velocity);
    this.throwSpin = (Math.random() - 0.5) * 12;
    this.knock.set(0, 0, 0);
    this.bubbleSprite.visible = false;
  }

  /** Stop holding or throwing: the monster lands and goes back to chasing. */
  letGo(): void {
    if (this.state !== 'held' && this.state !== 'thrown') return;
    this.heldBy = null;
    this.throwVel.set(0, 0, 0);
    this.knock.set(0, 0, 0);
    this.vy = 0;
    this.state = 'hit';
    this.stateTimer = 0.24;
    this.group.rotation.x = 0;
    this.group.rotation.z = 0;
  }

  spawn(portal: THREE.Vector3, floor: THREE.Vector3, yawToTarget: number): void {
    this.hp = this.def.hp;
    this.state = 'spawning';
    this.stateTimer = 0;
    this.deathT = 0;
    this.attackCooldown = 0;
    this.age = 0;
    this.flash = 0;
    this.squash = 0;
    this.flashArmed = false;
    this.knock.set(0, 0, 0);
    this.throwVel.set(0, 0, 0);
    this.heldBy = null;
    this.vy = 0;
    this.runPhase = Math.random() * Math.PI * 2;
    this.yaw = yawToTarget;
    this.spawnStart.copy(portal);
    this.spawnDest.copy(floor);
    this.floorY = floor.y;
    this.group.position.copy(portal);
    this.group.rotation.set(0, yawToTarget, 0);
    this.group.scale.setScalar(0.05);
    this.group.visible = true;
    this.rig.bodyPivot.position.set(0, 0, 0);
    this.rig.bodyPivot.rotation.set(0, 0, 0);
    this.rig.footL.position.copy(this.rig.footBaseL);
    this.rig.footR.position.copy(this.rig.footBaseR);
    for (const m of this.rig.mats) {
      m.emissive.setHex(0x000000);
      m.emissiveIntensity = 0;
    }
    const quip = this.def.quips[Math.floor(Math.random() * this.def.quips.length)];
    this.bubbleSprite.material.map = makeTextSprite(quip, {
      height: 0.25,
      color: '#2a1738',
      strokeWidth: 0,
      bg: '#fff8e8',
      border: '#2a1738',
      tail: true,
    }).material.map;
    this.bubbleSprite.visible = true;
    this.bubbleT = 1.7;
    this.updateCenter();
  }

  updateCenter(): void {
    this.center.set(
      this.group.position.x,
      this.group.position.y + this.def.centerHeight,
      this.group.position.z,
    );
  }

  hit(damage: number, direction: THREE.Vector3, power: number): HitResult {
    // A monster that was just thrown can also take damage (wall or monster hit).
    if (
      this.state === 'spawning' ||
      this.state === 'dead' ||
      this.state === 'gone'
    ) {
      return { hit: false, died: false };
    }
    this.heldBy = null;
    this.throwVel.set(0, 0, 0);
    this.hp -= damage;
    this.flash = 1;
    this.flashArmed = true;
    this.squash = 1;
    const dx = direction.x;
    const dz = direction.z;
    const l = Math.hypot(dx, dz) || 1;
    this.knock.set((dx / l) * power, 0, (dz / l) * power);
    this.vy = this.hp <= 0 ? 3.3 : 2.1;
    this.attackCooldown = Math.max(this.attackCooldown, 0.55);
    this.bubbleSprite.visible = false;
    if (this.hp <= 0) {
      this.hp = 0;
      this.state = 'dead';
      this.deathT = 0;
      this.knock.multiplyScalar(1.12);
      return { hit: true, died: true };
    }
    this.state = 'hit';
    this.stateTimer = 0.36;
    return { hit: true, died: false };
  }

  /** Called when the player's blast hits, even if the monster survives. */
  stagger(direction: THREE.Vector3, power: number): void {
    if (!this.alive || this.state === 'spawning') return;
    const l = Math.hypot(direction.x, direction.z) || 1;
    this.knock.x += (direction.x / l) * power * 0.55;
    this.knock.z += (direction.z / l) * power * 0.55;
  }

  update(dt: number, time: number, ctx: MonsterUpdateContext): MonsterUpdateEvents {
    const events: MonsterUpdateEvents = { attacked: false, gone: false };
    if (this.state === 'gone') return events;
    this.age += dt;
    const def = this.def;
    const pos = this.group.position;
    const rig = this.rig;

    // Speech bubble floats above the monster and then hides.
    if (rig.bubble && rig.bubble.visible) {
      this.bubbleT -= dt;
      rig.bubble.position.y = rig.height + 0.24 + Math.sin(time * 3.2 + this.runPhase) * 0.025;
      if (this.bubbleT <= 0) rig.bubble.visible = false;
    }

    // --- Held: follow the hand or pointer and squirm -------------------------
    if (this.state === 'held') {
      const slot = this.heldBy;
      const hold = slot ? ctx.held[slot] : undefined;
      if (hold) {
        pos.set(hold.pos.x, Math.max(0.2, hold.pos.y - this.def.centerHeight), hold.pos.z);
        const face = Math.atan2(-hold.dir.x, -hold.dir.z);
        this.yaw = dampAngle(this.yaw, face, 1 - Math.exp(-dt * 12));
        this.group.rotation.y = this.yaw;
        this.group.rotation.x = Math.sin(time * 14 + 1) * 0.14;
        this.group.rotation.z = Math.sin(time * 17) * 0.22;
        this.group.scale.set(1, 1, 1);
        this.wiggleLimbs(dt, time, 0.9);
        this.updateCenter();
      }
      return events;
    }

    // --- Thrown: fly through the air until the game stops it ----------------
    if (this.state === 'thrown') {
      this.throwVel.y -= 11 * dt;
      const drag = Math.exp(-dt * 0.35);
      this.throwVel.x *= drag;
      this.throwVel.z *= drag;
      pos.addScaledVector(this.throwVel, dt);
      if (pos.y <= this.floorY) {
        pos.y = this.floorY;
        if (this.throwVel.y < -2.2) {
          this.throwVel.y *= -0.35;
          this.squash = Math.max(this.squash, 0.5);
        } else if (this.throwVel.y < 0) {
          this.throwVel.y = 0;
        }
      }
      this.group.rotation.x += this.throwSpin * dt;
      this.group.rotation.z += this.throwSpin * 0.6 * dt;
      this.group.scale.set(1, 1, 1);
      this.wiggleLimbs(dt, time, 0.7);
      this.updateCenter();
      return events;
    }

    // --- Spawning: pop out of the portal, hop to the floor -----------------
    if (this.state === 'spawning') {
      this.stateTimer += dt;
      const t = clamp01(this.stateTimer / GAME.spawnTime);
      const e = smoothstep(t);
      pos.x = THREE.MathUtils.lerp(this.spawnStart.x, this.spawnDest.x, e);
      pos.z = THREE.MathUtils.lerp(this.spawnStart.z, this.spawnDest.z, e);
      pos.y =
        THREE.MathUtils.lerp(this.spawnStart.y, this.floorY, e) +
        Math.sin(Math.PI * t) * 0.48;
      const pop = t < 0.72 ? easeOutBack(t / 0.72) : 1;
      this.group.scale.setScalar(Math.max(0.03, pop));
      this.wiggleLimbs(dt, time, 0.4);
      if (t >= 1) {
        pos.copy(this.spawnDest);
        pos.y = this.floorY;
        this.group.scale.setScalar(1);
        this.state = 'chase';
      }
      this.updateCenter();
      return events;
    }

    // --- Dying: tumble away and shrink to nothing ---------------------------
    if (this.state === 'dead') {
      this.deathT += dt;
      this.integrateKnock(dt);
      this.group.rotation.x += dt * 7.5;
      this.group.rotation.z += dt * 4.2;
      const s = Math.max(0.02, 1 - smoothstep(this.deathT / 0.62));
      this.group.scale.set(s * 1.12, s, s * 1.12);
      if (this.deathT >= 0.68) {
        this.state = 'gone';
        this.group.visible = false;
        events.gone = true;
      }
      this.updateCenter();
      return events;
    }

    // --- On the floor -------------------------------------------------------
    this.integrateKnock(dt);
    pos.y = Math.max(this.floorY, pos.y);
    if (pos.y <= this.floorY + 0.0001 && this.vy < 0) this.vy = 0;

    const dx = ctx.target.x - pos.x;
    const dz = ctx.target.z - pos.z;
    const dist = Math.hypot(dx, dz) || 0.0001;
    const dirX = dx / dist;
    const dirZ = dz / dist;
    const targetYaw = Math.atan2(dx, dz);

    this.attackCooldown = Math.max(0, this.attackCooldown - dt);
    this.stateTimer = Math.max(0, this.stateTimer - dt);

    // Flash + squash recovery
    if (this.flash > 0) {
      this.flash = Math.max(0, this.flash - dt * 5.5);
      if (this.flashArmed) {
        for (const m of rig.mats) m.emissive.setHex(0xfff0b8);
        this.flashArmed = false;
      }
      for (const m of rig.mats) m.emissiveIntensity = this.flash * 1.5;
    }
    this.squash = Math.max(0, this.squash - dt * 6.5);
    const squashX = 1 + this.squash * 0.17;
    const squashY = 1 - this.squash * 0.15;
    this.group.scale.set(squashX, squashY, squashX);

    const moving = !ctx.frozen && this.state === 'chase' && dist > 1.28;
    let armTargetL = 0;
    let armTargetR = 0;
    let armOut = this.baseOutAngle;
    let lean = 0;
    let mouthOpen = 0;
    let bob = 0;

    if (ctx.frozen) {
      if (this.state === 'windup' || this.state === 'recover') {
        this.state = 'chase';
        this.stateTimer = 0;
      }
      this.yaw = dampAngle(this.yaw, targetYaw, 1 - Math.exp(-dt * 3));
      bob = Math.sin(time * 2.4 + this.runPhase) * 0.012;
      armTargetL = Math.sin(time * 2.1 + this.runPhase) * 0.12 + 0.12;
      armTargetR = -Math.sin(time * 2.1 + this.runPhase) * 0.12 + 0.12;
    } else if (this.state === 'chase') {
      // Move toward the player, with a little separation from friends.
      if (moving) {
        let mx = dirX * 1;
        let mz = dirZ * 1;
        for (const other of ctx.others) {
          if (other === this || !other.alive || other.state === 'spawning') continue;
          const ox = pos.x - other.group.position.x;
          const oz = pos.z - other.group.position.z;
          const od = Math.hypot(ox, oz);
          if (od > 0.001 && od < 0.8) {
            const push = ((0.8 - od) / 0.8) * 1.15;
            mx += (ox / od) * push;
            mz += (oz / od) * push;
          }
        }
        const ml = Math.hypot(mx, mz) || 1;
        const speed = def.speed * (dist > 6.5 ? 1.45 : 1) * (this.age < 2 ? 0.92 : 1);
        pos.x += (mx / ml) * speed * dt;
        pos.z += (mz / ml) * speed * dt;
        this.runPhase += dt * (speed * 7.5 + 3.5);
        bob = Math.abs(Math.sin(this.runPhase)) * 0.05;
        armTargetL = Math.sin(this.runPhase) * 0.85;
        armTargetR = -Math.sin(this.runPhase) * 0.85;
        lean = 0.09;
      } else {
        bob = Math.sin(time * 3 + this.runPhase) * 0.012;
        armTargetL = Math.sin(time * 2.2 + this.runPhase) * 0.16 + 0.1;
        armTargetR = -Math.sin(time * 2.2 + this.runPhase) * 0.16 + 0.1;
      }
      this.yaw = dampAngle(this.yaw, targetYaw, 1 - Math.exp(-dt * 9));

      if (dist <= GAME.attackRange && this.attackCooldown <= 0 && ctx.playerAlive) {
        this.state = 'windup';
        this.stateTimer = GAME.attackWindup;
        rig.bubble && (rig.bubble.visible = false);
      }
    } else if (this.state === 'windup') {
      this.yaw = dampAngle(this.yaw, targetYaw, 1 - Math.exp(-dt * 12));
      armTargetL = -2.35;
      armTargetR = -2.35;
      armOut = this.baseOutAngle + 0.32;
      lean = -0.2;
      mouthOpen = 1;
      bob = -0.025 + Math.sin(time * 42) * 0.012;
      if (this.stateTimer <= 0) {
        if (dist <= GAME.attackRange + 0.5 && ctx.playerAlive) events.attacked = true;
        this.state = 'recover';
        this.stateTimer = 0.5;
        this.attackCooldown = 1.2;
      }
    } else if (this.state === 'recover') {
      this.yaw = dampAngle(this.yaw, targetYaw, 1 - Math.exp(-dt * 4));
      const k = this.stateTimer / 0.5; // 1 -> 0
      armTargetL = k > 0.45 ? 1.65 : 0.2;
      armTargetR = k > 0.45 ? 1.65 : 0.2;
      armOut = this.baseOutAngle + 0.12;
      lean = k > 0.45 ? 0.26 : 0.05;
      mouthOpen = k > 0.45 ? 0.8 : 0.1;
      bob = 0;
      if (this.stateTimer <= 0) this.state = 'chase';
    } else if (this.state === 'hit') {
      this.yaw = dampAngle(this.yaw, targetYaw, 1 - Math.exp(-dt * 3));
      armTargetL = -1.1 + Math.sin(time * 34) * 0.35;
      armTargetR = -1.1 - Math.sin(time * 34) * 0.35;
      armOut = this.baseOutAngle + 0.4;
      lean = -0.32 * Math.min(1, this.stateTimer / 0.2);
      mouthOpen = 1;
      if (this.stateTimer <= 0) this.state = 'chase';
    }

    // Apply limb targets smoothly.
    const k = 1 - Math.exp(-dt * 20);
    rig.armL.rotation.x += (armTargetL - rig.armL.rotation.x) * k;
    rig.armR.rotation.x += (armTargetR - rig.armR.rotation.x) * k;
    rig.armL.rotation.z += (-armOut - rig.armL.rotation.z) * k;
    rig.armR.rotation.z += (armOut - rig.armR.rotation.z) * k;

    rig.bodyPivot.position.y = bob;
    rig.bodyPivot.rotation.x += (lean - rig.bodyPivot.rotation.x) * (1 - Math.exp(-dt * 14));
    rig.bodyPivot.rotation.z =
      Math.sin(this.runPhase) * (moving ? 0.07 : 0.025) * (1 - Math.exp(-dt * 10));

    if (rig.mouth) {
      rig.mouth.scale.y +=
        (rig.mouthBaseY * (1 + mouthOpen * 0.62) - rig.mouth.scale.y) * (1 - Math.exp(-dt * 16));
    }

    // Run cycle for the feet.
    if (moving) {
      rig.footL.position.z = rig.footBaseL.z + Math.sin(this.runPhase) * 0.085;
      rig.footR.position.z = rig.footBaseR.z - Math.sin(this.runPhase) * 0.085;
      rig.footL.position.y = rig.footBaseL.y + Math.max(0, Math.sin(this.runPhase)) * 0.055;
      rig.footR.position.y = rig.footBaseR.y + Math.max(0, -Math.sin(this.runPhase)) * 0.055;
    } else {
      rig.footL.position.lerp(rig.footBaseL, 1 - Math.exp(-dt * 12));
      rig.footR.position.lerp(rig.footBaseR, 1 - Math.exp(-dt * 12));
    }

    this.group.rotation.y = this.yaw;
    const tiltX = this.state === 'hit' ? -0.24 * Math.min(1, this.stateTimer / 0.2) : 0;
    this.group.rotation.x += (tiltX - this.group.rotation.x) * (1 - Math.exp(-dt * 16));
    this.group.rotation.z += (0 - this.group.rotation.z) * (1 - Math.exp(-dt * 12));

    this.updateCenter();
    return events;
  }

  private wiggleLimbs(dt: number, time: number, amount: number): void {
    const rig = this.rig;
    const k = 1 - Math.exp(-dt * 18);
    rig.armL.rotation.x += (-1.1 * amount + Math.sin(time * 15) * 0.2 - rig.armL.rotation.x) * k;
    rig.armR.rotation.x += (-1.1 * amount - Math.sin(time * 15) * 0.2 - rig.armR.rotation.x) * k;
    rig.armL.rotation.z += (-this.baseOutAngle - 0.25 - rig.armL.rotation.z) * k;
    rig.armR.rotation.z += (this.baseOutAngle + 0.25 - rig.armR.rotation.z) * k;
    if (rig.mouth) {
      rig.mouth.scale.y += (rig.mouthBaseY * 1.45 - rig.mouth.scale.y) * k;
    }
  }

  private integrateKnock(dt: number): void {
    const pos = this.group.position;
    pos.x += this.knock.x * dt;
    pos.z += this.knock.z * dt;
    if (pos.y > this.floorY || this.vy > 0) {
      this.vy -= 13 * dt;
      pos.y += this.vy * dt;
      if (pos.y <= this.floorY) {
        pos.y = this.floorY;
        if (this.vy < -2.5 && this.state !== 'dead') {
          this.squash = Math.max(this.squash, 0.55);
        }
        this.vy = 0;
      }
    }
    const decay = Math.exp(-dt * 5.2);
    this.knock.x *= decay;
    this.knock.z *= decay;
  }

  /** Remove the monster at once (round reset / leave XR). */
  kill(): void {
    this.state = 'gone';
    this.group.visible = false;
  }

  dispose(): void {
    this.group.removeFromParent();
    const geos = new Set<THREE.BufferGeometry>();
    const mats = new Set<THREE.Material>();
    this.group.traverse((obj) => {
      if (obj instanceof THREE.Mesh) {
        geos.add(obj.geometry);
        if (obj.material !== OUTLINE_MAT) mats.add(obj.material as THREE.Material);
      } else if (obj instanceof THREE.Sprite) {
        mats.add(obj.material);
        // The quip texture is shared through the sprite cache; do not dispose it here.
      }
    });
    for (const g of geos) g.dispose();
    for (const m of mats) m.dispose();
  }
}
