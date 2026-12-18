import * as THREE from 'three';
import { drawHeart, roundedRect } from './materials';
import type { HudState } from './types';

export interface XrBanner {
  kicker: string;
  title: string;
  subtitle: string;
  progress?: number;
}

const CREAM = '#fff2d8';
const MUTED = '#cbbce2';
const ORANGE = '#ffb13b';
const DARK = 'rgba(24, 13, 37, 0.9)';

function font(weight: number, size: number, family: 'Fredoka' | 'Nunito'): string {
  return `${weight} ${size}px ${family}, "Arial Rounded MT Bold", "Trebuchet MS", sans-serif`;
}

interface Panel {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  texture: THREE.CanvasTexture;
  mesh: THREE.Mesh;
}

function makePanel(width: number, height: number, worldW: number, worldH: number, x: number, y: number, z: number, order: number): Panel {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  const mat = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthTest: false,
    depthWrite: false,
    toneMapped: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(worldW, worldH), mat);
  mesh.position.set(x, y, z);
  mesh.renderOrder = order;
  mesh.frustumCulled = false;
  mesh.visible = false;
  return { canvas, ctx, texture, mesh };
}

/**
 * In-headset HUD attached to the camera: stats bar, big centre banner and a
 * quick red vignette when a monster lands a hit.
 */
export class XrHud {
  readonly group = new THREE.Group();
  private readonly bottom = makePanel(1024, 256, 1.36, 0.34, 0, -0.42, -1.65, 60);
  private readonly banner = makePanel(1024, 512, 1.32, 0.66, 0, 0.12, -1.72, 61);
  private readonly hurt: Panel;

  private hud: HudState | null = null;
  private bannerState: XrBanner | null = null;
  private hurtT = 0;
  private visible = false;
  private bottomKey = '';
  private bannerKey = '';

  constructor(camera: THREE.Camera) {
    this.group.add(this.bottom.mesh, this.banner.mesh);
    camera.add(this.group);

    // Red edge flash for damage. It sits close to the eyes, behind the HUD.
    this.hurt = makePanel(512, 512, 2.4, 2.4, 0, 0, -1.15, 55);
    const hctx = this.hurt.ctx;
    const grad = hctx.createRadialGradient(256, 256, 70, 256, 256, 350);
    grad.addColorStop(0, 'rgba(255, 60, 60, 0)');
    grad.addColorStop(0.62, 'rgba(255, 60, 60, 0.08)');
    grad.addColorStop(1, 'rgba(255, 45, 60, 0.72)');
    hctx.fillStyle = grad;
    hctx.fillRect(0, 0, 512, 512);
    this.hurt.texture.needsUpdate = true;
    (this.hurt.mesh.material as THREE.MeshBasicMaterial).opacity = 0;
    this.group.add(this.hurt.mesh);

    if (document.fonts?.ready) {
      void document.fonts.ready.then(() => {
        this.bottomKey = '';
        this.bannerKey = '';
        if (this.hud) this.drawBottom(this.hud);
        if (this.bannerState) this.drawBanner(this.bannerState);
      });
    }
  }

  setVisible(visible: boolean): void {
    this.visible = visible;
    this.group.visible = visible;
    if (!visible) {
      this.bottom.mesh.visible = false;
      this.banner.mesh.visible = false;
      this.hurt.mesh.visible = false;
    }
  }

  setHud(state: HudState): void {
    this.hud = state;
    this.bottomKey = '';
    if (!this.visible) return;
    this.drawBottom(state);
    this.bottom.mesh.visible = true;
  }

  hideHud(): void {
    this.hud = null;
    this.bottom.mesh.visible = false;
  }

  setBanner(state: XrBanner | null): void {
    this.bannerState = state;
    this.bannerKey = '';
    if (!this.visible) return;
    if (!state) {
      this.banner.mesh.visible = false;
      return;
    }
    this.drawBanner(state);
    this.banner.mesh.visible = true;
  }

  flashHurt(): void {
    this.hurtT = 0.5;
    this.hurt.mesh.visible = this.visible;
  }

  update(dt: number): void {
    if (this.hurtT > 0) {
      this.hurtT = Math.max(0, this.hurtT - dt);
      const a = Math.min(1, this.hurtT / 0.45);
      (this.hurt.mesh.material as THREE.MeshBasicMaterial).opacity = a * 0.9;
      this.hurt.mesh.visible = this.visible && this.hurtT > 0;
    } else if (this.hurt.mesh.visible) {
      this.hurt.mesh.visible = false;
    }
  }

  private drawBottom(state: HudState): void {
    const key = `${state.score}|${state.wave}|${state.monstersLeft}|${state.hearts}|${state.combo}|${state.ammo}`;
    if (key === this.bottomKey) return;
    this.bottomKey = key;
    const ctx = this.bottom.ctx;
    const W = this.bottom.canvas.width;
    const H = this.bottom.canvas.height;
    ctx.clearRect(0, 0, W, H);

    roundedRect(ctx, 4, 4, W - 8, H - 8, 38);
    ctx.fillStyle = DARK;
    ctx.fill();
    ctx.lineWidth = 4;
    ctx.strokeStyle = 'rgba(255, 255, 255, 0.16)';
    ctx.stroke();

    // --- Score -----------------------------------------------------------------
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    ctx.font = font(800, 22, 'Nunito');
    ctx.fillStyle = MUTED;
    ctx.fillText('SCORE', 44, 54);
    ctx.font = font(700, 70, 'Fredoka');
    ctx.fillStyle = CREAM;
    ctx.fillText(String(state.score).padStart(4, '0'), 40, 126);

    // Divider
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(322, 32, 3, 108);

    // --- Wave ------------------------------------------------------------------
    ctx.font = font(800, 22, 'Nunito');
    ctx.fillStyle = MUTED;
    ctx.fillText('WAVE', 352, 54);
    ctx.font = font(700, 60, 'Fredoka');
    ctx.fillStyle = CREAM;
    ctx.fillText(`${state.wave} / ${state.waveCount}`, 350, 122);
    ctx.font = font(700, 30, 'Nunito');
    ctx.fillStyle = ORANGE;
    const leftLabel = state.monstersLeft === 1 ? '1 MONSTER LEFT' : `${state.monstersLeft} MONSTERS LEFT`;
    ctx.fillText(leftLabel, 530, 118);

    // Combo badge
    if (state.combo > 1) {
      roundedRect(ctx, 530, 28, 138, 40, 20);
      ctx.fillStyle = '#ffb13b';
      ctx.fill();
      ctx.font = font(800, 24, 'Nunito');
      ctx.fillStyle = '#2a1738';
      ctx.textAlign = 'center';
      ctx.fillText(`COMBO x${state.combo}`, 599, 57);
      ctx.textAlign = 'left';
    }

    // Divider
    ctx.fillStyle = 'rgba(255, 255, 255, 0.12)';
    ctx.fillRect(778, 32, 3, 108);

    // --- Hearts ----------------------------------------------------------------
    ctx.font = font(800, 22, 'Nunito');
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'center';
    ctx.fillText('HEARTS', 896, 54);
    for (let i = 0; i < state.maxHearts; i++) {
      const cx = 896 + (i - (state.maxHearts - 1) / 2) * 54;
      const filled = i < state.hearts;
      drawHeart(ctx, cx, 98, 42);
      if (filled) {
        ctx.fillStyle = '#ff5e68';
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = '#3a1730';
        ctx.stroke();
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.fill();
        ctx.lineWidth = 4;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.stroke();
      }
    }

    // --- Hint strip --------------------------------------------------------------
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    roundedRect(ctx, 30, 172, 672, 56, 26);
    ctx.fill();
    ctx.font = font(700, 23, 'Nunito');
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffe9bd';
    ctx.fillText('SLAP • GRAB + THROW • FINGER GUN = FIREBALL', 52, 208);

    // --- Fireball ammo -----------------------------------------------------------
    ctx.fillStyle = 'rgba(255, 255, 255, 0.07)';
    roundedRect(ctx, 716, 172, 278, 56, 26);
    ctx.fill();
    ctx.font = font(800, 21, 'Nunito');
    ctx.fillStyle = MUTED;
    ctx.textAlign = 'left';
    ctx.fillText('AMMO', 736, 208);
    const pipGap = 21;
    for (let i = 0; i < state.maxAmmo; i++) {
      const px = 820 + i * pipGap;
      const py = 201;
      ctx.beginPath();
      ctx.arc(px, py, 7.5, 0, Math.PI * 2);
      if (i < state.ammo) {
        ctx.fillStyle = ORANGE;
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.fill();
        ctx.lineWidth = 2.5;
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.28)';
        ctx.stroke();
      }
    }

    this.bottom.texture.needsUpdate = true;
  }

  private drawBanner(state: XrBanner): void {
    const key = `${state.kicker}|${state.title}|${state.subtitle}|${Math.round((state.progress ?? -1) * 100)}`;
    if (key === this.bannerKey) return;
    this.bannerKey = key;
    const ctx = this.banner.ctx;
    const W = this.banner.canvas.width;
    const H = this.banner.canvas.height;
    ctx.clearRect(0, 0, W, H);

    roundedRect(ctx, 6, 6, W - 12, H - 12, 52);
    ctx.fillStyle = DARK;
    ctx.fill();
    ctx.lineWidth = 5;
    ctx.strokeStyle = 'rgba(255, 177, 59, 0.65)';
    ctx.stroke();

    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';

    // Kicker
    ctx.font = font(800, 30, 'Nunito');
    ctx.fillStyle = ORANGE;
    ctx.fillText(state.kicker.toUpperCase(), W / 2, 74);

    // Title (auto-shrink to fit, supports \n)
    const maxTitleW = W - 120;
    let titleSize = state.title.length > 13 ? 78 : 94;
    ctx.font = font(700, titleSize, 'Fredoka');
    while (ctx.measureText(state.title).width > maxTitleW && titleSize > 44) {
      titleSize -= 4;
      ctx.font = font(700, titleSize, 'Fredoka');
    }
    ctx.fillStyle = CREAM;
    ctx.fillText(state.title, W / 2, 74 + titleSize * 1.02);

    // Subtitle, wrapped
    const subLines = this.wrapLines(ctx, state.subtitle, W - 140, font(700, 32, 'Nunito'));
    ctx.font = font(700, 32, 'Nunito');
    ctx.fillStyle = '#e4d6f4';
    const subStart = state.progress !== undefined ? 330 : 320;
    subLines.slice(0, 3).forEach((line, i) => {
      ctx.fillText(line, W / 2, subStart + i * 42);
    });

    if (state.progress !== undefined) {
      const barX = 150;
      const barY = H - 76;
      const barW = W - 300;
      const barH = 22;
      roundedRect(ctx, barX, barY, barW, barH, 11);
      ctx.fillStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.fill();
      const p = Math.max(0.02, Math.min(1, state.progress));
      roundedRect(ctx, barX, barY, barW * p, barH, 11);
      const grad = ctx.createLinearGradient(barX, 0, barX + barW, 0);
      grad.addColorStop(0, '#ff8a2a');
      grad.addColorStop(1, '#ffe169');
      ctx.fillStyle = grad;
      ctx.fill();
    }

    this.banner.texture.needsUpdate = true;
  }

  private wrapLines(
    ctx: CanvasRenderingContext2D,
    text: string,
    maxWidth: number,
    fontSpec: string,
  ): string[] {
    ctx.font = fontSpec;
    const lines: string[] = [];
    for (const paragraph of text.split('\n')) {
      const words = paragraph.split(' ');
      let current = '';
      for (const word of words) {
        const test = current ? `${current} ${word}` : word;
        if (ctx.measureText(test).width > maxWidth && current) {
          lines.push(current);
          current = word;
        } else {
          current = test;
        }
      }
      if (current) lines.push(current);
    }
    return lines;
  }
}
