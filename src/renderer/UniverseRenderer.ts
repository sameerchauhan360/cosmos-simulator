import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import type { SimulationWorld } from '../engine/SimulationWorld.ts';
import type { Body } from '../engine/types.ts';
import { getG } from '../engine/units.ts';
import { createRaymarchedBlackHoleMaterial } from './blackHoleShader.ts';
import {
  createAtmosphereMaterial,
  createCoronaMaterial,
  createEarthLikeMaterial,
  createGalaxyPointsMaterial,
  createNebulaPointsMaterial,
  createRingShadowMaterial,
  createSkyboxMaterial,
  createStarMaterial,
} from './shaders.ts';
import {
  getNebulaPuffTexture,
  getPlanetTextures,
  getPlanetaryRingTexture,
  getStarFlareTexture,
  getStarGlowTexture,
  type PlanetTextureKind,
} from './textures.ts';

export interface VisualOverlayOptions {
  showTrails: boolean;
  showGravityGrid: boolean;
  showHabitableZone: boolean;
  showVelocityVectors: boolean;
  showLabels: boolean;
  bloomStrength: number;
}

interface BodyVisualEntry {
  group: THREE.Group;
  coreMesh: THREE.Mesh; // Pickable mesh
  spinMesh?: THREE.Mesh; // Planet surface mesh (rotates around obliquity axis)
  cloudMesh?: THREE.Mesh; // Earth cloud shell
  ringMesh?: THREE.Mesh;
  atmoMesh?: THREE.Mesh;
  bhMesh?: THREE.Mesh; // Raymarched BackSide bounding sphere
  extraMeshes: THREE.Object3D[];
  trailLine?: THREE.Line;
  velLine?: THREE.Line;
  kindSnapshot: string;
  colorSnapshot: string;
  isGalacticCore: boolean;
}

interface GalaxyPointOffset {
  ox: number;
  oy: number;
  oz: number;
  size: number;
  r: number;
  g: number;
  b: number;
  alpha: number;
}

function resolvePlanetTextureKind(body: Body): PlanetTextureKind {
  const n = body.name.toLowerCase();
  if (n.includes('earth')) return 'earth';
  if (n.includes('mars')) return 'mars';
  if (n.includes('venus')) return 'venus';
  if (n.includes('mercury')) return 'mercury';
  if (n.includes('moon') || n.includes('luna')) return 'moon';
  if (n.includes('jupiter')) return 'jupiter';
  if (n.includes('saturn')) return 'saturn';
  if (n.includes('uranus')) return 'uranus';
  if (n.includes('neptune')) return 'neptune';
  if (n.includes('pluto')) return 'pluto';
  if (n.includes('trappist-1b') || n.includes('trappist-1c')) return 'exo_lava';
  if (n.includes('trappist-1e') || n.includes('trappist-1f') || n.includes('tatooine')) return 'exo_ocean';
  if (n.includes('trappist-1g') || n.includes('trappist-1h')) return 'exo_ice';
  if (body.kind === 'gas_giant') return 'generic_gas';
  return 'generic_rocky';
}

function seededRand(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export class UniverseRenderer {
  private container: HTMLElement;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private renderer: THREE.WebGLRenderer;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  public controls: OrbitControls;

  private bodyVisuals = new Map<string, BodyVisualEntry>();

  // Particle systems (Galactic starlight + nebula clouds + asteroid micro-dust)
  private starPoints: THREE.Points | null = null;
  private nebulaPoints: THREE.Points | null = null;
  private starOffsetsCache = new Map<string, GalaxyPointOffset[]>();
  private lastParticleSignature = '';

  private gravityGridMesh: THREE.Mesh | null = null;
  private gravityGridBasePos: Float32Array | null = null;
  private habitableZoneGroup: THREE.Group;
  private selectionRing: THREE.Mesh;
  private slingshotGroup: THREE.Group;
  private slingshotLine: THREE.Line;
  private slingshotGhost: THREE.Mesh;

  private labelLayer: HTMLElement;
  private labelElements = new Map<string, HTMLButtonElement>();

  private sphereGeo = new THREE.SphereGeometry(1, 64, 48);
  private bhSphereGeo = new THREE.SphereGeometry(14.0, 48, 36);
  private lowPickGeo = new THREE.SphereGeometry(1.15, 16, 12);

  private raycaster = new THREE.Raycaster();
  private pointerNDC = new THREE.Vector2();
  private eclipticPlane = new THREE.Plane(new THREE.Vector3(0, 1, 0), 0);

  private selectedBodyId: string | null = null;
  private followedBodyId: string | null = null;
  private prevFollowPos: THREE.Vector3 | null = null;

  private clock = new THREE.Clock();
  public overlays: VisualOverlayOptions = {
    showTrails: true,
    showGravityGrid: false,
    showHabitableZone: false,
    showVelocityVectors: false,
    showLabels: false, // Clean unobstructed cinematic space view by default!
    bloomStrength: 0.44,
  };

  constructor(container: HTMLElement, labelLayer: HTMLElement) {
    this.container = container;
    this.labelLayer = labelLayer;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#010204');

    const w = Math.max(container.clientWidth, 1);
    const h = Math.max(container.clientHeight, 1);
    this.camera = new THREE.PerspectiveCamera(44, w / h, 0.05, 12000);
    this.camera.position.set(0, 18, 52);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.04;
    container.appendChild(this.renderer.domElement);

    // High-threshold HDR bloom: sharp planets, crisp stars, luminous photon rings!
    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.44, 0.54, 0.88);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());

    this.controls = new OrbitControls(this.camera, this.renderer.domElement);
    this.controls.enableDamping = true;
    this.controls.dampingFactor = 0.055;
    this.controls.rotateSpeed = 0.65;
    this.controls.zoomSpeed = 0.85;
    this.controls.minDistance = 0.4;
    this.controls.maxDistance = 1600;

    this.buildDeepSpaceSkybox();
    this.buildBackgroundStars();
    this.buildGravityGrid();

    this.habitableZoneGroup = new THREE.Group();
    this.habitableZoneGroup.visible = false;
    this.scene.add(this.habitableZoneGroup);

    // Ultra-delicate selection ring
    const selGeo = new THREE.RingGeometry(1.42, 1.47, 72);
    selGeo.rotateX(-Math.PI / 2);
    const selMat = new THREE.MeshBasicMaterial({
      color: '#7dd3fc',
      side: THREE.DoubleSide,
      transparent: true,
      opacity: 0.65,
      depthWrite: false,
    });
    this.selectionRing = new THREE.Mesh(selGeo, selMat);
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    // Slingshot spawner preview
    this.slingshotGroup = new THREE.Group();
    this.slingshotGroup.visible = false;
    const sLineGeo = new THREE.BufferGeometry().setFromPoints([
      new THREE.Vector3(),
      new THREE.Vector3(1, 0, 0),
    ]);
    this.slingshotLine = new THREE.Line(
      sLineGeo,
      new THREE.LineBasicMaterial({ color: '#6ee7b7', transparent: true, opacity: 0.9 }),
    );
    this.slingshotGhost = new THREE.Mesh(
      this.lowPickGeo,
      new THREE.MeshBasicMaterial({ color: '#6ee7b7', wireframe: true, transparent: true, opacity: 0.5 }),
    );
    this.slingshotGhost.scale.setScalar(0.32);
    this.slingshotGroup.add(this.slingshotLine, this.slingshotGhost);
    this.scene.add(this.slingshotGroup);
  }

  private buildDeepSpaceSkybox(): void {
    const skyGeo = new THREE.SphereGeometry(4200, 48, 32);
    const skyMesh = new THREE.Mesh(skyGeo, createSkyboxMaterial());
    skyMesh.frustumCulled = false;
    this.scene.add(skyMesh);
  }

  private buildBackgroundStars(): void {
    const count = 8200;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);
    const rng = seededRand(133742);
    const c = new THREE.Color();

    // Rotate galactic band to match skybox shader tilt (~0.55 rad around X)
    const ca = Math.cos(-0.55);
    const sa = Math.sin(-0.55);

    for (let i = 0; i < count; i++) {
      const inBand = i < 4200;
      const u = rng() * Math.PI * 2;
      const lat = inBand
        ? ((rng() + rng() + rng()) / 3 - 0.5) * 0.62
        : Math.acos(2 * rng() - 1) - Math.PI / 2;
      const rad = 2800 + rng() * 1100;

      const x0 = rad * Math.cos(lat) * Math.cos(u);
      const y0 = rad * Math.sin(lat);
      const z0 = rad * Math.cos(lat) * Math.sin(u);

      positions[i * 3] = x0;
      positions[i * 3 + 1] = y0 * ca - z0 * sa;
      positions[i * 3 + 2] = y0 * sa + z0 * ca;

      // Realistic stellar spectral distribution (mostly cool F/G/K/M, rare bright O/B)
      const tempRoll = rng();
      if (tempRoll < 0.14) c.set('#a8cfff');       // B/A blue-white
      else if (tempRoll < 0.55) c.set('#f8faff');  // F/A crisp white
      else if (tempRoll < 0.80) c.set('#ffe4b8');  // G/K warm cream
      else c.set('#ffb884');                       // K/M amber

      // Realistic power-law magnitude distribution (many faint, few brilliant)
      const mag = Math.pow(rng(), 3.6);
      const brightness = 0.25 + mag * 1.15;
      colors[i * 3] = c.r * brightness;
      colors[i * 3 + 1] = c.g * brightness;
      colors[i * 3 + 2] = c.b * brightness;

      sizes[i] = 0.45 + mag * 2.1;
      alphas[i] = inBand ? 0.35 + mag * 0.65 : 0.25 + mag * 0.72;
    }

    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));

    const pts = new THREE.Points(geo, createGalaxyPointsMaterial(1.5, true));
    pts.frustumCulled = false;
    this.scene.add(pts);
  }

  private buildGravityGrid(): void {
    const size = 140;
    const segs = 68;
    const geo = new THREE.PlaneGeometry(size, size, segs, segs);
    geo.rotateX(-Math.PI / 2);

    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    this.gravityGridBasePos = new Float32Array(posAttr.array.length);
    this.gravityGridBasePos.set(posAttr.array);

    const colors = new Float32Array(posAttr.count * 3);
    geo.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const mat = new THREE.MeshBasicMaterial({
      vertexColors: true,
      wireframe: true,
      transparent: true,
      opacity: 0.22,
      depthWrite: false,
    });

    this.gravityGridMesh = new THREE.Mesh(geo, mat);
    this.gravityGridMesh.position.y = -3.0;
    this.gravityGridMesh.visible = false;
    this.scene.add(this.gravityGridMesh);
  }

  public resize(): void {
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
  }

  public clearScene(): void {
    for (const entry of this.bodyVisuals.values()) {
      this.scene.remove(entry.group);
      if (entry.trailLine) {
        entry.trailLine.geometry.dispose();
        this.scene.remove(entry.trailLine);
      }
      if (entry.velLine) {
        entry.velLine.geometry.dispose();
        this.scene.remove(entry.velLine);
      }
    }
    this.bodyVisuals.clear();

    if (this.starPoints) {
      this.starPoints.geometry.dispose();
      this.scene.remove(this.starPoints);
      this.starPoints = null;
    }
    if (this.nebulaPoints) {
      this.nebulaPoints.geometry.dispose();
      this.scene.remove(this.nebulaPoints);
      this.nebulaPoints = null;
    }
    this.starOffsetsCache.clear();
    this.lastParticleSignature = '';

    for (const el of this.labelElements.values()) {
      el.remove();
    }
    this.labelElements.clear();

    this.selectedBodyId = null;
    this.followedBodyId = null;
    this.prevFollowPos = null;
    this.selectionRing.visible = false;
  }

  /** Dramatic, cinema-composed opening shot per cosmic preset */
  public setCameraPose(pos: [number, number, number], target: [number, number, number] = [0, 0, 0]): void {
    this.controls.target.set(target[0], target[1], target[2]);
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.controls.update();
  }

  public setCameraDistance(dist: number): void {
    this.controls.target.set(0, 0, 0);
    this.camera.position.set(dist * 0.25, dist * 0.28, dist * 0.92);
    this.controls.update();
  }

  public setSelectedBody(id: string | null): void {
    this.selectedBodyId = id;
  }

  public setFollowedBody(id: string | null, world?: SimulationWorld): void {
    this.followedBodyId = id;
    this.prevFollowPos = null;
    if (id && world) {
      const b = world.bodies.find((x) => x.id === id);
      if (b) {
        const s = world.config.sceneScale;
        const targetPos = new THREE.Vector3(b.x * s, b.y * s, b.z * s);
        const offset = this.camera.position.clone().sub(this.controls.target);
        const isBH = b.kind === 'black_hole' || b.kind === 'smbh';
        const idealDist = isBH && world.config.units !== 'kpc_myr_msun'
          ? Math.max(9.5, b.visualRadius * 11.5)
          : Math.max(1.8, b.visualRadius * 6.5);
        offset.normalize().multiplyScalar(idealDist);
        // Subtle cinematic grazing elevation when snapping onto a body
        offset.y = Math.max(Math.abs(offset.y) * 0.5, idealDist * 0.22);
        this.controls.target.copy(targetPos);
        this.camera.position.copy(targetPos).add(offset);
        this.prevFollowPos = targetPos.clone();
      }
    }
  }

  public getFollowedBodyId(): string | null {
    return this.followedBodyId;
  }

  public screenToEcliptic(clientX: number, clientY: number): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(this.eclipticPlane, out);
  }

  public pickBodyAt(clientX: number, clientY: number): string | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);

    const targets: THREE.Object3D[] = [];
    for (const entry of this.bodyVisuals.values()) {
      targets.push(entry.coreMesh);
    }
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length > 0) {
      return (hits[0].object.userData.bodyId as string) ?? null;
    }
    return null;
  }

  public updateSlingshotPreview(start: THREE.Vector3 | null, end: THREE.Vector3 | null): void {
    if (!start) {
      this.slingshotGroup.visible = false;
      return;
    }
    this.slingshotGroup.visible = true;
    this.slingshotGhost.position.copy(start);
    const targetEnd = end ?? start;
    const posAttr = this.slingshotLine.geometry.attributes.position as THREE.BufferAttribute;
    posAttr.setXYZ(0, start.x, start.y, start.z);
    posAttr.setXYZ(1, targetEnd.x, targetEnd.y, targetEnd.z);
    posAttr.needsUpdate = true;
  }

  private createBodyVisual(body: Body, isGalacticScale: boolean): BodyVisualEntry {
    const group = new THREE.Group();
    const extraMeshes: THREE.Object3D[] = [];
    let coreMesh: THREE.Mesh;
    let spinMesh: THREE.Mesh | undefined;
    let cloudMesh: THREE.Mesh | undefined;
    let ringMesh: THREE.Mesh | undefined;
    let atmoMesh: THREE.Mesh | undefined;
    let bhMesh: THREE.Mesh | undefined;

    const isBH = body.kind === 'black_hole' || body.kind === 'smbh';
    const isStar =
      body.kind === 'star' ||
      body.kind === 'red_giant' ||
      body.kind === 'white_dwarf' ||
      body.kind === 'neutron_star';

    const isGalacticCore = isBH && isGalacticScale;

    if (isGalacticCore) {
      // Luminous Hubble-style golden galactic bulge nucleus (NO giant black sphere covering the galaxy!)
      coreMesh = new THREE.Mesh(
        this.lowPickGeo,
        new THREE.MeshBasicMaterial({ color: '#fff3d6', transparent: true, opacity: 0.01 }),
      );
      const bulgeSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: getStarGlowTexture(),
          color: '#ffe2ad',
          transparent: true,
          opacity: 0.92,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      bulgeSprite.scale.setScalar(16.0);
      group.add(bulgeSprite);
      extraMeshes.push(bulgeSprite);

      const coreTight = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: getStarGlowTexture(),
          color: '#ffffff',
          transparent: true,
          opacity: 0.95,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      coreTight.scale.setScalar(5.8);
      group.add(coreTight);
      extraMeshes.push(coreTight);
    } else if (isBH) {
      // Invisible pickable sphere matching event horizon size
      coreMesh = new THREE.Mesh(
        this.lowPickGeo,
        new THREE.MeshBasicMaterial({ visible: false }),
      );

      // True GPU Ray-marched Schwarzschild Black Hole with lensed double-arched disk!
      const bhMat = createRaymarchedBlackHoleMaterial();
      bhMat.uniforms.uRs.value = body.visualRadius;
      // Subtle Gargantua inclination (~9° tilt)
      const tiltEuler = new THREE.Euler(0.16, 0, -0.08);
      const tiltMat4 = new THREE.Matrix4().makeRotationFromEuler(tiltEuler);
      const tiltMat3 = new THREE.Matrix3().setFromMatrix4(tiltMat4).transpose();
      bhMat.uniforms.uDiskTilt.value.copy(tiltMat3);

      bhMesh = new THREE.Mesh(this.bhSphereGeo, bhMat);
      bhMesh.renderOrder = 2;
      group.add(bhMesh);
      extraMeshes.push(bhMesh);
    } else if (isStar) {
      const starMat = createStarMaterial(body.color);
      if (body.kind === 'white_dwarf' || body.kind === 'neutron_star') {
        starMat.uniforms.uIntensity.value = 2.4;
      }
      coreMesh = new THREE.Mesh(this.sphereGeo, starMat);

      // Volumetric gaseous corona shell
      const corona = new THREE.Mesh(this.sphereGeo, createCoronaMaterial(body.color));
      corona.scale.setScalar(1.38);
      group.add(corona);
      extraMeshes.push(corona);

      // Soft HDR Airy glow sprite
      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: getStarGlowTexture(),
          color: body.color,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      glow.scale.setScalar(body.kind === 'neutron_star' ? 7.5 : 8.8);
      group.add(glow);
      extraMeshes.push(glow);

      // Subtle optical diffraction flare
      const flare = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: getStarFlareTexture(),
          color: body.color,
          transparent: true,
          opacity: body.kind === 'red_giant' ? 0.35 : 0.42,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      flare.scale.setScalar(13.5);
      group.add(flare);
      extraMeshes.push(flare);

      // Real PointLight (zero-decay / subtle falloff so outer planets still catch crisp solar terminators!)
      const light = new THREE.PointLight('#fff6ea', 1.6, 0, 0);
      group.add(light);
      extraMeshes.push(light);

      // Relativistic pulsar jets for Neutron Stars
      if (body.kind === 'neutron_star') {
        const beamGeo = new THREE.ConeGeometry(0.16, 12.0, 20, 1, true);
        const beamMat = new THREE.MeshBasicMaterial({
          color: '#7dd3fc',
          transparent: true,
          opacity: 0.42,
          blending: THREE.AdditiveBlending,
          side: THREE.DoubleSide,
          depthWrite: false,
        });
        const topBeam = new THREE.Mesh(beamGeo, beamMat);
        topBeam.position.y = 6.0;
        topBeam.rotation.x = Math.PI;
        const botBeam = new THREE.Mesh(beamGeo, beamMat);
        botBeam.position.y = -6.0;
        const pulsarRig = new THREE.Group();
        pulsarRig.rotation.z = 0.48;
        pulsarRig.add(topBeam, botBeam);
        pulsarRig.userData.isPulsar = true;
        group.add(pulsarRig);
        extraMeshes.push(pulsarRig);
      }
    } else {
      // Photorealistic procedural PBR planet!
      const pKind = resolvePlanetTextureKind(body);
      const texSeed = Math.abs(body.name.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7)) % 997;
      const pTex = getPlanetTextures(pKind, body.color, texSeed);

      const planetMat = createEarthLikeMaterial({
        map: pTex.map,
        roughnessMap: pTex.roughnessMap,
        nightMap: pTex.nightMap,
        atmosphereColor: pTex.atmosphereColor,
        atmoStrength: pTex.atmosphereIntensity,
      });

      coreMesh = new THREE.Mesh(this.sphereGeo, planetMat);
      spinMesh = coreMesh;
      if (body.obliquity) {
        coreMesh.rotation.z = body.obliquity;
      }

      // Separate swirling cloud deck sphere (Earth!)
      if (pTex.cloudsMap) {
        const cMat = new THREE.MeshLambertMaterial({
          map: pTex.cloudsMap,
          transparent: true,
          opacity: 0.88,
          depthWrite: false,
        });
        cloudMesh = new THREE.Mesh(this.sphereGeo, cMat);
        cloudMesh.scale.setScalar(1.018);
        if (body.obliquity) cloudMesh.rotation.z = body.obliquity;
        group.add(cloudMesh);
        extraMeshes.push(cloudMesh);
      }

      // Rayleigh atmospheric scattering shell
      if (pTex.atmosphereIntensity > 0.05) {
        const aMat = createAtmosphereMaterial(pTex.atmosphereColor, pTex.atmosphereIntensity);
        atmoMesh = new THREE.Mesh(this.sphereGeo, aMat);
        atmoMesh.scale.setScalar(1.095);
        group.add(atmoMesh);
        extraMeshes.push(atmoMesh);
      }

      // Photorealistic rings with Cassini division & real planet shadow casting!
      if (body.hasRings) {
        const inner = body.ringInner ?? 1.32;
        const outer = body.ringOuter ?? 2.38;
        const ringVariant =
          body.name.toLowerCase().includes('uranus')
            ? 'uranus'
            : body.name.toLowerCase().includes('kepler')
              ? 'violet'
              : 'saturn';
        const ringGeo = new THREE.RingGeometry(inner, outer, 128, 2);
        ringGeo.rotateX(-Math.PI / 2);
        const rMat = createRingShadowMaterial(
          getPlanetaryRingTexture(ringVariant),
          inner,
          outer,
          body.visualRadius,
        );
        ringMesh = new THREE.Mesh(ringGeo, rMat);
        ringMesh.rotation.z = body.obliquity ?? 0.45;
        group.add(ringMesh);
        extraMeshes.push(ringMesh);
      }
    }

    coreMesh.userData.bodyId = body.id;
    group.add(coreMesh);
    this.scene.add(group);

    // Whisper-thin astronomical orbit trail line (never chunky neon ribbons!)
    let trailLine: THREE.Line | undefined;
    if (!body.isTestParticle && !isGalacticCore) {
      const trailGeo = new THREE.BufferGeometry();
      const maxPts = 180;
      trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxPts * 3), 3));
      trailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(maxPts * 3), 3));
      trailGeo.setDrawRange(0, 0);
      const trailMat = new THREE.LineBasicMaterial({
        vertexColors: true,
        transparent: true,
        opacity: 0.36,
        depthWrite: false,
      });
      trailLine = new THREE.Line(trailGeo, trailMat);
      trailLine.frustumCulled = false;
      this.scene.add(trailLine);
    }

    let velLine: THREE.Line | undefined;
    if (!body.isTestParticle) {
      const vGeo = new THREE.BufferGeometry().setFromPoints([
        new THREE.Vector3(),
        new THREE.Vector3(0, 0, 1),
      ]);
      const vMat = new THREE.LineBasicMaterial({
        color: '#67e8f9',
        transparent: true,
        opacity: 0.72,
      });
      velLine = new THREE.Line(vGeo, vMat);
      velLine.visible = false;
      velLine.frustumCulled = false;
      this.scene.add(velLine);
    }

    return {
      group,
      coreMesh,
      spinMesh,
      cloudMesh,
      ringMesh,
      atmoMesh,
      bhMesh,
      extraMeshes,
      trailLine,
      velLine,
      kindSnapshot: body.kind,
      colorSnapshot: body.color,
      isGalacticCore,
    };
  }

  public syncAndRender(world: SimulationWorld): void {
    const dtRender = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;
    const scale = world.config.sceneScale;
    const isGalactic = world.config.units === 'kpc_myr_msun';
    this.bloomPass.strength = this.overlays.bloomStrength;

    // Locate primary star for lighting planets/rings/atmospheres
    const primaryLightPos = new THREE.Vector3(0, 0, 0);
    const mainStar = world.bodies.find(
      (b) => b.alive && (b.kind === 'star' || b.kind === 'red_giant' || b.kind === 'white_dwarf'),
    );
    if (mainStar) {
      primaryLightPos.set(mainStar.x * scale, mainStar.y * scale, mainStar.z * scale);
    }

    const testParticles: Body[] = [];
    const activeIds = new Set<string>();

    for (const body of world.bodies) {
      if (!body.alive) continue;
      if (body.isTestParticle && body.kind !== 'comet') {
        testParticles.push(body);
        continue;
      }
      activeIds.add(body.id);

      let entry = this.bodyVisuals.get(body.id);
      const wantGalacticCore = (body.kind === 'smbh' || body.kind === 'black_hole') && isGalactic;
      if (!entry || entry.kindSnapshot !== body.kind || entry.isGalacticCore !== wantGalacticCore) {
        if (entry) {
          this.scene.remove(entry.group);
          if (entry.trailLine) this.scene.remove(entry.trailLine);
          if (entry.velLine) this.scene.remove(entry.velLine);
        }
        entry = this.createBodyVisual(body, isGalactic);
        this.bodyVisuals.set(body.id, entry);
      }

      const wx = body.x * scale;
      const wy = body.y * scale;
      const wz = body.z * scale;
      entry.group.position.set(wx, wy, wz);
      entry.group.scale.setScalar(body.visualRadius);

      // Rotate planets & cloud layers gently for alive planetary realism
      if (entry.spinMesh && !world.config.paused) {
        const spinRate = body.kind === 'gas_giant' ? 0.14 : 0.08;
        entry.spinMesh.rotation.y += dtRender * spinRate;
      }
      if (entry.cloudMesh && !world.config.paused) {
        entry.cloudMesh.rotation.y += dtRender * 0.115;
      }

      // Update star / planet shaders
      const coreMat = entry.coreMesh.material;
      if (coreMat instanceof THREE.ShaderMaterial) {
        if (coreMat.uniforms.uTime) coreMat.uniforms.uTime.value = elapsed;
        if (coreMat.uniforms.uColor && entry.colorSnapshot !== body.color) {
          coreMat.uniforms.uColor.value.set(body.color);
          entry.colorSnapshot = body.color;
        }
        if (coreMat.uniforms.uLightPos) {
          coreMat.uniforms.uLightPos.value.copy(primaryLightPos);
        }
      }

      // Update ray-marched Black Hole uniforms
      if (entry.bhMesh && entry.bhMesh.material instanceof THREE.ShaderMaterial) {
        const u = entry.bhMesh.material.uniforms;
        u.uTime.value = elapsed;
        u.uFlare.value = body.accretionFlare ?? 0;
        u.uCenterWorld.value.set(wx, wy, wz);
        u.uRs.value = body.visualRadius;
      }

      // Update atmosphere scattering
      if (entry.atmoMesh && entry.atmoMesh.material instanceof THREE.ShaderMaterial) {
        entry.atmoMesh.material.uniforms.uLightPos.value.copy(primaryLightPos);
      }

      // Update Saturn/Uranus ring shadow uniforms
      if (entry.ringMesh && entry.ringMesh.material instanceof THREE.ShaderMaterial) {
        const u = entry.ringMesh.material.uniforms;
        u.uPlanetPos.value.set(wx, wy, wz);
        u.uPlanetRadius.value = body.visualRadius;
        u.uLightPos.value.copy(primaryLightPos);
      }

      for (const extra of entry.extraMeshes) {
        if (extra instanceof THREE.Mesh && extra.material instanceof THREE.ShaderMaterial) {
          if (extra.material.uniforms.uTime) extra.material.uniforms.uTime.value = elapsed;
        }
        if (extra.userData.isPulsar) {
          extra.rotation.y += dtRender * 9.0;
        }
      }

      // Supernova / Planetary Nebula shockwave visual burst
      if (body.supernovaTimer && body.supernovaTimer > 0) {
        let shock = entry.group.getObjectByName('supernova_shock') as THREE.Mesh | undefined;
        if (!shock) {
          shock = new THREE.Mesh(
            this.sphereGeo,
            new THREE.MeshBasicMaterial({
              color: body.kind === 'white_dwarf' ? '#a5f3fc' : '#60a5fa',
              transparent: true,
              opacity: 0.6,
              blending: THREE.AdditiveBlending,
              depthWrite: false,
            }),
          );
          shock.name = 'supernova_shock';
          entry.group.add(shock);
        }
        const progress = 1 - Math.min(1, body.supernovaTimer / 5.0);
        shock.scale.setScalar(1.8 + progress * 28.0);
        (shock.material as THREE.MeshBasicMaterial).opacity = (1 - progress) * 0.52;
      } else {
        const shock = entry.group.getObjectByName('supernova_shock');
        if (shock) entry.group.remove(shock);
      }

      // Subtle hairline orbital trail
      if (entry.trailLine) {
        entry.trailLine.visible = this.overlays.showTrails;
        if (this.overlays.showTrails && body.trail.length >= 6) {
          const posAttr = entry.trailLine.geometry.attributes.position as THREE.BufferAttribute;
          const colAttr = entry.trailLine.geometry.attributes.color as THREE.BufferAttribute;
          const ptCount = Math.min(Math.floor(body.trail.length / 3), 180);
          const baseCol = new THREE.Color(
            body.kind === 'black_hole' || body.kind === 'smbh' ? '#fb923c' : '#cbd5e1',
          );
          for (let p = 0; p < ptCount; p++) {
            const idx = p * 3;
            posAttr.setXYZ(p, body.trail[idx] * scale, body.trail[idx + 1] * scale, body.trail[idx + 2] * scale);
            const fade = Math.pow((p + 1) / ptCount, 1.8);
            colAttr.setXYZ(p, baseCol.r * fade, baseCol.g * fade, baseCol.b * fade);
          }
          posAttr.needsUpdate = true;
          colAttr.needsUpdate = true;
          entry.trailLine.geometry.setDrawRange(0, ptCount);
        } else {
          entry.trailLine.geometry.setDrawRange(0, 0);
        }
      }

      // Velocity vector
      if (entry.velLine) {
        entry.velLine.visible = this.overlays.showVelocityVectors;
        if (this.overlays.showVelocityVectors) {
          const posAttr = entry.velLine.geometry.attributes.position as THREE.BufferAttribute;
          const vMag = Math.hypot(body.vx, body.vy, body.vz);
          const arrowLen = Math.min(6, Math.max(0.9, Math.log10(vMag * scale + 1) * 2.2));
          const invV = vMag > 1e-12 ? arrowLen / vMag : 0;
          posAttr.setXYZ(0, wx, wy, wz);
          posAttr.setXYZ(1, wx + body.vx * invV, wy + body.vy * invV, wz + body.vz * invV);
          posAttr.needsUpdate = true;
        }
      }
    }

    // Remove dead visuals
    for (const [id, entry] of this.bodyVisuals.entries()) {
      if (!activeIds.has(id)) {
        this.scene.remove(entry.group);
        if (entry.trailLine) this.scene.remove(entry.trailLine);
        if (entry.velLine) this.scene.remove(entry.velLine);
        this.bodyVisuals.delete(id);
        const lbl = this.labelElements.get(id);
        if (lbl) {
          lbl.remove();
          this.labelElements.delete(id);
        }
      }
    }

    // Sync crisp HDR pinpoint galaxies / nebulae / asteroid micro-dust!
    this.syncVolumetricParticles(testParticles, scale, isGalactic);

    this.updateGravityGrid(world, scale);
    this.updateHabitableZone(world, scale);

    // Selection reticle
    const selBody = this.selectedBodyId
      ? world.bodies.find((b) => b.alive && b.id === this.selectedBodyId)
      : undefined;
    if (selBody && !((selBody.kind === 'smbh' || selBody.kind === 'black_hole') && isGalactic)) {
      this.selectionRing.visible = this.overlays.showLabels || this.followedBodyId === selBody.id;
      this.selectionRing.position.set(selBody.x * scale, selBody.y * scale, selBody.z * scale);
      this.selectionRing.scale.setScalar(
        selBody.kind === 'black_hole' || selBody.kind === 'smbh'
          ? selBody.visualRadius * 2.6
          : Math.max(0.35, selBody.visualRadius * 1.15),
      );
      this.selectionRing.rotation.y += dtRender * 0.4;
    } else {
      this.selectionRing.visible = false;
    }

    // Camera follow tracking
    if (this.followedBodyId) {
      const fb = world.bodies.find((b) => b.alive && b.id === this.followedBodyId);
      if (fb) {
        const curPos = new THREE.Vector3(fb.x * scale, fb.y * scale, fb.z * scale);
        if (this.prevFollowPos) {
          const delta = curPos.clone().sub(this.prevFollowPos);
          this.camera.position.add(delta);
          this.controls.target.add(delta);
        }
        this.prevFollowPos = curPos;
      } else {
        this.followedBodyId = null;
        this.prevFollowPos = null;
      }
    }

    this.controls.update();
    this.composer.render();
    this.updateLabels(world, scale);
  }

  /**
   * Renders galaxies as thousands of shimmering pinpoint stars + soft volumetric gas clouds
   * (zero toy spheres!) and asteroid/accretion belts as glinting micro-specks.
   */
  private syncVolumetricParticles(particles: Body[], scale: number, isGalactic: boolean): void {
    const pLen = particles.length;
    if (pLen === 0) {
      if (this.starPoints) this.starPoints.visible = false;
      if (this.nebulaPoints) this.nebulaPoints.visible = false;
      return;
    }

    const starsPerParticle = isGalactic ? 5 : 1;
    const totalStars = pLen * starsPerParticle;
    const sig = `${isGalactic ? 'G' : 'D'}_${pLen}`;

    if (this.lastParticleSignature !== sig || !this.starPoints) {
      this.lastParticleSignature = sig;
      if (this.starPoints) {
        this.starPoints.geometry.dispose();
        this.scene.remove(this.starPoints);
      }
      if (this.nebulaPoints) {
        this.nebulaPoints.geometry.dispose();
        this.scene.remove(this.nebulaPoints);
        this.nebulaPoints = null;
      }

      const sGeo = new THREE.BufferGeometry();
      sGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(totalStars * 3), 3));
      const sColors = new Float32Array(totalStars * 3);
      const sSizes = new Float32Array(totalStars);
      const sAlphas = new Float32Array(totalStars);

      const cTmp = new THREE.Color();
      for (let i = 0; i < pLen; i++) {
        const p = particles[i];
        let offsets = this.starOffsetsCache.get(p.id);
        if (!offsets || offsets.length !== starsPerParticle) {
          offsets = [];
          const seed = Math.abs(p.id.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 13));
          const rng = seededRand(seed);
          cTmp.set(p.color);
          for (let k = 0; k < starsPerParticle; k++) {
            const isBase = k === 0;
            const spread = isGalactic ? (isBase ? 0 : 1.45) : 0;
            const ox = (rng() - 0.5) * spread * 2;
            const oy = (rng() - 0.5) * spread * 0.42;
            const oz = (rng() - 0.5) * spread * 2;
            const tint = new THREE.Color().copy(cTmp);
            // Natural galaxy star color variety: blue OB clusters, warm gold, rare pink H-II knots
            if (isGalactic && !isBase) {
              const rRoll = rng();
              if (rRoll < 0.08) tint.set('#e879a9');      // H-II emission knot
              else if (rRoll < 0.45) tint.set('#93c5fd'); // young blue stars
              else if (rRoll < 0.80) tint.set('#fef3c7'); // warm disk stars
              else tint.set('#f8fafc');
            }
            const bright = isGalactic ? (0.45 + rng() * 0.75) : (0.55 + rng() * 0.45);
            offsets.push({
              ox, oy, oz,
              size: isGalactic ? (isBase ? 1.15 : 0.48 + rng() * 0.85) : (0.65 + rng() * 0.65),
              r: tint.r * bright,
              g: tint.g * bright,
              b: tint.b * bright,
              alpha: isGalactic ? (isBase ? 0.88 : 0.45 + rng() * 0.45) : 0.62,
            });
          }
          this.starOffsetsCache.set(p.id, offsets);
        }

        for (let k = 0; k < starsPerParticle; k++) {
          const idx = i * starsPerParticle + k;
          const off = offsets[k];
          sColors[idx * 3] = off.r;
          sColors[idx * 3 + 1] = off.g;
          sColors[idx * 3 + 2] = off.b;
          sSizes[idx] = off.size;
          sAlphas[idx] = off.alpha;
        }
      }

      sGeo.setAttribute('aColor', new THREE.BufferAttribute(sColors, 3));
      sGeo.setAttribute('aSize', new THREE.BufferAttribute(sSizes, 1));
      sGeo.setAttribute('aAlpha', new THREE.BufferAttribute(sAlphas, 1));

      this.starPoints = new THREE.Points(sGeo, createGalaxyPointsMaterial(isGalactic ? 1.55 : 1.05, true));
      this.starPoints.frustumCulled = false;
      this.scene.add(this.starPoints);

      // Add soft glowing volumetric gas puffs for spiral arms & central haze in Galactic modes!
      if (isGalactic) {
        const nebStride = 5;
        const nebCount = Math.ceil(pLen / nebStride);
        const nGeo = new THREE.BufferGeometry();
        nGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(nebCount * 3), 3));
        const nCols = new Float32Array(nebCount * 3);
        const nSizes = new Float32Array(nebCount);
        const nAlphas = new Float32Array(nebCount);
        const rng = seededRand(8881);
        for (let n = 0; n < nebCount; n++) {
          const src = particles[n * nebStride];
          const rDist = Math.hypot(src.x, src.z);
          const isBulge = rDist < 4.5 && src.primaryId === 'mw_core';
          const tint = new THREE.Color(
            isBulge ? '#ffbe7b' : rng() < 0.14 ? '#c05c94' : '#3a6ba8',
          );
          nCols[n * 3] = tint.r;
          nCols[n * 3 + 1] = tint.g;
          nCols[n * 3 + 2] = tint.b;
          nSizes[n] = isBulge ? 16.0 : 9.0 + rng() * 11.0;
          nAlphas[n] = isBulge ? 0.08 : 0.048 + rng() * 0.032;
        }
        nGeo.setAttribute('aColor', new THREE.BufferAttribute(nCols, 3));
        nGeo.setAttribute('aSize', new THREE.BufferAttribute(nSizes, 1));
        nGeo.setAttribute('aAlpha', new THREE.BufferAttribute(nAlphas, 1));

        this.nebulaPoints = new THREE.Points(nGeo, createNebulaPointsMaterial(getNebulaPuffTexture()));
        this.nebulaPoints.frustumCulled = false;
        this.scene.add(this.nebulaPoints);
      }
    }

    // Stream live physics positions each frame
    this.starPoints.visible = true;
    const sPos = this.starPoints.geometry.attributes.position as THREE.BufferAttribute;
    const arr = sPos.array as Float32Array;
    for (let i = 0; i < pLen; i++) {
      const p = particles[i];
      const px = p.x * scale;
      const py = p.y * scale;
      const pz = p.z * scale;
      const offsets = this.starOffsetsCache.get(p.id)!;
      for (let k = 0; k < starsPerParticle; k++) {
        const idx3 = (i * starsPerParticle + k) * 3;
        const off = offsets[k];
        arr[idx3] = px + off.ox;
        arr[idx3 + 1] = py + off.oy;
        arr[idx3 + 2] = pz + off.oz;
      }
    }
    sPos.needsUpdate = true;

    if (this.nebulaPoints) {
      this.nebulaPoints.visible = true;
      const nPos = this.nebulaPoints.geometry.attributes.position as THREE.BufferAttribute;
      const nArr = nPos.array as Float32Array;
      const nebStride = 5;
      for (let n = 0; n < nPos.count; n++) {
        const src = particles[Math.min(pLen - 1, n * nebStride)];
        nArr[n * 3] = src.x * scale;
        nArr[n * 3 + 1] = src.y * scale;
        nArr[n * 3 + 2] = src.z * scale;
      }
      nPos.needsUpdate = true;
    }
  }

  private updateGravityGrid(world: SimulationWorld, scale: number): void {
    if (!this.gravityGridMesh || !this.gravityGridBasePos) return;
    this.gravityGridMesh.visible = this.overlays.showGravityGrid;
    if (!this.overlays.showGravityGrid) return;

    const geo = this.gravityGridMesh.geometry;
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    const colAttr = geo.attributes.color as THREE.BufferAttribute;
    const massive = world.bodies.filter((b) => b.alive && !b.isTestParticle && b.mass > 0);
    const G = getG(world.config.units);

    let maxM = 1e-6;
    for (const m of massive) if (m.mass > maxM) maxM = m.mass;
    const wellScale = 8.0 / Math.max((G * maxM) / scale, 1e-12);

    const base = this.gravityGridBasePos;
    for (let i = 0; i < posAttr.count; i++) {
      const vx = base[i * 3];
      const vz = base[i * 3 + 2];
      let phi = 0;
      for (let m = 0; m < massive.length; m++) {
        const b = massive[m];
        const dx = vx - b.x * scale;
        const dz = vz - b.z * scale;
        const dist = Math.sqrt(dx * dx + dz * dz + 3.2);
        phi += (G * b.mass) / (dist * scale);
      }
      const dip = Math.min(18, phi * wellScale);
      posAttr.setY(i, -dip);
      const t = Math.min(1, dip / 12);
      colAttr.setXYZ(i, 0.14 + 0.55 * t, 0.35 + 0.25 * (1 - t), 0.72 + 0.25 * t);
    }
    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
  }

  private updateHabitableZone(world: SimulationWorld, scale: number): void {
    this.habitableZoneGroup.visible =
      this.overlays.showHabitableZone && world.config.units === 'au_yr_msun';
    if (!this.habitableZoneGroup.visible) return;

    const star = world.bodies.find(
      (b) => b.alive && (b.kind === 'star' || b.kind === 'red_giant') && (b.luminosityLsun ?? 0) > 0,
    );
    if (!star) {
      this.habitableZoneGroup.visible = false;
      return;
    }

    const L = star.luminosityLsun ?? 1;
    const rIn = 0.95 * Math.sqrt(L) * scale;
    const rOut = 1.67 * Math.sqrt(L) * scale;

    this.habitableZoneGroup.position.set(star.x * scale, star.y * scale, star.z * scale);
    const existing = this.habitableZoneGroup.getObjectByName('hz_ring') as THREE.Mesh | undefined;
    if (!existing || Math.abs((existing.userData.rIn as number) - rIn) > 0.05) {
      if (existing) {
        existing.geometry.dispose();
        this.habitableZoneGroup.remove(existing);
      }
      const hzGeo = new THREE.RingGeometry(Math.max(0.1, rIn), Math.max(0.2, rOut), 128);
      hzGeo.rotateX(-Math.PI / 2);
      const hzMat = new THREE.MeshBasicMaterial({
        color: '#10b981',
        side: THREE.DoubleSide,
        transparent: true,
        opacity: 0.09,
        depthWrite: false,
      });
      const mesh = new THREE.Mesh(hzGeo, hzMat);
      mesh.name = 'hz_ring';
      mesh.userData.rIn = rIn;
      this.habitableZoneGroup.add(mesh);
    }
  }

  private updateLabels(world: SimulationWorld, scale: number): void {
    if (!this.overlays.showLabels) {
      this.labelLayer.style.display = 'none';
      return;
    }
    this.labelLayer.style.display = 'block';

    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    const proj = new THREE.Vector3();
    const seen = new Set<string>();

    for (const body of world.bodies) {
      if (!body.alive || body.isTestParticle) continue;
      seen.add(body.id);

      let btn = this.labelElements.get(body.id);
      if (!btn) {
        btn = document.createElement('button');
        btn.type = 'button';
        btn.className = 'body-label';
        btn.textContent = body.name;
        btn.dataset.bodyId = body.id;
        this.labelLayer.appendChild(btn);
        this.labelElements.set(body.id, btn);
      }

      proj.set(body.x * scale, body.y * scale + body.visualRadius * 1.45, body.z * scale);
      proj.project(this.camera);

      if (proj.z > 1 || proj.z < -1) {
        btn.style.opacity = '0';
        btn.style.pointerEvents = 'none';
        continue;
      }

      const sx = (proj.x * 0.5 + 0.5) * w;
      const sy = (-proj.y * 0.5 + 0.5) * h;

      if (sx < -40 || sx > w + 40 || sy < -20 || sy > h + 20) {
        btn.style.opacity = '0';
        btn.style.pointerEvents = 'none';
        continue;
      }

      btn.style.opacity = '0.88';
      btn.style.pointerEvents = 'auto';
      btn.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
      btn.classList.toggle('is-selected', body.id === this.selectedBodyId);
    }

    for (const [id, el] of this.labelElements.entries()) {
      if (!seen.has(id)) {
        el.remove();
        this.labelElements.delete(id);
      }
    }
  }
}
