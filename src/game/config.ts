import type { MonsterType } from './types';

export const MAX_HEARTS = 3;

export const WAVES: MonsterType[][] = [
  ['gloop', 'gloop', 'gloop'],
  ['gloop', 'zib', 'gloop', 'zib'],
  ['crumb', 'crumb', 'zib', 'gloop', 'zib', 'crumb'],
];

export const MONSTER_DEFS: Record<
  MonsterType,
  {
    name: string;
    hp: number;
    speed: number;
    score: number;
    /** Half width used for hand hits and blasts. */
    hitRadius: number;
    centerHeight: number;
    quips: string[];
  }
> = {
  gloop: {
    name: 'Gloop',
    hp: 2,
    speed: 0.92,
    score: 100,
    hitRadius: 0.44,
    centerHeight: 0.4,
    quips: ['SNACK TIME!', 'HELLO!', 'RAWR!'],
  },
  zib: {
    name: 'Zib',
    hp: 3,
    speed: 0.74,
    score: 150,
    hitRadius: 0.46,
    centerHeight: 0.55,
    quips: ['BOO!', 'NOM NOM!', 'GOTCHA!'],
  },
  crumb: {
    name: 'Crumb',
    hp: 1,
    speed: 1.22,
    score: 120,
    hitRadius: 0.38,
    centerHeight: 0.34,
    quips: ['ZOOM!', 'MINE!', 'HEHE!'],
  },
};

export const GAME = {
  punchDamage: 1,
  punchKnockback: 5.2,
  /** Preview: how close a monster must be to be slapped or grabbed. */
  previewReach: 2.2,
  /** XR: how far around the hand a slap can connect (metres). */
  xrPunchRadius: 0.95,

  // --- Finger-gun fireballs ---------------------------------------------------
  fireballDamage: 3,
  fireballKnockback: 6.4,
  fireballCooldown: 0.38,
  fireballSpeed: 16,
  fireballRange: 18,
  /** Extra hit width around a monster for a flying fireball (metres). */
  fireballRadius: 0.26,
  /** Preview: how far the auto-aim looks for a monster. */
  previewFireRange: 14,
  /** Preview: minimum view-centre match before auto-aim picks a monster. */
  previewFireAngleCos: 0.72,
  /** Fireballs at the start of a round. */
  startAmmo: 5,
  /** Fireballs you can hold at most. */
  maxAmmo: 8,
  /** Fireballs earned for each monster you beat. */
  ammoPerKill: 1,

  // --- Grab and throw ---------------------------------------------------------
  /** XR: how far from the palm a closed hand can grab a monster (metres). */
  xrGrabReach: 1.15,
  /** Preview: where the held monster floats in front of the player. */
  previewGrabPlaneOffset: 1.35,
  /** Minimum hand speed (m/s) for a real throw; slower lets go softly. */
  throwMinHandSpeed: 2.2,
  /** Hand speed is multiplied by this when thrown. */
  throwGain: 1.9,
  throwMinSpeed: 6.5,
  throwMaxSpeed: 17,
  /** Speed of a soft drop when the hand opens without a swing. */
  throwDropSpeed: 4.2,
  /** Preview throw speed along the pointer ray. */
  previewThrowSpeed: 11.5,
  /** Damage to the monster you throw and the monster it hits. */
  throwHitDamage: 2,
  /** Damage when a thrown monster hits a wall. */
  throwWallDamage: 2,
  throwKnockback: 8,

  comboWindow: 2.8,
  attackRange: 1.28,
  attackWindup: 0.55,
  attackRecover: 0.75,
  spawnTime: 0.62,
  scanTime: 6.5,
  xrRoundRestartDelay: 5,
} as const;
