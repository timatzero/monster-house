import * as THREE from 'three';
import { OUTLINE_MAT, roundedBox } from './materials';

interface ActivePunch {
  t: number;
  duration: number;
  start: THREE.Vector3;
  end: THREE.Vector3;
  side: 1 | -1;
}

const easeInOutCubic = (x: number) => (x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2);
const easeOutBack = (x: number) => {
  const c1 = 1.70158;
  const c3 = c1 + 1;
  return 1 + c3 * Math.pow(x - 1, 3) + c1 * Math.pow(x - 1, 2);
};

function flat(color: number): THREE.MeshBasicMaterial {
  return new THREE.MeshBasicMaterial({ color, toneMapped: false });
}

function addFlatOutline(mesh: THREE.Mesh, thickness = 1.07): THREE.Mesh {
  const o = new THREE.Mesh(mesh.geometry, OUTLINE_MAT);
  o.scale.setScalar(thickness);
  mesh.add(o);
  return mesh;
}

/** A chunky cartoon glove pointing along -Z. Built from unlit colours. */
function makeGlove(cuffColor: number): THREE.Group {
  const g = new THREE.Group();
  const gloveMat = flat(0xffc247);
  const shadeMat = flat(0xf29a2e);
  const cuffMat = flat(cuffColor);

  const palm = addFlatOutline(new THREE.Mesh(roundedBox(0.2, 0.19, 0.13, 0.055, 4), gloveMat), 1.06);
  g.add(palm);

  // Knuckle ridge (four rounded fingers folded into a fist)
  for (let i = 0; i < 4; i++) {
    const x = -0.072 + i * 0.048;
    const knuckle = addFlatOutline(new THREE.Mesh(new THREE.SphereGeometry(0.05, 16, 12), gloveMat), 1.07);
    knuckle.position.set(x, 0.055, -0.065);
    knuckle.scale.set(0.95, 1, 1.08);
    g.add(knuckle);
    const finger = addFlatOutline(new THREE.Mesh(roundedBox(0.045, 0.075, 0.07, 0.022, 3), shadeMat), 1.06);
    finger.position.set(x, 0.005, -0.078);
    g.add(finger);
  }

  // Thumb wrapped across the front
  const thumb = addFlatOutline(new THREE.Mesh(roundedBox(0.075, 0.075, 0.115, 0.032, 3), gloveMat), 1.07);
  thumb.position.set(0.1, -0.025, -0.035);
  thumb.rotation.set(0.1, 0.2, -0.35);
  g.add(thumb);

  // Wrist cuff
  const cuff = addFlatOutline(new THREE.Mesh(roundedBox(0.19, 0.12, 0.16, 0.045, 3), cuffMat), 1.06);
  cuff.position.set(0, -0.005, 0.125);
  g.add(cuff);
  const stripe = new THREE.Mesh(roundedBox(0.2, 0.032, 0.165, 0.015, 2), flat(0xfff2d8));
  stripe.position.set(0, -0.005, 0.13);
  g.add(stripe);

  return g;
}

/**
 * First-person cartoon fists for the flat-screen preview. They fly in from the
 * bottom corners when the player punches.
 */
export class PreviewFists {
  private readonly left: THREE.Group;
  private readonly right: THREE.Group;
  private punches: Array<{ group: THREE.Group; active: ActivePunch }> = [];
  private nextSide: 1 | -1 = 1;
  private enabled = false;
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly camera: THREE.Camera) {
    this.left = makeGlove(0x3fc4d8);
    this.right = makeGlove(0xff7b5c);
    for (const g of [this.left, this.right]) {
      g.visible = false;
      g.renderOrder = 20;
      g.traverse((o) => {
        if (o instanceof THREE.Mesh) {
          o.renderOrder = 20;
          o.frustumCulled = false;
        }
      });
      camera.add(g);
    }
    this.punches = [
      { group: this.right, active: { t: -1, duration: 0.32, start: new THREE.Vector3(), end: new THREE.Vector3(), side: 1 } },
      { group: this.left, active: { t: -1, duration: 0.32, start: new THREE.Vector3(), end: new THREE.Vector3(), side: -1 } },
    ];
  }

  setEnabled(enabled: boolean): void {
    this.enabled = enabled;
    for (const p of this.punches) {
      p.active.t = -1;
      p.group.visible = false;
    }
  }

  /** Punch toward a world position, or straight ahead when target is null. */
  punch(target: THREE.Vector3 | null): void {
    if (!this.enabled) return;
    this.camera.updateMatrixWorld();
    const side = this.nextSide;
    this.nextSide = side === 1 ? -1 : 1;
    const slot = this.punches.find((p) => p.active.side === side);
    if (!slot) return;

    const local = target ? this.camera.worldToLocal(this.tmp.copy(target)).clone() : new THREE.Vector3(0, -0.05, -3);
    if (local.z > -0.4) local.set(0, -0.05, -1);
    local.normalize();
    const dist = 0.95;
    const end = new THREE.Vector3(
      THREE.MathUtils.clamp(local.x * dist, -0.62, 0.62),
      THREE.MathUtils.clamp(local.y * dist, -0.48, 0.5),
      -0.95,
    );
    // Keep the punching glove on its own side of the screen.
    if (side === 1 && end.x < -0.08) end.x = -0.08;
    if (side === -1 && end.x > 0.08) end.x = 0.08;

    slot.active.t = 0;
    slot.active.duration = 0.32;
    slot.active.start.set(side * 0.4, -0.48, -0.38);
    slot.active.end.copy(end);
    slot.group.visible = true;
  }

  update(dt: number): void {
    if (!this.enabled) return;
    for (const slot of this.punches) {
      const a = slot.active;
      if (a.t < 0) {
        slot.group.visible = false;
        continue;
      }
      a.t += dt;
      if (a.t >= a.duration) {
        a.t = -1;
        slot.group.visible = false;
        continue;
      }
      const p = a.t / a.duration;
      const g = slot.group;
      let k: number;
      let scale: number;
      if (p < 0.36) {
        k = easeOutBack(p / 0.36);
        scale = THREE.MathUtils.lerp(0.72, 1.05, Math.min(1, p / 0.2));
      } else if (p < 0.5) {
        k = 1;
        scale = 1.05;
      } else {
        k = 1 - easeInOutCubic((p - 0.5) / 0.5);
        scale = THREE.MathUtils.lerp(1.05, 0.72, (p - 0.5) / 0.5);
      }
      g.position.lerpVectors(a.start, a.end, k);
      g.position.z += Math.sin(Math.min(1, p / 0.36) * Math.PI) * -0.08;
      g.scale.setScalar(scale);
      // Aim slightly toward the target as the fist extends.
      const dirX = a.end.x - a.start.x;
      const dirY = a.end.y - a.start.y;
      g.rotation.set(
        THREE.MathUtils.lerp(0.28, -0.1, k) + dirY * 0.35,
        THREE.MathUtils.lerp(-a.side * 0.55, -dirX * 0.55, k) + a.side * 0.18 * (1 - k),
        a.side * THREE.MathUtils.lerp(0.35, 0.06, k),
      );
    }
  }
}
