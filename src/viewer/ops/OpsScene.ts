/**
 * Minimal 3D ops scene (Phase 3): geofence outline, NFZ volumes, dock with
 * enclosure state, safe-landing pad, planned route, drone, wind arrow.
 * All core↔Three conversion goes through the single boundary in
 * `src/viewer/coords.ts`.
 */

import * as THREE from "three";
import type { SiteAirspaceConfig, Vec3 } from "../../ops/types/airspace";
import type { WindbenchStepSnapshot } from "../../ops/engine/coreAdapter";
import { circleToPolygon } from "../../ops/engine/geometry";
import { coreToThree, coreQuatToThree } from "../coords";

function toThree(v: Vec3): THREE.Vector3 {
  const [x, y, z] = coreToThree([v.x, v.y, v.z]);
  return new THREE.Vector3(x, y, z);
}

function polygonFanGeometry(points: readonly Vec3[]): THREE.BufferGeometry {
  // Fan triangulation; site NFZ polygons are convex by construction.
  const positions: number[] = [];
  for (let i = 1; i < points.length - 1; i++) {
    for (const p of [points[0]!, points[i]!, points[i + 1]!]) {
      positions.push(p.x, p.y, p.z);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geo.computeVertexNormals();
  return geo;
}

/** Canvas text sprite labelling a scene feature (always faces camera). */
function makeLabel(text: string): THREE.Sprite {
  const canvas = document.createElement("canvas");
  canvas.width = 512;
  canvas.height = 128;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "rgba(8, 12, 16, 0.78)";
  ctx.beginPath();
  ctx.roundRect(6, 22, 500, 84, 20);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.35)";
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.fillStyle = "#ffffff";
  ctx.font = "bold 44px system-ui, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText(text, 256, 66);
  const texture = new THREE.CanvasTexture(canvas);
  texture.anisotropy = 4;
  const sprite = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: texture, transparent: true, depthTest: false }),
  );
  sprite.scale.set(32, 8, 1);
  sprite.renderOrder = 10;
  return sprite;
}

function lineLoop(points: readonly Vec3[], color: number): THREE.Line {
  const geo = new THREE.BufferGeometry().setFromPoints(points.map(toThree));
  return new THREE.LineLoop(geo, new THREE.LineBasicMaterial({ color }));
}

export class OpsScene {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly camera: THREE.PerspectiveCamera;
  private readonly drone = new THREE.Group();
  private readonly rotors: THREE.Mesh[] = [];
  private readonly routeLine: THREE.Line;
  private routeKey = "";
  private readonly windArrow: THREE.ArrowHelper;
  private readonly dockDoors: THREE.Mesh[] = [];
  private trailPositions: THREE.Vector3[] = [];
  private readonly trailLine: THREE.Line;
  private lastTrailSim = -1;

  constructor(
    private readonly container: HTMLElement,
    private readonly site: SiteAirspaceConfig,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    container.appendChild(this.renderer.domElement);

    this.camera = new THREE.PerspectiveCamera(50, 1, 0.1, 2000);
    this.camera.position.set(95, 95, -125);
    this.camera.lookAt(0, 0, 0);

    this.scene.background = new THREE.Color(0x101418);
    this.scene.add(new THREE.AmbientLight(0xffffff, 1.4));
    const dir = new THREE.DirectionalLight(0xffffff, 1.2);
    dir.position.set(60, 120, -40);
    this.scene.add(dir);

    // Ground + grid.
    const ground = new THREE.Mesh(
      new THREE.PlaneGeometry(260, 220),
      new THREE.MeshStandardMaterial({ color: 0x1c2420 }),
    );
    ground.rotation.x = -Math.PI / 2;
    this.scene.add(ground);
    const grid = new THREE.GridHelper(200, 20, 0x3a4a42, 0x2a362f);
    grid.position.y = 0.02;
    this.scene.add(grid);

    // Geofence outline.
    if (site.geofence !== null && site.geofence.shape.kind === "polygon") {
      const pts = site.geofence.shape.vertices.map((v) => ({ x: v.x, y: v.y, z: 0.3 }));
      this.scene.add(lineLoop(pts, 0x3ddc68));
      const maxY = Math.max(...site.geofence.shape.vertices.map((v) => v.y));
      const topEdge = site.geofence.shape.vertices.filter((v) => v.y === maxY);
      const midX = topEdge.reduce((s, v) => s + v.x, 0) / topEdge.length;
      const fenceLabel = makeLabel("North fence");
      fenceLabel.position.copy(toThree({ x: midX, y: maxY, z: 5 }));
      this.scene.add(fenceLabel);
      // Fence posts at corners.
      const postGeo = new THREE.CylinderGeometry(0.3, 0.3, 3, 6);
      const postMat = new THREE.MeshBasicMaterial({ color: 0x3ddc68 });
      for (const p of pts) {
        const post = new THREE.Mesh(postGeo, postMat);
        post.position.copy(toThree({ x: p.x, y: p.y, z: 1.5 }));
        this.scene.add(post);
      }
    }

    // NFZs.
    for (const zone of site.nfzs) {
      const group = new THREE.Group();
      const label = makeLabel(zone.name);
      if (zone.shape.kind === "circle") {
        label.position.copy(toThree({ x: zone.shape.center.x, y: zone.shape.center.y, z: 17 }));
      } else {
        const vs = zone.shape.vertices;
        const cx = vs.reduce((s, v) => s + v.x, 0) / vs.length;
        const cy = vs.reduce((s, v) => s + v.y, 0) / vs.length;
        label.position.copy(toThree({ x: cx, y: cy, z: 17 }));
      }
      group.add(label);
      if (zone.shape.kind === "polygon") {
        const pts = zone.shape.vertices.map((v) => ({ x: v.x, y: v.y, z: 0.15 }));
        const mesh = new THREE.Mesh(
          polygonFanGeometry(pts),
          new THREE.MeshBasicMaterial({ color: 0xd43a2e, transparent: true, opacity: 0.55, side: THREE.DoubleSide }),
        );
        group.add(mesh);
        group.add(lineLoop(pts, 0xff5a4a));
        // Prism walls + top face so the column reads as a volume.
        const wallMat = new THREE.MeshBasicMaterial({
          color: 0xd43a2e,
          transparent: true,
          opacity: 0.1,
          side: THREE.FrontSide,
          depthWrite: false,
        });
        const h = 10;
        const wallPts = zone.shape.vertices.map((v) => ({ x: v.x, y: v.y, z: 0 }));
        const wallPositions: number[] = [];
        const pushTri = (a: Vec3, b: Vec3, c: Vec3): void => {
          for (const p of [a, b, c]) {
            const t = toThree(p);
            wallPositions.push(t.x, t.y, t.z);
          }
        };
        for (let i = 0; i < wallPts.length; i++) {
          const a = wallPts[i]!;
          const b = wallPts[(i + 1) % wallPts.length]!;
          const aTop = { ...a, z: h };
          const bTop = { ...b, z: h };
          pushTri(a, b, bTop);
          pushTri(a, bTop, aTop);
        }
        const wallGeo = new THREE.BufferGeometry();
        wallGeo.setAttribute("position", new THREE.Float32BufferAttribute(wallPositions, 3));
        wallGeo.computeVertexNormals();
        group.add(new THREE.Mesh(wallGeo, wallMat));
        const topPts = wallPts.map((p) => ({ ...p, z: h }));
        group.add(
          new THREE.Mesh(
            polygonFanGeometry(topPts),
            new THREE.MeshBasicMaterial({ color: 0xd43a2e, transparent: true, opacity: 0.12, side: THREE.DoubleSide, depthWrite: false }),
          ),
        );
      } else {
        const cyl = new THREE.Mesh(
          new THREE.CylinderGeometry(zone.shape.radiusM, zone.shape.radiusM, 10, 36, 1, true),
          new THREE.MeshBasicMaterial({ color: 0xd43a2e, transparent: true, opacity: 0.3, side: THREE.DoubleSide }),
        );
        cyl.position.copy(toThree({ x: zone.shape.center.x, y: zone.shape.center.y, z: 5 }));
        group.add(cyl);
        const pts = circleToPolygon(zone.shape.center, zone.shape.radiusM).map((v) => ({
          x: v.x,
          y: v.y,
          z: 0.3,
        }));
        group.add(lineLoop(pts, 0xff5a4a));
      }
      this.scene.add(group);
    }

    // Dock: pad + two enclosure doors that slide with state.
    const dockPos = toThree({ x: site.dockPosition.x, y: site.dockPosition.y, z: 0 });
    const pad = new THREE.Mesh(
      new THREE.BoxGeometry(5, 0.4, 5),
      new THREE.MeshStandardMaterial({ color: 0x8a94a0 }),
    );
    pad.position.copy(dockPos).y = 0.2;
    this.scene.add(pad);
    const dockLabel = makeLabel("Dock");
    dockLabel.position.copy(toThree({ x: site.dockPosition.x, y: site.dockPosition.y, z: 8 }));
    this.scene.add(dockLabel);
    const doorMat = new THREE.MeshStandardMaterial({ color: 0x5a6672, transparent: true, opacity: 0.85 });
    for (const side of [-1, 1]) {
      const door = new THREE.Mesh(new THREE.BoxGeometry(2.4, 1.6, 4.6), doorMat);
      door.position.set(dockPos.x + side * 1.25, 1.2, dockPos.z);
      door.userData.side = side;
      this.dockDoors.push(door);
      this.scene.add(door);
    }

    // Safe landing point pad (amber).
    const sp = new THREE.Mesh(
      new THREE.CircleGeometry(3, 24),
      new THREE.MeshBasicMaterial({ color: 0xffb020, transparent: true, opacity: 0.8 }),
    );
    sp.rotation.x = -Math.PI / 2;
    const spPos = toThree({ x: site.safeLandingPoint.x, y: site.safeLandingPoint.y, z: 0.1 });
    sp.position.copy(spPos);
    this.scene.add(sp);
    const spLabel = makeLabel("Safe landing point");
    spLabel.position.copy(toThree({ x: site.safeLandingPoint.x, y: site.safeLandingPoint.y, z: 7 }));
    this.scene.add(spLabel);

    // Drone: body + 4 rotor discs (visual only).
    const body = new THREE.Mesh(
      new THREE.BoxGeometry(1.1, 0.35, 1.1),
      new THREE.MeshStandardMaterial({ color: 0xe8e8e8 }),
    );
    this.drone.add(body);
    const rotorGeo = new THREE.CircleGeometry(0.55, 20);
    const rotorMat = new THREE.MeshBasicMaterial({ color: 0x9ad1ff, transparent: true, opacity: 0.5, side: THREE.DoubleSide });
    for (const [x, z] of [[-0.8, -0.8], [0.8, -0.8], [0.8, 0.8], [-0.8, 0.8]] as const) {
      const rotor = new THREE.Mesh(rotorGeo, rotorMat);
      rotor.rotation.x = -Math.PI / 2;
      rotor.position.set(x, 0.25, z);
      this.rotors.push(rotor);
      this.drone.add(rotor);
    }
    this.scene.add(this.drone);

    // Planned route (updated when the queue changes).
    this.routeLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0xffd23f }),
    );
    this.scene.add(this.routeLine);

    // Trail.
    this.trailLine = new THREE.Line(
      new THREE.BufferGeometry(),
      new THREE.LineBasicMaterial({ color: 0x6ec3ff, transparent: true, opacity: 0.7 }),
    );
    this.scene.add(this.trailLine);

    this.windArrow = new THREE.ArrowHelper(new THREE.Vector3(1, 0, 0), new THREE.Vector3(), 5, 0xff8c42, 1.5, 0.8);
    this.scene.add(this.windArrow);

    this.resize();
  }

  resize(): void {
    const w = this.container.clientWidth || 860;
    const h = this.container.clientHeight || 480;
    this.renderer.setSize(w, h);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
  }

  update(
    snap: WindbenchStepSnapshot,
    routePoints: readonly Vec3[],
    enclosureState: string,
  ): void {
    const pos = toThree(snap.positionEnu);
    this.drone.position.copy(pos);
    const [qx, qy, qz, qw] = coreQuatToThree(snap.orientationQuat);
    this.drone.quaternion.set(qx, qy, qz, qw);
    const spin = snap.simTimeSec * 60;
    for (const r of this.rotors) r.rotation.z = spin;

    // Wind arrow at the drone, length ∝ speed.
    const wind = toThree(snap.windVectorEnu);
    const speed = wind.length();
    if (speed > 0.1) {
      this.windArrow.visible = true;
      this.windArrow.position.copy(pos);
      this.windArrow.setDirection(wind.normalize());
      this.windArrow.setLength(Math.min(20, 2 + speed), 1.5, 0.8);
    } else {
      this.windArrow.visible = false;
    }

    // Route polyline from drone through remaining waypoints.
    const key = routePoints.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(";");
    if (key !== this.routeKey) {
      this.routeKey = key;
      const pts = [pos.clone(), ...routePoints.map((p) => toThree(p))];
      this.routeLine.geometry.dispose();
      this.routeLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
      this.routeLine.visible = routePoints.length > 0;
    } else if (routePoints.length > 0) {
      // Keep the first point glued to the drone.
      const attr = this.routeLine.geometry.getAttribute("position") as THREE.BufferAttribute;
      attr.setXYZ(0, pos.x, pos.y, pos.z);
      attr.needsUpdate = true;
    }

    // Dock doors: open = slid apart.
    const opening = enclosureState === "OPEN" || enclosureState === "OPENING";
    for (const door of this.dockDoors) {
      const side = door.userData.side as number;
      const dockX = toThree({ x: this.site.dockPosition.x, y: this.site.dockPosition.y, z: 0 }).x;
      door.position.x = dockX + side * (opening ? 3.2 : 1.25);
    }

    // Trail (sample at most every 0.25 s sim time).
    if (snap.simTimeSec - this.lastTrailSim >= 0.25) {
      this.lastTrailSim = snap.simTimeSec;
      this.trailPositions.push(pos.clone());
      if (this.trailPositions.length > 4000) this.trailPositions.shift();
      this.trailLine.geometry.dispose();
      this.trailLine.geometry = new THREE.BufferGeometry().setFromPoints(this.trailPositions);
    }
  }

  clearTrail(): void {
    this.trailPositions = [];
    this.lastTrailSim = -1;
    this.trailLine.geometry.dispose();
    this.trailLine.geometry = new THREE.BufferGeometry();
  }

  render(): void {
    this.renderer.render(this.scene, this.camera);
  }
}
