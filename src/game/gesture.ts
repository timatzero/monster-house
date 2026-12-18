/**
 * Pure hand-tracking helpers. No Three.js or DOM access here, so the same code
 * runs in the headset and in unit tests.
 */

export type Handedness = 'left' | 'right' | 'none';

export interface Vec3 {
  x: number;
  y: number;
  z: number;
}

export interface HandFeatures {
  handedness: Handedness;
  palm: Vec3;
  palmNormal: Vec3;
  outward: Vec3;
  /** How much the palm points away from the player. 1 = straight ahead. */
  facing: number;
  /** Direction the index finger points (from knuckle to tip). */
  indexDir: Vec3;
  /** Straightness of each finger chain. 1 = fully straight, 0.4 = curled. */
  extensions: {
    thumb: number;
    index: number;
    middle: number;
    ring: number;
    pinky: number;
  };
  openPalm: boolean;
  /** Fingers curled into the palm: closing the hand to grab or punch. */
  fist: boolean;
  /** Thumb and index out, other fingers curled: a finger gun. */
  pistol: boolean;
  openPalmFacing: boolean;
}

export const GESTURE = {
  /** The palm must point at least this much away from the player. */
  facingMin: 0.55,
  /** Minimum hand speed (m/s) for any hand to count as a slap or punch. */
  punchSpeed: 0.65,
  punchCooldown: 0.3,
  /** Pause between finger-gun shots (seconds). */
  pistolCooldown: 0.4,
  /** The finger gun must drop for this long before it can shoot again. */
  pistolRearmTime: 0.12,
} as const;

const FINGER_CHAINS = {
  index: [
    'index-finger-phalanx-proximal',
    'index-finger-phalanx-intermediate',
    'index-finger-phalanx-distal',
    'index-finger-tip',
  ],
  middle: [
    'middle-finger-phalanx-proximal',
    'middle-finger-phalanx-intermediate',
    'middle-finger-phalanx-distal',
    'middle-finger-tip',
  ],
  ring: [
    'ring-finger-phalanx-proximal',
    'ring-finger-phalanx-intermediate',
    'ring-finger-phalanx-distal',
    'ring-finger-tip',
  ],
  pinky: [
    'pinky-finger-phalanx-proximal',
    'pinky-finger-phalanx-intermediate',
    'pinky-finger-phalanx-distal',
    'pinky-finger-tip',
  ],
  thumb: ['thumb-metacarpal', 'thumb-phalanx-proximal', 'thumb-phalanx-distal', 'thumb-tip'],
} as const;

export function v3(x = 0, y = 0, z = 0): Vec3 {
  return { x, y, z };
}

export function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

export function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

export function scale(a: Vec3, s: number): Vec3 {
  return { x: a.x * s, y: a.y * s, z: a.z * s };
}

export function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

export function cross(a: Vec3, b: Vec3): Vec3 {
  return {
    x: a.y * b.z - a.z * b.y,
    y: a.z * b.x - a.x * b.z,
    z: a.x * b.y - a.y * b.x,
  };
}

export function length(a: Vec3): number {
  return Math.hypot(a.x, a.y, a.z);
}

export function normalize(a: Vec3): Vec3 {
  const l = length(a);
  if (l < 1e-8) return { x: 0, y: 0, z: -1 };
  return { x: a.x / l, y: a.y / l, z: a.z / l };
}

export function distance(a: Vec3, b: Vec3): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

function extension(joints: Record<string, Vec3>, chain: readonly string[]): number {
  let path = 0;
  for (let i = 0; i < chain.length - 1; i++) {
    path += distance(joints[chain[i]], joints[chain[i + 1]]);
  }
  if (path < 1e-6) return 0;
  const direct = distance(joints[chain[0]], joints[chain[chain.length - 1]]);
  return Math.min(1, direct / path);
}

/**
 * Build the gesture features from joint positions in world space.
 * All values are unit independent (metres are expected).
 */
export function computeHandFeatures(
  joints: Record<string, Vec3>,
  handedness: Handedness,
  head: Vec3,
): HandFeatures {
  const wrist = joints['wrist'];
  const indexMc = joints['index-finger-metacarpal'];
  const pinkyMc = joints['pinky-finger-metacarpal'];
  const middleMc = joints['middle-finger-metacarpal'];
  const middleProx = joints['middle-finger-phalanx-proximal'];

  const palm = scale(
    add(add(add(wrist, indexMc), pinkyMc), add(middleMc, middleProx)),
    0.2,
  );

  // For a right hand, (index MCP - wrist) x (pinky MCP - wrist) points out of
  // the palm. A left hand is mirrored, so flip the result.
  const rawNormal = cross(sub(indexMc, wrist), sub(pinkyMc, wrist));
  const palmNormal = normalize(scale(rawNormal, handedness === 'left' ? -1 : 1));
  const outward = normalize(sub(palm, head));
  const indexDir = normalize(
    sub(joints['index-finger-tip'], joints['index-finger-phalanx-proximal']),
  );

  const extensions = {
    thumb: extension(joints, FINGER_CHAINS.thumb),
    index: extension(joints, FINGER_CHAINS.index),
    middle: extension(joints, FINGER_CHAINS.middle),
    ring: extension(joints, FINGER_CHAINS.ring),
    pinky: extension(joints, FINGER_CHAINS.pinky),
  };

  const four = [extensions.index, extensions.middle, extensions.ring, extensions.pinky];
  const fourAvg = (four[0] + four[1] + four[2] + four[3]) / 4;
  const openPalm =
    four.every((e) => e >= 0.78) && fourAvg >= 0.85 && extensions.thumb >= 0.6;
  const fist = four.every((e) => e <= 0.72) && fourAvg <= 0.62;
  const pistol =
    extensions.thumb >= 0.78 &&
    extensions.index >= 0.78 &&
    extensions.middle <= 0.72 &&
    extensions.ring <= 0.72 &&
    extensions.pinky <= 0.72;
  const facing = dot(palmNormal, outward);

  return {
    handedness,
    palm,
    palmNormal,
    outward,
    facing,
    indexDir,
    extensions,
    openPalm,
    fist,
    pistol,
    openPalmFacing: openPalm && facing >= GESTURE.facingMin,
  };
}

/**
 * Any hand that moves fast enough counts as a slap or punch. The hand does not
 * need to be closed. A closed fist works too.
 */
export function isStrike(_features: HandFeatures, handSpeed: number): boolean {
  return handSpeed >= GESTURE.punchSpeed;
}

export interface FireRelease {
  type: 'fireball';
  origin: Vec3;
  /** Where the index finger points. */
  direction: Vec3;
}

export interface PistolSnapshot {
  /** True while the hand makes the finger-gun pose. */
  pose: boolean;
  cooling: boolean;
}

/**
 * Stateful finger-gun recognizer for one hand.
 * Make the finger gun once to shoot. Drop the pose (open the hand or curl the
 * index finger), then make it again to shoot again.
 */
export class PistolRecognizer {
  private armed = true;
  private pose = false;
  private absentFor = 0;
  private cooldownUntil = -Infinity;

  reset(): void {
    this.armed = true;
    this.pose = false;
    this.absentFor = 0;
    this.cooldownUntil = -Infinity;
  }

  /** Call when the hand is lost. Keeps the gun disarmed until it shows again. */
  lose(): void {
    this.pose = false;
    this.absentFor = 0;
  }

  /**
   * @param features current hand features
   * @param now monotonic time in seconds
   * @param dt frame delta in seconds
   */
  update(features: HandFeatures, now: number, dt: number): FireRelease | null {
    const cooling = now < this.cooldownUntil;
    if (features.pistol) {
      this.absentFor = 0;
      this.pose = true;
      if (this.armed && !cooling) {
        this.armed = false;
        this.cooldownUntil = now + GESTURE.pistolCooldown;
        return {
          type: 'fireball',
          origin: features.palm,
          direction: normalize(features.indexDir),
        };
      }
      return null;
    }
    this.pose = false;
    this.absentFor += dt;
    if (this.absentFor >= GESTURE.pistolRearmTime) this.armed = true;
    return null;
  }

  snapshot(now: number): PistolSnapshot {
    return {
      pose: this.pose,
      cooling: now < this.cooldownUntil,
    };
  }
}
