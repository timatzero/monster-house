import * as THREE from 'three';
import { makeTextSprite } from './sprites';

interface Particle {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  gravity: number;
  drag: number;
  size0: number;
  size1: number;
  spinX: number;
  spinY: number;
}

interface TextPop {
  sprite: THREE.Sprite;
  life: number;
  maxLife: number;
  baseHeight: number;
  rise: number;
  wobble: number;
  seed: number;
}

interface RingFx {
  mesh: THREE.Mesh;
  mat: THREE.MeshBasicMaterial;
  life: number;
  maxLife: number;
  r0: number;
  r1: number;
}

interface FireBolt {
  group: THREE.Group;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  trailT: number;
}

/** A small fireball fired from the finger gun. The game checks its hits. */
export interface Fireball {
  pos: THREE.Vector3;
  prev: THREE.Vector3;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  group: THREE.Group;
  trailT: number;
  dead: boolean;
}

const SPHERE_GEO = new THREE.SphereGeometry(1, 8, 6);
const SPARK_GEO = new THREE.OctahedronGeometry(1, 0);
const BOLT_CORE_MAT = new THREE.MeshBasicMaterial({
  color: 0xfff2a8,
  transparent: true,
  opacity: 1,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
});
const BOLT_HALO_MAT = new THREE.MeshBasicMaterial({
  color: 0xff7b1c,
  transparent: true,
  opacity: 0.55,
  depthWrite: false,
  blending: THREE.AdditiveBlending,
  toneMapped: false,
});

export interface BurstOptions {
  count: number;
  palette: number[];
  speed: [number, number];
  up: [number, number];
  gravity?: number;
  drag?: number;
  life?: [number, number];
  size?: [number, number];
  additive?: boolean;
  bias?: THREE.Vector3;
  spark?: boolean;
}

/** Visual effects: particles, comic text pops, rings and fire bolts. */
export class Effects {
  private particles: Particle[] = [];
  private pops: TextPop[] = [];
  private rings: RingFx[] = [];
  private bolts: FireBolt[] = [];
  readonly fireballs: Fireball[] = [];
  private readonly fireLight: THREE.PointLight;
  private readonly ringGeo = new THREE.RingGeometry(0.72, 1, 36);
  private readonly tmp = new THREE.Vector3();

  constructor(private readonly parent: THREE.Object3D) {
    this.fireLight = new THREE.PointLight(0xff8a2a, 0, 6, 1.8);
    parent.add(this.fireLight);
  }

  particleBurst(origin: THREE.Vector3, opts: BurstOptions): void {
    const geo = opts.spark ? SPARK_GEO : SPHERE_GEO;
    const bias = opts.bias;
    for (let i = 0; i < opts.count; i++) {
      const color = opts.palette[i % opts.palette.length];
      const mat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 1,
        depthWrite: false,
        blending: opts.additive ? THREE.AdditiveBlending : THREE.NormalBlending,
        toneMapped: false,
      });
      const mesh = new THREE.Mesh(geo, mat);
      const theta = Math.random() * Math.PI * 2;
      const phi = Math.acos(2 * Math.random() - 1);
      const speed = opts.speed[0] + Math.random() * (opts.speed[1] - opts.speed[0]);
      const vel = new THREE.Vector3(
        Math.sin(phi) * Math.cos(theta) * speed,
        Math.cos(phi) * speed + opts.up[0] + Math.random() * (opts.up[1] - opts.up[0]),
        Math.sin(phi) * Math.sin(theta) * speed,
      );
      if (bias) vel.add(bias);
      const size = opts.size
        ? opts.size[0] + Math.random() * (opts.size[1] - opts.size[0])
        : 0.05 + Math.random() * 0.05;
      mesh.position.copy(origin);
      mesh.scale.setScalar(size);
      mesh.renderOrder = 4;
      mat.opacity = 1;
      this.parent.add(mesh);
      const maxLife = (opts.life?.[0] ?? 0.4) + Math.random() * ((opts.life?.[1] ?? 0.7) - (opts.life?.[0] ?? 0.4));
      this.particles.push({
        mesh,
        mat,
        vel,
        life: maxLife,
        maxLife,
        gravity: opts.gravity ?? 4,
        drag: opts.drag ?? 1.2,
        size0: size,
        size1: size * (opts.additive ? 0.25 : 0.55),
        spinX: (Math.random() - 0.5) * 9,
        spinY: (Math.random() - 0.5) * 9,
      });
    }
  }

  ring(origin: THREE.Vector3, color: number, r0: number, r1: number, life: number, billboard = true): void {
    const mat = new THREE.MeshBasicMaterial({
      color,
      transparent: true,
      opacity: 0.9,
      side: THREE.DoubleSide,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      toneMapped: false,
    });
    const mesh = new THREE.Mesh(this.ringGeo, mat);
    mesh.position.copy(origin);
    mesh.scale.setScalar(r0);
    mesh.renderOrder = 3;
    mesh.userData.billboard = billboard;
    this.parent.add(mesh);
    this.rings.push({ mesh, mat, life, maxLife: life, r0, r1 });
  }

  popText(position: THREE.Vector3, text: string, opts: { color?: string; height?: number; rise?: number; life?: number } = {}): void {
    const baseHeight = opts.height ?? 0.34;
    const sprite = makeTextSprite(text, {
      height: baseHeight,
      color: opts.color ?? '#ffe169',
      stroke: '#2a1738',
      strokeWidth: 16,
      weight: 700,
    });
    sprite.position.copy(position);
    sprite.scale.set(0.001, 0.001, 1);
    sprite.renderOrder = 6;
    this.parent.add(sprite);
    this.pops.push({
      sprite,
      life: opts.life ?? 0.85,
      maxLife: opts.life ?? 0.85,
      baseHeight,
      rise: opts.rise ?? 0.55,
      wobble: (Math.random() - 0.5) * 0.3,
      seed: Math.random() * 10,
    });
  }

  bonk(position: THREE.Vector3, text = 'BONK!', color = '#ffe169'): void {
    this.popText(position, text, { color, height: 0.36, rise: 0.6, life: 0.8 });
  }

  poof(position: THREE.Vector3, color = 0xc8a7ff): void {
    this.particleBurst(position, {
      count: 16,
      palette: [color, 0xffffff, 0xffe9a8, color],
      speed: [1.2, 3.1],
      up: [0.5, 2.2],
      gravity: 3.2,
      drag: 1.6,
      life: [0.42, 0.72],
      size: [0.045, 0.1],
      additive: false,
    });
    this.ring(position, color, 0.25, 1.1, 0.32, true);
  }

  punchSparks(position: THREE.Vector3, color = 0xffe169): void {
    this.particleBurst(position, {
      count: 8,
      palette: [color, 0xffffff, 0xfff3b0],
      speed: [1.6, 3.4],
      up: [0.2, 1.4],
      gravity: 4.5,
      drag: 2.2,
      life: [0.2, 0.35],
      size: [0.03, 0.06],
      additive: true,
      spark: true,
    });
  }

  fireCast(origin: THREE.Vector3, dir: THREE.Vector3): void {
    this.ring(origin, 0xffa13a, 0.25, 1.15, 0.32, true);
    this.ring(origin, 0xffe27a, 0.12, 0.65, 0.22, true);
    this.particleBurst(origin, {
      count: 24,
      palette: [0xffd166, 0xff8a2a, 0xf4472c, 0xfff3b0],
      speed: [1.2, 3.8],
      up: [0.05, 1.2],
      gravity: 1.5,
      drag: 2.3,
      life: [0.25, 0.55],
      size: [0.035, 0.085],
      additive: true,
      bias: dir.clone().multiplyScalar(2.2),
    });
    this.fireLight.position.copy(origin).addScaledVector(dir, 0.3);
    this.fireLight.intensity = 28;
  }

  fireImpact(position: THREE.Vector3): void {
    this.particleBurst(position, {
      count: 14,
      palette: [0xffd166, 0xff8a2a, 0xf4472c, 0xfff3b0],
      speed: [1.4, 4],
      up: [0.3, 2],
      gravity: 3.2,
      drag: 1.8,
      life: [0.28, 0.55],
      size: [0.04, 0.095],
      additive: true,
    });
    this.ring(position, 0xffa13a, 0.2, 1.0, 0.28, true);
  }

  /** Make a small fireball that flies straight and leaves a spark trail. */
  spawnFireball(origin: THREE.Vector3, dir: THREE.Vector3, speed: number, range: number): Fireball {
    const group = new THREE.Group();
    const core = new THREE.Mesh(SPHERE_GEO, BOLT_CORE_MAT);
    core.scale.setScalar(0.055);
    const halo = new THREE.Mesh(SPHERE_GEO, BOLT_HALO_MAT);
    halo.scale.setScalar(0.125);
    group.add(halo, core);
    group.position.copy(origin);
    group.renderOrder = 4;
    this.parent.add(group);
    const life = range / Math.max(0.1, speed);
    const fb: Fireball = {
      pos: origin.clone(),
      prev: origin.clone(),
      vel: dir.clone().normalize().multiplyScalar(speed),
      life,
      maxLife: life,
      group,
      trailT: 0,
      dead: false,
    };
    this.fireballs.push(fb);
    return fb;
  }

  /** Remove a fireball at once (on hit or reset). */
  killFireball(fb: Fireball): void {
    if (fb.dead) return;
    fb.dead = true;
    fb.group.removeFromParent();
    const i = this.fireballs.indexOf(fb);
    if (i >= 0) this.fireballs.splice(i, 1);
  }

  fireBolt(origin: THREE.Vector3, dir: THREE.Vector3, range: number, speed = 13.5): void {
    const group = new THREE.Group();
    const core = new THREE.Mesh(SPHERE_GEO, BOLT_CORE_MAT);
    core.scale.setScalar(0.075);
    const halo = new THREE.Mesh(SPHERE_GEO, BOLT_HALO_MAT);
    halo.scale.setScalar(0.17);
    group.add(halo, core);
    group.position.copy(origin);
    group.renderOrder = 4;
    this.parent.add(group);
    this.bolts.push({
      group,
      vel: dir.clone().normalize().multiplyScalar(speed),
      life: range / speed,
      maxLife: range / speed,
      trailT: 0,
    });
  }

  update(dt: number, camera: THREE.Camera): void {
    // Particles
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.mesh.removeFromParent();
        p.mat.dispose();
        this.particles.splice(i, 1);
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      p.vel.y -= p.gravity * dt;
      p.vel.multiplyScalar(Math.exp(-p.drag * dt));
      p.mesh.position.addScaledVector(p.vel, dt);
      p.mesh.rotation.x += p.spinX * dt;
      p.mesh.rotation.y += p.spinY * dt;
      const s = THREE.MathUtils.lerp(p.size0, p.size1, t);
      p.mesh.scale.setScalar(s);
      p.mat.opacity = Math.min(1, p.life / (p.maxLife * 0.55));
    }

    // Rings
    for (let i = this.rings.length - 1; i >= 0; i--) {
      const r = this.rings[i];
      r.life -= dt;
      if (r.life <= 0) {
        r.mesh.removeFromParent();
        r.mat.dispose();
        this.rings.splice(i, 1);
        continue;
      }
      const t = 1 - r.life / r.maxLife;
      const e = 1 - (1 - t) * (1 - t);
      r.mesh.scale.setScalar(THREE.MathUtils.lerp(r.r0, r.r1, e));
      r.mat.opacity = (1 - t) * 0.9;
      if (r.mesh.userData.billboard) r.mesh.quaternion.copy(camera.quaternion);
    }

    // Comic text pops
    for (let i = this.pops.length - 1; i >= 0; i--) {
      const p = this.pops[i];
      p.life -= dt;
      if (p.life <= 0) {
        p.sprite.removeFromParent();
        p.sprite.material.dispose();
        this.pops.splice(i, 1);
        continue;
      }
      const t = 1 - p.life / p.maxLife;
      // Quick pop-in, float up, fade out.
      const pop = t < 0.18 ? 1 + (1 - t / 0.18) * -0.4 + (t / 0.18) * 0.35 : 1 + (1 - t) * 0.02;
      const h = p.baseHeight * Math.max(0.05, pop);
      const aspect = p.sprite.scale.x / (p.sprite.scale.y || 1);
      p.sprite.scale.set(h * aspect, h, 1);
      p.sprite.position.y += p.rise * dt * (1 - t * 0.5);
      p.sprite.position.x += Math.sin(p.seed + t * 6) * p.wobble * dt;
      p.sprite.material.opacity = t > 0.65 ? Math.max(0, (1 - t) / 0.35) : 1;
    }

    // Fire bolts
    for (let i = this.bolts.length - 1; i >= 0; i--) {
      const b = this.bolts[i];
      b.life -= dt;
      if (b.life <= 0) {
        b.group.removeFromParent();
        this.bolts.splice(i, 1);
        continue;
      }
      b.group.position.addScaledVector(b.vel, dt);
      b.trailT -= dt;
      if (b.trailT <= 0) {
        b.trailT = 0.028;
        const p = b.group.position;
        this.tmp.set(p.x + (Math.random() - 0.5) * 0.12, p.y + (Math.random() - 0.5) * 0.12, p.z + (Math.random() - 0.5) * 0.12);
        this.particleBurst(this.tmp, {
          count: 1,
          palette: [0xffd166, 0xff8a2a, 0xf4472c],
          speed: [0.1, 0.6],
          up: [0.1, 0.5],
          gravity: -0.3,
          drag: 2.5,
          life: [0.2, 0.32],
          size: [0.045, 0.09],
          additive: true,
        });
      }
      const fade = Math.min(1, b.life / 0.09);
      b.group.scale.setScalar(0.55 + 0.45 * fade);
    }

    // Small fireballs from the finger gun
    for (let i = this.fireballs.length - 1; i >= 0; i--) {
      const fb = this.fireballs[i];
      fb.life -= dt;
      if (fb.life <= 0) {
        this.killFireball(fb);
        continue;
      }
      fb.prev.copy(fb.pos);
      fb.pos.addScaledVector(fb.vel, dt);
      fb.group.position.copy(fb.pos);
      const pulse = 1 + Math.sin(fb.life * 46) * 0.14;
      fb.group.scale.setScalar(pulse);
      fb.trailT -= dt;
      if (fb.trailT <= 0) {
        fb.trailT = 0.03;
        this.tmp.set(
          fb.pos.x + (Math.random() - 0.5) * 0.08,
          fb.pos.y + (Math.random() - 0.5) * 0.08,
          fb.pos.z + (Math.random() - 0.5) * 0.08,
        );
        this.particleBurst(this.tmp, {
          count: 1,
          palette: [0xffd166, 0xff8a2a, 0xf4472c],
          speed: [0.05, 0.4],
          up: [0.05, 0.35],
          gravity: -0.2,
          drag: 2.5,
          life: [0.18, 0.28],
          size: [0.035, 0.07],
          additive: true,
        });
      }
      const fade = Math.min(1, fb.life / 0.07);
      (fb.group.children[0] as THREE.Mesh).scale.setScalar(0.125 * (0.6 + 0.4 * fade));
      (fb.group.children[1] as THREE.Mesh).scale.setScalar(0.055 * (0.6 + 0.4 * fade));
    }

    // Fire light flash decays quickly.
    if (this.fireLight.intensity > 0) {
      this.fireLight.intensity = Math.max(0, this.fireLight.intensity - dt * 90);
    }
  }

  clear(): void {
    for (const p of this.particles) {
      p.mesh.removeFromParent();
      p.mat.dispose();
    }
    this.particles = [];
    for (const p of this.pops) {
      p.sprite.removeFromParent();
      p.sprite.material.dispose();
    }
    this.pops = [];
    for (const r of this.rings) {
      r.mesh.removeFromParent();
      r.mat.dispose();
    }
    this.rings = [];
    for (const b of this.bolts) b.group.removeFromParent();
    this.bolts = [];
    for (const fb of this.fireballs) {
      fb.dead = true;
      fb.group.removeFromParent();
    }
    this.fireballs.length = 0;
    this.fireLight.intensity = 0;
  }
}
