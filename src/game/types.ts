import type { Vector3 } from 'three';

export type Mode = 'idle' | 'preview' | 'xr';
export type GamePhase = 'menu' | 'scan' | 'playing' | 'ended';

export type MonsterType = 'gloop' | 'zib' | 'crumb';
export type PreviewProp = 'sofa' | 'fridge' | 'door' | 'wardrobe';

export type AnchorKind = 'furniture' | 'wall' | 'floor' | 'fallback';

export interface Anchor {
  id: string;
  /** Fun name shown in text, e.g. "Sofa" or "Room hotspot 1". */
  label: string;
  kind: AnchorKind;
  /** Where the monster stands when it comes out. */
  floor: Vector3;
  /** Where the monster emerges from (furniture top, wall, etc). */
  portal: Vector3;
  previewProp?: PreviewProp;
}

export interface HudState {
  score: number;
  wave: number;
  waveCount: number;
  monstersLeft: number;
  hearts: number;
  maxHearts: number;
  combo: number;
  ammo: number;
  maxAmmo: number;
}

export interface BannerState {
  kicker: string;
  title: string;
  subtitle: string;
}

export interface EndStats {
  won: boolean;
  score: number;
  bonks: number;
  timeSec: number;
  best: number;
  wave: number;
  waveCount: number;
}

export interface GameCallbacks {
  onHud(state: HudState): void;
  onBanner(state: BannerState | null): void;
  onToast(message: string, tone?: 'info' | 'good' | 'warn'): void;
  onEnd(stats: EndStats): void;
  onHurt(): void;
  onHitConfirmed(points: number, combo: number, label: string): void;
  /** The headset session ended from the system UI. */
  onXrEnded(): void;
}
