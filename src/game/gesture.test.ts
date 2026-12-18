import { describe, expect, it } from 'vitest';
import {
  GESTURE,
  PistolRecognizer,
  computeHandFeatures,
  isStrike,
  v3,
  type Handedness,
  type Vec3,
} from './gesture';

/** Build a synthetic hand. pose: open | fist | pistol. Palm direction: -Z (forward) or +Z. */
function makeHand(
  handedness: Handedness,
  pose: 'open' | 'fist' | 'pistol',
  palmForward: boolean,
  head: Vec3 = v3(0, 1.6, 0),
  palm: Vec3 = v3(0, 1.25, -0.45),
): Record<string, Vec3> {
  // Work in a local hand frame then map to world:
  // local +x = from pinky toward index side, +y = toward fingers, +z = palm normal.
  // For a right hand the index side is +x when the palm faces +z (toward the player)
  // and -x when the palm is turned to face -z (forward).
  const sign = handedness === 'right' ? 1 : -1;
  const p = (x: number, y: number, z: number): Vec3 => {
    // palm-normal local z maps to world -z when facing forward, +z otherwise.
    const nx = palmForward ? -x * sign : x * sign;
    const nz = palmForward ? -z : z;
    return v3(palm.x + nx, palm.y + y, palm.z + nz);
  };

  const j: Record<string, Vec3> = {};
  j['wrist'] = p(0, -0.06, 0);
  j['index-finger-metacarpal'] = p(0.032, 0.015, 0);
  j['middle-finger-metacarpal'] = p(0, 0.02, 0);
  j['ring-finger-metacarpal'] = p(-0.022, 0.015, 0);
  j['pinky-finger-metacarpal'] = p(-0.04, 0.005, 0);
  j['thumb-metacarpal'] = p(0.045, -0.01, 0);

  const fingers: Array<[string, number, number]> = [
    ['index-finger', 0.028, 0.075],
    ['middle-finger', 0.002, 0.085],
    ['ring-finger', -0.022, 0.078],
    ['pinky-finger', -0.04, 0.065],
  ];

  for (const [name, x, len] of fingers) {
    const y0 = 0.06;
    const straight = pose === 'open' || (pose === 'pistol' && name === 'index-finger');
    if (straight) {
      j[`${name}-phalanx-proximal`] = p(x, y0, 0);
      j[`${name}-phalanx-intermediate`] = p(x, y0 + len * 0.38, 0);
      j[`${name}-phalanx-distal`] = p(x, y0 + len * 0.72, 0);
      j[`${name}-tip`] = p(x, y0 + len, 0);
    } else {
      // Curled into the palm: segments fold back toward the wrist.
      j[`${name}-phalanx-proximal`] = p(x, y0, 0);
      j[`${name}-phalanx-intermediate`] = p(x, y0 + 0.012, -0.025);
      j[`${name}-phalanx-distal`] = p(x, y0 - 0.01, -0.03);
      j[`${name}-tip`] = p(x, y0 - 0.035, -0.02);
    }
  }

  if (pose === 'open' || pose === 'pistol') {
    j['thumb-phalanx-proximal'] = p(0.06, 0.03, 0);
    j['thumb-phalanx-distal'] = p(0.075, 0.055, 0);
    j['thumb-tip'] = p(0.085, 0.08, 0);
  } else {
    j['thumb-phalanx-proximal'] = p(0.045, 0.015, -0.02);
    j['thumb-phalanx-distal'] = p(0.02, 0.025, -0.035);
    j['thumb-tip'] = p(0.0, 0.02, -0.035);
  }

  void head;
  return j;
}

const HEAD = v3(0, 1.6, 0);

describe('computeHandFeatures', () => {
  it('detects an open palm facing forward for both hands', () => {
    for (const hand of ['left', 'right'] as const) {
      const f = computeHandFeatures(makeHand(hand, 'open', true), hand, HEAD);
      expect(f.openPalm).toBe(true);
      expect(f.openPalmFacing).toBe(true);
      expect(f.fist).toBe(false);
      expect(f.pistol).toBe(false);
      expect(f.facing).toBeGreaterThan(0.7);
      expect(f.palmNormal.z).toBeLessThan(-0.9);
    }
  });

  it('does not read an open palm facing the player as forward', () => {
    const f = computeHandFeatures(makeHand('right', 'open', false), 'right', HEAD);
    expect(f.openPalm).toBe(true);
    expect(f.openPalmFacing).toBe(false);
    expect(f.facing).toBeLessThan(-0.7);
  });

  it('detects a closed fist', () => {
    for (const hand of ['left', 'right'] as const) {
      const f = computeHandFeatures(makeHand(hand, 'fist', true), hand, HEAD);
      expect(f.fist).toBe(true);
      expect(f.openPalm).toBe(false);
      expect(f.pistol).toBe(false);
    }
  });

  it('detects a finger gun for both hands', () => {
    for (const hand of ['left', 'right'] as const) {
      const f = computeHandFeatures(makeHand(hand, 'pistol', true), hand, HEAD);
      expect(f.pistol).toBe(true);
      expect(f.fist).toBe(false);
      expect(f.openPalm).toBe(false);
    }
  });
});

describe('isStrike', () => {
  it('counts a fast open hand as a slap, no fist needed', () => {
    const open = computeHandFeatures(makeHand('right', 'open', true), 'right', HEAD);
    expect(isStrike(open, 1.5)).toBe(true);
    expect(isStrike(open, GESTURE.punchSpeed - 0.05)).toBe(false);
  });

  it('counts a fast fist as a punch', () => {
    const fist = computeHandFeatures(makeHand('right', 'fist', true), 'right', HEAD);
    expect(isStrike(fist, 1.5)).toBe(true);
    expect(isStrike(fist, 0.2)).toBe(false);
  });

  it('does not count a still finger gun as a strike', () => {
    const pistol = computeHandFeatures(makeHand('right', 'pistol', true), 'right', HEAD);
    expect(isStrike(pistol, 0.1)).toBe(false);
  });
});

describe('PistolRecognizer', () => {
  function pose(name: 'open' | 'fist' | 'pistol', forward = true) {
    return computeHandFeatures(makeHand('right', name, forward), 'right', HEAD);
  }

  it('shoots one fireball when the finger gun is formed', () => {
    const rec = new PistolRecognizer();
    const f = pose('pistol');
    let t = 0;
    const shot = rec.update(f, (t += 0.02), 0.02);
    expect(shot).not.toBeNull();
    expect(shot?.type).toBe('fireball');
    expect(shot?.direction.y).toBeGreaterThan(0.9);
    expect(rec.snapshot(t).pose).toBe(true);
    // Holding the pose does not shoot more bullets.
    for (let i = 0; i < 60; i++) {
      expect(rec.update(f, (t += 0.02), 0.02)).toBeNull();
    }
  });

  it('shoots again after the pose drops and the cooldown ends', () => {
    const rec = new PistolRecognizer();
    const gun = pose('pistol');
    const open = pose('open');
    let t = 0;
    expect(rec.update(gun, (t += 0.02), 0.02)).not.toBeNull();
    // Lower the gun for one frame: not enough to re-arm.
    expect(rec.update(open, (t += 0.02), 0.02)).toBeNull();
    // Gun again right away: still cooling down.
    expect(rec.update(gun, (t += 0.02), 0.02)).toBeNull();
    expect(rec.snapshot(t).cooling).toBe(true);
    // Keep the gun lowered while the cooldown ends, then form it again.
    const steps = Math.ceil((GESTURE.pistolRearmTime + GESTURE.pistolCooldown) / 0.02) + 2;
    for (let i = 0; i < steps; i++) {
      expect(rec.update(open, (t += 0.02), 0.02)).toBeNull();
    }
    expect(rec.snapshot(t).cooling).toBe(false);
    expect(rec.update(gun, (t += 0.02), 0.02)).not.toBeNull();
  });

  it('ignores a tiny pose flicker', () => {
    const rec = new PistolRecognizer();
    const gun = pose('pistol');
    const open = pose('open');
    let t = 0;
    expect(rec.update(gun, (t += 0.02), 0.02)).not.toBeNull();
    t += GESTURE.pistolCooldown + 0.05;
    // One frame of open hand is too short to re-arm the gun.
    expect(rec.update(open, (t += 0.016), 0.016)).toBeNull();
    expect(rec.update(gun, (t += 0.016), 0.016)).toBeNull();
  });

  it('does not shoot with an open hand or a fist', () => {
    const rec = new PistolRecognizer();
    const open = pose('open');
    const fist = pose('fist');
    let t = 0;
    for (let i = 0; i < 60; i++) {
      expect(rec.update(open, (t += 0.02), 0.02)).toBeNull();
      expect(rec.update(fist, (t += 0.02), 0.02)).toBeNull();
    }
    expect(rec.snapshot(t).pose).toBe(false);
  });
});
