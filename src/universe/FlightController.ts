import * as THREE from 'three';
import type { CosmosEngine, Vec3D } from './CosmosEngine.ts';
import type { SelectableTarget } from './SeamlessRenderer.ts';

/**
 * Full 3D SpaceEngine-style camera & warp flight controller operating in
 * double-precision cosmos coordinates with floating-origin rendering.
 *
 *  - Left-Drag: Orbit locked target (or 3D free-look when piloting)
 *  - Right-Drag: Instant 3D free-look in ANY direction (detaches lock!)
 *  - Middle-Drag (or Shift+Left-Drag): 3D lateral strafe / pan
 *  - Scroll Wheel: Exponential warp zoom / forward 3D thrust
 *  - WASD / Arrows / Q / E (+ Shift boost): Full 6-DOF 3D free-flight piloting
 *  - Double-Click any body, beacon, nebula, cluster, or galaxy: Smooth 3D glide autopilot
 */
export class FlightController {
  public pos: Vec3D = { x: -32, y: 26, z: 74 };
  public yaw = -0.39;
  public pitch = -0.25;
  public quat = new THREE.Quaternion();
  public currentSpeed = 0;

  private orbitTarget: SelectableTarget | null = { kind: 'region', regionId: 'solar_system' };
  private orbitDist = 84;
  private orbitYaw = -0.4;
  private orbitPitch = 0.31;
  private targetOrbitDist = 84;
  private targetOrbitYaw = -0.4;
  private targetOrbitPitch = 0.31;

  private keys = new Set<string>();
  private dragMode: 'none' | 'left' | 'right' | 'pan' = 'none';
  private dragEnabled = true;
  private lastPtr = { x: 0, y: 0 };

  private flyAnim: {
    startPos: Vec3D;
    goalTarget: SelectableTarget;
    goalDist: number;
    t: number;
    duration: number;
  } | null = null;

  private forwardVec = new THREE.Vector3();
  private rightVec = new THREE.Vector3();
  private upVec = new THREE.Vector3();
  private worldUp = new THREE.Vector3(0, 1, 0);
  private euler = new THREE.Euler(0, 0, 0, 'YXZ');
  private lastNearestDist = 50;

  constructor(private domElement: HTMLElement) {
    this.domElement.addEventListener('pointerdown', this.onPointerDown);
    this.domElement.addEventListener('contextmenu', this.onContextMenu);
    window.addEventListener('pointermove', this.onPointerMove);
    window.addEventListener('pointerup', this.onPointerUp);
    this.domElement.addEventListener('wheel', this.onWheel, { passive: false });
    window.addEventListener('keydown', this.onKeyDown);
    window.addEventListener('keyup', this.onKeyUp);
    this.updateQuat();
  }

  public setEnabled(enabled: boolean): void {
    this.dragEnabled = enabled;
    if (!enabled) this.dragMode = 'none';
  }

  public getOrbitTarget(): SelectableTarget | null {
    return this.orbitTarget;
  }

  public clearOrbitLock(): void {
    this.orbitTarget = null;
    this.flyAnim = null;
  }

  private getTargetCosmosPos(cosmos: CosmosEngine, target: SelectableTarget): Vec3D | null {
    if (target.kind === 'region' && target.regionId) {
      const r = cosmos.getRegion(target.regionId);
      return r ? { ...r.origin } : null;
    }
    if (target.kind === 'nebula' && target.nebulaId) {
      const n = cosmos.nebulae.find((x) => x.id === target.nebulaId);
      return n ? { ...n.origin } : null;
    }
    if (target.kind === 'cluster' && target.clusterId) {
      const c = cosmos.clusters.find((x) => x.id === target.clusterId);
      return c ? { ...c.origin } : null;
    }
    if (target.kind === 'exotic' && target.exoticId) {
      const ex = cosmos.exotics.find((x) => x.id === target.exoticId);
      return ex ? { ...ex.origin } : null;
    }
    if (target.kind === 'galaxy' && target.galaxyId) {
      const g = cosmos.galaxies.find((x) => x.id === target.galaxyId);
      if (!g) return null;
      const mw = cosmos.galaxies[0]?.origin ?? { x: 0, y: 0, z: -2900 };
      return {
        x: mw.x + (g.origin.x - mw.x) * cosmos.cosmologyScale,
        y: mw.y + (g.origin.y - mw.y) * cosmos.cosmologyScale,
        z: mw.z + (g.origin.z - mw.z) * cosmos.cosmologyScale,
      };
    }
    if (target.kind === 'body' && target.regionId && target.bodyId) {
      const r = cosmos.getRegion(target.regionId);
      const b = r?.world.bodies.find((x) => x.alive && x.id === target.bodyId);
      if (r && b) return cosmos.getBodyCosmosPos(r, b);
    }
    return null;
  }

  private getIdealApproachDist(cosmos: CosmosEngine, target: SelectableTarget): number {
    if (target.kind === 'galaxy' && target.galaxyId) {
      const g = cosmos.galaxies.find((x) => x.id === target.galaxyId);
      return g ? g.radius * 1.4 : 8000;
    }
    if (target.kind === 'nebula' && target.nebulaId) {
      const n = cosmos.nebulae.find((x) => x.id === target.nebulaId);
      return n ? n.radius * 1.55 : 220;
    }
    if (target.kind === 'cluster' && target.clusterId) {
      const c = cosmos.clusters.find((x) => x.id === target.clusterId);
      return c ? c.radius * 1.6 : 240;
    }
    if (target.kind === 'exotic' && target.exoticId) {
      const ex = cosmos.exotics.find((x) => x.id === target.exoticId);
      if (!ex) return 45;
      if (ex.kind === 'quasar') return ex.radius * 4.2;
      if (ex.kind === 'gw_merger') return 58;
      if (ex.kind === 'kilonova') return 48;
      if (ex.kind === 'tde') return 42;
      if (ex.kind === 'proto_disk') return 46;
      if (ex.kind === 'dark_nebula') return ex.radius * 1.9;
      if (ex.kind === 'einstein_cluster') return ex.radius * 1.95;
      return ex.radius * 6.5;
    }
    if (target.kind === 'region' && target.regionId) {
      const r = cosmos.getRegion(target.regionId);
      if (!r) return 45;
      return Math.hypot(r.approachOffset.x, r.approachOffset.y, r.approachOffset.z);
    }
    if (target.kind === 'body' && target.regionId && target.bodyId) {
      const r = cosmos.getRegion(target.regionId);
      const b = r?.world.bodies.find((x) => x.alive && x.id === target.bodyId);
      if (b) {
        const isBH = b.kind === 'black_hole' || b.kind === 'smbh';
        return isBH ? Math.max(18, b.visualRadius * 14.5) : Math.max(b.visualRadius * 1.45, b.visualRadius * 5.8);
      }
    }
    return 25;
  }

  public flyTo(cosmos: CosmosEngine, target: SelectableTarget): void {
    const goalPos = this.getTargetCosmosPos(cosmos, target);
    if (!goalPos) return;
    const goalDist = this.getIdealApproachDist(cosmos, target);
    const curDist = Math.hypot(this.pos.x - goalPos.x, this.pos.y - goalPos.y, this.pos.z - goalPos.z);

    this.orbitTarget = target;
    this.targetOrbitDist = goalDist;
    this.targetOrbitPitch = target.kind === 'galaxy' ? 0.56 : target.kind === 'nebula' ? 0.22 : target.kind === 'body' ? 0.24 : 0.28;
    const duration = Math.min(2.8, Math.max(0.85, Math.log10(Math.max(curDist, 10)) * 0.55));

    this.flyAnim = { startPos: { ...this.pos }, goalTarget: target, goalDist, t: 0, duration };
  }

  public resetToSolarHero(): void {
    this.orbitTarget = { kind: 'region', regionId: 'solar_system' };
    this.orbitDist = 84;
    this.targetOrbitDist = 84;
    this.orbitYaw = -0.4;
    this.targetOrbitYaw = -0.4;
    this.orbitPitch = 0.31;
    this.targetOrbitPitch = 0.31;
    this.flyAnim = null;
    this.pos = { x: -32, y: 26, z: 74 };
  }

  private onContextMenu = (e: MouseEvent): void => {
    e.preventDefault();
  };

  private onPointerDown = (e: PointerEvent): void => {
    if (!this.dragEnabled) return;
    this.lastPtr = { x: e.clientX, y: e.clientY };
    if (e.button === 2) {
      // Right-click drag: instant 3D free-look anywhere in space!
      this.dragMode = 'right';
      this.orbitTarget = null;
      this.flyAnim = null;
    } else if (e.button === 1 || (e.button === 0 && e.shiftKey)) {
      this.dragMode = 'pan';
      this.orbitTarget = null;
      this.flyAnim = null;
    } else if (e.button === 0) {
      this.dragMode = 'left';
    }
  };

  private onPointerMove = (e: PointerEvent): void => {
    if (this.dragMode === 'none' || !this.dragEnabled) return;
    const dx = e.clientX - this.lastPtr.x;
    const dy = e.clientY - this.lastPtr.y;
    this.lastPtr = { x: e.clientX, y: e.clientY };

    if (this.dragMode === 'pan') {
      const panSpeed = this.currentAdaptiveBaseSpeed() * 0.0028;
      this.rightVec.set(1, 0, 0).applyQuaternion(this.quat);
      this.upVec.set(0, 1, 0).applyQuaternion(this.quat);
      this.pos.x += (-this.rightVec.x * dx + this.upVec.x * dy) * panSpeed;
      this.pos.y += (-this.rightVec.y * dx + this.upVec.y * dy) * panSpeed;
      this.pos.z += (-this.rightVec.z * dx + this.upVec.z * dy) * panSpeed;
      return;
    }

    if (this.dragMode === 'left' && this.orbitTarget) {
      this.targetOrbitYaw -= dx * 0.0056;
      this.targetOrbitPitch = Math.max(-1.48, Math.min(1.48, this.targetOrbitPitch + dy * 0.0056));
    } else {
      // Free-look 3D rotation
      this.yaw -= dx * 0.0045;
      this.pitch = Math.max(-1.52, Math.min(1.52, this.pitch - dy * 0.0045));
      this.updateQuat();
    }
  };

  private onPointerUp = (): void => {
    this.dragMode = 'none';
  };

  private onWheel = (e: WheelEvent): void => {
    e.preventDefault();
    const factor = Math.exp(Math.sign(e.deltaY) * Math.min(Math.abs(e.deltaY), 180) * 0.0024);
    if (this.orbitTarget) {
      this.flyAnim = null;
      this.targetOrbitDist = Math.max(0.45, Math.min(62000, this.targetOrbitDist * factor));
    } else {
      // Free-flight scroll thrusts smoothly forward/back along your 3D gaze!
      this.forwardVec.set(0, 0, -1).applyQuaternion(this.quat);
      const step = Math.max(1.2, this.currentAdaptiveBaseSpeed() * 0.22) * (e.deltaY < 0 ? 1 : -1);
      this.pos.x += this.forwardVec.x * step;
      this.pos.y += this.forwardVec.y * step;
      this.pos.z += this.forwardVec.z * step;
    }
  };

  private onKeyDown = (e: KeyboardEvent): void => {
    if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return;
    this.keys.add(e.code);
  };

  private onKeyUp = (e: KeyboardEvent): void => {
    this.keys.delete(e.code);
  };

  private currentAdaptiveBaseSpeed(): number {
    return Math.max(1.6, this.lastNearestDist * 0.78);
  }

  private updateQuat(): void {
    this.euler.set(this.pitch, this.yaw, 0, 'YXZ');
    this.quat.setFromEuler(this.euler);
  }

  public update(dt: number, cosmos: CosmosEngine): void {
    const prevPos = { ...this.pos };

    let minD = Infinity;
    for (const r of cosmos.regions) {
      const d = Math.hypot(this.pos.x - r.origin.x, this.pos.y - r.origin.y, this.pos.z - r.origin.z);
      if (d < minD) minD = d;
    }
    for (const n of cosmos.nebulae) {
      const d = Math.hypot(this.pos.x - n.origin.x, this.pos.y - n.origin.y, this.pos.z - n.origin.z);
      if (d < minD) minD = d;
    }
    for (const c of cosmos.clusters) {
      const d = Math.hypot(this.pos.x - c.origin.x, this.pos.y - c.origin.y, this.pos.z - c.origin.z);
      if (d < minD) minD = d;
    }
    for (const ex of cosmos.exotics) {
      const d = Math.hypot(this.pos.x - ex.origin.x, this.pos.y - ex.origin.y, this.pos.z - ex.origin.z);
      if (d < minD) minD = d;
    }
    for (const g of cosmos.galaxies) {
      const d = Math.hypot(this.pos.x - g.origin.x, this.pos.y - g.origin.y, this.pos.z - g.origin.z);
      if (d < minD) minD = d;
    }
    this.lastNearestDist = minD;

    let fwd = (this.keys.has('KeyW') || this.keys.has('ArrowUp') ? 1 : 0) -
              (this.keys.has('KeyS') || this.keys.has('ArrowDown') ? 1 : 0);
    let strafe = (this.keys.has('KeyD') || this.keys.has('ArrowRight') ? 1 : 0) -
                 (this.keys.has('KeyA') || this.keys.has('ArrowLeft') ? 1 : 0);
    const elev = (this.keys.has('KeyE') ? 1 : 0) - (this.keys.has('KeyQ') ? 1 : 0);

    // Optional Gamepad 6-DOF flight
    const gp = navigator.getGamepads?.()[0];
    if (gp) {
      if (Math.abs(gp.axes[1]) > 0.14) fwd -= gp.axes[1];
      if (Math.abs(gp.axes[0]) > 0.14) strafe += gp.axes[0];
      if (Math.abs(gp.axes[2]) > 0.14) { this.yaw -= gp.axes[2] * 1.6 * dt; this.updateQuat(); }
      if (Math.abs(gp.axes[3]) > 0.14) { this.pitch = Math.max(-1.52, Math.min(1.52, this.pitch - gp.axes[3] * 1.4 * dt)); this.updateQuat(); }
    }

    if (fwd !== 0 || strafe !== 0 || elev !== 0) {
      this.orbitTarget = null;
      this.flyAnim = null;
      const boost = this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') ? 4.4 : 1.0;
      const speed = this.currentAdaptiveBaseSpeed() * boost;
      this.forwardVec.set(0, 0, -1).applyQuaternion(this.quat);
      this.rightVec.set(1, 0, 0).applyQuaternion(this.quat);
      this.pos.x += (this.forwardVec.x * fwd + this.rightVec.x * strafe + this.worldUp.x * elev) * speed * dt;
      this.pos.y += (this.forwardVec.y * fwd + this.rightVec.y * strafe + this.worldUp.y * elev) * speed * dt;
      this.pos.z += (this.forwardVec.z * fwd + this.rightVec.z * strafe + this.worldUp.z * elev) * speed * dt;
    }

    if (this.flyAnim) {
      this.flyAnim.t += dt / this.flyAnim.duration;
      const targetPos = this.getTargetCosmosPos(cosmos, this.flyAnim.goalTarget);
      if (!targetPos) {
        this.flyAnim = null;
      } else {
        const u = Math.min(1, this.flyAnim.t);
        const ease = u < 0.5 ? 4 * u * u * u : 1 - Math.pow(-2 * u + 2, 3) / 2;
        const cp = Math.cos(this.targetOrbitPitch);
        const goalCam: Vec3D = {
          x: targetPos.x + Math.sin(this.targetOrbitYaw) * cp * this.flyAnim.goalDist,
          y: targetPos.y + Math.sin(this.targetOrbitPitch) * this.flyAnim.goalDist,
          z: targetPos.z + Math.cos(this.targetOrbitYaw) * cp * this.flyAnim.goalDist,
        };
        this.pos.x = this.flyAnim.startPos.x + (goalCam.x - this.flyAnim.startPos.x) * ease;
        this.pos.y = this.flyAnim.startPos.y + (goalCam.y - this.flyAnim.startPos.y) * ease;
        this.pos.z = this.flyAnim.startPos.z + (goalCam.z - this.flyAnim.startPos.z) * ease;

        const lookDir = new THREE.Vector3(targetPos.x - this.pos.x, targetPos.y - this.pos.y, targetPos.z - this.pos.z).normalize();
        const desiredYaw = Math.atan2(-lookDir.x, -lookDir.z);
        const desiredPitch = Math.asin(Math.max(-1, Math.min(1, lookDir.y)));
        let yawDiff = desiredYaw - this.yaw;
        while (yawDiff > Math.PI) yawDiff -= Math.PI * 2;
        while (yawDiff < -Math.PI) yawDiff += Math.PI * 2;
        this.yaw += yawDiff * Math.min(1, dt * 8);
        this.pitch += (desiredPitch - this.pitch) * Math.min(1, dt * 8);
        this.updateQuat();

        if (u >= 1) {
          this.flyAnim = null;
          this.orbitDist = this.targetOrbitDist;
          this.orbitYaw = this.targetOrbitYaw;
          this.orbitPitch = this.targetOrbitPitch;
        }
      }
    } else if (this.orbitTarget) {
      const targetPos = this.getTargetCosmosPos(cosmos, this.orbitTarget);
      if (targetPos) {
        const damp = 1 - Math.exp(-dt * 9.0);
        this.orbitDist += (this.targetOrbitDist - this.orbitDist) * damp;
        this.orbitYaw += (this.targetOrbitYaw - this.orbitYaw) * damp;
        this.orbitPitch += (this.targetOrbitPitch - this.orbitPitch) * damp;
        const cp = Math.cos(this.orbitPitch);
        this.pos.x = targetPos.x + Math.sin(this.orbitYaw) * cp * this.orbitDist;
        this.pos.y = targetPos.y + Math.sin(this.orbitPitch) * this.orbitDist;
        this.pos.z = targetPos.z + Math.cos(this.orbitYaw) * cp * this.orbitDist;
        const lookDir = new THREE.Vector3(targetPos.x - this.pos.x, targetPos.y - this.pos.y, targetPos.z - this.pos.z).normalize();
        this.yaw = Math.atan2(-lookDir.x, -lookDir.z);
        this.pitch = Math.asin(Math.max(-1, Math.min(1, lookDir.y)));
        this.updateQuat();
      } else {
        this.orbitTarget = null;
      }
    }

    const dMove = Math.hypot(this.pos.x - prevPos.x, this.pos.y - prevPos.y, this.pos.z - prevPos.z);
    this.currentSpeed = dt > 1e-4 ? dMove / dt : 0;
  }

  public dispose(): void {
    this.domElement.removeEventListener('pointerdown', this.onPointerDown);
    this.domElement.removeEventListener('contextmenu', this.onContextMenu);
    window.removeEventListener('pointermove', this.onPointerMove);
    window.removeEventListener('pointerup', this.onPointerUp);
    this.domElement.removeEventListener('wheel', this.onWheel);
    window.removeEventListener('keydown', this.onKeyDown);
    window.removeEventListener('keyup', this.onKeyUp);
  }
}
