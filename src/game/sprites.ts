import * as THREE from 'three';
import { roundedRect } from './materials';

export interface TextSpriteOptions {
  /** World height of the sprite in metres. Width follows the text aspect. */
  height?: number;
  color?: string;
  stroke?: string;
  strokeWidth?: number;
  /** Background fill. null = transparent comic lettering. */
  bg?: string | null;
  border?: string | null;
  /** Draw a little speech-bubble tail at the bottom. */
  tail?: boolean;
  weight?: number;
  maxWidth?: number;
}

interface CachedTexture {
  texture: THREE.CanvasTexture;
  aspect: number;
}

const cache = new Map<string, CachedTexture>();

function buildTexture(text: string, opts: Required<Omit<TextSpriteOptions, 'height'>>): CachedTexture {
  const fontPx = 96;
  const font = `${opts.weight} ${fontPx}px Fredoka, "Arial Rounded MT Bold", "Trebuchet MS", sans-serif`;
  const measureCanvas = document.createElement('canvas');
  const mctx = measureCanvas.getContext('2d');
  if (!mctx) throw new Error('2D canvas is not available');
  mctx.font = font;

  const lines = text.split('\n');
  let textWidth = 0;
  for (const line of lines) textWidth = Math.max(textWidth, mctx.measureText(line).width);
  if (opts.maxWidth && textWidth > opts.maxWidth) textWidth = opts.maxWidth;

  const padX = opts.bg ? 58 : 34;
  const padY = opts.bg ? (opts.tail ? 54 : 38) : 40;
  const lineHeight = fontPx * 1.05;
  const width = Math.min(1024, Math.ceil(textWidth + padX * 2));
  const height = Math.ceil(lines.length * lineHeight + padY * 2 + (opts.tail ? 34 : 0));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');

  if (opts.bg) {
    const radius = 46;
    const boxH = height - (opts.tail ? 34 : 0);
    roundedRect(ctx, 8, 8, width - 16, boxH - 16, radius);
    ctx.fillStyle = opts.bg;
    ctx.fill();
    if (opts.tail) {
      // Small tail at the bottom centre.
      const cx = width / 2;
      ctx.beginPath();
      ctx.moveTo(cx - 30, boxH - 12);
      ctx.lineTo(cx + 6, boxH + 30);
      ctx.lineTo(cx + 28, boxH - 12);
      ctx.closePath();
      ctx.fillStyle = opts.bg;
      ctx.fill();
    }
    if (opts.border) {
      roundedRect(ctx, 8, 8, width - 16, boxH - 16, radius);
      ctx.lineWidth = 8;
      ctx.strokeStyle = opts.border;
      ctx.stroke();
      if (opts.tail) {
        const cx = width / 2;
        ctx.beginPath();
        ctx.moveTo(cx - 24, boxH - 12);
        ctx.lineTo(cx + 6, boxH + 24);
        ctx.lineTo(cx + 24, boxH - 12);
        ctx.strokeStyle = opts.border;
        ctx.lineWidth = 8;
        ctx.lineJoin = 'round';
        ctx.stroke();
      }
    }
  }

  ctx.font = font;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  lines.forEach((line, i) => {
    const y = padY + lineHeight * (i + 0.5) + 4;
    if (opts.strokeWidth > 0) {
      ctx.lineWidth = opts.strokeWidth;
      ctx.strokeStyle = opts.stroke;
      ctx.strokeText(line, width / 2, y, width - 36);
    }
    ctx.fillStyle = opts.color;
    ctx.fillText(line, width / 2, y, width - 36);
  });

  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.minFilter = THREE.LinearFilter;
  texture.magFilter = THREE.LinearFilter;
  texture.generateMipmaps = false;
  texture.needsUpdate = true;
  return { texture, aspect: width / height };
}

/** Comic lettering or a speech bubble that always faces the camera. */
export function makeTextSprite(text: string, options: TextSpriteOptions = {}): THREE.Sprite {
  const opts = {
    color: options.color ?? '#ffffff',
    stroke: options.stroke ?? '#231536',
    strokeWidth: options.strokeWidth ?? 14,
    bg: options.bg ?? null,
    border: options.border ?? null,
    tail: options.tail ?? false,
    weight: options.weight ?? 700,
    maxWidth: options.maxWidth ?? 900,
  };
  const height = options.height ?? 0.26;
  const key = `${text}|${JSON.stringify(opts)}`;
  let cached = cache.get(key);
  if (!cached) {
    cached = buildTexture(text, opts);
    cache.set(key, cached);
  }
  const material = new THREE.SpriteMaterial({
    map: cached.texture,
    transparent: true,
    depthWrite: false,
    toneMapped: false,
  });
  const sprite = new THREE.Sprite(material);
  sprite.scale.set(height * cached.aspect, height, 1);
  sprite.userData.sharedTexture = true;
  return sprite;
}

export function clearSpriteCache(): void {
  for (const entry of cache.values()) entry.texture.dispose();
  cache.clear();
}
