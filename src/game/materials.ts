import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';

/** Three-step toon ramp used by every cartoon material. */
function makeGradientMap(): THREE.DataTexture {
  const data = new Uint8Array([88, 168, 232, 255]);
  const tex = new THREE.DataTexture(data, data.length, 1, THREE.RedFormat);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  tex.generateMipmaps = false;
  tex.needsUpdate = true;
  return tex;
}

export const GRADIENT_MAP = makeGradientMap();

const materialCache = new Map<string, THREE.MeshToonMaterial>();

/**
 * Cartoon toon material. Pass cached=true for static room props that share
 * colours, and cached=false for monsters that need their own flash state.
 */
export function toon(
  color: THREE.ColorRepresentation,
  opts: {
    cached?: boolean;
    emissive?: THREE.ColorRepresentation;
    emissiveIntensity?: number;
    transparent?: boolean;
    opacity?: number;
    side?: THREE.Side;
  } = {},
): THREE.MeshToonMaterial {
  const cacheKey = `${new THREE.Color(color).getHexString()}|${opts.emissive ?? ''}|${
    opts.emissiveIntensity ?? ''
  }|${opts.transparent ?? ''}|${opts.opacity ?? ''}|${opts.side ?? ''}`;
  if (opts.cached) {
    const hit = materialCache.get(cacheKey);
    if (hit) return hit;
  }
  const mat = new THREE.MeshToonMaterial({
    color,
    gradientMap: GRADIENT_MAP,
    emissive: opts.emissive ?? 0x000000,
    emissiveIntensity: opts.emissiveIntensity ?? 0,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    side: opts.side ?? THREE.FrontSide,
  });
  if (opts.cached) materialCache.set(cacheKey, mat);
  return mat;
}

export function basic(
  color: THREE.ColorRepresentation,
  opts: {
    cached?: boolean;
    transparent?: boolean;
    opacity?: number;
    blending?: THREE.Blending;
    depthWrite?: boolean;
    side?: THREE.Side;
  } = {},
): THREE.MeshBasicMaterial {
  const cacheKey = `basic|${new THREE.Color(color).getHexString()}|${opts.transparent ?? ''}|${
    opts.opacity ?? ''
  }|${opts.blending ?? ''}|${opts.depthWrite ?? ''}|${opts.side ?? ''}`;
  if (opts.cached) {
    const hit = materialCache.get(cacheKey) as unknown as THREE.MeshBasicMaterial | undefined;
    if (hit) return hit;
  }
  const mat = new THREE.MeshBasicMaterial({
    color,
    transparent: opts.transparent ?? false,
    opacity: opts.opacity ?? 1,
    blending: opts.blending ?? THREE.NormalBlending,
    depthWrite: opts.depthWrite ?? true,
    side: opts.side ?? THREE.FrontSide,
    toneMapped: false,
  });
  if (opts.cached) materialCache.set(cacheKey, mat as unknown as THREE.MeshToonMaterial);
  return mat;
}

export const OUTLINE_MAT = new THREE.MeshBasicMaterial({
  color: 0x1b1228,
  side: THREE.BackSide,
});

/** Add a dark cartoon outline as a scaled back-face child. */
export function addOutline(mesh: THREE.Mesh, thickness = 1.06): THREE.Mesh {
  const outline = new THREE.Mesh(mesh.geometry, OUTLINE_MAT);
  outline.scale.setScalar(thickness);
  outline.castShadow = false;
  outline.receiveShadow = false;
  mesh.add(outline);
  return mesh;
}

export function roundedBox(
  width: number,
  height: number,
  depth: number,
  radius = 0.08,
  segments = 3,
): RoundedBoxGeometry {
  return new RoundedBoxGeometry(width, height, depth, segments, radius);
}

/** Draw a chunky rounded rectangle path on a 2D canvas. */
export function roundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
): void {
  const rr = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

/** Flame icon centred at (cx, cy). Used on hand signs and HTML-free textures. */
export function drawFlame(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
): void {
  const s = size;
  ctx.save();
  ctx.translate(cx, cy);
  // Outer flame.
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.56);
  ctx.bezierCurveTo(s * 0.2, -s * 0.3, s * 0.46, -s * 0.16, s * 0.42, s * 0.14);
  ctx.bezierCurveTo(s * 0.4, s * 0.42, s * 0.18, s * 0.56, 0, s * 0.56);
  ctx.bezierCurveTo(-s * 0.22, s * 0.56, -s * 0.44, s * 0.4, -s * 0.42, s * 0.12);
  ctx.bezierCurveTo(-s * 0.4, -s * 0.1, -s * 0.2, -s * 0.25, 0, -s * 0.56);
  ctx.closePath();
  const grad = ctx.createLinearGradient(0, -s * 0.5, 0, s * 0.55);
  grad.addColorStop(0, '#ffd166');
  grad.addColorStop(0.5, '#ff8a2a');
  grad.addColorStop(1, '#f4472c');
  ctx.fillStyle = grad;
  ctx.fill();
  // Inner flame.
  ctx.beginPath();
  ctx.moveTo(0, -s * 0.08);
  ctx.bezierCurveTo(s * 0.17, s * 0.1, s * 0.2, s * 0.26, 0, s * 0.4);
  ctx.bezierCurveTo(-s * 0.2, s * 0.26, -s * 0.17, s * 0.1, 0, -s * 0.08);
  ctx.closePath();
  ctx.fillStyle = '#fff3b0';
  ctx.fill();
  ctx.restore();
}

/** Red heart shape centred at (cx, cy). */
export function drawHeart(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  size: number,
): void {
  const s = size;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.beginPath();
  ctx.moveTo(0, s * 0.42);
  ctx.bezierCurveTo(-s * 0.85, -s * 0.08, -s * 0.5, -s * 0.62, -s * 0.14, -s * 0.32);
  ctx.bezierCurveTo(-s * 0.06, -s * 0.25, 0, -s * 0.15, 0, -s * 0.08);
  ctx.bezierCurveTo(0, -s * 0.15, s * 0.06, -s * 0.25, s * 0.14, -s * 0.32);
  ctx.bezierCurveTo(s * 0.5, -s * 0.62, s * 0.85, -s * 0.08, 0, s * 0.42);
  ctx.closePath();
  ctx.restore();
}
