import * as THREE from 'three';
import {
  GESTURE,
  PistolRecognizer,
  computeHandFeatures,
  isStrike,
  v3,
  type Handedness,
  type Vec3,
} from './gesture';
import { GRADIENT_MAP, drawFlame } from './materials';
import { GAME } from './config';

export const JOINT_NAMES: XRHandJoint[] = [
  'wrist',
  'thumb-metacarpal',
  'thumb-phalanx-proximal',
  'thumb-phalanx-distal',
  'thumb-tip',
  'index-finger-metacarpal',
  'index-finger-phalanx-proximal',
  'index-finger-phalanx-intermediate',
  'index-finger-phalanx-distal',
  'index-finger-tip',
  'middle-finger-metacarpal',
  'middle-finger-phalanx-proximal',
  'middle-finger-phalanx-intermediate',
  'middle-finger-phalanx-distal',
  'middle-finger-tip',
  'ring-finger-metacarpal',
  'ring-finger-phalanx-proximal',
  'ring-finger-phalanx-intermediate',
  'ring-finger-phalanx-distal',
  'ring-finger-tip',
  'pinky-finger-metacarpal',
  'pinky-finger-phalanx-proximal',
  'pinky-finger-phalanx-intermediate',
  'pinky-finger-phalanx-distal',
  'pinky-finger-tip',
];

interface SegmentDef {
  a: XRHandJoint;
  b: XRHandJoint;
  radius: number;
}

const SEGMENTS: SegmentDef[] = [
  // Thumb
  { a: 'thumb-metacarpal', b: 'thumb-phalanx-proximal', radius: 0.0135 },
  { a: 'thumb-phalanx-proximal', b: 'thumb-phalanx-distal', radius: 0.0125 },
  { a: 'thumb-phalanx-distal', b: 'thumb-tip', radius: 0.0115 },
  // Index
  { a: 'index-finger-metacarpal', b: 'index-finger-phalanx-proximal', radius: 0.0115 },
  { a: 'index-finger-phalanx-proximal', b: 'index-finger-phalanx-intermediate', radius: 0.011 },
  { a: 'index-finger-phalanx-intermediate', b: 'index-finger-phalanx-distal', radius: 0.0105 },
  { a: 'index-finger-phalanx-distal', b: 'index-finger-tip', radius: 0.0098 },
  // Middle
  { a: 'middle-finger-metacarpal', b: 'middle-finger-phalanx-proximal', radius: 0.012 },
  { a: 'middle-finger-phalanx-proximal', b: 'middle-finger-phalanx-intermediate', radius: 0.0115 },
  { a: 'middle-finger-phalanx-intermediate', b: 'middle-finger-phalanx-distal', radius: 0.011 },
  { a: 'middle-finger-phalanx-distal', b: 'middle-finger-tip', radius: 0.0102 },
  // Ring
  { a: 'ring-finger-metacarpal', b: 'ring-finger-phalanx-proximal', radius: 0.0112 },
  { a: 'ring-finger-phalanx-proximal', b: 'ring-finger-phalanx-intermediate', radius: 0.0107 },
  { a: 'ring-finger-phalanx-intermediate', b: 'ring-finger-phalanx-distal', radius: 0.0102 },
  { a: 'ring-finger-phalanx-distal', b: 'ring-finger-tip', radius: 0.0095 },
  // Pinky
  { a: 'pinky-finger-metacarpal', b: 'pinky-finger-phalanx-proximal', radius: 0.0098 },
  { a: 'pinky-finger-phalanx-proximal', b: 'pinky-finger-phalanx-intermediate', radius: 0.0094 },
  { a: 'pinky-finger-phalanx-intermediate', b: 'pinky-finger-phalanx-distal', radius: 0.009 },
  { a: 'pinky-finger-phalanx-distal', b: 'pinky-finger-tip', radius: 0.0084 },
];

export interface XRStrikeEvent {
  hand: 'left' | 'right';
  origin: THREE.Vector3;
  direction: THREE.Vector3;
}

export interface XRFireEvent {
  hand: 'left' | 'right';
  origin: THREE.Vector3;
  direction: THREE.Vector3;
}

export interface XRGripEvent {
  hand: 'left' | 'right';
  origin: THREE.Vector3;
  velocity: THREE.Vector3;
  outward: THREE.Vector3;
}

export interface XRHandEvents {
  punches: XRStrikeEvent[];
  fires: XRFireEvent[];
  grips: XRGripEvent[];
  releases: XRGripEvent[];
  palms: Partial<Record<'left' | 'right', THREE.Vector3>>;
  tracked: number;
}

/** Cartoon glove built from capsules between tracked joints. */
class HandRig {
  readonly group = new THREE.Group();
  private readonly gloveMat: THREE.MeshToonMaterial;
  private readonly cuffMat: THREE.MeshToonMaterial;
  private readonly segmentGeo = new THREE.CapsuleGeometry(0.5, 0, 4, 8);
  private readonly palmGeo = new THREE.SphereGeometry(1, 18, 14);
  private readonly cuffGeo = new THREE.CylinderGeometry(0.038, 0.042, 0.035, 16, 1, true);
  private readonly segments: THREE.Mesh[] = [];
  private readonly palm: THREE.Mesh;
  private readonly cuff: THREE.Mesh;
  private readonly tmpA = new THREE.Vector3();
  private readonly tmpDir = new THREE.Vector3();
  private readonly tmpX = new THREE.Vector3();
  private readonly tmpZ = new THREE.Vector3();
  private readonly basis = new THREE.Matrix4();
  private readonly up = new THREE.Vector3(0, 1, 0);
  private readonly palmCenter = new THREE.Vector3();

  constructor(hand: 'left' | 'right', parent: THREE.Object3D) {
    const accent = hand === 'left' ? 0x53d6e8 : 0xffa63d;
    this.gloveMat = new THREE.MeshToonMaterial({
      color: 0xffe7c8,
      gradientMap: GRADIENT_MAP,
      emissive: 0xffc89a,
      emissiveIntensity: 0.3,
    });
    this.cuffMat = new THREE.MeshToonMaterial({
      color: accent,
      gradientMap: GRADIENT_MAP,
      emissive: accent,
      emissiveIntensity: 0.25,
    });

    this.palm = new THREE.Mesh(this.palmGeo, this.gloveMat);
    this.palm.matrixAutoUpdate = true;
    this.group.add(this.palm);

    this.cuff = new THREE.Mesh(this.cuffGeo, this.cuffMat);
    this.group.add(this.cuff);

    for (const s of SEGMENTS) {
      void s;
      const mesh = new THREE.Mesh(this.segmentGeo, this.gloveMat);
      this.segments.push(mesh);
      this.group.add(mesh);
    }

    this.group.visible = false;
    parent.add(this.group);
  }

  setVisible(visible: boolean): void {
    this.group.visible = visible;
  }

  update(joints: Record<string, THREE.Vector3>): void {
    const wrist = joints['wrist'];
    const indexMc = joints['index-finger-metacarpal'];
    const pinkyMc = joints['pinky-finger-metacarpal'];
    const middleMc = joints['middle-finger-metacarpal'];
    const middleProx = joints['middle-finger-phalanx-proximal'];

    // Palm centre and orientation.
    this.palmCenter
      .copy(wrist)
      .add(indexMc)
      .add(pinkyMc)
      .add(middleMc)
      .add(middleProx)
      .multiplyScalar(0.2);

    this.tmpDir.subVectors(middleMc, wrist).normalize(); // along the fingers
    this.tmpX.subVectors(indexMc, pinkyMc).normalize(); // across the knuckles
    this.tmpZ.crossVectors(this.tmpX, this.tmpDir).normalize();
    this.tmpX.crossVectors(this.tmpDir, this.tmpZ).normalize();
    this.basis.makeBasis(this.tmpX, this.tmpDir, this.tmpZ);
    this.palm.quaternion.setFromRotationMatrix(this.basis);
    this.palm.position.copy(this.palmCenter);
    this.palm.scale.set(0.046, 0.055, 0.023);

    // Wrist cuff sits just behind the wrist, along the forearm.
    this.tmpDir.subVectors(wrist, this.palmCenter).normalize();
    this.cuff.position.copy(wrist).addScaledVector(this.tmpDir, 0.022);
    this.cuff.quaternion.setFromUnitVectors(this.up, this.tmpDir);

    // Finger segments.
    for (let i = 0; i < SEGMENTS.length; i++) {
      const def = SEGMENTS[i];
      const mesh = this.segments[i];
      const a = joints[def.a];
      const b = joints[def.b];
      this.tmpA.subVectors(b, a);
      const len = this.tmpA.length();
      if (len < 1e-5) {
        mesh.visible = false;
        continue;
      }
      mesh.visible = true;
      this.tmpA.multiplyScalar(1 / len); // unit direction
      mesh.position.copy(a).addScaledVector(this.tmpA, len * 0.5);
      mesh.quaternion.setFromUnitVectors(this.up, this.tmpA);
      const radiusScale = def.radius * 2;
      mesh.scale.set(radiusScale + 0.004, len + def.radius * 1.1, radiusScale + 0.004);
    }
  }

  dispose(): void {
    this.segmentGeo.dispose();
    this.palmGeo.dispose();
    this.cuffGeo.dispose();
    this.gloveMat.dispose();
    this.cuffMat.dispose();
  }
}

interface HandRuntime {
  handedness: 'left' | 'right';
  rig: HandRig;
  recognizer: PistolRecognizer;
  prevPalm: THREE.Vector3;
  havePrev: boolean;
  palmVel: THREE.Vector3;
  prevGrip: boolean;
  jointPositions: Record<string, THREE.Vector3>;
  lastStrikeAt: number;
  signSprite: THREE.Sprite;
  signCanvas: HTMLCanvasElement;
  signCtx: CanvasRenderingContext2D;
  signTexture: THREE.CanvasTexture;
  signKey: string;
}

const SIGN_PX = 384;

function createSignSprite(): {
  sprite: THREE.Sprite;
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
} {
  const canvas = document.createElement('canvas');
  canvas.width = SIGN_PX;
  canvas.height = SIGN_PX;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  const material = new THREE.SpriteMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    depthTest: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(0.25, 0.25, 1);
  sprite.renderOrder = 12;
  sprite.visible = false;
  return { sprite, canvas, ctx, texture };
}

/** Badge shown above the hand while it makes the finger gun. */
function drawSign(
  ctx: CanvasRenderingContext2D,
  ammo: number,
  cooling: boolean,
  time: number,
): void {
  const S = SIGN_PX;
  ctx.clearRect(0, 0, S, S);
  const cx = S / 2;
  const cy = 176;
  const r = 138;

  // Soft glow behind the badge
  const glow = ctx.createRadialGradient(cx, cy, 60, cx, cy, 195);
  glow.addColorStop(0, ammo > 0 ? 'rgba(255, 177, 59, 0.5)' : 'rgba(255, 255, 255, 0.14)');
  glow.addColorStop(1, 'rgba(255, 138, 42, 0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, 0, S, S);

  // Badge disc
  ctx.beginPath();
  ctx.arc(cx, cy, r, 0, Math.PI * 2);
  ctx.fillStyle = 'rgba(26, 14, 40, 0.88)';
  ctx.fill();

  // Ring
  ctx.lineWidth = 16;
  ctx.strokeStyle = cooling ? 'rgba(255, 255, 255, 0.18)' : 'rgba(255, 177, 59, 0.75)';
  ctx.beginPath();
  ctx.arc(cx, cy, r - 10, 0, Math.PI * 2);
  ctx.stroke();

  // Flame ball icon
  ctx.save();
  const pulse = cooling ? 0.86 : 1 + Math.sin(time * 12) * 0.04;
  ctx.translate(cx, cy - 34);
  ctx.scale(pulse, pulse);
  ctx.globalAlpha = ammo > 0 ? 1 : 0.35;
  drawFlame(ctx, 0, 0, 124);
  ctx.restore();

  // Ammo pips
  const maxPips = GAME.maxAmmo;
  const spacing = 24;
  const total = (maxPips - 1) * spacing;
  const startX = cx - total / 2;
  const pipY = cy + 56;
  for (let i = 0; i < maxPips; i++) {
    const px = startX + i * spacing;
    ctx.beginPath();
    ctx.arc(px, pipY, 8.5, 0, Math.PI * 2);
    if (i < ammo) {
      ctx.fillStyle = '#ffb13b';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = '#3a1c3f';
      ctx.stroke();
    } else {
      ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
      ctx.fill();
      ctx.lineWidth = 3;
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
      ctx.stroke();
    }
  }

  // Label
  ctx.font = '700 42px Fredoka, "Arial Rounded MT Bold", "Trebuchet MS", sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  ctx.lineWidth = 10;
  ctx.strokeStyle = 'rgba(26, 14, 40, 0.95)';
  const label = ammo > 0 ? 'PEW!' : 'NO AMMO';
  ctx.strokeText(label, cx, 338);
  ctx.fillStyle = ammo > 0 ? '#ffe169' : '#ffb0b0';
  ctx.fillText(label, cx, 338);
}

export class XRHands {
  readonly group = new THREE.Group();
  private readonly hands: Record<'left' | 'right', HandRuntime>;
  private readonly tracked = new Set<'left' | 'right'>();

  constructor(parent: THREE.Object3D) {
    parent.add(this.group);
    this.hands = {
      left: this.makeRuntime('left'),
      right: this.makeRuntime('right'),
    };
  }

  private makeRuntime(hand: 'left' | 'right'): HandRuntime {
    const rig = new HandRig(hand, this.group);
    const sign = createSignSprite();
    this.group.add(sign.sprite);
    const joints: Record<string, THREE.Vector3> = {};
    for (const j of JOINT_NAMES) joints[j] = new THREE.Vector3();
    return {
      handedness: hand,
      rig,
      recognizer: new PistolRecognizer(),
      prevPalm: new THREE.Vector3(),
      havePrev: false,
      palmVel: new THREE.Vector3(),
      prevGrip: false,
      jointPositions: joints,
      lastStrikeAt: -Infinity,
      signSprite: sign.sprite,
      signCanvas: sign.canvas,
      signCtx: sign.ctx,
      signTexture: sign.texture,
      signKey: '',
    };
  }

  reset(): void {
    for (const hand of Object.values(this.hands)) {
      hand.havePrev = false;
      hand.palmVel.set(0, 0, 0);
      hand.prevGrip = false;
      hand.lastStrikeAt = -Infinity;
      hand.recognizer.reset();
      hand.signSprite.visible = false;
      hand.signKey = '';
    }
    this.tracked.clear();
    for (const hand of Object.values(this.hands)) hand.rig.setVisible(false);
  }

  /** Read hand joints straight from the XR frame and run gesture recognition. */
  update(
    frame: XRFrame,
    referenceSpace: XRReferenceSpace,
    headPos: THREE.Vector3,
    now: number,
    dt: number,
    ammo: number,
  ): XRHandEvents {
    const events: XRHandEvents = {
      punches: [],
      fires: [],
      grips: [],
      releases: [],
      palms: {},
      tracked: 0,
    };
    const dtSafe = Math.max(1 / 240, Math.min(0.05, dt));
    this.tracked.clear();
    const getJointPose = frame.getJointPose?.bind(frame);
    if (!getJointPose) {
      for (const hand of Object.values(this.hands)) hand.rig.setVisible(false);
      return events;
    }

    for (const source of frame.session.inputSources) {
      if (!source.hand) continue;
      if (source.handedness !== 'left' && source.handedness !== 'right') continue;
      const runtime = this.hands[source.handedness];
      let complete = true;
      for (const name of JOINT_NAMES) {
        const space = source.hand.get(name);
        if (!space) {
          complete = false;
          break;
        }
        const pose = getJointPose(space, referenceSpace);
        if (!pose) {
          complete = false;
          break;
        }
        runtime.jointPositions[name].set(
          pose.transform.position.x,
          pose.transform.position.y,
          pose.transform.position.z,
        );
      }
      if (complete) this.tracked.add(source.handedness);
    }

    for (const hand of Object.values(this.hands)) {
      if (!this.tracked.has(hand.handedness)) {
        hand.rig.setVisible(false);
        hand.signSprite.visible = false;
        hand.signKey = '';
        hand.havePrev = false;
        hand.prevGrip = false;
        hand.palmVel.set(0, 0, 0);
        hand.recognizer.lose();
        continue;
      }

      hand.rig.setVisible(true);
      hand.rig.update(hand.jointPositions);

      const plain: Record<string, Vec3> = {};
      for (const name of JOINT_NAMES) {
        const p = hand.jointPositions[name];
        plain[name] = v3(p.x, p.y, p.z);
      }
      const features = computeHandFeatures(plain, hand.handedness as Handedness, headPos);
      const palm = new THREE.Vector3(features.palm.x, features.palm.y, features.palm.z);
      events.palms[hand.handedness] = palm.clone();

      if (hand.havePrev) {
        const instant = palm.clone().sub(hand.prevPalm).divideScalar(dtSafe);
        if (instant.length() > 9) instant.setLength(9); // ignore tracking glitches
        hand.palmVel.lerp(instant, 0.65);
      } else {
        hand.palmVel.set(0, 0, 0);
      }
      hand.prevPalm.copy(palm);
      hand.havePrev = true;

      // --- Grab: closing the hand ---------------------------------------------
      if (features.fist && !hand.prevGrip) {
        events.grips.push({
          hand: hand.handedness,
          origin: palm.clone(),
          velocity: hand.palmVel.clone(),
          outward: new THREE.Vector3(features.outward.x, features.outward.y, features.outward.z),
        });
      } else if (!features.fist && hand.prevGrip) {
        events.releases.push({
          hand: hand.handedness,
          origin: palm.clone(),
          velocity: hand.palmVel.clone(),
          outward: new THREE.Vector3(features.outward.x, features.outward.y, features.outward.z),
        });
      }
      hand.prevGrip = features.fist;

      // --- Slap or punch: any hand that moves fast enough ---------------------
      if (isStrike(features, hand.palmVel.length()) && now - hand.lastStrikeAt >= GESTURE.punchCooldown) {
        const direction = hand.palmVel.length() > 0.3
          ? hand.palmVel.clone().normalize()
          : new THREE.Vector3(features.outward.x, features.outward.y, features.outward.z);
        events.punches.push({ hand: hand.handedness, origin: palm.clone(), direction });
        hand.lastStrikeAt = now;
      }

      // --- Finger gun: thumb and index out, other fingers curled ---------------
      const release = hand.recognizer.update(features, now, dtSafe);
      if (release) {
        const dir = new THREE.Vector3(release.direction.x, release.direction.y, release.direction.z);
        if (dir.lengthSq() < 0.5) dir.set(features.outward.x, features.outward.y, features.outward.z);
        dir.normalize();
        const tip = hand.jointPositions['index-finger-tip'].clone();
        events.fires.push({
          hand: hand.handedness,
          origin: tip.addScaledVector(dir, 0.04),
          direction: dir,
        });
      }

      // --- Hand sign: ammo badge while the finger gun is up --------------------
      const snap = hand.recognizer.snapshot(now);
      if (!snap.pose) {
        hand.signSprite.visible = false;
        hand.signKey = '';
      } else {
        const key = `${ammo}|${snap.cooling ? 1 : 0}`;
        if (key !== hand.signKey) {
          drawSign(hand.signCtx, ammo, snap.cooling, now);
          hand.signTexture.needsUpdate = true;
          hand.signKey = key;
        }
        hand.signSprite.visible = true;
        const toHead = headPos.clone().sub(palm).normalize();
        hand.signSprite.position.copy(palm).add(new THREE.Vector3(0, 0.135, 0)).addScaledVector(toHead, 0.04);
        const pulse = !snap.cooling && ammo > 0 ? 1 + Math.sin(now * 14) * 0.05 : 1;
        hand.signSprite.scale.set(0.25 * pulse, 0.25 * pulse, 1);
      }
    }

    events.tracked = this.tracked.size;
    return events;
  }

  dispose(): void {
    for (const hand of Object.values(this.hands)) {
      hand.recognizer.reset();
      hand.rig.dispose();
      hand.signSprite.removeFromParent();
      hand.signSprite.material.dispose();
      hand.signTexture.dispose();
    }
    this.group.removeFromParent();
  }
}
