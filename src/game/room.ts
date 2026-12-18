import * as THREE from 'three';
import { addOutline, basic, roundedBox, toon } from './materials';
import type { Anchor, PreviewProp } from './types';

export const PREVIEW_PLAYER = new THREE.Vector3(0, 0, 3.05);
export const PREVIEW_CAMERA = new THREE.Vector3(0, 1.62, 3.65);
export const PREVIEW_LOOK_AT = new THREE.Vector3(0, 1.02, -1.0);

export interface PreviewRoom {
  group: THREE.Group;
  anchors: Anchor[];
  trigger(prop: PreviewProp): void;
  update(dt: number, time: number): void;
  reset(): void;
}

function seeded(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 0xffffffff;
  };
}

function canvasTexture(width: number, height: number, draw: (ctx: CanvasRenderingContext2D) => void): THREE.CanvasTexture {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('2D canvas is not available');
  draw(ctx);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = 4;
  tex.needsUpdate = true;
  return tex;
}

function repeated(tex: THREE.CanvasTexture, rx: number, ry: number): THREE.CanvasTexture {
  const t = tex.clone();
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(rx, ry);
  t.needsUpdate = true;
  return t;
}

function makeWoodTexture(): THREE.CanvasTexture {
  return canvasTexture(512, 512, (ctx) => {
    const rand = seeded(11);
    const rows = 6;
    const rowH = 512 / rows;
    const base = ['#a86a43', '#b47449', '#9d603c', '#ad6c43', '#a4663f', '#b27147'];
    for (let r = 0; r < rows; r++) {
      ctx.fillStyle = base[r % base.length];
      ctx.fillRect(0, r * rowH, 512, rowH);
      // grain
      for (let g = 0; g < 7; g++) {
        const y = r * rowH + 10 + rand() * (rowH - 20);
        ctx.strokeStyle = `rgba(60, 30, 14, ${0.05 + rand() * 0.06})`;
        ctx.lineWidth = 1.5 + rand() * 2;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.bezierCurveTo(170, y + (rand() - 0.5) * 14, 340, y + (rand() - 0.5) * 14, 512, y);
        ctx.stroke();
      }
      // plank end seam
      const seamX = ((r * 173 + 97) % 512 + 512) % 512;
      ctx.fillStyle = 'rgba(45, 22, 12, 0.35)';
      ctx.fillRect(seamX, r * rowH, 3, rowH);
      // nails
      ctx.fillStyle = 'rgba(35, 18, 10, 0.45)';
      ctx.beginPath();
      ctx.arc(seamX + 14, r * rowH + rowH / 2, 3, 0, Math.PI * 2);
      ctx.arc(seamX - 14, r * rowH + rowH / 2, 3, 0, Math.PI * 2);
      ctx.fill();
    }
    for (let r = 0; r <= rows; r++) {
      ctx.fillStyle = 'rgba(40, 20, 12, 0.5)';
      ctx.fillRect(0, r * rowH - 2, 512, 4);
    }
  });
}

function makeWallpaperTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (ctx) => {
    ctx.fillStyle = '#335d69';
    ctx.fillRect(0, 0, 128, 128);
    ctx.strokeStyle = 'rgba(112, 176, 180, 0.34)';
    ctx.lineWidth = 3;
    const diamond = (cx: number, cy: number, r: number) => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r, cy);
      ctx.closePath();
      ctx.stroke();
    };
    for (const [x, y] of [
      [32, 32],
      [96, 32],
      [32, 96],
      [96, 96],
      [64, 64],
    ]) {
      diamond(x, y, 11);
      ctx.fillStyle = 'rgba(255, 214, 140, 0.18)';
      ctx.beginPath();
      ctx.arc(x, y, 2.6, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(20, 40, 48, 0.18)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(0, 64);
    ctx.lineTo(128, 64);
    ctx.stroke();
  });
}

function makeRugTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 640, (ctx) => {
    const W = 1024;
    const H = 640;
    ctx.fillStyle = '#c84545';
    ctx.fillRect(0, 0, W, H);
    // border bands
    ctx.strokeStyle = '#ffd98a';
    ctx.lineWidth = 18;
    ctx.strokeRect(26, 26, W - 52, H - 52);
    ctx.strokeStyle = '#2f8d8c';
    ctx.lineWidth = 10;
    ctx.strokeRect(54, 54, W - 108, H - 108);
    // zigzag inside border
    ctx.strokeStyle = '#ffd98a';
    ctx.lineWidth = 6;
    ctx.beginPath();
    for (let x = 70; x <= W - 70; x += 26) {
      const y = 88 + ((x / 26) % 2 === 0 ? 0 : 18);
      if (x === 70) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    for (let x = W - 70; x >= 70; x -= 26) {
      const y = H - 88 - ((x / 26) % 2 === 0 ? 0 : 18);
      if (x === W - 70) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    }
    ctx.stroke();
    // centre medallion
    const cx = W / 2;
    const cy = H / 2;
    const diamond = (r: number, fill: string, stroke?: string) => {
      ctx.beginPath();
      ctx.moveTo(cx, cy - r);
      ctx.lineTo(cx + r * 1.55, cy);
      ctx.lineTo(cx, cy + r);
      ctx.lineTo(cx - r * 1.55, cy);
      ctx.closePath();
      ctx.fillStyle = fill;
      ctx.fill();
      if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = 6;
        ctx.stroke();
      }
    };
    diamond(190, '#2f8d8c');
    diamond(150, '#f6b548');
    diamond(108, '#fff0cf');
    diamond(66, '#c84545');
    // side motifs
    for (const sx of [-330, 330]) {
      const x = cx + sx;
      ctx.fillStyle = '#ffd98a';
      ctx.beginPath();
      ctx.arc(x, cy, 34, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2f8d8c';
      ctx.beginPath();
      ctx.arc(x, cy, 18, 0, Math.PI * 2);
      ctx.fill();
      for (const dy of [-110, 110]) {
        ctx.fillStyle = '#ffd98a';
        ctx.beginPath();
        ctx.arc(x, cy + dy, 13, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // fringe at short ends
    ctx.fillStyle = '#ffe6b5';
    for (let y = 18; y < H; y += 22) {
      ctx.fillRect(0, y, 16, 9);
      ctx.fillRect(W - 16, y, 16, 9);
    }
  });
}

function makePortraitTexture(kind: 'gloop' | 'moon' | 'fish'): THREE.CanvasTexture {
  return canvasTexture(256, 320, (ctx) => {
    if (kind === 'gloop') {
      ctx.fillStyle = '#f2b544';
      ctx.fillRect(0, 0, 256, 320);
      ctx.fillStyle = '#8f5df2';
      ctx.beginPath();
      ctx.ellipse(128, 182, 78, 88, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(72, 122);
      ctx.lineTo(88, 58);
      ctx.lineTo(110, 112);
      ctx.closePath();
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(184, 122);
      ctx.lineTo(168, 58);
      ctx.lineTo(146, 112);
      ctx.closePath();
      ctx.fill();
      for (const sx of [-28, 28]) {
        ctx.fillStyle = '#fffaf0';
        ctx.beginPath();
        ctx.ellipse(128 + sx, 168, 21, 26, 0, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#23152f';
        ctx.beginPath();
        ctx.arc(128 + sx, 172, 9, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.strokeStyle = '#3a1d4a';
      ctx.lineWidth = 10;
      ctx.lineCap = 'round';
      ctx.beginPath();
      ctx.arc(128, 208, 34, 0.15 * Math.PI, 0.85 * Math.PI);
      ctx.stroke();
    } else if (kind === 'moon') {
      const grad = ctx.createLinearGradient(0, 0, 0, 320);
      grad.addColorStop(0, '#1e2a55');
      grad.addColorStop(1, '#3f3b7c');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, 256, 320);
      ctx.fillStyle = '#ffe8a8';
      ctx.beginPath();
      ctx.arc(158, 104, 52, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#2c3268';
      ctx.beginPath();
      ctx.arc(182, 88, 48, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#ffd98a';
      for (const [x, y, r] of [
        [50, 60, 4],
        [86, 150, 3],
        [210, 170, 4],
        [38, 206, 3],
      ] as const) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#2d7d7c';
      ctx.beginPath();
      ctx.moveTo(0, 320);
      ctx.quadraticCurveTo(70, 232, 150, 286);
      ctx.quadraticCurveTo(210, 252, 256, 288);
      ctx.lineTo(256, 320);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#42a59d';
      ctx.beginPath();
      ctx.moveTo(0, 320);
      ctx.quadraticCurveTo(105, 284, 190, 320);
      ctx.closePath();
      ctx.fill();
    } else {
      ctx.fillStyle = '#ef7b5a';
      ctx.fillRect(0, 0, 256, 320);
      ctx.fillStyle = '#2f8d8c';
      ctx.beginPath();
      ctx.ellipse(128, 165, 82, 48, 0, 0, Math.PI * 2);
      ctx.fill();
      ctx.beginPath();
      ctx.moveTo(196, 165);
      ctx.lineTo(238, 128);
      ctx.lineTo(238, 202);
      ctx.closePath();
      ctx.fill();
      ctx.fillStyle = '#fff0cf';
      ctx.beginPath();
      ctx.arc(94, 154, 17, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = '#23152f';
      ctx.beginPath();
      ctx.arc(90, 154, 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#154b4d';
      ctx.lineWidth = 6;
      ctx.lineCap = 'round';
      for (const x of [112, 144, 176]) {
        ctx.beginPath();
        ctx.moveTo(x, 122);
        ctx.quadraticCurveTo(x + 14, 164, x, 208);
        ctx.stroke();
      }
      ctx.fillStyle = 'rgba(255, 250, 230, 0.8)';
      for (const [x, y, r] of [
        [60, 90, 10],
        [84, 58, 6],
        [188, 78, 8],
      ] as const) {
        ctx.beginPath();
        ctx.arc(x, y, r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  });
}

function addBox(
  parent: THREE.Object3D,
  w: number,
  h: number,
  d: number,
  x: number,
  y: number,
  z: number,
  material: THREE.Material | THREE.Material[],
  opts: { radius?: number; outline?: number; cast?: boolean; receive?: boolean; name?: string } = {},
): THREE.Mesh {
  const geo = opts.radius ? roundedBox(w, h, d, opts.radius, 3) : new THREE.BoxGeometry(w, h, d);
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(x, y, z);
  mesh.castShadow = opts.cast ?? true;
  mesh.receiveShadow = opts.receive ?? false;
  if (opts.outline) addOutline(mesh, opts.outline);
  if (opts.name) mesh.name = opts.name;
  parent.add(mesh);
  return mesh;
}

export function createPreviewRoom(): PreviewRoom {
  const group = new THREE.Group();
  group.name = 'PreviewRoom';

  const HALF_W = 4.7;
  const BACK_Z = -4.6;
  const FRONT_Z = 4.95;
  const HEIGHT = 3.2;

  const woodBase = makeWoodTexture();
  const paperBase = makeWallpaperTexture();
  const rugTex = makeRugTexture();

  const roomMats = {
    trim: toon(0xf2e2c4, { cached: true }),
    trimDark: toon(0xcbb48f, { cached: true }),
    woodDark: toon(0x52352f, { cached: true }),
    woodMid: toon(0x7c4b3f, { cached: true }),
    ceiling: toon(0x223842, { cached: true }),
    gold: toon(0xffcf5c, { cached: true }),
  };

  // ---------- Shell: floor, walls, wainscot, ceiling ------------------------
  const floorMat = new THREE.MeshToonMaterial({
    map: repeated(woodBase, 4, 4),
    gradientMap: toon(0xffffff, { cached: true }).gradientMap,
  });
  const floor = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2 + 0.2, FRONT_Z - BACK_Z + 0.2), floorMat);
  floor.rotation.x = -Math.PI / 2;
  floor.position.set(0, 0, (FRONT_Z + BACK_Z) / 2);
  floor.receiveShadow = true;
  floor.name = 'floor';
  group.add(floor);

  const ceiling = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2, FRONT_Z - BACK_Z), roomMats.ceiling);
  ceiling.rotation.x = Math.PI / 2;
  ceiling.position.set(0, HEIGHT, (FRONT_Z + BACK_Z) / 2);
  group.add(ceiling);

  // Back wall (wallpaper above, cream wainscot below)
  const backPaper = new THREE.MeshToonMaterial({
    map: repeated(paperBase, 8, 2),
    gradientMap: toon(0xffffff, { cached: true }).gradientMap,
  });
  const backWall = new THREE.Mesh(new THREE.PlaneGeometry(HALF_W * 2, HEIGHT - 0.95), backPaper);
  backWall.position.set(0, 0.95 + (HEIGHT - 0.95) / 2, BACK_Z);
  backWall.receiveShadow = true;
  group.add(backWall);
  addBox(group, HALF_W * 2, 0.95, 0.06, 0, 0.475, BACK_Z + 0.03, roomMats.trim, { receive: true });
  addBox(group, HALF_W * 2, 0.1, 0.12, 0, 0.98, BACK_Z + 0.06, roomMats.trimDark, { radius: 0.03 });
  addBox(group, HALF_W * 2, 0.18, 0.09, 0, 0.09, BACK_Z + 0.05, roomMats.trimDark, { radius: 0.03 });

  // Side walls
  for (const side of [-1, 1] as const) {
    const paper = new THREE.MeshToonMaterial({
      map: repeated(paperBase, 7, 2),
      gradientMap: toon(0xffffff, { cached: true }).gradientMap,
    });
    const wall = new THREE.Mesh(new THREE.PlaneGeometry(FRONT_Z - BACK_Z, HEIGHT - 0.95), paper);
    wall.position.set(side * HALF_W, 0.95 + (HEIGHT - 0.95) / 2, (FRONT_Z + BACK_Z) / 2);
    wall.rotation.y = side === -1 ? Math.PI / 2 : -Math.PI / 2;
    wall.receiveShadow = true;
    group.add(wall);
    const wainscot = addBox(
      group,
      FRONT_Z - BACK_Z,
      0.95,
      0.06,
      side * (HALF_W - 0.03),
      0.475,
      (FRONT_Z + BACK_Z) / 2,
      roomMats.trim,
      { receive: true },
    );
    wainscot.rotation.y = Math.PI / 2;
    const rail = addBox(
      group,
      FRONT_Z - BACK_Z,
      0.1,
      0.12,
      side * (HALF_W - 0.02),
      0.98,
      (FRONT_Z + BACK_Z) / 2,
      roomMats.trimDark,
      { radius: 0.03 },
    );
    rail.rotation.y = Math.PI / 2;
    const base = addBox(
      group,
      FRONT_Z - BACK_Z,
      0.18,
      0.09,
      side * (HALF_W - 0.02),
      0.09,
      (FRONT_Z + BACK_Z) / 2,
      roomMats.trimDark,
      { radius: 0.03 },
    );
    base.rotation.y = Math.PI / 2;
  }

  // Rug
  const rug = new THREE.Mesh(
    new THREE.PlaneGeometry(5.3, 3.3),
    new THREE.MeshToonMaterial({
      map: rugTex,
      gradientMap: toon(0xffffff, { cached: true }).gradientMap,
    }),
  );
  rug.rotation.x = -Math.PI / 2;
  rug.position.set(0.1, 0.012, -0.75);
  rug.receiveShadow = true;
  group.add(rug);

  // ---------- Door ----------------------------------------------------------
  const DOOR_X = 0.45;
  const doorFrameMat = roomMats.trim;
  addBox(group, 0.13, 2.3, 0.14, DOOR_X - 0.58, 1.15, BACK_Z + 0.08, doorFrameMat, { radius: 0.03 });
  addBox(group, 0.13, 2.3, 0.14, DOOR_X + 0.58, 1.15, BACK_Z + 0.08, doorFrameMat, { radius: 0.03 });
  addBox(group, 1.3, 0.14, 0.16, DOOR_X, 2.31, BACK_Z + 0.08, doorFrameMat, { radius: 0.03 });
  // Dark interior behind the door opening
  addBox(group, 1.06, 2.22, 0.04, DOOR_X, 1.12, BACK_Z + 0.01, basic(0x1a1024, { cached: true }), { cast: false });
  const doorHinge = new THREE.Group();
  doorHinge.position.set(DOOR_X - 0.51, 0, BACK_Z + 0.1);
  group.add(doorHinge);
  const doorMat = toon(0x6f4bc7, { cached: true });
  const doorPanel = toon(0x8766dc, { cached: true });
  addBox(doorHinge, 1.02, 2.22, 0.08, 0.51, 1.12, 0, doorMat, { radius: 0.035, outline: 1.03 });
  addBox(doorHinge, 0.34, 0.7, 0.045, 0.27, 1.58, 0.055, doorPanel, { radius: 0.03 });
  addBox(doorHinge, 0.34, 0.7, 0.045, 0.75, 1.58, 0.055, doorPanel, { radius: 0.03 });
  addBox(doorHinge, 0.34, 0.56, 0.045, 0.27, 0.62, 0.055, doorPanel, { radius: 0.03 });
  addBox(doorHinge, 0.34, 0.56, 0.045, 0.75, 0.62, 0.055, doorPanel, { radius: 0.03 });
  const doorKnob = new THREE.Mesh(new THREE.SphereGeometry(0.065, 16, 12), roomMats.gold);
  doorKnob.position.set(0.89, 1.08, 0.09);
  doorKnob.castShadow = true;
  addOutline(doorKnob, 1.07);
  doorHinge.add(doorKnob);

  // ---------- Retro fridge ---------------------------------------------------
  const FRIDGE_X = 2.85;
  const FRIDGE_FRONT = -3.78;
  const fridgeGroup = new THREE.Group();
  group.add(fridgeGroup);
  const fridgeBody = toon(0x86d4bf, { cached: true });
  const fridgeDoor = toon(0xa8e6d3, { cached: true });
  const fridgeDark = toon(0x4c9f95, { cached: true });
  addBox(fridgeGroup, 1.12, 2.1, 0.78, FRIDGE_X, 1.1, -4.17, fridgeBody, {
    radius: 0.16,
    outline: 1.025,
    receive: true,
  });
  addBox(fridgeGroup, 1.0, 0.13, 0.6, FRIDGE_X, 0.1, -4.2, fridgeDark, { radius: 0.05 });
  // warm light from inside, shown while the door is open
  const fridgeGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(0.92, 1.82),
    basic(0xffe9a6, { cached: true }),
  );
  fridgeGlow.position.set(FRIDGE_X, 1.12, -3.815);
  fridgeGlow.visible = false;
  fridgeGroup.add(fridgeGlow);
  // a cheeky snack shelf inside
  addBox(fridgeGroup, 0.86, 0.05, 0.2, FRIDGE_X, 1.5, -3.92, roomMats.trim, { cast: false });
  addBox(fridgeGroup, 0.86, 0.05, 0.2, FRIDGE_X, 0.9, -3.92, roomMats.trim, { cast: false });
  const fridgeHinge = new THREE.Group();
  fridgeHinge.position.set(FRIDGE_X - 0.5, 0, FRIDGE_FRONT);
  fridgeGroup.add(fridgeHinge);
  addBox(fridgeHinge, 1.0, 2.02, 0.14, 0.5, 1.08, 0.06, fridgeDoor, { radius: 0.16, outline: 1.035 });
  addBox(fridgeHinge, 0.86, 0.035, 0.03, 0.5, 0.72, 0.14, fridgeDark, { cast: false });
  // Handle
  const handle = new THREE.Mesh(new THREE.CapsuleGeometry(0.035, 0.42, 6, 10), roomMats.trim);
  handle.position.set(0.84, 1.02, 0.17);
  handle.castShadow = true;
  fridgeHinge.add(handle);
  // Magnets and a doodle
  const magnetColors = [0xffd166, 0xef6f61, 0x8f5df2, 0xfff0cf];
  for (let i = 0; i < 4; i++) {
    const magnet = new THREE.Mesh(new THREE.SphereGeometry(0.045, 10, 8), toon(magnetColors[i], { cached: true }));
    magnet.position.set(0.24 + (i % 2) * 0.2, 1.72 - Math.floor(i / 2) * 0.2, 0.14);
    magnet.scale.z = 0.4;
    fridgeHinge.add(magnet);
  }
  addBox(fridgeHinge, 0.24, 0.3, 0.02, 0.52, 1.64, 0.135, toon(0xfff6df, { cached: true }), { cast: false });

  // ---------- Wardrobe --------------------------------------------------------
  const WARD_X = -3.55;
  const WARD_Z = -4.2;
  const wardrobeGroup = new THREE.Group();
  group.add(wardrobeGroup);
  const wardBody = toon(0x7b4b5f, { cached: true });
  const wardDoor = toon(0xa25f73, { cached: true });
  const wardInset = toon(0x8e5266, { cached: true });
  addBox(wardrobeGroup, 1.42, 2.2, 0.62, WARD_X, 1.13, WARD_Z, wardBody, {
    radius: 0.07,
    outline: 1.025,
    receive: true,
  });
  addBox(wardrobeGroup, 1.56, 0.14, 0.72, WARD_X, 2.28, WARD_Z + 0.02, roomMats.woodDark, {
    radius: 0.04,
    outline: 1.04,
  });
  addBox(wardrobeGroup, 1.5, 0.12, 0.66, WARD_X, 0.08, WARD_Z, roomMats.woodDark, { radius: 0.04 });
  addBox(wardrobeGroup, 1.18, 1.95, 0.04, WARD_X, 1.13, WARD_Z + 0.29, basic(0x1c1028, { cached: true }), {
    cast: false,
  });
  const wardLeftHinge = new THREE.Group();
  wardLeftHinge.position.set(WARD_X - 0.69, 0, WARD_Z + 0.32);
  wardrobeGroup.add(wardLeftHinge);
  addBox(wardLeftHinge, 0.67, 1.98, 0.07, 0.335, 1.12, 0, wardDoor, { radius: 0.04, outline: 1.04 });
  addBox(wardLeftHinge, 0.39, 0.68, 0.035, 0.335, 1.58, 0.055, wardInset, { radius: 0.025 });
  addBox(wardLeftHinge, 0.39, 0.72, 0.035, 0.335, 0.64, 0.055, wardInset, { radius: 0.025 });
  const knobL = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), roomMats.gold);
  knobL.position.set(0.6, 1.1, 0.085);
  wardLeftHinge.add(knobL);
  const wardRightHinge = new THREE.Group();
  wardRightHinge.position.set(WARD_X + 0.69, 0, WARD_Z + 0.32);
  wardrobeGroup.add(wardRightHinge);
  addBox(wardRightHinge, 0.67, 1.98, 0.07, -0.335, 1.12, 0, wardDoor, { radius: 0.04, outline: 1.04 });
  addBox(wardRightHinge, 0.39, 0.68, 0.035, -0.335, 1.58, 0.055, wardInset, { radius: 0.025 });
  addBox(wardRightHinge, 0.39, 0.72, 0.035, -0.335, 0.64, 0.055, wardInset, { radius: 0.025 });
  const knobR = new THREE.Mesh(new THREE.SphereGeometry(0.052, 12, 10), roomMats.gold);
  knobR.position.set(-0.6, 1.1, 0.085);
  wardRightHinge.add(knobR);

  // ---------- Sofa (left wall, facing the room) -------------------------------
  const SOFA_X = -3.92;
  const SOFA_Z = -1.35;
  const sofaGroup = new THREE.Group();
  sofaGroup.position.set(SOFA_X, 0, SOFA_Z);
  sofaGroup.rotation.y = Math.PI / 2;
  group.add(sofaGroup);
  const sofaMat = toon(0xf0b23e, { cached: true });
  const sofaDark = toon(0xd38f2d, { cached: true });
  const cushionMat = toon(0xffca62, { cached: true });
  const coralMat = toon(0xef6f61, { cached: true });
  const tealMat = toon(0x3fb4a8, { cached: true });
  addBox(sofaGroup, 2.72, 0.36, 0.98, 0, 0.24, 0, sofaDark, { radius: 0.12, outline: 1.03, receive: true });
  addBox(sofaGroup, 2.72, 0.82, 0.34, 0, 0.78, -0.36, sofaMat, { radius: 0.14, outline: 1.03 });
  addBox(sofaGroup, 0.3, 0.74, 1.0, -1.36, 0.56, 0, sofaMat, { radius: 0.13, outline: 1.04 });
  addBox(sofaGroup, 0.3, 0.74, 1.0, 1.36, 0.56, 0, sofaMat, { radius: 0.13, outline: 1.04 });
  const sofaCushionL = addBox(sofaGroup, 1.16, 0.24, 0.74, -0.62, 0.53, 0.08, cushionMat, {
    radius: 0.11,
    outline: 1.035,
  });
  const sofaCushionR = addBox(sofaGroup, 1.16, 0.24, 0.74, 0.62, 0.53, 0.08, cushionMat, {
    radius: 0.11,
    outline: 1.035,
  });
  // back cushions
  addBox(sofaGroup, 1.13, 0.6, 0.18, -0.6, 0.95, -0.23, cushionMat, { radius: 0.09, outline: 1.04 });
  addBox(sofaGroup, 1.13, 0.6, 0.18, 0.6, 0.95, -0.23, cushionMat, { radius: 0.09, outline: 1.04 });
  // throw pillows
  const pillowL = addBox(sofaGroup, 0.46, 0.46, 0.16, -1.02, 0.9, -0.04, coralMat, { radius: 0.1, outline: 1.05 });
  pillowL.rotation.set(0.18, 0.18, 0.3);
  const pillowR = addBox(sofaGroup, 0.46, 0.46, 0.16, 1.02, 0.9, -0.04, tealMat, { radius: 0.1, outline: 1.05 });
  pillowR.rotation.set(0.18, -0.18, -0.3);
  for (const [fx, fz] of [
    [-1.2, -0.35],
    [1.2, -0.35],
    [-1.2, 0.35],
    [1.2, 0.35],
  ] as const) {
    addBox(sofaGroup, 0.13, 0.12, 0.13, fx, 0.06, fz, roomMats.woodDark, { radius: 0.03 });
  }

  // ---------- Floor lamp (left, near the camera side of the sofa) -------------
  const lampGroup = new THREE.Group();
  lampGroup.position.set(-4.05, 0, 0.55);
  group.add(lampGroup);
  const lampMetal = toon(0x3d2c3f, { cached: true });
  const lampBase = new THREE.Mesh(new THREE.CylinderGeometry(0.25, 0.3, 0.09, 20), lampMetal);
  lampBase.position.y = 0.045;
  lampBase.castShadow = true;
  lampGroup.add(lampBase);
  const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.035, 0.045, 1.65, 10), lampMetal);
  pole.position.y = 0.88;
  pole.castShadow = true;
  lampGroup.add(pole);
  const shadeMat = toon(0xffc66e, { cached: true, emissive: 0xff9d3c, emissiveIntensity: 0.55 });
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.4, 0.46, 22, 1, true), shadeMat);
  shade.position.y = 1.86;
  shade.castShadow = false;
  lampGroup.add(shade);
  const shadeTop = new THREE.Mesh(new THREE.CircleGeometry(0.22, 22), shadeMat);
  shadeTop.rotation.x = -Math.PI / 2;
  shadeTop.position.y = 2.09;
  lampGroup.add(shadeTop);
  const bulb = new THREE.Mesh(new THREE.SphereGeometry(0.1, 14, 10), basic(0xfff2c0, { cached: true }));
  bulb.position.y = 1.76;
  lampGroup.add(bulb);

  // ---------- Plant (right foreground) -----------------------------------------
  const plantGroup = new THREE.Group();
  plantGroup.position.set(4.05, 0, 1.0);
  group.add(plantGroup);
  const potMat = toon(0xef6f61, { cached: true });
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.22, 0.5, 18), potMat);
  pot.position.y = 0.25;
  pot.castShadow = true;
  addOutline(pot, 1.04);
  plantGroup.add(pot);
  const potRim = new THREE.Mesh(new THREE.CylinderGeometry(0.33, 0.33, 0.1, 18), potMat);
  potRim.position.y = 0.5;
  potRim.castShadow = true;
  plantGroup.add(potRim);
  const leafMat = toon(0x3ea86b, { cached: true });
  const leafLight = toon(0x66c986, { cached: true });
  const leafDefs: Array<[number, number, number, number, number, number, number, number]> = [
    [0.0, 1.05, 0.0, 0.22, 0.62, 0, 0, 0],
    [0.3, 0.95, 0.05, 0.2, 0.55, 0, 0, -0.6],
    [-0.32, 0.92, 0.02, 0.2, 0.55, 0, 0, 0.55],
    [0.12, 1.0, -0.28, 0.2, 0.55, 0.45, 0, -0.2],
    [-0.14, 0.98, 0.28, 0.2, 0.52, -0.5, 0, 0.2],
    [0.4, 0.8, -0.2, 0.17, 0.48, 0.55, 0, -0.75],
    [-0.4, 0.8, -0.16, 0.17, 0.48, 0.45, 0, 0.7],
  ];
  leafDefs.forEach(([x, y, z, sx, sy, rx, rz1, rz2], i) => {
    const leaf = new THREE.Mesh(new THREE.SphereGeometry(1, 14, 10), i % 2 === 0 ? leafMat : leafLight);
    leaf.position.set(x, y, z);
    leaf.scale.set(sx, sy, sx * 0.3);
    leaf.rotation.set(rx, 0, rz1 + rz2);
    leaf.castShadow = true;
    plantGroup.add(leaf);
  });

  // ---------- Wall decor --------------------------------------------------------
  const portraitDefs: Array<{ x: number; y: number; kind: 'gloop' | 'moon' | 'fish'; tilt: number; w: number; h: number }> = [
    { x: -2.25, y: 2.08, kind: 'gloop', tilt: -0.04, w: 0.6, h: 0.76 },
    { x: -1.5, y: 1.98, kind: 'moon', tilt: 0.03, w: 0.56, h: 0.7 },
    { x: -0.78, y: 2.12, kind: 'fish', tilt: -0.02, w: 0.5, h: 0.62 },
  ];
  for (const p of portraitDefs) {
    const frame = new THREE.Group();
    frame.position.set(p.x, p.y, BACK_Z + 0.07);
    frame.rotation.z = p.tilt;
    group.add(frame);
    addBox(frame, p.w + 0.1, p.h + 0.1, 0.07, 0, 0, 0, roomMats.woodDark, {
      radius: 0.035,
      outline: 1.04,
      cast: false,
    });
    addBox(frame, p.w - 0.04, p.h - 0.04, 0.03, 0, 0, 0.045, roomMats.gold, { radius: 0.02, cast: false });
    const art = new THREE.Mesh(
      new THREE.PlaneGeometry(p.w - 0.12, p.h - 0.12),
      basic(0xffffff, { cached: true }),
    );
    const artMat = new THREE.MeshBasicMaterial({ map: makePortraitTexture(p.kind), toneMapped: false });
    art.material = artMat;
    art.position.z = 0.066;
    frame.add(art);
  }

  // Wall clock (right of the door)
  const clock = new THREE.Group();
  clock.position.set(1.55, 2.28, BACK_Z + 0.08);
  group.add(clock);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(0.27, 0.05, 12, 32), roomMats.woodDark);
  addOutline(rim, 1.02);
  clock.add(rim);
  const face = new THREE.Mesh(new THREE.CircleGeometry(0.25, 32), basic(0xfff4d8, { cached: true }));
  face.position.z = 0.015;
  clock.add(face);
  for (let i = 0; i < 12; i++) {
    const tick = addBox(clock, 0.022, 0.05, 0.015, 0, 0, 0.03, roomMats.woodDark, { cast: false });
    const a = (i / 12) * Math.PI * 2;
    tick.position.set(Math.sin(a) * 0.2, Math.cos(a) * 0.2, 0.032);
    tick.rotation.z = -a;
  }
  const hourHand = addBox(clock, 0.035, 0.14, 0.02, 0, 0.055, 0.045, roomMats.woodDark, { cast: false });
  const minuteHand = addBox(clock, 0.026, 0.2, 0.02, 0, 0.085, 0.055, roomMats.woodDark, { cast: false });
  const clockPin = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), roomMats.gold);
  clockPin.position.z = 0.07;
  clock.add(clockPin);
  hourHand.position.y = 0.05;
  minuteHand.position.y = 0.085;

  // ---------- Pendant light ------------------------------------------------------
  const pendant = new THREE.Group();
  pendant.position.set(0.1, 0, -0.65);
  group.add(pendant);
  const cord = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.62, 8), lampMetal);
  cord.position.y = HEIGHT - 0.31;
  pendant.add(cord);
  const pendantShade = new THREE.Mesh(
    new THREE.ConeGeometry(0.42, 0.34, 26, 1, true),
    toon(0xf7e3bd, { cached: true, emissive: 0xffbf6a, emissiveIntensity: 0.35, side: THREE.DoubleSide }),
  );
  pendantShade.position.y = HEIGHT - 0.72;
  pendant.add(pendantShade);
  const pendantBulb = new THREE.Mesh(new THREE.SphereGeometry(0.09, 12, 10), basic(0xfff1c4, { cached: true }));
  pendantBulb.position.y = HEIGHT - 0.82;
  pendant.add(pendantBulb);

  // ---------- Lights --------------------------------------------------------------
  const hemi = new THREE.HemisphereLight(0xffe9cf, 0x3b2d45, 1.15);
  group.add(hemi);
  const key = new THREE.DirectionalLight(0xfff0d8, 1.85);
  key.position.set(2.6, 5.4, 4.8);
  key.target.position.set(0, 0.6, -1.5);
  key.castShadow = true;
  key.shadow.mapSize.set(1024, 1024);
  key.shadow.camera.left = -6;
  key.shadow.camera.right = 6;
  key.shadow.camera.top = 6;
  key.shadow.camera.bottom = -6;
  key.shadow.camera.near = 0.5;
  key.shadow.camera.far = 16;
  key.shadow.bias = -0.0015;
  key.shadow.normalBias = 0.025;
  group.add(key, key.target);
  const pendantLight = new THREE.PointLight(0xffc984, 34, 9, 1.8);
  pendantLight.position.set(0.1, 2.3, -0.65);
  group.add(pendantLight);
  const lampLight = new THREE.PointLight(0xffb25e, 26, 8, 1.8);
  lampLight.position.set(-3.85, 1.95, 0.5);
  group.add(lampLight);
  const fridgeLight = new THREE.PointLight(0xffe4a8, 0, 3.2, 2);
  fridgeLight.position.set(FRIDGE_X, 1.2, -3.45);
  group.add(fridgeLight);

  const anchors: Anchor[] = [
    {
      id: 'sofa',
      label: 'Sofa',
      kind: 'furniture',
      floor: new THREE.Vector3(-2.5, 0, SOFA_Z),
      portal: new THREE.Vector3(-3.38, 0.68, SOFA_Z),
      previewProp: 'sofa',
    },
    {
      id: 'fridge',
      label: 'Fridge',
      kind: 'furniture',
      floor: new THREE.Vector3(FRIDGE_X - 0.32, 0, -2.85),
      portal: new THREE.Vector3(FRIDGE_X, 0.95, -3.72),
      previewProp: 'fridge',
    },
    {
      id: 'door',
      label: 'Doorway',
      kind: 'wall',
      floor: new THREE.Vector3(DOOR_X, 0, -3.72),
      portal: new THREE.Vector3(DOOR_X, 0.22, -4.1),
      previewProp: 'door',
    },
    {
      id: 'wardrobe',
      label: 'Wardrobe',
      kind: 'furniture',
      floor: new THREE.Vector3(-3.3, 0, -2.9),
      portal: new THREE.Vector3(WARD_X, 0.38, -3.82),
      previewProp: 'wardrobe',
    },
  ];

  // ---------- Prop animation --------------------------------------------------------
  const timers: Record<PreviewProp, number> = { sofa: 0, fridge: 0, door: 0, wardrobe: 0 };
  const durations: Record<PreviewProp, number> = { sofa: 0.72, fridge: 1.05, door: 1.15, wardrobe: 1.15 };
  const open: Record<PreviewProp, number> = { sofa: 0, fridge: 0, door: 0, wardrobe: 0 };
  const sofaBaseY = 0;

  function trigger(prop: PreviewProp): void {
    timers[prop] = durations[prop];
  }

  function reset(): void {
    for (const k of Object.keys(timers) as PreviewProp[]) {
      timers[k] = 0;
      open[k] = 0;
    }
    doorHinge.rotation.y = 0;
    fridgeHinge.rotation.y = 0;
    wardLeftHinge.rotation.y = 0;
    wardRightHinge.rotation.y = 0;
    sofaGroup.position.y = sofaBaseY;
    sofaCushionL.scale.set(1, 1, 1);
    sofaCushionR.scale.set(1, 1, 1);
    pillowL.position.y = 0.9;
    pillowR.position.y = 0.9;
    fridgeGlow.visible = false;
    fridgeLight.intensity = 0;
  }

  function update(dt: number, time: number): void {
    const k = { ...timers };
    for (const key of Object.keys(timers) as PreviewProp[]) {
      timers[key] = Math.max(0, timers[key] - dt);
      const target = timers[key] > 0 ? 1 : 0;
      const rate = target > open[key] ? 13 : 6;
      open[key] += (target - open[key]) * (1 - Math.exp(-dt * rate));
    }

    // Fridge door opens toward the room and glows inside.
    fridgeHinge.rotation.y = -1.28 * open.fridge;
    fridgeGlow.visible = open.fridge > 0.08;
    fridgeLight.intensity = open.fridge * 7;
    // Door swings inward.
    doorHinge.rotation.y = -1.32 * open.door;
    // Wardrobe double doors.
    wardLeftHinge.rotation.y = -1.18 * open.wardrobe;
    wardRightHinge.rotation.y = 1.18 * open.wardrobe;

    // Sofa bounces when a monster springs out.
    if (k.sofa > 0) {
      const p = 1 - k.sofa / durations.sofa;
      const bounce = Math.abs(Math.sin(p * Math.PI * 3)) * (1 - p) * 0.09;
      sofaGroup.position.y = sofaBaseY + bounce;
      const puff = Math.sin(Math.min(1, p * 2.5) * Math.PI) * 0.12;
      sofaCushionL.scale.set(1 + puff * 0.4, 1 + puff, 1 + puff * 0.4);
      sofaCushionR.scale.set(1 + puff * 0.4, 1 + puff, 1 + puff * 0.4);
      pillowL.position.y = 0.9 + Math.sin(p * Math.PI) * 0.22;
      pillowR.position.y = 0.9 + Math.sin(p * Math.PI) * 0.15;
    } else {
      sofaGroup.position.y += (sofaBaseY - sofaGroup.position.y) * (1 - Math.exp(-dt * 10));
    }

    // A little life in the clock and lamp.
    minuteHand.rotation.z = -time * 0.12;
    hourHand.rotation.z = -time * 0.012;
    pendantShade.rotation.z = Math.sin(time * 0.8) * 0.012;
  }

  return { group, anchors, trigger, update, reset };
}
