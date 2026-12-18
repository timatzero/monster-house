import * as THREE from 'three';
import { makeTextSprite } from './sprites';
import type { Anchor, AnchorKind } from './types';

type PlaneKind = 'floor' | 'wall' | 'furniture' | 'ceiling' | 'unknown';

interface PlaneRecord {
  kind: PlaneKind;
  label: string;
  lastChanged: number;
  center: THREE.Vector3;
  width: number;
  depth: number;
  mesh: THREE.Mesh;
  border: THREE.LineLoop;
  fillMat: THREE.MeshBasicMaterial;
  lineMat: THREE.LineBasicMaterial;
  pulse: number;
}

interface PortalVisual {
  anchor: Anchor;
  group: THREE.Group;
  ringMat: THREE.MeshBasicMaterial;
  discMat: THREE.MeshBasicMaterial;
  label: THREE.Sprite;
  pulse: number;
}

const KIND_COLORS: Record<PlaneKind, number> = {
  floor: 0x5fe6f0,
  wall: 0xb38cff,
  furniture: 0xffc857,
  ceiling: 0x9fb7c4,
  unknown: 0xffffff,
};

const PORTAL_COLORS: Record<AnchorKind, number> = {
  furniture: 0xffb13b,
  wall: 0xbe8dff,
  floor: 0x64e2ea,
  fallback: 0xff9a3c,
};

const FURNITURE_WORDS = [
  'couch',
  'sofa',
  'table',
  'chair',
  'stool',
  'bed',
  'cabinet',
  'shelf',
  'bookshelf',
  'desk',
  'counter',
  'dresser',
  'drawer',
  'wardrobe',
  'bench',
  'furniture',
];

function capitalise(text: string): string {
  if (!text) return text;
  return text.charAt(0).toUpperCase() + text.slice(1).replace(/_/g, ' ');
}

export interface XRScanSummary {
  planeCount: number;
  furnitureCount: number;
  wallCount: number;
  floorCount: number;
  usingFallback: boolean;
}

/**
 * Reads WebXR plane detection data and turns it into monster doors.
 * Falls back to a small ring of spots around the player if no planes are
 * available, so the game still works in a room without Space Setup.
 */
export class XRRoom {
  readonly group = new THREE.Group();
  readonly planeGroup = new THREE.Group();
  readonly portalGroup = new THREE.Group();
  readonly anchors: Anchor[] = [];

  private readonly records = new Map<XRPlane, PlaneRecord>();
  private readonly portals: PortalVisual[] = [];
  private scanAlpha = 1;
  private phase: 'scan' | 'play' = 'scan';
  private readonly tmpV2 = new THREE.Vector2();

  constructor(parent: THREE.Object3D) {
    parent.add(this.group);
    this.group.add(this.planeGroup, this.portalGroup);
  }

  get planeCount(): number {
    return this.records.size;
  }

  get summary(): XRScanSummary {
    let furnitureCount = 0;
    let wallCount = 0;
    let floorCount = 0;
    for (const rec of this.records.values()) {
      if (rec.kind === 'furniture') furnitureCount++;
      else if (rec.kind === 'wall') wallCount++;
      else if (rec.kind === 'floor') floorCount++;
    }
    return {
      planeCount: this.records.size,
      furnitureCount,
      wallCount,
      floorCount,
      usingFallback: this.anchors.some((a) => a.kind === 'fallback'),
    };
  }

  /** Call every XR frame while the scan is running. */
  processFrame(frame: XRFrame, referenceSpace: XRReferenceSpace): void {
    if (this.phase !== 'scan') return;
    const detected = frame.detectedPlanes;
    if (!detected) return;
    const seen = new Set<XRPlane>();

    for (const plane of detected) {
      seen.add(plane);
      let pose: XRPose | null | undefined;
      try {
        pose = frame.getPose(plane.planeSpace, referenceSpace);
      } catch {
        pose = null;
      }
      if (!pose) continue;
      const p = pose.transform.position;
      const center = new THREE.Vector3(p.x, p.y, p.z);
      if (!Number.isFinite(center.x + center.y + center.z)) continue;

      const label = (plane.semanticLabel ?? '').toLowerCase();
      let polygon: DOMPointReadOnly[] = [];
      try {
        polygon = plane.polygon;
      } catch {
        continue;
      }
      if (polygon.length < 3) continue;

      const kind = this.classify(plane.orientation, center.y, label);
      let rec = this.records.get(plane);
      const changed = !rec || rec.lastChanged !== plane.lastChangedTime || rec.kind !== kind;

      if (!rec) {
        const color = KIND_COLORS[kind];
        const fillMat = new THREE.MeshBasicMaterial({
          color,
          transparent: true,
          opacity: 0.08,
          depthWrite: false,
          side: THREE.DoubleSide,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        });
        const lineMat = new THREE.LineBasicMaterial({
          color,
          transparent: true,
          opacity: 0.7,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          toneMapped: false,
        });
        const mesh = new THREE.Mesh(new THREE.BufferGeometry(), fillMat);
        mesh.matrixAutoUpdate = false;
        mesh.frustumCulled = false;
        mesh.renderOrder = 1;
        const border = new THREE.LineLoop(new THREE.BufferGeometry(), lineMat);
        border.matrixAutoUpdate = false;
        border.frustumCulled = false;
        border.renderOrder = 2;
        this.planeGroup.add(mesh, border);
        rec = {
          kind,
          label,
          lastChanged: plane.lastChangedTime,
          center,
          width: 0,
          depth: 0,
          mesh,
          border,
          fillMat,
          lineMat,
          pulse: Math.random() * Math.PI * 2,
        };
        this.records.set(plane, rec);
      }

      rec.center.copy(center);
      rec.label = label;

      if (changed) {
        rec.kind = kind;
        rec.lastChanged = plane.lastChangedTime;
        this.rebuildGeometry(rec, plane, pose);
        const color = KIND_COLORS[kind];
        rec.fillMat.color.setHex(color);
        rec.lineMat.color.setHex(color);
      }
    }

    for (const [plane, rec] of this.records) {
      if (!seen.has(plane)) {
        rec.mesh.removeFromParent();
        rec.border.removeFromParent();
        rec.mesh.geometry.dispose();
        rec.border.geometry.dispose();
        rec.fillMat.dispose();
        rec.lineMat.dispose();
        this.records.delete(plane);
      }
    }
  }

  private classify(orientation: XRPlaneOrientation | null, y: number, label: string): PlaneKind {
    if (label.includes('floor')) return 'floor';
    if (label.includes('ceiling')) return 'ceiling';
    if (label.includes('wall')) return 'wall';
    if (FURNITURE_WORDS.some((w) => label.includes(w))) return 'furniture';
    if (orientation === 'vertical') return 'wall';
    if (orientation === 'horizontal') {
      if (y > 2.2) return 'ceiling';
      if (y > 0.28 && y < 1.4) return 'furniture';
      if (y <= 0.28) return 'floor';
    }
    return 'unknown';
  }

  private rebuildGeometry(rec: PlaneRecord, plane: XRPlane, pose: XRPose): void {
    const polygon = plane.polygon;
    const positions: number[] = [];
    const contour: THREE.Vector2[] = [];
    const matrix = new THREE.Matrix4().fromArray(pose.transform.matrix);
    let minX = Infinity;
    let maxX = -Infinity;
    let minZ = Infinity;
    let maxZ = -Infinity;

    for (const point of polygon) {
      positions.push(point.x, 0, point.z);
      contour.push(this.tmpV2.clone().set(point.x, point.z));
      minX = Math.min(minX, point.x);
      maxX = Math.max(maxX, point.x);
      minZ = Math.min(minZ, point.z);
      maxZ = Math.max(maxZ, point.z);
    }
    rec.width = Math.max(0, maxX - minX);
    rec.depth = Math.max(0, maxZ - minZ);

    let indices: number[] = [];
    try {
      indices = THREE.ShapeUtils.triangulateShape(contour, []).flat();
    } catch {
      indices = [];
    }
    if (indices.length === 0) {
      for (let i = 1; i < contour.length - 1; i++) indices.push(0, i, i + 1);
    }

    const fillGeo = new THREE.BufferGeometry();
    fillGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    fillGeo.setIndex(indices);
    fillGeo.computeVertexNormals();
    rec.mesh.geometry.dispose();
    rec.mesh.geometry = fillGeo;
    rec.mesh.matrix.copy(matrix);
    rec.mesh.matrixWorldNeedsUpdate = true;

    const borderGeo = new THREE.BufferGeometry();
    borderGeo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    rec.border.geometry.dispose();
    rec.border.geometry = borderGeo;
    rec.border.matrix.copy(matrix);
    rec.border.matrixWorldNeedsUpdate = true;
  }

  /**
   * Finish scanning and decide where monsters come from.
   * @param playerFloor player's floor position (x,z used)
   * @param forward flat forward direction the player faced at the end of the scan
   */
  finishScan(playerFloor: THREE.Vector3, forward: THREE.Vector3): XRScanSummary {
    const flatForward = new THREE.Vector3(forward.x, 0, forward.z);
    if (flatForward.lengthSq() < 1e-4) flatForward.set(0, 0, -1);
    flatForward.normalize();
    const right = new THREE.Vector3().crossVectors(flatForward, new THREE.Vector3(0, 1, 0)).normalize();

    const candidates: Array<{
      kind: AnchorKind;
      label: string;
      floor: THREE.Vector3;
      portal: THREE.Vector3;
    }> = [];

    for (const rec of this.records.values()) {
      const center = rec.center;
      const flatDist = Math.hypot(center.x - playerFloor.x, center.z - playerFloor.z);
      if (rec.width < 0.12 && rec.depth < 0.12) continue;
      if (flatDist < 1.55 || flatDist > 5.6) continue;

      if (rec.kind === 'furniture') {
        candidates.push({
          kind: 'furniture',
          label: rec.label ? capitalise(rec.label) : 'Furniture',
          floor: new THREE.Vector3(center.x, 0, center.z),
          portal: new THREE.Vector3(center.x, Math.max(0.35, Math.min(1.3, center.y + 0.04)), center.z),
        });
      } else if (rec.kind === 'wall') {
        // Step off the wall toward the player so the monster has room to land.
        const toPlayer = new THREE.Vector3(playerFloor.x - center.x, 0, playerFloor.z - center.z);
        if (toPlayer.lengthSq() < 1e-4) continue;
        toPlayer.normalize();
        candidates.push({
          kind: 'wall',
          label: rec.label ? capitalise(rec.label) : 'Wall',
          floor: new THREE.Vector3(center.x + toPlayer.x * 0.55, 0, center.z + toPlayer.z * 0.55),
          portal: new THREE.Vector3(center.x + toPlayer.x * 0.12, 1.05, center.z + toPlayer.z * 0.12),
        });
      } else if (rec.kind === 'floor') {
        // Use a corner of the floor beneath the player as a base point.
        candidates.push({
          kind: 'floor',
          label: rec.label ? capitalise(rec.label) : 'Floor',
          floor: new THREE.Vector3(center.x, 0, center.z),
          portal: new THREE.Vector3(center.x, 0.06, center.z),
        });
      }
    }

    const chosen: typeof candidates = [];
    const priority: AnchorKind[] = ['furniture', 'wall', 'floor'];
    for (const kind of priority) {
      for (const c of candidates) {
        if (c.kind !== kind) continue;
        const tooClose = chosen.some(
          (o) => Math.hypot(o.floor.x - c.floor.x, o.floor.z - c.floor.z) < 1.0,
        );
        if (!tooClose) chosen.push(c);
      }
    }
    // Sort chosen by distance and keep at most 5 scanned anchors.
    chosen.sort(
      (a, b) =>
        Math.hypot(a.floor.x - playerFloor.x, a.floor.z - playerFloor.z) -
        Math.hypot(b.floor.x - playerFloor.x, b.floor.z - playerFloor.z),
    );
    chosen.splice(5);

    // Fallback spots in front of where the player is looking.
    const fallbackDefs: Array<{ f: number; r: number; h: number; label: string }> = [
      { f: 2.15, r: -1.15, h: 0.55, label: 'Monster door 1' },
      { f: 2.25, r: 1.2, h: 0.9, label: 'Monster door 2' },
      { f: 2.9, r: 0.05, h: 0.05, label: 'Monster door 3' },
      { f: 1.85, r: 1.75, h: 0.35, label: 'Monster door 4' },
      { f: 1.9, r: -1.75, h: 0.05, label: 'Monster door 5' },
    ];
    const fallback = (def: (typeof fallbackDefs)[number]) => {
      const floor = new THREE.Vector3(
        playerFloor.x + flatForward.x * def.f + right.x * def.r,
        0,
        playerFloor.z + flatForward.z * def.f + right.z * def.r,
      );
      return {
        kind: 'fallback' as AnchorKind,
        label: def.label,
        floor,
        portal: new THREE.Vector3(floor.x, floor.y + def.h, floor.z),
      };
    };

    // A room with no scan data gets four fun spots around the player.
    if (chosen.length < 3) {
      const existing = new Set(chosen.map((c) => `${c.floor.x.toFixed(2)},${c.floor.z.toFixed(2)}`));
      for (const def of fallbackDefs) {
        if (chosen.length >= 4) break;
        const fb = fallback(def);
        const key = `${fb.floor.x.toFixed(2)},${fb.floor.z.toFixed(2)}`;
        if (existing.has(key)) continue;
        chosen.push(fb);
        existing.add(key);
      }
    }

    this.anchors.length = 0;
    chosen.forEach((c, i) => {
      this.anchors.push({
        id: `xr-${i}`,
        label: c.label,
        kind: c.kind,
        floor: c.floor.clone(),
        portal: c.portal.clone(),
      });
    });

    this.phase = 'play';
    this.buildPortals();
    this.scanAlpha = 1;
    return this.summary;
  }

  private buildPortals(): void {
    this.clearPortals();
    for (const anchor of this.anchors) {
      const color = PORTAL_COLORS[anchor.kind];
      const group = new THREE.Group();
      group.position.copy(anchor.portal);
      group.visible = false;

      const ringMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.9,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const discMat = new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity: 0.24,
        depthWrite: false,
        side: THREE.DoubleSide,
        blending: THREE.AdditiveBlending,
        toneMapped: false,
      });
      const ring = new THREE.Mesh(new THREE.TorusGeometry(0.26, 0.032, 8, 28), ringMat);
      ring.renderOrder = 3;
      const innerRing = new THREE.Mesh(new THREE.TorusGeometry(0.13, 0.018, 8, 22), ringMat);
      innerRing.renderOrder = 3;
      const disc = new THREE.Mesh(new THREE.CircleGeometry(0.235, 28), discMat);
      disc.position.z = -0.01;
      disc.renderOrder = 2;
      group.add(disc, ring, innerRing);

      const label = makeTextSprite(anchor.label.toUpperCase(), {
        height: 0.105,
        color: '#ffe9bd',
        strokeWidth: 0,
        bg: 'rgba(24, 13, 38, 0.86)',
        border: '#ffb13b',
      });
      label.position.set(0, 0.42, 0);
      label.renderOrder = 6;
      group.add(label);

      this.portalGroup.add(group);
      this.portals.push({ anchor, group, ringMat, discMat, label, pulse: 0 });
    }
  }

  pulsePortal(anchorId: string): void {
    const portal = this.portals.find((p) => p.anchor.id === anchorId);
    if (portal) portal.pulse = 1;
  }

  /** Call every frame to animate the scan holograms and monster doors. */
  update(dt: number, time: number, camera: THREE.Camera): void {
    if (this.phase === 'play' && this.scanAlpha > 0) {
      this.scanAlpha = Math.max(0, this.scanAlpha - dt * 2.2);
      if (this.scanAlpha === 0) this.planeGroup.visible = false;
    } else if (this.phase === 'scan') {
      this.planeGroup.visible = true;
      this.scanAlpha = 1;
    }

    let idx = 0;
    for (const rec of this.records.values()) {
      if (rec.mesh.parent) {
        rec.fillMat.opacity = this.scanAlpha * (0.075 + Math.sin(time * 2.6 + rec.pulse) * 0.02);
        rec.lineMat.opacity = this.scanAlpha * (0.68 + Math.sin(time * 3.1 + rec.pulse + idx) * 0.16);
      }
      idx++;
    }

    for (const portal of this.portals) {
      portal.group.visible = this.phase === 'play';
      if (!portal.group.visible) continue;
      portal.pulse = Math.max(0, portal.pulse - dt * 1.7);
      const idle = 1 + Math.sin(time * 3.4 + portal.anchor.floor.x) * 0.045;
      const s = idle + portal.pulse * 0.45;
      portal.group.quaternion.copy(camera.quaternion);
      portal.group.scale.setScalar(s);
      portal.ringMat.opacity = 0.72 + portal.pulse * 0.28 + Math.sin(time * 4 + portal.anchor.floor.z) * 0.08;
      portal.discMat.opacity = 0.2 + portal.pulse * 0.25;
      // Inner ring spins a little so the door feels alive.
      const inner = portal.group.children[2];
      if (inner) inner.rotation.z = time * (0.7 + portal.pulse * 4);
      portal.label.position.y = 0.42 + Math.sin(time * 2.2 + portal.anchor.floor.x) * 0.015;
    }
  }

  private clearPortals(): void {
    for (const p of this.portals) {
      p.group.traverse((obj) => {
        if (obj instanceof THREE.Mesh) {
          obj.geometry.dispose();
          (obj.material as THREE.Material).dispose();
        } else if (obj instanceof THREE.Sprite) {
          obj.material.dispose();
        }
      });
      p.group.removeFromParent();
    }
    this.portals.length = 0;
  }

  reset(): void {
    for (const rec of this.records.values()) {
      rec.mesh.removeFromParent();
      rec.border.removeFromParent();
      rec.mesh.geometry.dispose();
      rec.border.geometry.dispose();
      rec.fillMat.dispose();
      rec.lineMat.dispose();
    }
    this.records.clear();
    this.clearPortals();
    this.anchors.length = 0;
    this.phase = 'scan';
    this.scanAlpha = 1;
    this.planeGroup.visible = true;
  }
}
