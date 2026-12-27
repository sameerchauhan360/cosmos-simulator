import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import {
  computeGMSTRad,
  computeIAUSpinAngleRad,
  computeMoonRelativeStateAU,
  dateToJulianDate,
  EARTH_OBLIQUITY_RAD,
  getIAUPoleVectorThree,
  MAJOR_MOON_SPECS,
  REAL_RADII_AU,
  REAL_ROTATION_HOURS,
  type MoonEpochSpec,
} from '../engine/ephemeris.ts';
import type { Body } from '../engine/types.ts';
import { ASTRO, getG, kerrISCORadiusInRs } from '../engine/units.ts';
import { createRaymarchedBlackHoleMaterial } from '../renderer/blackHoleShader.ts';
import {
  createAtmosphereMaterial,
  createCoronaMaterial,
  createEarthLikeMaterial,
  createGalaxyPointsMaterial,
  createNebulaPointsMaterial,
  createRingShadowMaterial,
  createSkyboxMaterial,
  createStarMaterial,
} from '../renderer/shaders.ts';
import {
  getNebulaPuffTexture,
  getPlanetTextures,
  getPlanetaryRingTexture,
  getStarFlareTexture,
  getStarGlowTexture,
  type PlanetTextureKind,
} from '../renderer/textures.ts';
import type {
  ClusterStructure,
  CosmosEngine,
  ExoticStructure,
  GalaxyStructure,
  NebulaStructure,
  StarSystemRegion,
  Vec3D,
} from './CosmosEngine.ts';
import { getGalacticSkyBasisEcliptic, skyToUnitDirEcliptic } from './skyCoords.ts';
import { BRIGHT_STARS, CONSTELLATION_EDGES, getStarDir } from './brightStars.ts';
import { createLiveAuroraTexture } from './auroraLayer.ts';
import {
  createCMBMaterial,
  createEinsteinRingMaterial,
  createGravWaveMaterial,
  createProtoDiskMaterial,
  createTDEStreamMesh,
} from './exoticEffects.ts';

export interface SeamlessOverlayOptions {
  showTrails: boolean;
  showGravityGrid: boolean;
  showHabitableZone: boolean;
  showVelocityVectors: boolean;
  showLabels: boolean;
  showConstellations: boolean;
  showLightDelay: boolean;
  showCelestialGrids: boolean;
  showMagnetospheres: boolean;
  wavelengthBand: 'visible' | 'ir' | 'xray' | 'gamma' | 'radio';
  bloomStrength: number;
  relativisticWarp: boolean;
  trueScale: boolean;
}

export interface SelectableTarget {
  kind: 'body' | 'region' | 'nebula' | 'cluster' | 'galaxy' | 'exotic';
  regionId?: string;
  bodyId?: string;
  nebulaId?: string;
  clusterId?: string;
  galaxyId?: string;
  exoticId?: string;
}

interface BodyVisual {
  group: THREE.Group;
  coreMesh: THREE.Mesh;
  spinMesh?: THREE.Mesh;
  cloudMesh?: THREE.Mesh;
  ringMesh?: THREE.Mesh;
  atmoMesh?: THREE.Mesh;
  bhMesh?: THREE.Mesh;
  glintSprite?: THREE.Sprite;
  extraMeshes: THREE.Object3D[];
  trailLine?: THREE.Line;
  velLine?: THREE.Line;
  orbitRing?: THREE.Line;
  kindSnapshot: string;
  colorSnapshot: string;
}

interface RegionVisual {
  root: THREE.Group;
  bodies: Map<string, BodyVisual>;
  dustPoints: THREE.Points | null;
  dustSig: string;
  beaconSprite: THREE.Sprite;
  labelBtn: HTMLButtonElement;
}

interface ObjectVisual {
  root: THREE.Group;
  spinGroup?: THREE.Group;
  labelBtn: HTMLButtonElement;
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
  if (n.includes('ceres') || n.includes('vesta') || n.includes('pallas')) return 'ceres';
  if (n.includes('haumea')) return 'enceladus';
  if (n.includes('makemake') || n.includes('eris') || n.includes('quaoar') || n.includes('orcus') || n.includes('varuna') || n.includes('lele')) return 'pluto';
  if (n.includes('sedna') || n.includes('gonggong') || n.includes('vp113') || n.includes('ixion')) return 'mars';
  if (n.includes('chariklo')) return 'ceres';
  if (n.includes('janssen') || n.includes('trappist-1b') || n.includes('trappist-1c') || n.includes('kepler-1520')) return 'exo_lava';
  if (n.includes('proxima') || n.includes('trappist-1e') || n.includes('trappist-1f') || n.includes('tatooine') || n.includes('k2-18b') || n.includes('lhs 1140')) return 'exo_ocean';
  if (n.includes('k2-18c')) return 'generic_gas';
  if (n.includes('trappist-1g') || n.includes('trappist-1h')) return 'exo_ice';
  if (body.kind === 'gas_giant') return 'generic_gas';
  return 'generic_rocky';
}

/**
 * Infinite wrapping 3D parallax star volume — as you move or rotate anywhere in
 * space, thousands of real 3D stars drift past you with crisp depth parallax!
 */
function createParallaxVolumeMaterial(boxSize: number): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uCamPos: { value: new THREE.Vector3() },
      uBoxSize: { value: boxSize },
      uSpeedNorm: { value: 0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 aColor;
      uniform vec3 uCamPos;
      uniform float uBoxSize;
      uniform float uSpeedNorm;
      varying vec3 vColor;
      varying float vFade;
      void main() {
        vColor = aColor;
        float halfB = uBoxSize * 0.5;
        vec3 wrapped = mod(position - uCamPos + halfB, uBoxSize) - halfB;
        float dist = length(wrapped);
        // Smoothly fade near outer shell edges so stars never pop in!
        vFade = smoothstep(halfB, halfB * 0.52, dist) * smoothstep(1.2, 6.0, dist);
        vec4 mvPos = modelViewMatrix * vec4(wrapped, 1.0);
        gl_Position = projectionMatrix * mvPos;
        gl_PointSize = clamp(aSize * (160.0 / max(-mvPos.z, 1.0)) * (1.0 + uSpeedNorm * 0.45), 1.0, 9.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vFade;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        float core = exp(-d * d * 8.5);
        float a = (core + pow(max(0.0, 1.0 - d), 3.0) * 0.35) * vFade;
        gl_FragColor = vec4(vColor * (0.85 + core * 0.9), a);
      }
    `,
  });
}

export class SeamlessRenderer {
  public container: HTMLElement;
  public renderer: THREE.WebGLRenderer;
  public camera: THREE.PerspectiveCamera;
  private scene: THREE.Scene;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private labelLayer: HTMLElement;

  private regionVisuals = new Map<string, RegionVisual>();
  private nebulaVisuals = new Map<string, ObjectVisual>();
  private clusterVisuals = new Map<string, ObjectVisual>();
  private galaxyVisuals = new Map<string, ObjectVisual>();
  private exoticVisuals = new Map<string, ObjectVisual>();
  private bodyLabels = new Map<string, HTMLButtonElement>();
  private cosmicWebGroup: THREE.Group;
  private kuiperOortGroup: THREE.Group | null = null;
  private kuiperPointsMat: THREE.ShaderMaterial | null = null;
  private moonRingTimer = 0;
  private cmbMat: THREE.ShaderMaterial;
  private milkyWayTex: THREE.Texture | null = null;
  private skyInvMat = new THREE.Matrix3();
  private skyGalQuat = new THREE.Quaternion();
  private constellationLines: THREE.LineSegments | null = null;
  private celestialGridsGroup: THREE.Group | null = null;
  private magnetosphereGroups: THREE.Group[] = [];
  private cygnusStream: THREE.Line | null = null;
  private jwstMarker: THREE.Sprite | null = null;
  private helicalGroup: THREE.Group;
  private helicalTrails = new Map<string, { points: Vec3D[]; line: THREE.Line; color: THREE.Color }>();
  private warpPass: ShaderPass;
  private cometTails = new Map<string, { group: THREE.Group; ionMesh: THREE.Mesh; dustMesh: THREE.Mesh }>();
  private moonOrbits: Array<{ spec: MoonEpochSpec; hostMesh: THREE.Group; mesh: THREE.Group; moonScale: number }> = [];
  private poleQuatCache = new Map<string, THREE.Quaternion>();
  private tmpSpinQuat = new THREE.Quaternion();
  private yUpAxis = new THREE.Vector3(0, 1, 0);

  private parallaxNearMat: THREE.ShaderMaterial;
  private parallaxMidMat: THREE.ShaderMaterial;

  private sphereGeo = new THREE.SphereGeometry(1, 64, 48);
  private bhSphereGeo = new THREE.SphereGeometry(14.0, 48, 36);
  private lowPickGeo = new THREE.SphereGeometry(1.15, 16, 12);

  private gravityGridMesh: THREE.Mesh | null = null;
  private gravityGridBasePos: Float32Array | null = null;
  private habitableZoneGroup: THREE.Group;
  private selectionRing: THREE.Mesh;

  private slingshotGroup: THREE.Group;
  private slingshotLine: THREE.Line;
  private slingshotGhost: THREE.Mesh;

  private raycaster = new THREE.Raycaster();
  private pointerNDC = new THREE.Vector2();
  private clock = new THREE.Clock();

  public camPos: Vec3D = { x: -20, y: 14, z: 48 };
  public camQuat = new THREE.Quaternion();
  public currentWarpSpeed = 0;

  public overlays: SeamlessOverlayOptions = {
    showTrails: true,
    showGravityGrid: false,
    showHabitableZone: false,
    showVelocityVectors: false,
    showLabels: false,
    showConstellations: true,
    showLightDelay: false,
    showCelestialGrids: false,
    showMagnetospheres: false,
    wavelengthBand: 'visible',
    bloomStrength: 0.36,
    relativisticWarp: true,
    trueScale: false,
  };

  public onLabelSelect?: (target: SelectableTarget, flyTo: boolean) => void;

  constructor(container: HTMLElement, labelLayer: HTMLElement) {
    this.container = container;
    this.labelLayer = labelLayer;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#010204');

    const w = Math.max(container.clientWidth, 1);
    const h = Math.max(container.clientHeight, 1);
    this.camera = new THREE.PerspectiveCamera(48, w / h, 0.08, 160000);
    this.camera.position.set(0, 0, 0);

    this.renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.06;
    container.appendChild(this.renderer.domElement);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.36, 0.46, 0.92);
    this.composer.addPass(this.bloomPass);

    // Subtle Special Relativity Warp Vignette / Apex Blueshift Pass
    this.warpPass = new ShaderPass({
      uniforms: {
        tDiffuse: { value: null },
        uWarp: { value: 0.0 },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        uniform sampler2D tDiffuse;
        uniform float uWarp;
        varying vec2 vUv;
        void main() {
          vec2 dir = vUv - 0.5;
          float d = length(dir);
          vec3 col;
          if (uWarp > 0.02) {
            float amt = uWarp * d * 0.012;
            col.r = texture2D(tDiffuse, vUv - dir * amt).r;
            col.g = texture2D(tDiffuse, vUv).g;
            col.b = texture2D(tDiffuse, vUv + dir * amt).b;
            // Subtle Doppler blueshift toward center of flight apex
            float apex = smoothstep(0.55, 0.0, d) * uWarp * 0.14;
            col += vec3(0.05, 0.14, 0.28) * apex;
          } else {
            col = texture2D(tDiffuse, vUv).rgb;
          }
          gl_FragColor = vec4(col, 1.0);
        }
      `,
    });
    this.composer.addPass(this.warpPass);
    this.composer.addPass(new OutputPass());

    this.buildDeepSpaceSkybox();
    this.buildBrightStarsAndConstellations();
    this.buildCelestialGrids();
    this.cmbMat = createCMBMaterial();
    const cmbMesh = new THREE.Mesh(new THREE.SphereGeometry(122000, 48, 32), this.cmbMat);
    cmbMesh.frustumCulled = false;
    this.scene.add(cmbMesh);
    this.buildBackgroundStars();

    // Two layers of infinite wrapping 3D parallax starfields for genuine flying-through-space depth!
    this.parallaxNearMat = this.buildParallaxLayer(2600, 420, 1.35, 11101);
    this.parallaxMidMat = this.buildParallaxLayer(2200, 3200, 2.2, 22202);

    this.cosmicWebGroup = this.buildCosmicWeb();
    this.scene.add(this.cosmicWebGroup);

    this.helicalGroup = new THREE.Group();
    this.scene.add(this.helicalGroup);

    this.buildGravityGrid();

    this.habitableZoneGroup = new THREE.Group();
    this.habitableZoneGroup.visible = false;
    this.scene.add(this.habitableZoneGroup);

    const selGeo = new THREE.RingGeometry(1.42, 1.47, 72);
    selGeo.rotateX(-Math.PI / 2);
    this.selectionRing = new THREE.Mesh(
      selGeo,
      new THREE.MeshBasicMaterial({
        color: '#7dd3fc', side: THREE.DoubleSide, transparent: true, opacity: 0.65, depthWrite: false,
      }),
    );
    this.selectionRing.visible = false;
    this.scene.add(this.selectionRing);

    this.slingshotGroup = new THREE.Group();
    this.slingshotGroup.visible = false;
    this.slingshotLine = new THREE.Line(
      new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(1, 0, 0)]),
      new THREE.LineBasicMaterial({ color: '#6ee7b7', transparent: true, opacity: 0.92 }),
    );
    this.slingshotGhost = new THREE.Mesh(
      this.lowPickGeo,
      new THREE.MeshBasicMaterial({ color: '#6ee7b7', wireframe: true, transparent: true, opacity: 0.55 }),
    );
    this.slingshotGhost.scale.setScalar(0.32);
    this.slingshotGroup.add(this.slingshotLine, this.slingshotGhost);
    this.scene.add(this.slingshotGroup);
  }

  private buildParallaxLayer(count: number, boxSize: number, sizeScale: number, seed: number): THREE.ShaderMaterial {
    const rng = seededRand(seed);
    const pos = new Float32Array(count * 3);
    const col = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const c = new THREE.Color();
    for (let i = 0; i < count; i++) {
      pos[i * 3] = rng() * boxSize;
      pos[i * 3 + 1] = rng() * boxSize;
      pos[i * 3 + 2] = rng() * boxSize;
      const t = rng();
      if (t < 0.2) c.set('#a8d0ff');
      else if (t < 0.62) c.set('#f8fafc');
      else if (t < 0.85) c.set('#ffe4b8');
      else c.set('#ffb884');
      const b = 0.4 + Math.pow(rng(), 2.2) * 0.85;
      col[i * 3] = c.r * b;
      col[i * 3 + 1] = c.g * b;
      col[i * 3 + 2] = c.b * b;
      sizes[i] = (0.55 + Math.pow(rng(), 2.4) * 1.45) * sizeScale;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    const mat = createParallaxVolumeMaterial(boxSize);
    const pts = new THREE.Points(geo, mat);
    pts.frustumCulled = false;
    this.scene.add(pts);
    return mat;
  }

  /** Vast 3D Cosmic Web dark-matter filaments connecting galaxy clusters in deep space */
  private buildCosmicWeb(): THREE.Group {
    const g = new THREE.Group();
    const rng = seededRand(99007);
    const nodes: THREE.Vector3[] = [];
    for (let i = 0; i < 42; i++) {
      const r = 14000 + rng() * 34000;
      const theta = rng() * Math.PI * 2;
      const phi = Math.acos(2 * rng() - 1);
      nodes.push(new THREE.Vector3(r * Math.sin(phi) * Math.cos(theta), r * Math.cos(phi), r * Math.sin(phi) * Math.sin(theta)));
    }
    const lineVerts: number[] = [];
    const lineCols: number[] = [];
    for (let i = 0; i < nodes.length; i++) {
      for (let j = i + 1; j < nodes.length; j++) {
        const d = nodes[i].distanceTo(nodes[j]);
        if (d < 17500) {
          lineVerts.push(nodes[i].x, nodes[i].y, nodes[i].z, nodes[j].x, nodes[j].y, nodes[j].z);
          lineCols.push(0.28, 0.22, 0.52, 0.18, 0.34, 0.62);
        }
      }
    }
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.Float32BufferAttribute(lineVerts, 3));
    lGeo.setAttribute('color', new THREE.Float32BufferAttribute(lineCols, 3));
    g.add(new THREE.LineSegments(
      lGeo,
      new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.11, blending: THREE.AdditiveBlending, depthWrite: false }),
    ));

    // Distant tiny galaxy-cluster glows along web nodes
    const nPos = new Float32Array(nodes.length * 3);
    const nCol = new Float32Array(nodes.length * 3);
    const nSize = new Float32Array(nodes.length);
    const nAlpha = new Float32Array(nodes.length);
    nodes.forEach((n, i) => {
      nPos[i * 3] = n.x; nPos[i * 3 + 1] = n.y; nPos[i * 3 + 2] = n.z;
      nCol[i * 3] = 0.72; nCol[i * 3 + 1] = 0.68; nCol[i * 3 + 2] = 1.0;
      nSize[i] = 4800 + rng() * 3500;
      nAlpha[i] = 0.12;
    });
    const nGeo = new THREE.BufferGeometry();
    nGeo.setAttribute('position', new THREE.BufferAttribute(nPos, 3));
    nGeo.setAttribute('aColor', new THREE.BufferAttribute(nCol, 3));
    nGeo.setAttribute('aSize', new THREE.BufferAttribute(nSize, 1));
    nGeo.setAttribute('aAlpha', new THREE.BufferAttribute(nAlpha, 1));
    g.add(new THREE.Points(nGeo, createNebulaPointsMaterial(getNebulaPuffTexture())));
    return g;
  }

  private buildDeepSpaceSkybox(): void {
    const loader = new THREE.TextureLoader();
    this.milkyWayTex = loader.load('/textures/milky_way.jpg', (t) => {
      t.colorSpace = THREE.SRGBColorSpace;
      t.needsUpdate = true;
    });
    const basis = getGalacticSkyBasisEcliptic();
    const rotMat4 = new THREE.Matrix4().makeBasis(
      new THREE.Vector3(basis.right.x, basis.right.y, basis.right.z),
      new THREE.Vector3(basis.up.x, basis.up.y, basis.up.z),
      new THREE.Vector3(basis.forward.x, basis.forward.y, basis.forward.z),
    );
    this.skyGalQuat.setFromRotationMatrix(rotMat4);
    this.skyInvMat.setFromMatrix4(rotMat4).transpose(); // orthogonal inverse for black-hole lensing!

    const skyMesh = new THREE.Mesh(new THREE.SphereGeometry(130000, 48, 32), createSkyboxMaterial(this.milkyWayTex));
    // TRUE 60.2° Galactic -> Ecliptic J2000 orientation matching Solar System & deep-sky catalog!
    skyMesh.quaternion.copy(this.skyGalQuat);
    skyMesh.frustumCulled = false;
    this.scene.add(skyMesh);
  }

  /** Real Hipparcos / J2000 brightest stars & iconic constellation stick figures on the Ecliptic sky */
  private buildBrightStarsAndConstellations(): void {
    const rSky = 98000;
    const pos = new Float32Array(BRIGHT_STARS.length * 3);
    const col = new Float32Array(BRIGHT_STARS.length * 3);
    const sizes = new Float32Array(BRIGHT_STARS.length);
    const alphas = new Float32Array(BRIGHT_STARS.length);
    const c = new THREE.Color();
    BRIGHT_STARS.forEach((s, i) => {
      const d = getStarDir(s.id)!;
      pos[i * 3] = d.x * rSky;
      pos[i * 3 + 1] = d.y * rSky;
      pos[i * 3 + 2] = d.z * rSky;
      c.set(s.color);
      col[i * 3] = c.r; col[i * 3 + 1] = c.g; col[i * 3 + 2] = c.b;
      sizes[i] = Math.max(1.2, 4.6 - s.mag * 0.95);
      alphas[i] = Math.min(1.0, Math.max(0.45, 1.0 - s.mag * 0.14));
    });
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sGeo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    sGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    sGeo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    const starPts = new THREE.Points(sGeo, createGalaxyPointsMaterial(1.6, true));
    starPts.frustumCulled = false;
    this.scene.add(starPts);

    // Subtle constellation lines (Orion, Big Dipper, Cassiopeia, Southern Cross, Cygnus, Scorpius, Summer Triangle)
    const lVerts: number[] = [];
    for (const [aId, bId] of CONSTELLATION_EDGES) {
      const a = getStarDir(aId);
      const b = getStarDir(bId);
      if (!a || !b) continue;
      lVerts.push(a.x * rSky, a.y * rSky, a.z * rSky, b.x * rSky, b.y * rSky, b.z * rSky);
    }
    const lGeo = new THREE.BufferGeometry();
    lGeo.setAttribute('position', new THREE.Float32BufferAttribute(lVerts, 3));
    const lines = new THREE.LineSegments(
      lGeo,
      new THREE.LineBasicMaterial({ color: '#60a5fa', transparent: true, opacity: 0.16, depthWrite: false }),
    );
    lines.frustumCulled = false;
    this.constellationLines = lines;
    this.scene.add(lines);
  }

  /** Toggleable RA/Dec Equatorial J2000 (cyan) & Galactic (amber) celestial sphere coordinate grids */
  private buildCelestialGrids(): void {
    const grp = new THREE.Group();
    const makeGridSphere = (color: string, opacity: number) => {
      const sg = new THREE.SphereGeometry(115000, 24, 12);
      const wire = new THREE.WireframeGeometry(sg);
      const line = new THREE.LineSegments(
        wire,
        new THREE.LineBasicMaterial({ color, transparent: true, opacity, depthWrite: false }),
      );
      line.frustumCulled = false;
      return line;
    };
    const eqGrid = makeGridSphere('#38bdf8', 0.08);
    eqGrid.rotation.x = -EARTH_OBLIQUITY_RAD; // Equatorial J2000 tilted 23.439° from Ecliptic
    const galGrid = makeGridSphere('#fbbf24', 0.075);
    galGrid.quaternion.copy(this.skyGalQuat); // Galactic plane tilted 60.2° from Ecliptic
    grp.add(eqGrid, galGrid);

    // Laniakea Supercluster gravitational watershed flow streamlines converging toward Great Attractor / Shapley
    const attrDir = skyToUnitDirEcliptic(13.48, -31.0);
    const attractor = new THREE.Vector3(attrDir.x * 24000, attrDir.y * 24000, attrDir.z * 24000);
    for (let i = 0; i < 18; i++) {
      const phi = (i / 18) * Math.PI * 2;
      const lat = ((i % 3) - 1) * 0.52;
      const start = new THREE.Vector3(
        Math.cos(lat) * Math.cos(phi) * 28000,
        Math.sin(lat) * 18000,
        Math.cos(lat) * Math.sin(phi) * 28000,
      );
      const mid = start.clone().lerp(attractor, 0.52).add(new THREE.Vector3(Math.sin(phi) * 4200, Math.cos(phi * 2) * 2400, 0));
      const curve = new THREE.QuadraticBezierCurve3(start, mid, attractor);
      grp.add(new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(curve.getPoints(28)),
        new THREE.LineBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false }),
      ));
    }

    // Baryon Acoustic Oscillation (BAO) standard-ruler spherical shells (~490 Mly correlation scale analog)
    for (const rBao of [14500, 22500]) {
      const bao = new THREE.Mesh(
        new THREE.SphereGeometry(rBao, 28, 20),
        new THREE.MeshBasicMaterial({ color: '#38bdf8', wireframe: true, transparent: true, opacity: 0.032, depthWrite: false }),
      );
      grp.add(bao);
    }

    grp.visible = false;
    this.celestialGridsGroup = grp;
    this.scene.add(grp);
  }

  private buildBackgroundStars(): void {
    const count = 8200;
    const positions = new Float32Array(count * 3);
    const colors = new Float32Array(count * 3);
    const sizes = new Float32Array(count);
    const alphas = new Float32Array(count);
    const rng = seededRand(202607);
    const c = new THREE.Color();
    const ca = Math.cos(-0.55);
    const sa = Math.sin(-0.55);
    for (let i = 0; i < count; i++) {
      const inBand = i < 4200;
      const u = rng() * Math.PI * 2;
      const lat = inBand ? ((rng() + rng() + rng()) / 3 - 0.5) * 0.65 : Math.acos(2 * rng() - 1) - Math.PI / 2;
      const rad = 85000 + rng() * 32000;
      const x0 = rad * Math.cos(lat) * Math.cos(u);
      const y0 = rad * Math.sin(lat);
      const z0 = rad * Math.cos(lat) * Math.sin(u);
      positions[i * 3] = x0;
      positions[i * 3 + 1] = y0 * ca - z0 * sa;
      positions[i * 3 + 2] = y0 * sa + z0 * ca;
      const t = rng();
      if (t < 0.14) c.set('#a8cfff');
      else if (t < 0.56) c.set('#f8faff');
      else if (t < 0.80) c.set('#ffe4b8');
      else c.set('#ffb884');
      const mag = Math.pow(rng(), 3.6);
      const b = 0.25 + mag * 1.1;
      colors[i * 3] = c.r * b; colors[i * 3 + 1] = c.g * b; colors[i * 3 + 2] = c.b * b;
      sizes[i] = 0.45 + mag * 2.0;
      alphas[i] = 0.22 + mag * 0.7;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    const pts = new THREE.Points(geo, createGalaxyPointsMaterial(1.3, true));
    pts.frustumCulled = false;
    this.scene.add(pts);
  }

  private buildGravityGrid(): void {
    const geo = new THREE.PlaneGeometry(140, 140, 64, 64);
    geo.rotateX(-Math.PI / 2);
    const posAttr = geo.attributes.position as THREE.BufferAttribute;
    this.gravityGridBasePos = new Float32Array(posAttr.array.length);
    this.gravityGridBasePos.set(posAttr.array);
    geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(posAttr.count * 3), 3));
    this.gravityGridMesh = new THREE.Mesh(
      geo,
      new THREE.MeshBasicMaterial({ vertexColors: true, wireframe: true, transparent: true, opacity: 0.22, depthWrite: false }),
    );
    this.gravityGridMesh.visible = false;
    this.scene.add(this.gravityGridMesh);
  }

  private makeSpaceLabel(text: string, cls: string, onClick: () => void, onDblClick: () => void): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = cls;
    btn.textContent = text;
    btn.style.opacity = '0';
    btn.style.pointerEvents = 'none';
    btn.addEventListener('click', (e) => { e.stopPropagation(); onClick(); });
    btn.addEventListener('dblclick', (e) => { e.stopPropagation(); onDblClick(); });
    this.labelLayer.appendChild(btn);
    return btn;
  }

  public initCosmos(cosmos: CosmosEngine): void {
    this.clearCosmos();
    for (const g of cosmos.galaxies) this.createGalaxyVisual(g);
    for (const n of cosmos.nebulae) this.createNebulaVisual(n);
    for (const c of cosmos.clusters) this.createClusterVisual(c);
    for (const e of cosmos.exotics) this.createExoticVisual(e);
    for (const r of cosmos.regions) this.createRegionVisual(r);
    this.kuiperOortGroup = this.buildKuiperAndOort();
    this.scene.add(this.kuiperOortGroup);
  }

  /** Clear world-space helical corkscrew trails (used when toggling Cosmic Drift off/reset) */
  public clearHelicalTrails(): void {
    for (const ht of this.helicalTrails.values()) {
      ht.line.geometry.dispose();
      this.helicalGroup.remove(ht.line);
    }
    this.helicalTrails.clear();
  }

  public clearCosmos(): void {
    this.clearHelicalTrails();
    for (const rv of this.regionVisuals.values()) { this.scene.remove(rv.root); rv.labelBtn.remove(); }
    this.regionVisuals.clear();
    for (const nv of this.nebulaVisuals.values()) { this.scene.remove(nv.root); nv.labelBtn.remove(); }
    this.nebulaVisuals.clear();
    for (const cv of this.clusterVisuals.values()) { this.scene.remove(cv.root); cv.labelBtn.remove(); }
    this.clusterVisuals.clear();
    for (const ev of this.exoticVisuals.values()) { this.scene.remove(ev.root); ev.labelBtn.remove(); }
    this.exoticVisuals.clear();
    for (const gv of this.galaxyVisuals.values()) { this.scene.remove(gv.root); gv.labelBtn.remove(); }
    this.galaxyVisuals.clear();
    if (this.kuiperOortGroup) { this.scene.remove(this.kuiperOortGroup); this.kuiperOortGroup = null; }
    this.kuiperPointsMat = null;
    this.moonRingTimer = 0;
    this.moonOrbits = [];
    this.magnetosphereGroups = [];
    this.cometTails.clear();
    this.cygnusStream = null;
    this.jwstMarker = null;
    for (const bl of this.bodyLabels.values()) bl.remove();
    this.bodyLabels.clear();
  }

  /** Kuiper Belt (30–55 AU) + Spherical 3D Oort Cloud enveloping our Solar System */
  private buildKuiperAndOort(): THREE.Group {
    const grp = new THREE.Group();
    const rng = seededRand(50501);
    const kCount = 1200;
    const oCount = 2600;
    const total = kCount + oCount;
    const pos = new Float32Array(total * 3);
    const col = new Float32Array(total * 3);
    const sizes = new Float32Array(total);
    const alphas = new Float32Array(total);

    for (let i = 0; i < total; i++) {
      if (i < kCount) {
        // Kuiper Belt torus (30–55 AU * 4.5 = 135–248 scene units)
        const r = 135 + rng() * 112;
        const a = rng() * Math.PI * 2;
        pos[i * 3] = Math.cos(a) * r;
        pos[i * 3 + 1] = (rng() - 0.5) * 26;
        pos[i * 3 + 2] = Math.sin(a) * r;
        col[i * 3] = 0.72; col[i * 3 + 1] = 0.84; col[i * 3 + 2] = 0.96;
        sizes[i] = 0.75 + rng() * 0.8;
        alphas[i] = 0.36;
      } else {
        // 3D Spherical Oort Cloud shell (260–460 scene units)
        const r = 260 + rng() * 200;
        const t = rng() * Math.PI * 2;
        const p = Math.acos(2 * rng() - 1);
        pos[i * 3] = r * Math.sin(p) * Math.cos(t);
        pos[i * 3 + 1] = r * Math.cos(p);
        pos[i * 3 + 2] = r * Math.sin(p) * Math.sin(t);
        col[i * 3] = 0.65; col[i * 3 + 1] = 0.78; col[i * 3 + 2] = 0.92;
        sizes[i] = 0.65 + rng() * 0.65;
        alphas[i] = 0.22;
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
    geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
    this.kuiperPointsMat = createGalaxyPointsMaterial(1.05, true);
    this.kuiperPointsMat.uniforms.uDiffRot.value = 14.0;
    this.kuiperPointsMat.uniforms.uCoreRadius.value = 55.0;
    grp.add(new THREE.Points(geo, this.kuiperPointsMat));

    // Soft Fresnel shells (fade smoothly to zero at silhouettes — zero hard circular edge in space!)
    const makeSoftShell = (radius: number, colorHex: string, peakOpacity: number) => new THREE.Mesh(
      new THREE.SphereGeometry(radius, 36, 28),
      new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.BackSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uColor: { value: new THREE.Color(colorHex) },
          uOpacity: { value: peakOpacity },
        },
        vertexShader: /* glsl */ `
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            vN = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vV = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uColor;
          uniform float uOpacity;
          varying vec3 vN;
          varying vec3 vV;
          void main() {
            float d = abs(dot(normalize(vN), normalize(vV)));
            float soft = smoothstep(0.0, 0.72, d) * pow(1.0 - d, 2.2);
            gl_FragColor = vec4(uColor * soft * uOpacity * 3.0, soft * uOpacity);
          }
        `,
      }),
    );
    grp.add(makeSoftShell(760, '#60a5fa', 0.012)); // Local Bubble cavity (~1,000 ly)
    grp.add(makeSoftShell(420, '#38bdf8', 0.016)); // Heliosphere boundary

    // Sunlit Zodiacal Light / Gegenschein interplanetary dust wedge in the Ecliptic plane (~0.9–26 AU)
    const zodGeo = new THREE.RingGeometry(0.9, 26 * 4.5, 72, 1);
    zodGeo.rotateX(-Math.PI / 2);
    const zodMat = new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      vertexShader: /* glsl */ `
        varying vec3 vPos;
        void main() { vPos = position; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
      `,
      fragmentShader: /* glsl */ `
        varying vec3 vPos;
        void main() {
          float r = length(vPos.xz);
          float inner = smoothstep(0.9, 4.5, r);
          float outer = smoothstep(117.0, 12.0, r);
          float falloff = pow(clamp(12.0 / max(r, 1.0), 0.0, 1.0), 1.3);
          float a = inner * outer * falloff * 0.055;
          if (a < 0.002) discard;
          gl_FragColor = vec4(vec3(0.92, 0.88, 0.78) * a * 2.2, a);
        }
      `,
    });
    grp.add(new THREE.Mesh(zodGeo, zodMat));

    // Real deep-space human spacecraft markers (Voyager 1 @ 166 AU, Voyager 2 @ 138 AU, New Horizons @ 60 AU, JWST @ L2)
    const craftSpecs: Array<{ name: string; ra: number; dec: number; distAU: number; color: string }> = [
      { name: 'Voyager 1', ra: 17.21, dec: 12.4, distAU: 166, color: '#6ee7b7' },
      { name: 'Voyager 2', ra: 20.09, dec: -58.9, distAU: 138, color: '#34d399' },
      { name: 'New Horizons', ra: 19.65, dec: -20.8, distAU: 60, color: '#fbbf24' },
    ];
    for (const sc of craftSpecs) {
      const dir = skyToUnitDirEcliptic(sc.ra, sc.dec);
      const rScene = Math.min(480, sc.distAU * 4.5);
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: sc.color, transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      sp.position.set(dir.x * rScene, dir.y * rScene, dir.z * rScene);
      sp.scale.setScalar(2.2);
      grp.add(sp);
    }
    this.jwstMarker = new THREE.Sprite(
      new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#fde047', transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false }),
    );
    this.jwstMarker.scale.setScalar(0.55);
    grp.add(this.jwstMarker);
    return grp;
  }

  private createExoticVisual(ex: ExoticStructure): void {
    const root = new THREE.Group();
    const spinGroup = new THREE.Group();
    root.add(spinGroup);

    if (ex.kind === 'quasar') {
      // Hyper-luminous TON 618 / 3C 273 Quasar: ray-marched BH + blinding core + colossal twin beams!
      const bh = new THREE.Mesh(this.bhSphereGeo, createRaymarchedBlackHoleMaterial());
      const bhMat = bh.material as THREE.ShaderMaterial;
      bhMat.uniforms.uRs.value = ex.radius * 0.11;
      bhMat.uniforms.uFlare.value = 1.65;
      const tilt = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.24, 0, -0.1));
      bhMat.uniforms.uDiskTilt.value.copy(new THREE.Matrix3().setFromMatrix4(tilt).transpose());
      bh.scale.setScalar(ex.radius * 0.11);
      bh.userData.exoticRs = ex.radius * 0.11;
      spinGroup.add(bh);

      const glare = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: ex.color, transparent: true, opacity: 0.96, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      glare.scale.setScalar(ex.radius * 7.5);
      spinGroup.add(glare);
      spinGroup.add(this.createRelativisticJets(ex.radius * 18, ex.radius * 0.65, '#bae6fd', ex.oneSidedJet));
    } else if (ex.kind === 'gw_merger') {
      // Spiraling binary ray-marched black holes + rotating quadrupole Gravitational Wave ripple sheet!
      const gwGeo = new THREE.PlaneGeometry(118, 118, 96, 96);
      gwGeo.rotateX(-Math.PI / 2);
      const gwMesh = new THREE.Mesh(gwGeo, createGravWaveMaterial());
      gwMesh.userData.isShaderTime = true;
      root.add(gwMesh);

      const bh1 = new THREE.Mesh(this.sphereGeo, new THREE.MeshBasicMaterial({ color: '#000000' }));
      bh1.scale.setScalar(1.9);
      bh1.position.set(4.5, 0, 0);
      // Sharp photon-ring Einstein halo around each binary black hole shadow!
      const pRingGeo = new THREE.RingGeometry(1.02, 1.16, 48);
      const pRingMat = new THREE.MeshBasicMaterial({ color: '#ffcb88', side: THREE.DoubleSide, transparent: true, opacity: 0.92, blending: THREE.AdditiveBlending, depthWrite: false });
      const pr1 = new THREE.Mesh(pRingGeo, pRingMat);
      pr1.userData.isBillboard = true;
      bh1.add(pr1);
      const ring1 = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#60a5fa', transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring1.scale.setScalar(7.5);
      bh1.add(ring1);

      const bh2 = new THREE.Mesh(this.sphereGeo, new THREE.MeshBasicMaterial({ color: '#000000' }));
      bh2.scale.setScalar(1.6);
      bh2.position.set(-4.5, 0, 0);
      const pr2 = new THREE.Mesh(pRingGeo, pRingMat);
      pr2.userData.isBillboard = true;
      bh2.add(pr2);
      const ring2 = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#93c5fd', transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring2.scale.setScalar(6.5);
      bh2.add(ring2);

      spinGroup.add(bh1, bh2);
      spinGroup.userData.gwInspiral = true;
    } else if (ex.kind === 'kilonova') {
      // GW170817: asymmetric blue polar ejecta + slower warm-red equatorial lanthanide torus + off-axis GRB jet (~20°)!
      const polarBlue = new THREE.Mesh(
        this.sphereGeo,
        new THREE.MeshBasicMaterial({ color: '#38bdf8', transparent: true, opacity: 0.26, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      polarBlue.scale.set(10, 18, 10);
      polarBlue.userData.kiloShell = 1;
      const eqRed = new THREE.Mesh(
        new THREE.TorusGeometry(11, 4.2, 16, 48),
        new THREE.MeshBasicMaterial({ color: '#ef4444', transparent: true, opacity: 0.22, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      eqRed.rotation.x = Math.PI / 2;
      eqRed.userData.kiloShell = 2;
      const offAxisJet = this.createRelativisticJets(56, 2.6, '#93c5fd');
      offAxisJet.rotation.z = 0.35; // ~20° off-axis GRB afterglow!
      root.add(polarBlue, eqRed, offAxisJet);

      const ns1 = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#7ae6ff', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      ns1.scale.setScalar(6.5); ns1.position.set(2.4, 0, 0);
      const ns2 = ns1.clone(); ns2.position.set(-2.4, 0, 0);
      spinGroup.add(ns1, ns2);
      spinGroup.userData.kiloInspiral = true;
    } else if (ex.kind === 'tde') {
      // Visible Spaghettification! Black hole + helical glowing plasma stream + stretched doomed star
      const bh = new THREE.Mesh(this.sphereGeo, new THREE.MeshBasicMaterial({ color: '#000000' }));
      bh.scale.setScalar(1.8);
      const diskHalo = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#fb923c', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
      diskHalo.scale.setScalar(12);
      bh.add(diskHalo);
      root.add(bh);
      spinGroup.add(createTDEStreamMesh(1.2));
      const star = new THREE.Mesh(this.sphereGeo, createStarMaterial('#ffd27d'));
      star.scale.set(2.2, 0.95, 1.0); // visibly tidally stretched!
      star.position.set(16.8, 0, 0);
      spinGroup.add(star);
      spinGroup.userData.fastOrbit = 0.28;
    } else if (ex.kind === 'proto_disk') {
      const star = new THREE.Mesh(this.sphereGeo, createStarMaterial('#ffcb77'));
      star.scale.setScalar(1.5);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#ffd89a', transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.scale.setScalar(11);
      root.add(star, glow);
      const dGeo = new THREE.PlaneGeometry(42, 42, 1, 1);
      dGeo.rotateX(-Math.PI / 2);
      const disk = new THREE.Mesh(dGeo, createProtoDiskMaterial());
      disk.userData.isShaderTime = true;
      disk.rotation.x = 0.35;
      root.add(disk);
    } else if (ex.kind === 'dark_nebula') {
      // Dense non-additive dark molecular dust blocking background starlight!
      const rng = seededRand(6868);
      const count = 90;
      const pos = new Float32Array(count * 3);
      const col = new Float32Array(count * 3);
      const size = new Float32Array(count);
      const alpha = new Float32Array(count);
      for (let i = 0; i < count; i++) {
        const r = ex.radius * 0.65 * Math.pow(rng(), 0.7);
        const t = rng() * Math.PI * 2;
        const p = Math.acos(2 * rng() - 1);
        pos[i * 3] = r * Math.sin(p) * Math.cos(t);
        pos[i * 3 + 1] = r * Math.cos(p) * 0.8;
        pos[i * 3 + 2] = r * Math.sin(p) * Math.sin(t);
        col[i * 3] = 0.01; col[i * 3 + 1] = 0.01; col[i * 3 + 2] = 0.015;
        size[i] = ex.radius * (0.45 + rng() * 0.38);
        alpha[i] = 0.78;
      }
      const nGeo = new THREE.BufferGeometry();
      nGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      nGeo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
      nGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
      nGeo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
      const darkMat = createNebulaPointsMaterial(getNebulaPuffTexture());
      darkMat.blending = THREE.NormalBlending;
      spinGroup.add(new THREE.Points(nGeo, darkMat));
    } else if (ex.kind === 'einstein_cluster') {
      const eMat = createEinsteinRingMaterial();
      const arcPlane = new THREE.Mesh(new THREE.PlaneGeometry(ex.radius * 2.4, ex.radius * 2.4), eMat);
      arcPlane.userData.isBillboard = true;
      arcPlane.userData.isShaderTime = true;
      root.add(arcPlane);
      const coreGlow = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#ffe4b5', transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false }));
      coreGlow.scale.setScalar(ex.radius * 0.72);
      root.add(coreGlow);
      // 3D foreground cluster of golden elliptical galaxies doing the gravitational lensing!
      const cRng = seededRand(2218);
      for (let gi = 0; gi < 26; gi++) {
        const gr = ex.radius * (0.08 + Math.pow(cRng(), 0.75) * 0.44);
        const gt = cRng() * Math.PI * 2;
        const gp = Math.acos(2 * cRng() - 1);
        const gal = new THREE.Sprite(new THREE.SpriteMaterial({
          map: getStarGlowTexture(),
          color: cRng() < 0.75 ? '#ffdca8' : '#fde68a',
          transparent: true,
          opacity: 0.65 + cRng() * 0.3,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }));
        gal.position.set(gr * Math.sin(gp) * Math.cos(gt), gr * Math.cos(gp) * 0.7, gr * Math.sin(gp) * Math.sin(gt));
        gal.scale.setScalar(ex.radius * (0.08 + cRng() * 0.14));
        root.add(gal);
      }
    } else if (ex.kind === 'rogue_planet') {
      const pTex = getPlanetTextures('rogue', '#a8322d', 404);
      const pMesh = new THREE.Mesh(this.sphereGeo, new THREE.MeshBasicMaterial({ map: pTex.map }));
      pMesh.scale.setScalar(ex.radius);
      const atmo = new THREE.Mesh(this.sphereGeo, createAtmosphereMaterial('#991b1b', 0.45));
      atmo.scale.setScalar(ex.radius * 1.12);
      spinGroup.add(pMesh, atmo);
    } else if (ex.kind === 'brown_dwarf') {
      const bdTex = getPlanetTextures('brown_dwarf', '#b5495b', 505);
      const b1 = new THREE.Mesh(this.sphereGeo, new THREE.MeshBasicMaterial({ map: bdTex.map }));
      b1.scale.setScalar(1.3); b1.position.set(2.4, 0, 0);
      const b2 = new THREE.Mesh(this.sphereGeo, new THREE.MeshBasicMaterial({ map: bdTex.map }));
      b2.scale.setScalar(1.1); b2.position.set(-2.4, 0, 0);
      spinGroup.add(b1, b2);
      spinGroup.userData.fastOrbit = 0.65;
    } else if (ex.kind === 'fermi_bubbles') {
      // Ghostly volumetric 50,000-ly Fermi gamma-ray / eROSITA X-ray lobes (soft Fresnel edges, zero hard ovals!)
      const bGeo = new THREE.SphereGeometry(ex.radius * 0.36, 48, 32);
      const mat = new THREE.ShaderMaterial({
        transparent: true,
        depthWrite: false,
        side: THREE.FrontSide,
        blending: THREE.AdditiveBlending,
        uniforms: {
          uInnerCol: { value: new THREE.Color('#c084fc') },
          uRimCol: { value: new THREE.Color('#6366f1') },
        },
        vertexShader: /* glsl */ `
          varying vec3 vNormal;
          varying vec3 vViewDir;
          varying vec3 vLocalPos;
          void main() {
            vLocalPos = normalize(position);
            vNormal = normalize(normalMatrix * normal);
            vec4 mv = modelViewMatrix * vec4(position, 1.0);
            vViewDir = normalize(-mv.xyz);
            gl_Position = projectionMatrix * mv;
          }
        `,
        fragmentShader: /* glsl */ `
          uniform vec3 uInnerCol;
          uniform vec3 uRimCol;
          varying vec3 vNormal;
          varying vec3 vViewDir;
          varying vec3 vLocalPos;
          void main() {
            float ndv = abs(dot(normalize(vNormal), normalize(vViewDir)));
            // Soft gossamer shell: peaks softly inside the silhouette, fades cleanly to 0 right at the edge!
            float shell = smoothstep(0.0, 0.38, ndv) * (0.35 + 0.65 * pow(clamp(1.0 - ndv, 0.0, 1.0), 1.6));
            float wisp = 0.78 + 0.22 * sin(vLocalPos.x * 7.0 + vLocalPos.y * 5.0) * cos(vLocalPos.z * 6.0);
            vec3 col = mix(uRimCol, uInnerCol, smoothstep(0.1, 0.7, ndv));
            float alpha = shell * wisp * 0.11;
            if (alpha < 0.002) discard;
            gl_FragColor = vec4(col * (0.8 + 0.6 * shell), alpha);
          }
        `,
      });
      const top = new THREE.Mesh(bGeo, mat);
      top.scale.set(0.72, 1.38, 0.72); top.position.y = ex.radius * 0.48;
      const bot = top.clone(); bot.position.y = -ex.radius * 0.48;
      const frame = new THREE.Group();
      frame.quaternion.copy(this.skyGalQuat);
      frame.add(top, bot);
      root.add(frame);
    } else if (ex.kind === 'sgr_dwarf') {
      // Shredded tidal stellar stream wrapping around the Milky Way halo
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 90; i++) {
        const a = (i / 90) * Math.PI * 2.4;
        const r = ex.radius * (0.65 + 0.25 * Math.sin(a * 1.5));
        pts.push(new THREE.Vector3(Math.cos(a) * r, Math.sin(a) * r * 0.7, Math.sin(a * 0.5) * r * 0.4));
      }
      const lGeo = new THREE.BufferGeometry().setFromPoints(pts);
      root.add(new THREE.Line(lGeo, new THREE.LineBasicMaterial({ color: '#fde68a', transparent: true, opacity: 0.45 })));
      const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#fbbf24', transparent: true, opacity: 0.75, blending: THREE.AdditiveBlending, depthWrite: false }));
      core.scale.setScalar(ex.radius * 0.28);
      root.add(core);
    } else if (ex.kind === 'wr_pinwheel') {
      // Archimedean colliding-wind dust pinwheel spiral (WR 104)!
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 140; i++) {
        const t = i / 140;
        const ang = t * Math.PI * 5.2;
        const r = t * ex.radius;
        pts.push(new THREE.Vector3(Math.cos(ang) * r, 0, Math.sin(ang) * r));
      }
      spinGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#fbbf24', transparent: true, opacity: 0.85 })));
      const star = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#fff3c4', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      star.scale.setScalar(12);
      root.add(star);
      spinGroup.userData.fastOrbit = 0.55;
    } else if (ex.kind === 'magnetar') {
      const ns = new THREE.Mesh(this.sphereGeo, createStarMaterial('#d8b4fe'));
      ns.scale.setScalar(1.2);
      const glow = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#a855f7', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      glow.scale.setScalar(14);
      spinGroup.add(ns, glow);
      // Iconic dipolar magnetic field loops!
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * Math.PI * 2;
        const loopPts: THREE.Vector3[] = [];
        for (let k = 0; k <= 32; k++) {
          const th = (k / 32) * Math.PI;
          const r = 11 * Math.pow(Math.sin(th), 2) + 1.1;
          loopPts.push(new THREE.Vector3(Math.cos(a) * r * Math.sin(th), r * Math.cos(th), Math.sin(a) * r * Math.sin(th)));
        }
        spinGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(loopPts), new THREE.LineBasicMaterial({ color: '#c084fc', transparent: true, opacity: 0.55 })));
      }
      spinGroup.userData.fastOrbit = 1.4;
    } else if (ex.kind === 'double_pulsar') {
      const p1 = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#67e8f9', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      p1.scale.setScalar(6.5); p1.position.set(4.0, 0, 0);
      p1.add(this.createRelativisticJets(16, 0.5, '#7dd3fc'));
      const p2 = p1.clone(); p2.position.set(-4.0, 0, 0);
      spinGroup.add(p1, p2);
      spinGroup.userData.fastOrbit = 1.1;
    } else if (ex.kind === 'frb') {
      const shell = new THREE.Mesh(
        this.sphereGeo,
        new THREE.MeshBasicMaterial({ color: '#22d3ee', transparent: true, opacity: 0.35, blending: THREE.AdditiveBlending, depthWrite: false, wireframe: true }),
      );
      shell.scale.setScalar(ex.radius * 0.4);
      shell.userData.kiloShell = 1;
      const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#a5f3fc', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      core.scale.setScalar(ex.radius * 0.35);
      root.add(shell, core);
    } else if (ex.kind === 'microquasar') {
      // SS 433: precessing 0.26c corkscrew jets!
      const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#38bdf8', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      core.scale.setScalar(11);
      root.add(core);
      for (const sgn of [1, -1]) {
        const pts: THREE.Vector3[] = [];
        for (let i = 0; i <= 90; i++) {
          const t = i / 90;
          const y = sgn * t * ex.radius * 1.4;
          const r = t * ex.radius * 0.35;
          const ang = t * Math.PI * 6;
          pts.push(new THREE.Vector3(Math.cos(ang) * r, y, Math.sin(ang) * r));
        }
        spinGroup.add(new THREE.Line(new THREE.BufferGeometry().setFromPoints(pts), new THREE.LineBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.72 })));
      }
      spinGroup.userData.fastOrbit = 0.85;
    } else if (ex.kind === 'debris_disk') {
      const star = new THREE.Mesh(this.sphereGeo, createStarMaterial('#e8f2ff'));
      star.scale.setScalar(1.3);
      const rGeo = new THREE.RingGeometry(15, 21, 96);
      rGeo.rotateX(-Math.PI / 2);
      const ring = new THREE.Mesh(rGeo, new THREE.MeshBasicMaterial({ color: '#cbd5e1', side: THREE.DoubleSide, transparent: true, opacity: 0.32, blending: THREE.AdditiveBlending, depthWrite: false }));
      ring.rotation.x = 0.42;
      root.add(star, ring);
    } else if (ex.kind === 'bootes_void') {
      const voidShell = new THREE.Mesh(
        this.sphereGeo,
        new THREE.MeshBasicMaterial({ color: '#334155', wireframe: true, transparent: true, opacity: 0.14, depthWrite: false }),
      );
      voidShell.scale.setScalar(ex.radius * 0.65);
      root.add(voidShell);
    } else if (ex.kind === 'einstein_cross') {
      // Central golden lensing galaxy + 4 symmetric quadruply lensed blue-white quasar images!
      const lensGal = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#ffd999', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
      lensGal.scale.setScalar(ex.radius * 0.55);
      root.add(lensGal);
      const crossOffsets: [number, number][] = [[1, 0], [-1, 0], [0, 1], [0, -1]];
      for (const [ox, oy] of crossOffsets) {
        const qImg = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#a8e6ff', transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false }));
        qImg.position.set(ox * ex.radius * 0.28, oy * ex.radius * 0.28, 0);
        qImg.scale.setScalar(ex.radius * 0.22);
        root.add(qImg);
      }
    } else if (ex.kind === 'hh_jet') {
      const core = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#fde68a', transparent: true, blending: THREE.AdditiveBlending, depthWrite: false }));
      core.scale.setScalar(16);
      root.add(core, this.createRelativisticJets(ex.radius * 1.9, ex.radius * 0.14, '#38bdf8'));
    } else if (ex.kind === 'bok_globule') {
      const nGeo = new THREE.BufferGeometry();
      const rng = seededRand(4041);
      const pos = new Float32Array(42 * 3), col = new Float32Array(42 * 3), sz = new Float32Array(42), al = new Float32Array(42);
      for (let i = 0; i < 42; i++) {
        const r = ex.radius * 0.5 * Math.pow(rng(), 0.7);
        const t = rng() * Math.PI * 2, p = Math.acos(2 * rng() - 1);
        pos[i * 3] = r * Math.sin(p) * Math.cos(t); pos[i * 3 + 1] = r * Math.cos(p); pos[i * 3 + 2] = r * Math.sin(p) * Math.sin(t);
        col[i * 3] = 0.015; col[i * 3 + 1] = 0.018; col[i * 3 + 2] = 0.025;
        sz[i] = ex.radius * 0.55; al[i] = 0.85;
      }
      nGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      nGeo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
      nGeo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
      nGeo.setAttribute('aAlpha', new THREE.BufferAttribute(al, 1));
      const dMat = createNebulaPointsMaterial(getNebulaPuffTexture());
      dMat.blending = THREE.NormalBlending;
      root.add(new THREE.Points(nGeo, dMat));
    } else if (ex.kind === 'radcliffe_wave') {
      // Soft undulating filament of star-forming molecular gas clouds & young blue/pink stars
      const rCount = 220;
      const rPos = new Float32Array(rCount * 3);
      const rCol = new Float32Array(rCount * 3);
      const rSz = new Float32Array(rCount);
      const rAl = new Float32Array(rCount);
      const rRng = seededRand(44109);
      const cPink = new THREE.Color('#f472b6');
      const cBlue = new THREE.Color('#7dd3fc');
      const cTmp = new THREE.Color();
      for (let i = 0; i < rCount; i++) {
        const t = (rRng() - 0.5) * 2;
        const cx = t * ex.radius;
        const cy = Math.sin(t * Math.PI * 2) * ex.radius * 0.14;
        const cz = t * ex.radius * 0.18;
        const spread = ex.radius * 0.055;
        rPos[i * 3] = cx + (rRng() - 0.5) * spread * 1.4;
        rPos[i * 3 + 1] = cy + (rRng() - 0.5) * spread;
        rPos[i * 3 + 2] = cz + (rRng() - 0.5) * spread;
        cTmp.copy(rRng() < 0.55 ? cPink : cBlue);
        rCol[i * 3] = cTmp.r; rCol[i * 3 + 1] = cTmp.g; rCol[i * 3 + 2] = cTmp.b;
        const edgeFade = 1 - Math.pow(Math.abs(t), 2.5);
        rSz[i] = (14 + rRng() * 26) * (0.65 + 0.35 * edgeFade);
        rAl[i] = (0.04 + rRng() * 0.06) * edgeFade;
      }
      const rGeo = new THREE.BufferGeometry();
      rGeo.setAttribute('position', new THREE.BufferAttribute(rPos, 3));
      rGeo.setAttribute('aColor', new THREE.BufferAttribute(rCol, 3));
      rGeo.setAttribute('aSize', new THREE.BufferAttribute(rSz, 1));
      rGeo.setAttribute('aAlpha', new THREE.BufferAttribute(rAl, 1));
      root.add(new THREE.Points(rGeo, createNebulaPointsMaterial(getNebulaPuffTexture())));
    } else if (ex.kind === 'galaxy_group' || ex.kind === 'shapley') {
      const count = ex.kind === 'shapley' ? 48 : 5;
      const gRng = seededRand(ex.kind === 'shapley' ? 8811 : 9205);
      for (let i = 0; i < count; i++) {
        const r = ex.radius * (ex.kind === 'shapley' ? Math.pow(gRng(), 0.7) * 0.8 : 0.25 + gRng() * 0.45);
        const t = gRng() * Math.PI * 2, p = Math.acos(2 * gRng() - 1);
        const sp = new THREE.Sprite(new THREE.SpriteMaterial({
          map: getStarGlowTexture(),
          color: gRng() < 0.65 ? '#ffe4b5' : '#93c5fd',
          transparent: true, opacity: 0.78, blending: THREE.AdditiveBlending, depthWrite: false,
        }));
        sp.position.set(r * Math.sin(p) * Math.cos(t), r * Math.cos(p) * 0.55, r * Math.sin(p) * Math.sin(t));
        sp.scale.setScalar(ex.radius * (ex.kind === 'shapley' ? 0.14 : 0.34));
        root.add(sp);
      }
    }

    this.scene.add(root);
    const labelBtn = this.makeSpaceLabel(
      ex.name, 'space-beacon-label is-exotic',
      () => this.onLabelSelect?.({ kind: 'exotic', exoticId: ex.id }, false),
      () => this.onLabelSelect?.({ kind: 'exotic', exoticId: ex.id }, true),
    );
    this.exoticVisuals.set(ex.id, { root, spinGroup, labelBtn });
  }

  /** Build true 3D volumetric Nebulae (Pillars of Creation, Ring/Helix, Orion, Crab!) */
  private createNebulaVisual(n: NebulaStructure): void {
    const root = new THREE.Group();
    const spinGroup = new THREE.Group();
    root.add(spinGroup);
    const rng = seededRand(n.id.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 29));
    const c1 = new THREE.Color(n.colors[0]);
    const c2 = new THREE.Color(n.colors[1]);
    const c3 = new THREE.Color(n.colors[2]);

    const puffs = n.kind === 'pillars' ? 220 : n.kind === 'ring' || n.kind === 'helix' ? 180 : 260;
    const pPos = new Float32Array(puffs * 3);
    const pCol = new Float32Array(puffs * 3);
    const pSize = new Float32Array(puffs);
    const pAlpha = new Float32Array(puffs);

    for (let i = 0; i < puffs; i++) {
      let x = 0, y = 0, z = 0;
      const col = new THREE.Color();
      if (n.kind === 'pillars') {
        // Three iconic towering 3D dust pillars!
        const pIdx = i % 3;
        const baseX = (pIdx - 1) * n.radius * 0.42;
        const height = n.radius * (pIdx === 0 ? 1.05 : pIdx === 1 ? 0.78 : 0.56);
        const t = rng();
        x = baseX + (rng() - 0.5) * n.radius * (0.24 - 0.08 * t);
        y = (t - 0.5) * height;
        z = (rng() - 0.5) * n.radius * 0.24;
        col.copy(t > 0.7 ? c2 : t > 0.35 ? c1 : c3);
        pSize[i] = n.radius * (0.24 + rng() * 0.22);
        pAlpha[i] = 0.085 + rng() * 0.06;
      } else if (n.kind === 'homunculus') {
        // Bipolar hourglass dust lobes (Eta Carinae!)
        const lobe = i % 2 === 0 ? 1 : -1;
        const th = rng() * Math.PI * 2;
        const u = rng();
        const rLobe = Math.sin(u * Math.PI) * n.radius * 0.38;
        x = Math.cos(th) * rLobe + (rng() - 0.5) * 10;
        y = lobe * u * n.radius * 0.72;
        z = Math.sin(th) * rLobe + (rng() - 0.5) * 10;
        col.copy(u > 0.5 ? c1 : c2);
        pSize[i] = n.radius * 0.22;
        pAlpha[i] = 0.095;
      } else if (n.kind === 'triple_ring') {
        // SN 1987A iconic equatorial ring + two offset hourglass rings!
        const rIdx = i % 3;
        const th = rng() * Math.PI * 2;
        const rr = n.radius * (rIdx === 0 ? 0.42 : 0.58);
        x = Math.cos(th) * rr;
        y = rIdx === 0 ? (rng() - 0.5) * 8 : (rIdx === 1 ? 1 : -1) * n.radius * 0.46;
        z = Math.sin(th) * rr;
        col.copy(rIdx === 0 ? c2 : c1);
        pSize[i] = n.radius * 0.14;
        pAlpha[i] = 0.14;
      } else if (n.kind === 'veil') {
        // Delicate filamentary shock-shell arc (Cygnus Loop)
        const th = rng() * Math.PI * 2;
        const ph = (rng() - 0.5) * Math.PI * 0.9;
        const rr = n.radius * (0.82 + (rng() - 0.5) * 0.12);
        x = Math.cos(ph) * Math.cos(th) * rr;
        y = Math.sin(ph) * rr;
        z = Math.cos(ph) * Math.sin(th) * rr;
        col.copy(i % 2 === 0 ? c1 : c2);
        pSize[i] = n.radius * 0.18;
        pAlpha[i] = 0.075;
      } else if (n.kind === 'ring' || n.kind === 'helix') {
        // Sculpted 3D torus/shell around central dying white dwarf
        const angle = rng() * Math.PI * 2;
        const minor = (rng() - 0.5) * n.radius * 0.28;
        const rad = n.radius * (0.58 + (rng() - 0.5) * 0.22);
        x = Math.cos(angle) * rad;
        y = minor + (rng() - 0.5) * n.radius * 0.14;
        z = Math.sin(angle) * rad;
        col.copy(rad < n.radius * 0.55 ? c1 : rad < n.radius * 0.64 ? c2 : c3);
        pSize[i] = n.radius * (0.22 + rng() * 0.18);
        pAlpha[i] = 0.085 + rng() * 0.05;
      } else {
        // Sculpted 3D volumetric emission / supernova filament cavern
        const rad = n.radius * Math.pow(rng(), 0.72);
        const theta = rng() * Math.PI * 2;
        const phi = Math.acos(2 * rng() - 1);
        x = rad * Math.sin(phi) * Math.cos(theta);
        y = rad * Math.cos(phi) * 0.78;
        z = rad * Math.sin(phi) * Math.sin(theta);
        const rPick = rng();
        col.copy(rPick < 0.4 ? c1 : rPick < 0.75 ? c2 : c3);
        pSize[i] = n.radius * (0.28 + rng() * 0.32);
        pAlpha[i] = 0.065 + rng() * 0.045;
      }
      pPos[i * 3] = x; pPos[i * 3 + 1] = y; pPos[i * 3 + 2] = z;
      pCol[i * 3] = col.r; pCol[i * 3 + 1] = col.g; pCol[i * 3 + 2] = col.b;
    }

    const pGeo = new THREE.BufferGeometry();
    pGeo.setAttribute('position', new THREE.BufferAttribute(pPos, 3));
    pGeo.setAttribute('aColor', new THREE.BufferAttribute(pCol, 3));
    pGeo.setAttribute('aSize', new THREE.BufferAttribute(pSize, 1));
    pGeo.setAttribute('aAlpha', new THREE.BufferAttribute(pAlpha, 1));
    spinGroup.add(new THREE.Points(pGeo, createNebulaPointsMaterial(getNebulaPuffTexture())));

    if (n.kind === 'ring' || n.kind === 'helix') {
      spinGroup.rotation.x = 0.65;
      spinGroup.rotation.z = -0.35;
    }

    // Embedded hot young OB stars / central White Dwarf / Crab Pulsar
    const sCount = n.starCount;
    const sPos = new Float32Array(sCount * 3);
    const sCol = new Float32Array(sCount * 3);
    const sSize = new Float32Array(sCount);
    const sAlpha = new Float32Array(sCount);
    for (let i = 0; i < sCount; i++) {
      const r = n.radius * 0.55 * Math.pow(rng(), 1.3);
      const t = rng() * Math.PI * 2;
      const p = Math.acos(2 * rng() - 1);
      sPos[i * 3] = r * Math.sin(p) * Math.cos(t);
      sPos[i * 3 + 1] = r * Math.cos(p);
      sPos[i * 3 + 2] = r * Math.sin(p) * Math.sin(t);
      sCol[i * 3] = 0.85; sCol[i * 3 + 1] = 0.93; sCol[i * 3 + 2] = 1.0;
      sSize[i] = 1.5 + rng() * 2.5;
      sAlpha[i] = 0.9;
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    sGeo.setAttribute('aColor', new THREE.BufferAttribute(sCol, 3));
    sGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1));
    sGeo.setAttribute('aAlpha', new THREE.BufferAttribute(sAlpha, 1));
    spinGroup.add(new THREE.Points(sGeo, createGalaxyPointsMaterial(2.6, true)));

    if (n.hasWhiteDwarf || n.hasPulsar) {
      const coreGlow = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: getStarGlowTexture(), color: n.hasPulsar ? '#7ae6ff' : '#e0f2fe',
          transparent: true, opacity: 0.95, blending: THREE.AdditiveBlending, depthWrite: false,
        }),
      );
      coreGlow.scale.setScalar(n.radius * 0.16);
      root.add(coreGlow);
    }

    if (n.hasPulsar) {
      // Soft feathered synchrotron jets from the Crab / Cas A central pulsar
      const jet = this.createRelativisticJets(n.radius * 0.72, n.radius * 0.06, '#7dd3fc');
      root.add(jet);
    }

    this.scene.add(root);
    const labelBtn = this.makeSpaceLabel(
      n.name, 'space-beacon-label is-nebula',
      () => this.onLabelSelect?.({ kind: 'nebula', nebulaId: n.id }, false),
      () => this.onLabelSelect?.({ kind: 'nebula', nebulaId: n.id }, true),
    );
    this.nebulaVisuals.set(n.id, { root, spinGroup, labelBtn });
  }

  private createClusterVisual(c: ClusterStructure): void {
    const root = new THREE.Group();
    const spinGroup = new THREE.Group();
    root.add(spinGroup);
    const rng = seededRand(c.id.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 53));
    const core = new THREE.Color(c.coreColor);
    const outer = new THREE.Color(c.outerColor);

    const n = c.starCount;
    const pos = new Float32Array(n * 3);
    const col = new Float32Array(n * 3);
    const size = new Float32Array(n);
    const alpha = new Float32Array(n);
    for (let i = 0; i < n; i++) {
      const r = c.radius * (c.kind === 'globular' ? Math.pow(rng(), 2.4) : Math.pow(rng(), 0.9));
      const t = rng() * Math.PI * 2;
      const p = Math.acos(2 * rng() - 1);
      pos[i * 3] = r * Math.sin(p) * Math.cos(t);
      pos[i * 3 + 1] = r * Math.cos(p);
      pos[i * 3 + 2] = r * Math.sin(p) * Math.sin(t);
      const tc = new THREE.Color().copy(core).lerp(outer, r / c.radius);
      col[i * 3] = tc.r; col[i * 3 + 1] = tc.g; col[i * 3 + 2] = tc.b;
      size[i] = c.kind === 'open' ? 2.2 + rng() * 3.8 : 0.9 + rng() * 1.6;
      alpha[i] = c.kind === 'open' ? 0.95 : 0.65 + rng() * 0.3;
    }
    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    sGeo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
    sGeo.setAttribute('aSize', new THREE.BufferAttribute(size, 1));
    sGeo.setAttribute('aAlpha', new THREE.BufferAttribute(alpha, 1));
    spinGroup.add(new THREE.Points(sGeo, createGalaxyPointsMaterial(2.8, true)));

    // Soft glowing core halo
    const glow = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getStarGlowTexture(), color: c.coreColor, transparent: true,
        opacity: c.kind === 'globular' ? 0.72 : 0.38, blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    glow.scale.setScalar(c.radius * (c.kind === 'globular' ? 0.85 : 1.4));
    spinGroup.add(glow);

    this.scene.add(root);
    const labelBtn = this.makeSpaceLabel(
      c.name, 'space-beacon-label is-cluster',
      () => this.onLabelSelect?.({ kind: 'cluster', clusterId: c.id }, false),
      () => this.onLabelSelect?.({ kind: 'cluster', clusterId: c.id }, true),
    );
    this.clusterVisuals.set(c.id, { root, spinGroup, labelBtn });
  }

  private createFeatheredBeamMaterial(colorHex: string, opacity: number, powerFade = 2.0): THREE.ShaderMaterial {
    return new THREE.ShaderMaterial({
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
      blending: THREE.AdditiveBlending,
      uniforms: {
        uColor: { value: new THREE.Color(colorHex) },
        uOpacity: { value: opacity },
        uPower: { value: powerFade },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          vUv = uv;
          vNormal = normalize(normalMatrix * normal);
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        uniform float uOpacity;
        uniform float uPower;
        varying vec2 vUv;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        void main() {
          // Smooth axial fade (bright at vUv.y=1 apex near core, 0 at vUv.y=0 far tip) + soft cylindrical limb feather
          float axial = pow(clamp(vUv.y, 0.0, 1.0), uPower) * smoothstep(1.0, 0.88, vUv.y);
          float limb = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.5);
          float a = axial * limb * uOpacity;
          if (a < 0.004) discard;
          gl_FragColor = vec4(uColor * (0.9 + axial * 0.85), a);
        }
      `,
    });
  }

  private createRelativisticJets(length: number, radius: number, colorHex: string, oneSided = false): THREE.Group {
    const rig = new THREE.Group();
    const coneGeo = new THREE.ConeGeometry(radius, length, 24, 1, true);
    const mat = this.createFeatheredBeamMaterial(colorHex, 0.42, 1.85);
    const top = new THREE.Mesh(coneGeo, mat);
    top.position.y = length * 0.5;
    top.rotation.x = Math.PI;
    rig.add(top);
    if (!oneSided) {
      const bot = new THREE.Mesh(coneGeo, mat);
      bot.position.y = -length * 0.5;
      rig.add(bot);
    }
    rig.rotation.z = 0.28;
    return rig;
  }

  private createGalaxyVisual(g: GalaxyStructure): void {
    const root = new THREE.Group();
    const spinGroup = new THREE.Group();
    if (g.id === 'milky_way_galaxy') {
      // Align 3D Milky Way disk to the EXACT same 60.2° Galactic->Ecliptic plane as skyMesh!
      spinGroup.quaternion.copy(this.skyGalQuat);
    } else {
      spinGroup.rotation.x = g.tiltX;
      spinGroup.rotation.z = g.tiltZ;
    }
    root.add(spinGroup);

    const rng = seededRand(g.id.split('').reduce((a, ch) => a * 31 + ch.charCodeAt(0), 17));
    const n = g.starCount;
    const sPos = new Float32Array(n * 3);
    const sCol = new Float32Array(n * 3);
    const sSize = new Float32Array(n);
    const sAlpha = new Float32Array(n);

    const coreCol = new THREE.Color(g.coreColor);
    const armCol = new THREE.Color(g.armColor);
    const knotCol = new THREE.Color(g.knotColor);
    const tmpCol = new THREE.Color();

    for (let i = 0; i < n; i++) {
      const isBulge = i < n * (g.kind === 'elliptical' ? 0.62 : g.kind === 'irregular' ? 0.3 : 0.22);
      let x = 0, y = 0, z = 0;
      if (g.kind === 'cartwheel' || g.kind === 'hoag') {
        const isRing = i > n * 0.22;
        if (isRing) {
          const rad = g.radius * (g.kind === 'hoag' ? 0.78 + (rng() - 0.5) * 0.12 : 0.85 + (rng() - 0.5) * 0.15);
          const theta = rng() * Math.PI * 2;
          x = Math.cos(theta) * rad; z = Math.sin(theta) * rad;
          y = (rng() - 0.5) * g.radius * 0.04;
          tmpCol.copy(rng() < 0.16 ? knotCol : armCol);
        } else {
          const rad = g.radius * 0.22 * Math.pow(rng(), 1.6);
          const theta = rng() * Math.PI * 2;
          x = Math.cos(theta) * rad; z = Math.sin(theta) * rad;
          y = (rng() - 0.5) * rad * 0.38;
          tmpCol.copy(coreCol);
        }
      } else if (g.kind === 'antennae') {
        const side = i % 2 === 0 ? 1 : -1;
        if (i > n * 0.72) {
          // Sweeping twin tidal tails!
          const t = rng();
          const ang = t * 2.2 + (side > 0 ? 0.2 : Math.PI + 0.2);
          const rad = g.radius * (0.25 + t * 0.95);
          x = Math.cos(ang) * rad; z = Math.sin(ang) * rad;
          y = (rng() - 0.5) * g.radius * 0.08;
          tmpCol.copy(armCol);
        } else {
          const rad = g.radius * 0.38 * Math.pow(rng(), 1.2);
          const theta = rng() * Math.PI * 2;
          x = side * g.radius * 0.22 + Math.cos(theta) * rad;
          z = Math.sin(theta) * rad;
          y = (rng() - 0.5) * g.radius * 0.12;
          tmpCol.copy(rng() < 0.15 ? knotCol : rad < g.radius * 0.12 ? coreCol : armCol);
        }
      } else if (g.kind === 'elliptical' || g.kind === 'radio_galaxy' || g.kind === 'jwst_highz') {
        const rad = g.radius * Math.pow(rng(), 2.1);
        const theta = rng() * Math.PI * 2;
        const phi = Math.acos(2 * rng() - 1);
        x = rad * Math.sin(phi) * Math.cos(theta);
        y = rad * Math.cos(phi) * 0.64;
        z = rad * Math.sin(phi) * Math.sin(theta);
        tmpCol.copy(coreCol).lerp(armCol, rng() * 0.45);
      } else if (g.kind === 'irregular') {
        const rad = g.radius * Math.pow(rng(), 0.78);
        const t = rng() * Math.PI * 2;
        x = Math.cos(t) * rad * (1 + 0.35 * Math.sin(t * 2));
        z = Math.sin(t) * rad * 0.75;
        y = (rng() - 0.5) * g.radius * 0.22;
        tmpCol.copy(rng() < 0.14 ? knotCol : isBulge ? coreCol : armCol);
      } else if (isBulge) {
        const rad = g.radius * 0.24 * Math.pow(rng(), 1.85);
        const theta = rng() * Math.PI * 2;
        const stretch = g.kind === 'barred_spiral' ? 1.55 : 1.0;
        x = Math.cos(theta) * rad * stretch;
        z = Math.sin(theta) * rad * (1 / stretch);
        y = (rng() - 0.5) * rad * 0.48;
        tmpCol.copy(coreCol);
      } else {
        const rad = g.radius * (0.08 + Math.pow(rng(), 0.92) * 0.92);
        const arm = i % Math.max(1, g.arms);
        const armAngle = (arm / Math.max(1, g.arms)) * Math.PI * 2;
        const twist = (rad / g.radius) * 5.2;
        const spread = (rng() - 0.5) * (0.55 + (rad / g.radius) * 0.55);
        const theta = armAngle + twist + spread;
        x = Math.cos(theta) * rad;
        z = Math.sin(theta) * rad;
        y = (rng() - 0.5) * g.radius * 0.045 * Math.exp(-rad / (g.radius * 0.55));
        const rRoll = rng();
        if (rRoll < 0.08) tmpCol.copy(knotCol);
        else tmpCol.copy(coreCol).lerp(armCol, Math.min(1, rad / (g.radius * 0.55)));
      }
      sPos[i * 3] = x; sPos[i * 3 + 1] = y; sPos[i * 3 + 2] = z;
      const b = 0.4 + Math.pow(rng(), 2.0) * 0.85;
      sCol[i * 3] = tmpCol.r * b; sCol[i * 3 + 1] = tmpCol.g * b; sCol[i * 3 + 2] = tmpCol.b * b;
      sSize[i] = isBulge ? 1.4 + rng() * 1.4 : 0.7 + rng() * 1.25;
      sAlpha[i] = isBulge ? 0.58 : 0.35 + rng() * 0.45;
    }

    const sGeo = new THREE.BufferGeometry();
    sGeo.setAttribute('position', new THREE.BufferAttribute(sPos, 3));
    sGeo.setAttribute('aColor', new THREE.BufferAttribute(sCol, 3));
    sGeo.setAttribute('aSize', new THREE.BufferAttribute(sSize, 1));
    sGeo.setAttribute('aAlpha', new THREE.BufferAttribute(sAlpha, 1));
    const gStarMat = createGalaxyPointsMaterial(3.2, true);
    const gStarPts = new THREE.Points(sGeo, gStarMat);
    if (g.kind !== 'elliptical' && g.kind !== 'irregular') {
      // Spiral density-wave pattern rotation (keeps arms crisp forever without over-winding or 120s snaps!)
      gStarPts.userData.isPatternGal = true;
    }
    spinGroup.add(gStarPts);

    const nebCount = 240;
    const nPos = new Float32Array(nebCount * 3);
    const nCol = new Float32Array(nebCount * 3);
    const nSize = new Float32Array(nebCount);
    const nAlpha = new Float32Array(nebCount);
    for (let i = 0; i < nebCount; i++) {
      const isCore = i < 42;
      const rad = isCore ? g.radius * 0.14 * rng() : g.radius * (0.14 + Math.pow(rng(), 0.9) * 0.78);
      const arm = i % Math.max(1, g.arms);
      const theta = isCore ? rng() * Math.PI * 2 : (arm / Math.max(1, g.arms)) * Math.PI * 2 + (rad / g.radius) * 5.2 + (rng() - 0.5) * 0.48;
      nPos[i * 3] = Math.cos(theta) * rad;
      nPos[i * 3 + 1] = (rng() - 0.5) * g.radius * (isCore ? 0.06 : 0.03);
      nPos[i * 3 + 2] = Math.sin(theta) * rad;
      const tc = isCore ? coreCol : rng() < 0.16 ? knotCol : armCol;
      nCol[i * 3] = tc.r; nCol[i * 3 + 1] = tc.g; nCol[i * 3 + 2] = tc.b;
      nSize[i] = isCore ? g.radius * 0.36 : g.radius * (0.14 + rng() * 0.14);
      nAlpha[i] = isCore ? 0.09 : 0.032 + rng() * 0.025;
    }
    const nGeo = new THREE.BufferGeometry();
    nGeo.setAttribute('position', new THREE.BufferAttribute(nPos, 3));
    nGeo.setAttribute('aColor', new THREE.BufferAttribute(nCol, 3));
    nGeo.setAttribute('aSize', new THREE.BufferAttribute(nSize, 1));
    nGeo.setAttribute('aAlpha', new THREE.BufferAttribute(nAlpha, 1));
    const gNebMat = createNebulaPointsMaterial(getNebulaPuffTexture());
    const gNebPts = new THREE.Points(nGeo, gNebMat);
    if (g.kind !== 'elliptical' && g.kind !== 'irregular') {
      gNebPts.userData.isPatternGal = true;
    }
    spinGroup.add(gNebPts);

    // Dark espresso-charcoal dust lanes threaded between spiral arms (Hubble/JWST realism!)
    if (g.kind === 'spiral' || g.kind === 'barred_spiral' || g.kind === 'whirlpool') {
      const dCount = 110;
      const dPos = new Float32Array(dCount * 3);
      const dCol = new Float32Array(dCount * 3);
      const dSize = new Float32Array(dCount);
      const dAlpha = new Float32Array(dCount);
      for (let i = 0; i < dCount; i++) {
        const rad = g.radius * (0.18 + Math.pow(rng(), 0.92) * 0.68);
        const arm = i % Math.max(1, g.arms);
        const theta = (arm / Math.max(1, g.arms)) * Math.PI * 2 + (rad / g.radius) * 5.2 - 0.16 + (rng() - 0.5) * 0.18;
        dPos[i * 3] = Math.cos(theta) * rad;
        dPos[i * 3 + 1] = (rng() - 0.5) * g.radius * 0.018;
        dPos[i * 3 + 2] = Math.sin(theta) * rad;
        dCol[i * 3] = 0.05; dCol[i * 3 + 1] = 0.032; dCol[i * 3 + 2] = 0.024;
        dSize[i] = g.radius * (0.14 + rng() * 0.11);
        dAlpha[i] = 0.44;
      }
      const dGeo = new THREE.BufferGeometry();
      dGeo.setAttribute('position', new THREE.BufferAttribute(dPos, 3));
      dGeo.setAttribute('aColor', new THREE.BufferAttribute(dCol, 3));
      dGeo.setAttribute('aSize', new THREE.BufferAttribute(dSize, 1));
      dGeo.setAttribute('aAlpha', new THREE.BufferAttribute(dAlpha, 1));
      const dMat = createNebulaPointsMaterial(getNebulaPuffTexture());
      dMat.blending = THREE.NormalBlending;
      const dPts = new THREE.Points(dGeo, dMat);
      dPts.userData.isPatternGal = true;
      spinGroup.add(dPts);
    }

    const coreSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getStarGlowTexture(), color: g.coreColor, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    coreSprite.scale.setScalar(g.radius * 0.52);
    spinGroup.add(coreSprite);

    // M82 Starburst bipolar crimson H-alpha superwind plumes!
    if (g.kind === 'starburst') {
      spinGroup.add(this.createRelativisticJets(g.radius * 1.45, g.radius * 0.28, '#fb7185'));
    }

    // M87* colossal relativistic plasma jet (or Cygnus A FR-II double radio lobes / 3C 273 one-sided jet)!
    if (g.hasRelativisticJet) {
      const jRig = this.createRelativisticJets(g.radius * 2.8, g.radius * 0.09, '#93c5fd', g.oneSidedJet);
      if (g.id === 'cygnus_a') {
        const lobeMat = new THREE.MeshBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.14, blending: THREE.AdditiveBlending, depthWrite: false });
        for (const sgn of [1, -1]) {
          const lobe = new THREE.Mesh(this.sphereGeo, lobeMat);
          lobe.scale.set(g.radius * 0.55, g.radius * 0.72, g.radius * 0.55);
          lobe.position.y = sgn * g.radius * 2.55;
          jRig.add(lobe);
        }
      }
      spinGroup.add(jRig);
    }

    // Whirlpool companion galaxy locked cleanly to rotating spiral arm pattern!
    if (g.kind === 'whirlpool') {
      const compPivot = new THREE.Group();
      compPivot.userData.isPatternGal = true;
      const comp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: getStarGlowTexture(), color: '#fde68a', transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false,
        }),
      );
      comp.position.set(g.radius * 0.92, g.radius * 0.08, g.radius * 0.35);
      comp.scale.setScalar(g.radius * 0.55);
      compPivot.add(comp);
      spinGroup.add(compPivot);
    }

    this.scene.add(root);
    const labelBtn = this.makeSpaceLabel(
      g.name, 'space-beacon-label is-galaxy',
      () => this.onLabelSelect?.({ kind: 'galaxy', galaxyId: g.id }, false),
      () => this.onLabelSelect?.({ kind: 'galaxy', galaxyId: g.id }, true),
    );
    this.galaxyVisuals.set(g.id, { root, spinGroup, labelBtn });
  }

  private createRegionVisual(region: StarSystemRegion): void {
    const root = new THREE.Group();
    this.scene.add(root);
    const beaconSprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: getStarGlowTexture(), color: region.beaconColor, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false,
      }),
    );
    beaconSprite.scale.setScalar(42);
    root.add(beaconSprite);

    // Wide dusty debris / protoplanetary disk rings for Beta Pictoris & PDS 70
    // (Relativistic jets on compact objects are attached directly to the moving body in createBodyVisual!)
    if (region.id === 'beta_pictoris') {
      const dGeo = new THREE.RingGeometry(6.5, 22.0, 96);
      dGeo.rotateX(-Math.PI / 2);
      const disk = new THREE.Mesh(dGeo, new THREE.MeshBasicMaterial({ color: '#cbd5e1', side: THREE.DoubleSide, transparent: true, opacity: 0.24, blending: THREE.AdditiveBlending, depthWrite: false }));
      disk.rotation.x = 0.08; // nearly edge-on iconic view!
      root.add(disk);
    } else if (region.id === 'pds_70') {
      const dGeo = new THREE.PlaneGeometry(46, 46, 1, 1);
      dGeo.rotateX(-Math.PI / 2);
      const disk = new THREE.Mesh(dGeo, createProtoDiskMaterial());
      disk.userData.isShaderTime = true;
      root.add(disk);
    }

    const labelBtn = this.makeSpaceLabel(
      region.name, 'space-beacon-label',
      () => this.onLabelSelect?.({ kind: 'region', regionId: region.id }, false),
      () => this.onLabelSelect?.({ kind: 'region', regionId: region.id }, true),
    );
    this.regionVisuals.set(region.id, {
      root, bodies: new Map(), dustPoints: null, dustSig: '', beaconSprite, labelBtn,
    });
  }

  private getPoleQuaternion(bodyId: string): THREE.Quaternion | null {
    const cached = this.poleQuatCache.get(bodyId);
    if (cached) return cached;
    const v = getIAUPoleVectorThree(bodyId);
    if (!v) return null;
    const q = new THREE.Quaternion().setFromUnitVectors(this.yUpAxis, new THREE.Vector3(v.x, v.y, v.z).normalize());
    this.poleQuatCache.set(bodyId, q);
    return q;
  }

  private createBodyVisual(region: StarSystemRegion, rv: RegionVisual, body: Body): BodyVisual {
    const group = new THREE.Group();
    const extraMeshes: THREE.Object3D[] = [];
    let coreMesh: THREE.Mesh;
    let spinMesh: THREE.Mesh | undefined;
    let cloudMesh: THREE.Mesh | undefined;
    let ringMesh: THREE.Mesh | undefined;
    let atmoMesh: THREE.Mesh | undefined;
    let bhMesh: THREE.Mesh | undefined;
    let glintSprite: THREE.Sprite | undefined;

    const isBH = body.kind === 'black_hole' || body.kind === 'smbh';
    const isStar = body.kind === 'star' || body.kind === 'red_giant' || body.kind === 'white_dwarf' || body.kind === 'neutron_star';

    if (isBH) {
      coreMesh = new THREE.Mesh(this.lowPickGeo, new THREE.MeshBasicMaterial({ visible: false }));
      const bhMat = createRaymarchedBlackHoleMaterial();
      bhMat.uniforms.uRs.value = body.visualRadius;
      const tiltMat4 = new THREE.Matrix4().makeRotationFromEuler(new THREE.Euler(0.16, 0, -0.08));
      bhMat.uniforms.uDiskTilt.value.copy(new THREE.Matrix3().setFromMatrix4(tiltMat4).transpose());
      bhMesh = new THREE.Mesh(this.bhSphereGeo, bhMat);
      bhMesh.renderOrder = 2;
      group.add(bhMesh);
      extraMeshes.push(bhMesh);
      if (region.hasRelativisticJet && body.id === 'cyx1_bh') {
        const jRig = this.createRelativisticJets(34, 0.95, '#67e8f9');
        group.add(jRig);
        extraMeshes.push(jRig);
      }
    } else if (isStar) {
      const isSol = body.name.toLowerCase().includes('sun');
      const sunTex = isSol ? new THREE.TextureLoader().load('/textures/sun.jpg', (t) => { t.colorSpace = THREE.SRGBColorSpace; t.wrapS = THREE.RepeatWrapping; }) : undefined;
      const starMat = createStarMaterial(body.color, sunTex);
      if (body.kind === 'white_dwarf' || body.kind === 'neutron_star') starMat.uniforms.uIntensity.value = 2.4;
      coreMesh = new THREE.Mesh(this.sphereGeo, starMat);
      const corona = new THREE.Mesh(this.sphereGeo, createCoronaMaterial(body.color));
      corona.scale.setScalar(1.38);
      group.add(corona);
      extraMeshes.push(corona);

      const glow = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: body.color, transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      glow.scale.setScalar(body.kind === 'neutron_star' ? 7.5 : 9.0);
      group.add(glow); extraMeshes.push(glow);

      const flare = new THREE.Sprite(
        new THREE.SpriteMaterial({ map: getStarFlareTexture(), color: body.color, transparent: true, opacity: 0.38, blending: THREE.AdditiveBlending, depthWrite: false }),
      );
      flare.scale.setScalar(13.5);
      group.add(flare); extraMeshes.push(flare);

      // Animated magnetic solar prominence loops arching above Sol's chromosphere!
      if (isSol) {
        const promAngles = [0.4, 2.0, 3.8, 5.2];
        const promLats = [0.28, -0.34, 0.18, -0.22];
        for (let pi = 0; pi < promAngles.length; pi++) {
          const lon = promAngles[pi];
          const lat = promLats[pi];
          const pts: THREE.Vector3[] = [];
          for (let k = 0; k <= 16; k++) {
            const t = k / 16;
            const span = (t - 0.5) * 0.36;
            const lift = Math.sin(t * Math.PI) * (0.24 + (pi % 2) * 0.12);
            const r = 0.99 + lift;
            const la = lat + span * 0.4;
            const lo = lon + span;
            pts.push(new THREE.Vector3(r * Math.cos(la) * Math.cos(lo), r * Math.sin(la), r * Math.cos(la) * Math.sin(lo)));
          }
          const pGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 24, 0.016, 6, false);
          const pMat = new THREE.ShaderMaterial({
            transparent: true,
            depthWrite: false,
            blending: THREE.AdditiveBlending,
            uniforms: { uTime: { value: 0 } },
            vertexShader: /* glsl */ `
              varying vec2 vUv;
              void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }
            `,
            fragmentShader: /* glsl */ `
              uniform float uTime;
              varying vec2 vUv;
              void main() {
                float arch = sin(vUv.x * 3.14159265);
                float pulse = 0.72 + 0.28 * sin(uTime * 1.4 + vUv.x * 8.0);
                gl_FragColor = vec4(vec3(1.0, 0.48, 0.16) * (1.2 + arch * 0.8), arch * pulse * 0.65);
              }
            `,
          });
          const pMesh = new THREE.Mesh(pGeo, pMat);
          pMesh.userData.isShaderTime = true;
          group.add(pMesh);
          extraMeshes.push(pMesh);
        }
      }

      const light = new THREE.PointLight('#fff6ea', 1.65, 900, 0);
      group.add(light); extraMeshes.push(light);

      if (body.kind === 'neutron_star') {
        const rig = this.createRelativisticJets(12.0, 0.22, '#7dd3fc');
        rig.userData.isPulsar = true;
        group.add(rig); extraMeshes.push(rig);
      }
    } else {
      const pKind = resolvePlanetTextureKind(body);
      const texSeed = Math.abs(body.name.split('').reduce((acc, ch) => acc * 31 + ch.charCodeAt(0), 7)) % 997;
      const pTex = getPlanetTextures(pKind, body.color, texSeed);
      coreMesh = new THREE.Mesh(this.sphereGeo, createEarthLikeMaterial({
        map: pTex.map, roughnessMap: pTex.roughnessMap, nightMap: pTex.nightMap,
        cloudsMap: pTex.cloudsMap,
        atmosphereColor: pTex.atmosphereColor, atmoStrength: pTex.atmosphereIntensity,
        ringShine: body.hasRings ? 1.0 : 0.0,
        eclipseTint: body.id === 'moon' ? '#b83214' : '#020306',
        isSaturn: body.id === 'saturn',
        isMars: body.id === 'mars',
      }));
      spinMesh = coreMesh;
      if (body.id === 'earth') {
        // Exact J2000 equinox axial obliquity (23.439° toward June Solstice so Dec tilts North away from Sun!)
        // Order 'XYZ' applies R_y (daily spin) FIRST around Earth's own axis, THEN R_x (23.439° tilt) so pole stays fixed!
        coreMesh.rotation.order = 'XYZ';
        coreMesh.rotation.x = -EARTH_OBLIQUITY_RAD;
        coreMesh.rotation.y = computeGMSTRad(new Date()) + Math.PI;
      } else if (body.obliquity) {
        // Order 'ZYX' applies R_y (spin) FIRST around local polar axis, THEN R_z (obliquity tilt) -> zero wobble!
        coreMesh.rotation.order = 'ZYX';
        coreMesh.rotation.z = body.obliquity;
      }
      // Physical rotational oblateness & triaxial shape (Saturn, Jupiter, Haumea egg, Vesta)
      const bName = body.name.toLowerCase();
      if (bName === 'saturn') coreMesh.scale.y = 0.902;
      else if (bName === 'jupiter') coreMesh.scale.y = 0.935;
      else if (bName === 'haumea') coreMesh.scale.set(1.48, 0.76, 1.15);
      else if (bName.includes('vesta')) coreMesh.scale.set(1.06, 0.89, 1.02);

      if (pTex.cloudsMap) {
        cloudMesh = new THREE.Mesh(this.sphereGeo, new THREE.MeshLambertMaterial({ map: pTex.cloudsMap, transparent: true, opacity: 0.85, depthWrite: false }));
        cloudMesh.scale.setScalar(1.018);
        if (body.id === 'earth') {
          cloudMesh.rotation.order = 'XYZ';
          cloudMesh.rotation.x = -EARTH_OBLIQUITY_RAD;
        } else if (body.obliquity) {
          cloudMesh.rotation.order = 'ZYX';
          cloudMesh.rotation.z = body.obliquity;
        }
        group.add(cloudMesh); extraMeshes.push(cloudMesh);
      }
      // Live NOAA OVATION Aurora Oval shell hovering above Earth's upper atmosphere (~67°N/S)
      if (body.id === 'earth') {
        const auroraMesh = new THREE.Mesh(
          this.sphereGeo,
          new THREE.MeshBasicMaterial({
            map: createLiveAuroraTexture(),
            transparent: true,
            opacity: 0.72,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            side: THREE.DoubleSide,
          }),
        );
        auroraMesh.scale.setScalar(1.028);
        auroraMesh.rotation.order = 'XYZ';
        auroraMesh.rotation.x = -EARTH_OBLIQUITY_RAD;
        group.add(auroraMesh);
        extraMeshes.push(auroraMesh);
      }
      if (pTex.atmosphereIntensity > 0.05) {
        atmoMesh = new THREE.Mesh(this.sphereGeo, createAtmosphereMaterial(pTex.atmosphereColor, pTex.atmosphereIntensity));
        atmoMesh.scale.setScalar(1.095);
        group.add(atmoMesh); extraMeshes.push(atmoMesh);
      }
      if (body.hasRings) {
        const inner = body.ringInner ?? 1.32;
        const outer = body.ringOuter ?? 2.38;
        const variant = body.name.toLowerCase().includes('uranus') ? 'uranus' : body.name.toLowerCase().includes('kepler') || body.name.toLowerCase().includes('harriot') ? 'violet' : 'saturn';
        const rGeo = new THREE.RingGeometry(inner, outer, 128, 2);
        rGeo.rotateX(-Math.PI / 2);
        ringMesh = new THREE.Mesh(rGeo, createRingShadowMaterial(getPlanetaryRingTexture(variant), inner, outer, body.visualRadius));
        const poleQ = this.getPoleQuaternion(body.id);
        if (poleQ) ringMesh.quaternion.copy(poleQ);
        else ringMesh.rotation.z = body.obliquity ?? 0.45;
        group.add(ringMesh); extraMeshes.push(ringMesh);
      }

      // Attach all epoch-referenced major moons in the host planet's REAL IAU equatorial plane!
      // (Galilean 1:2:4 resonance, Saturn 7 incl. Iapetus 15.5°, Uranus 5 sideways 97.8°, retrograde Triton 156.9°, Phobos/Deimos)
      const hostSpecs = MAJOR_MOON_SPECS.filter((ms) => ms.hostId === body.id);
      if (hostSpecs.length > 0) {
        const moonFrame = new THREE.Group();
        const hostPoleQ = this.getPoleQuaternion(body.id);
        if (hostPoleQ) moonFrame.quaternion.copy(hostPoleQ);
        group.add(moonFrame);
        for (let mi = 0; mi < hostSpecs.length; mi++) {
          const spec = hostSpecs[mi];
          const mGrp = new THREE.Group();
          const mTex = getPlanetTextures(spec.texKind, spec.color, Math.round(spec.orbitR * 97 + mi * 31));
          let mGeo: THREE.BufferGeometry = this.sphereGeo;
          if (spec.irregular) {
            const gIrreg = new THREE.SphereGeometry(1, 18, 14);
            const pa = gIrreg.attributes.position as THREE.BufferAttribute;
            for (let v = 0; v < pa.count; v++) {
              const vx = pa.getX(v), vy = pa.getY(v), vz = pa.getZ(v);
              const bump = 1 + 0.16 * Math.sin(vx * 3.8 + mi) * Math.cos(vy * 3.2 - mi) + 0.1 * Math.sin(vz * 4.5);
              pa.setXYZ(v, vx * 1.26 * bump, vy * 0.86 * bump, vz * 0.96 * bump);
            }
            gIrreg.computeVertexNormals();
            mGeo = gIrreg;
          }
          const mMesh = new THREE.Mesh(mGeo, new THREE.MeshLambertMaterial({ map: mTex.map }));
          mMesh.scale.setScalar(spec.radiusScale);
          mGrp.add(mMesh);
          if (spec.texKind === 'titan') {
            const tAtmo = new THREE.Mesh(this.sphereGeo, createAtmosphereMaterial('#e59a3a', 0.85));
            tAtmo.scale.setScalar(spec.radiusScale * 1.15);
            mGrp.add(tAtmo);
          }
          moonFrame.add(mGrp);
          this.moonOrbits.push({ spec, hostMesh: group, mesh: mGrp, moonScale: spec.radiusScale });
        }
      }

      // Subtle distant sunlight glint sprite so outer planets (Uranus, Neptune, Pluto, Eris, Mars, Mercury) never vanish to 0 pixels!
      glintSprite = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: getStarGlowTexture(),
          color: body.color,
          transparent: true,
          opacity: 0.72,
          blending: THREE.AdditiveBlending,
          depthWrite: false,
        }),
      );
      glintSprite.scale.setScalar(3.4);
      group.add(glintSprite);

      // Attach ISS tiny LEO marker on Earth & Cassini heritage polar orbit ring on Saturn!
      if (body.id === 'earth') {
        const issPivot = new THREE.Group();
        const iss = new THREE.Sprite(new THREE.SpriteMaterial({ map: getStarGlowTexture(), color: '#7dd3fc', transparent: true, opacity: 0.9, blending: THREE.AdditiveBlending, depthWrite: false }));
        iss.position.set(1.09, 0.25, 0);
        iss.scale.setScalar(0.06);
        issPivot.rotation.z = 0.90; // 51.6° real ISS orbital inclination!
        issPivot.add(iss);
        group.add(issPivot);
        extraMeshes.push(issPivot);
        issPivot.userData.isISS = true;
      } else if (body.id === 'saturn') {
        const casPts: THREE.Vector3[] = [];
        for (let k = 0; k <= 64; k++) {
          const a = (k / 64) * Math.PI * 2;
          casPts.push(new THREE.Vector3(Math.cos(a) * 1.15, Math.sin(a) * 3.1, Math.cos(a) * 0.4));
        }
        const casRing = new THREE.Line(new THREE.BufferGeometry().setFromPoints(casPts), new THREE.LineBasicMaterial({ color: '#fde047', transparent: true, opacity: 0.26 }));
        group.add(casRing);
        extraMeshes.push(casRing);
      }

      // Toggleable planetary magnetosphere dipole loops & Van Allen radiation belts (Earth, Jupiter, Saturn)
      if (body.id === 'earth' || body.id === 'jupiter' || body.id === 'saturn') {
        const magGrp = new THREE.Group();
        const magColor = body.id === 'earth' ? '#38bdf8' : body.id === 'jupiter' ? '#a855f7' : '#fde047';
        const L = body.id === 'earth' ? 3.2 : body.id === 'jupiter' ? 4.4 : 3.8;
        for (let m = 0; m < 8; m++) {
          const phi = (m / 8) * Math.PI * 2;
          const pts: THREE.Vector3[] = [];
          for (let k = 0; k <= 64; k++) {
            const th = 0.28 + (k / 64) * (Math.PI - 0.56);
            const r = L * Math.sin(th) * Math.sin(th);
            pts.push(new THREE.Vector3(r * Math.sin(th) * Math.cos(phi), r * Math.cos(th), r * Math.sin(th) * Math.sin(phi)));
          }
          magGrp.add(new THREE.Line(
            new THREE.BufferGeometry().setFromPoints(pts),
            new THREE.LineBasicMaterial({ color: magColor, transparent: true, opacity: 0.36, blending: THREE.AdditiveBlending, depthWrite: false }),
          ));
        }
        // Soft-edged volumetric torus shader (fades smoothly to 0 at silhouettes — no flat hard-edged rings!)
        const makeSoftTorusMat = (hex: string, opacity: number) => new THREE.ShaderMaterial({
          transparent: true,
          depthWrite: false,
          blending: THREE.AdditiveBlending,
          uniforms: {
            uColor: { value: new THREE.Color(hex) },
            uOpacity: { value: opacity },
          },
          vertexShader: /* glsl */ `
            varying vec3 vN;
            varying vec3 vV;
            void main() {
              vN = normalize(normalMatrix * normal);
              vec4 mv = modelViewMatrix * vec4(position, 1.0);
              vV = normalize(-mv.xyz);
              gl_Position = projectionMatrix * mv;
            }
          `,
          fragmentShader: /* glsl */ `
            uniform vec3 uColor;
            uniform float uOpacity;
            varying vec3 vN;
            varying vec3 vV;
            void main() {
              float soft = pow(abs(dot(normalize(vN), normalize(vV))), 2.6);
              float a = soft * uOpacity;
              if (a < 0.002) discard;
              gl_FragColor = vec4(uColor * a * 1.45, a);
            }
          `,
        });

        // Soft Van Allen radiation belt torus shells
        const innerBelt = new THREE.Mesh(
          new THREE.TorusGeometry(L * 0.55, 0.26, 20, 64),
          makeSoftTorusMat('#f472b6', 0.22),
        );
        innerBelt.rotation.x = Math.PI / 2;
        const outerBelt = new THREE.Mesh(
          new THREE.TorusGeometry(L * 0.85, 0.42, 20, 64),
          makeSoftTorusMat(magColor, 0.16),
        );
        outerBelt.rotation.x = Math.PI / 2;
        magGrp.add(innerBelt, outerBelt);

        // Io's sulfur/oxygen plasma torus (hidden in Visible mode; shown softly with Magnetospheres!)
        if (body.id === 'jupiter') {
          const ioTorus = new THREE.Mesh(
            new THREE.TorusGeometry(1.85, 0.28, 24, 72),
            makeSoftTorusMat('#d8a8ff', 0.20),
          );
          ioTorus.rotation.x = Math.PI / 2 + 0.168; // ~9.6° dipole tilt!
          magGrp.add(ioTorus);
        }
        if (body.id === 'earth') magGrp.rotation.x = -EARTH_OBLIQUITY_RAD;
        else if (body.obliquity) magGrp.rotation.z = body.obliquity;
        magGrp.visible = this.overlays.showMagnetospheres;
        this.magnetosphereGroups.push(magGrp);
        group.add(magGrp);
      }

      // Delicate feathered anti-solar comet ion & dust tails (narrow at coma, fading smoothly outward!)
      if ((body.kind === 'comet' && body.id !== 'oumuamua' && body.id !== 'parker_probe') || body.id === 'k1520_b') {
        const tailGrp = new THREE.Group();
        // Cylinder top (y=+h/2, uv.y=1) sits at coma (narrow); bottom (y=-h/2, uv.y=0) fans outward and fades to 0!
        const ionGeo = new THREE.CylinderGeometry(0.05, 0.36, 7.2, 16, 1, true);
        ionGeo.translate(0, -3.6, 0);
        ionGeo.rotateX(-Math.PI / 2); // -Y becomes +Z (away from Sun when lookAt aims outward!)
        const ionMesh = new THREE.Mesh(ionGeo, this.createFeatheredBeamMaterial('#7dd3fc', 0.28, 2.2));

        const dustGeo = new THREE.CylinderGeometry(0.08, 0.62, 5.0, 16, 1, true);
        dustGeo.translate(0, -2.5, 0);
        dustGeo.rotateX(-Math.PI / 2);
        const dustMesh = new THREE.Mesh(dustGeo, this.createFeatheredBeamMaterial('#fde68a', 0.20, 2.4));
        dustMesh.rotation.y = 0.16;
        tailGrp.add(ionMesh, dustMesh);
        rv.root.add(tailGrp);
        this.cometTails.set(body.id, { group: tailGrp, ionMesh, dustMesh });
      }
    }

    coreMesh.userData.regionId = region.id;
    coreMesh.userData.bodyId = body.id;
    group.add(coreMesh);
    rv.root.add(group);

    let trailLine: THREE.Line | undefined;
    if (!body.isTestParticle) {
      const trailGeo = new THREE.BufferGeometry();
      trailGeo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(180 * 3), 3));
      trailGeo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(180 * 3), 3));
      trailGeo.setDrawRange(0, 0);
      trailLine = new THREE.Line(trailGeo, new THREE.LineBasicMaterial({ vertexColors: true, transparent: true, opacity: 0.34, depthWrite: false }));
      trailLine.frustumCulled = false;
      rv.root.add(trailLine);
    }

    let velLine: THREE.Line | undefined;
    if (!body.isTestParticle) {
      velLine = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(), new THREE.Vector3(0, 0, 1)]),
        new THREE.LineBasicMaterial({ color: '#67e8f9', transparent: true, opacity: 0.72 }),
      );
      velLine.visible = false; velLine.frustumCulled = false;
      rv.root.add(velLine);
    }

    let orbitRing: THREE.Line | undefined;
    if (body.id === 'moon') {
      // Dedicated Earth-centered lunar orbit ring (5.145° inclination)
      const rMoon = 0.165 * region.world.config.sceneScale;
      const pts: THREE.Vector3[] = [];
      for (let i = 0; i <= 72; i++) {
        const a = (i / 72) * Math.PI * 2;
        pts.push(new THREE.Vector3(Math.cos(a) * rMoon, Math.sin(a) * rMoon * Math.sin(5.145 * Math.PI / 180), Math.sin(a) * rMoon * Math.cos(5.145 * Math.PI / 180)));
      }
      orbitRing = new THREE.Line(
        new THREE.BufferGeometry().setFromPoints(pts),
        new THREE.LineBasicMaterial({ color: '#cbd5e1', transparent: true, opacity: 0.22, depthWrite: false }),
      );
      rv.root.add(orbitRing);
    } else if (!body.isTestParticle && !isStar && !isBH && body.kind !== 'moon' && body.primaryId) {
      const parentBody = region.world.bodies.find((p) => p.id === body.primaryId);
      const scaleS = region.world.config.sceneScale;
      if (parentBody) {
        const rx = body.x - parentBody.x;
        const ry = body.y - parentBody.y;
        const rz = body.z - parentBody.z;
        const vx = body.vx - parentBody.vx;
        const vy = body.vy - parentBody.vy;
        const vz = body.vz - parentBody.vz;
        const rMag = Math.hypot(rx, ry, rz);
        const v2 = vx * vx + vy * vy + vz * vz;
        const mu = getG(region.world.config.units) * (parentBody.mass + body.mass);
        const eps = 0.5 * v2 - mu / Math.max(rMag, 1e-8);
        if (eps < 0) {
          // Draw accurate orbital ellipse using true vis-viva / eccentricity vector!
          const hx = ry * vz - rz * vy;
          const hy = rz * vx - rx * vz;
          const hz = rx * vy - ry * vx;
          const ex = (vy * hz - vz * hy) / mu - rx / rMag;
          const ey = (vz * hx - vx * hz) / mu - ry / rMag;
          const ez = (vx * hy - vy * hx) / mu - rz / rMag;
          const e = Math.hypot(ex, ey, ez);
          const a = -mu / (2 * eps);
          const pSemi = a * (1 - e * e);
          const segs = 128;
          const pts: THREE.Vector3[] = [];
          const hLen = Math.hypot(hx, hy, hz) || 1;
          const nHat = new THREE.Vector3(hx / hLen, hy / hLen, hz / hLen);
          const uHat = e > 1e-4 ? new THREE.Vector3(ex / e, ey / e, ez / e) : new THREE.Vector3(rx / rMag, ry / rMag, rz / rMag);
          const vHat = new THREE.Vector3().crossVectors(nHat, uHat).normalize();
          for (let i = 0; i <= segs; i++) {
            const nu = (i / segs) * Math.PI * 2;
            const rr = (pSemi / Math.max(1 + e * Math.cos(nu), 0.05)) * scaleS;
            // Store ellipse vertices relative to parent (0,0,0) so orbitRing tracks moving parent live!
            const px = rr * (uHat.x * Math.cos(nu) + vHat.x * Math.sin(nu));
            const py = rr * (uHat.y * Math.cos(nu) + vHat.y * Math.sin(nu));
            const pz = rr * (uHat.z * Math.cos(nu) + vHat.z * Math.sin(nu));
            if (rr < 480) pts.push(new THREE.Vector3(px, py, pz));
          }
          if (pts.length > 8) {
            orbitRing = new THREE.Line(
              new THREE.BufferGeometry().setFromPoints(pts),
              new THREE.LineBasicMaterial({ color: body.color, transparent: true, opacity: 0.08, depthWrite: false }),
            );
            rv.root.add(orbitRing);
          }
        }
      }
    }

    return { group, coreMesh, spinMesh, cloudMesh, ringMesh, atmoMesh, bhMesh, glintSprite, extraMeshes, trailLine, velLine, orbitRing, kindSnapshot: body.kind, colorSnapshot: body.color };
  }

  public pickAt(clientX: number, clientY: number): SelectableTarget | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const targets: THREE.Object3D[] = [];
    for (const rv of this.regionVisuals.values()) {
      for (const bv of rv.bodies.values()) if (bv.group.visible) targets.push(bv.coreMesh);
    }
    const hits = this.raycaster.intersectObjects(targets, false);
    if (hits.length > 0) {
      const ud = hits[0].object.userData;
      return { kind: 'body', regionId: ud.regionId, bodyId: ud.bodyId };
    }
    return null;
  }

  public screenToRegionPlane(clientX: number, clientY: number, region: StarSystemRegion): THREE.Vector3 | null {
    const rect = this.renderer.domElement.getBoundingClientRect();
    this.pointerNDC.x = ((clientX - rect.left) / rect.width) * 2 - 1;
    this.pointerNDC.y = -((clientY - rect.top) / rect.height) * 2 + 1;
    this.raycaster.setFromCamera(this.pointerNDC, this.camera);
    const planeY = region.origin.y - this.camPos.y;
    const plane = new THREE.Plane(new THREE.Vector3(0, 1, 0), -planeY);
    const out = new THREE.Vector3();
    return this.raycaster.ray.intersectPlane(plane, out);
  }

  public updateSlingshotPreview(start: THREE.Vector3 | null, end: THREE.Vector3 | null): void {
    if (!start) { this.slingshotGroup.visible = false; return; }
    this.slingshotGroup.visible = true;
    this.slingshotGhost.position.copy(start);
    const t = end ?? start;
    const pos = this.slingshotLine.geometry.attributes.position as THREE.BufferAttribute;
    pos.setXYZ(0, start.x, start.y, start.z);
    pos.setXYZ(1, t.x, t.y, t.z);
    pos.needsUpdate = true;
  }

  public syncAndRender(cosmos: CosmosEngine, selected: SelectableTarget | null): void {
    const dtRender = Math.min(this.clock.getDelta(), 0.05);
    const elapsed = this.clock.elapsedTime;
    this.bloomPass.strength = this.overlays.bloomStrength;
    if (this.constellationLines) this.constellationLines.visible = this.overlays.showConstellations;
    if (this.celestialGridsGroup) this.celestialGridsGroup.visible = this.overlays.showCelestialGrids;
    for (const mg of this.magnetosphereGroups) mg.visible = this.overlays.showMagnetospheres;
    const band = this.overlays.wavelengthBand;
    if (band === 'gamma') this.bloomPass.strength = Math.max(this.overlays.bloomStrength, 0.62);
    else if (band === 'xray') this.bloomPass.strength = Math.max(this.overlays.bloomStrength, 0.56);
    else if (band === 'radio') this.bloomPass.strength = Math.max(this.overlays.bloomStrength, 0.48);
    this.camera.quaternion.copy(this.camQuat);

    // Update infinite 3D wrapping parallax starfields!
    const speedNorm = Math.min(1, Math.log10(this.currentWarpSpeed + 1) / 4);
    this.parallaxNearMat.uniforms.uCamPos.value.set(this.camPos.x, this.camPos.y, this.camPos.z);
    this.parallaxNearMat.uniforms.uSpeedNorm.value = speedNorm;
    this.parallaxMidMat.uniforms.uCamPos.value.set(this.camPos.x, this.camPos.y, this.camPos.z);
    this.parallaxMidMat.uniforms.uSpeedNorm.value = speedNorm;

    this.cosmicWebGroup.position.set(-this.camPos.x, -this.camPos.y, -this.camPos.z);

    const solarReg = cosmos.getRegion('solar_system');
    const solarSim = solarReg?.world.simTime ?? 0;

    // Kuiper Belt, Oort Cloud & spacecraft travel with the Solar System during Cosmic Drift!
    if (this.kuiperOortGroup && solarReg) {
      this.kuiperOortGroup.position.set(
        solarReg.origin.x - this.camPos.x,
        solarReg.origin.y - this.camPos.y,
        solarReg.origin.z - this.camPos.z,
      );
      if (this.kuiperPointsMat) {
        this.kuiperPointsMat.uniforms.uTime.value = solarSim * 0.45;
      }
      // Keep JWST pinned directly at Sun-Earth L2 (~1.01 AU anti-solar line!)
      if (this.jwstMarker) {
        const solarW = solarReg.world;
        const earth = solarW.bodies.find((b) => b.id === 'earth');
        const sun = solarW.bodies.find((b) => b.id === 'sun');
        if (earth && sun) {
          const s = solarW.config.sceneScale;
          const dx = earth.x - sun.x, dy = earth.y - sun.y, dz = earth.z - sun.z;
          const d = Math.hypot(dx, dy, dz) || 1;
          const l2 = this.overlays.trueScale ? 0.01 : 0.34;
          this.jwstMarker.position.set((earth.x + (dx / d) * l2) * s, (earth.y + (dy / d) * l2) * s, (earth.z + (dz / d) * l2) * s);
        }
      }
    }

    // World-space helical corkscrew trails behind the moving Sun & planets during Cosmic Drift!
    if (cosmos.cosmicDriftEnabled && solarReg) {
      this.helicalGroup.visible = true;
      const trackIds = new Set(['sun', 'mercury', 'venus', 'earth', 'mars', 'jupiter', 'saturn', 'uranus', 'neptune']);
      const scale = solarReg.world.config.sceneScale;
      const maxPts = 220;
      for (const body of solarReg.world.bodies) {
        if (!body.alive || !trackIds.has(body.id)) continue;
        let ht = this.helicalTrails.get(body.id);
        if (!ht) {
          const geo = new THREE.BufferGeometry();
          geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(maxPts * 3), 3));
          geo.setAttribute('color', new THREE.BufferAttribute(new Float32Array(maxPts * 3), 3));
          geo.setDrawRange(0, 0);
          const mat = new THREE.LineBasicMaterial({
            vertexColors: true, transparent: true,
            opacity: body.id === 'sun' ? 0.85 : 0.58,
            blending: THREE.AdditiveBlending, depthWrite: false,
          });
          const line = new THREE.Line(geo, mat);
          line.frustumCulled = false;
          this.helicalGroup.add(line);
          ht = { points: [], line, color: new THREE.Color(body.id === 'sun' ? '#fde68a' : body.color) };
          this.helicalTrails.set(body.id, ht);
        }
        const wx = solarReg.origin.x + body.x * scale;
        const wy = solarReg.origin.y + body.y * scale;
        const wz = solarReg.origin.z + body.z * scale;
        if (!cosmos.globalPaused) {
          const last = ht.points[ht.points.length - 1];
          if (!last || Math.hypot(wx - last.x, wy - last.y, wz - last.z) > 0.35) {
            ht.points.push({ x: wx, y: wy, z: wz });
            if (ht.points.length > maxPts) ht.points.shift();
          }
        }
        const pAttr = ht.line.geometry.attributes.position as THREE.BufferAttribute;
        const cAttr = ht.line.geometry.attributes.color as THREE.BufferAttribute;
        const cnt = ht.points.length;
        for (let k = 0; k < cnt; k++) {
          const pt = ht.points[k];
          pAttr.setXYZ(k, pt.x - this.camPos.x, pt.y - this.camPos.y, pt.z - this.camPos.z);
          const f = Math.pow((k + 1) / cnt, 1.5);
          cAttr.setXYZ(k, ht.color.r * f, ht.color.g * f, ht.color.b * f);
        }
        pAttr.needsUpdate = true;
        cAttr.needsUpdate = true;
        ht.line.geometry.setDrawRange(0, cnt);
      }
    } else {
      this.helicalGroup.visible = false;
    }

    // Cosmic Microwave Background (CMB) shell fades in beyond all galaxies or near recombination epoch!
    const distFromOrigin = Math.hypot(this.camPos.x, this.camPos.y, this.camPos.z);
    const farCmb = Math.max(0, Math.min(0.82, (distFromOrigin - 36000) / 28000));
    this.cmbMat.uniforms.uOpacity.value = Math.max(farCmb, cosmos.cmbOpacityOverride);

    // Special Relativity Warp Pass intensity
    this.warpPass.uniforms.uWarp.value = this.overlays.relativisticWarp ? speedNorm * 0.9 : 0;

    // Animate all 19 major moons directly from J2000 epoch date + live simTime (exact periods, retrograde Triton, Uranus 97.8°!)
    const solarDate = new Date(cosmos.epochDateMs + solarSim * 365.25 * 86400000);
    const daysJ2000 = dateToJulianDate(solarDate) - 2451545.0;
    const DEG = Math.PI / 180;
    for (const mo of this.moonOrbits) {
      const s = mo.spec;
      const angle = (s.l0Deg + s.nDegDay * daysJ2000) * DEG;
      const rEcc = (s.orbitR * (1 - s.ecc * s.ecc)) / (1 + s.ecc * Math.cos(angle));
      const incRad = s.inclDeg * DEG;
      const xOrb = Math.cos(angle) * rEcc;
      const zOrb = -Math.sin(angle) * rEcc;
      mo.mesh.position.set(xOrb, zOrb * Math.sin(incRad), zOrb * Math.cos(incRad));
    }

    const vw = this.container.clientWidth;
    const vh = this.container.clientHeight;
    const proj = new THREE.Vector3();

    const projectLabel = (btn: HTMLButtonElement, rx: number, ry: number, rz: number, alpha: number, isSel = false) => {
      if (alpha < 0.04) { btn.style.opacity = '0'; btn.style.pointerEvents = 'none'; return; }
      proj.set(rx, ry, rz);
      proj.project(this.camera);
      if (proj.z > 1 || proj.z < -1) { btn.style.opacity = '0'; btn.style.pointerEvents = 'none'; return; }
      const sx = (proj.x * 0.5 + 0.5) * vw;
      const sy = (-proj.y * 0.5 + 0.5) * vh;
      if (sx < -60 || sx > vw + 60 || sy < -30 || sy > vh + 30) { btn.style.opacity = '0'; btn.style.pointerEvents = 'none'; return; }
      btn.style.opacity = alpha.toFixed(2);
      btn.style.pointerEvents = 'auto';
      btn.style.transform = `translate(${sx.toFixed(1)}px, ${sy.toFixed(1)}px) translate(-50%, -100%)`;
      btn.classList.toggle('is-selected', isSel);
    };

    // Hide distant deep-sky labels when zoomed tightly inside a star system / planet / black hole!
    const activeRegPre = cosmos.getActiveRegion();
    const activeRegDist = Math.hypot(
      activeRegPre.origin.x - this.camPos.x,
      activeRegPre.origin.y - this.camPos.y,
      activeRegPre.origin.z - this.camPos.z,
    );
    const hideDeepLabels = activeRegDist < Math.max(120, activeRegPre.systemRadius * 0.9);

    // Galaxies (scaled by ΛCDM cosmology scale factor + real differential flat rotation v(r) ≈ const!)
    const mwOrigin = cosmos.galaxies[0]?.origin ?? { x: 0, y: 0, z: -2900 };
    for (const g of cosmos.galaxies) {
      const gv = this.galaxyVisuals.get(g.id);
      if (!gv) continue;
      const gx = mwOrigin.x + (g.origin.x - mwOrigin.x) * cosmos.cosmologyScale;
      const gy = mwOrigin.y + (g.origin.y - mwOrigin.y) * cosmos.cosmologyScale;
      const gz = mwOrigin.z + (g.origin.z - mwOrigin.z) * cosmos.cosmologyScale;
      const rx = gx - this.camPos.x, ry = gy - this.camPos.y, rz = gz - this.camPos.z;
      const dist = Math.hypot(rx, ry, rz);
      gv.root.position.set(rx, ry, rz);
      // Smooth spiral density-wave pattern rotation around local galactic axis (zero winding, zero wrap jump!)
      if (gv.spinGroup && !cosmos.globalPaused) {
        gv.spinGroup.traverse((obj) => {
          if (obj.userData.isPatternGal) {
            obj.rotation.y += dtRender * g.spinSpeed * 4.5 * cosmos.globalTimeDir;
          }
        });
      }
      const alpha = dist > g.radius * 0.4 && (this.overlays.showLabels || dist > 2000) ? Math.min(0.84, (dist - g.radius * 0.35) / (g.radius * 0.8)) : 0;
      const isSelGal = selected?.kind === 'galaxy' && selected.galaxyId === g.id;
      projectLabel(gv.labelBtn, rx, ry, rz, (!this.overlays.showLabels && hideDeepLabels && !isSelGal) ? 0 : alpha, isSelGal);
    }

    // Exotic Structures (Quasars, GW150914 Chirp Inspiral, Kilonova Burst, TDE, Proto-Disk, Dark Nebula, Einstein Ring)
    for (const ex of cosmos.exotics) {
      const ev = this.exoticVisuals.get(ex.id);
      if (!ev) continue;
      // Multi-wavelength visibility emphasis!
      let bandVis = true;
      if (band === 'visible' && ex.kind === 'fermi_bubbles') bandVis = false;
      else if (band === 'ir' && (ex.kind === 'fermi_bubbles' || ex.kind === 'frb')) bandVis = false;
      else if (band === 'radio' && ex.kind === 'dark_nebula') bandVis = false;
      ev.root.visible = bandVis;
      const rx = ex.origin.x - this.camPos.x, ry = ex.origin.y - this.camPos.y, rz = ex.origin.z - this.camPos.z;
      const dist = Math.hypot(rx, ry, rz);
      ev.root.position.set(rx, ry, rz);
      ev.root.traverse((obj) => {
        if (obj instanceof THREE.Mesh && obj.material instanceof THREE.ShaderMaterial) {
          if (obj.userData.isShaderTime && obj.material.uniforms.uTime) obj.material.uniforms.uTime.value = elapsed;
          if (obj.userData.exoticRs && obj.material.uniforms.uCenterWorld) {
            obj.material.uniforms.uCenterWorld.value.set(rx, ry, rz);
            obj.material.uniforms.uTime.value = elapsed;
            if (obj.material.uniforms.uSpin) obj.material.uniforms.uSpin.value = 0.92;
            if (obj.material.uniforms.uIscoRs) obj.material.uniforms.uIscoRs.value = kerrISCORadiusInRs(0.92);
            if (obj.material.uniforms.uSkyTex && this.milkyWayTex) {
              obj.material.uniforms.uSkyTex.value = this.milkyWayTex;
              obj.material.uniforms.uHasSky.value = 1.0;
              if (obj.material.uniforms.uSkyInvMat) obj.material.uniforms.uSkyInvMat.value.copy(this.skyInvMat);
            }
          }
        }
        if (obj.userData.isBillboard) obj.quaternion.copy(this.camera.quaternion);
        // Real expanding golden/magenta kilonova ejecta shockwave shells (GW170817)
        if (obj.userData.kiloShell && obj instanceof THREE.Mesh) {
          const cycle = ((elapsed * 0.22) % 1);
          const sBase = obj.userData.kiloShell === 1 ? 8 : 13;
          obj.scale.setScalar(sBase + cycle * (obj.userData.kiloShell === 1 ? 22 : 34));
          (obj.material as THREE.MeshBasicMaterial).opacity = (1 - cycle) * (obj.userData.kiloShell === 1 ? 0.34 : 0.22);
        }
      });
      if (ev.spinGroup && !cosmos.globalPaused) {
        if (ev.spinGroup.userData.gwInspiral) {
          // Real Peters–Mathews GR chirp inspiral -> merger flash -> ringing-down final 62 M☉ Kerr BH!
          const cycle = (elapsed * 0.065) % 1.0;
          const bh1 = ev.spinGroup.children[0];
          const bh2 = ev.spinGroup.children[1];
          if (cycle < 0.72) {
            const tau = cycle / 0.72;
            const sep = 6.2 * Math.pow(1 - tau * 0.96, 0.25);
            const omega = 1.45 * Math.pow(1 - tau * 0.92, -0.375);
            ev.spinGroup.rotation.y += dtRender * omega * cosmos.globalTimeDir;
            if (bh1) { bh1.visible = true; bh1.position.set(sep, 0, 0); bh1.scale.setScalar(1.9); }
            if (bh2) { bh2.visible = true; bh2.position.set(-sep, 0, 0); bh2.scale.setScalar(1.6); }
          } else {
            // Post-merger ringdown QNM oscillation of the single 62 M☉ remnant!
            const rdT = (cycle - 0.72) / 0.28;
            const ring = Math.exp(-rdT * 5.0) * Math.sin(rdT * 28.0) * 0.22;
            if (bh1) { bh1.visible = true; bh1.position.set(0, 0, 0); bh1.scale.set(2.55 * (1 + ring), 2.55 * (1 - ring * 0.5), 2.55 * (1 + ring)); }
            if (bh2) bh2.visible = false;
          }
        } else if (ev.spinGroup.userData.kiloInspiral) {
          const tau = ((elapsed * 0.22) % 0.92);
          const sep = 3.6 * Math.pow(1 - tau, 0.25);
          const omega = 2.6 * Math.pow(1 - tau, -0.375);
          ev.spinGroup.rotation.y += dtRender * omega * cosmos.globalTimeDir;
          if (ev.spinGroup.children[0]) ev.spinGroup.children[0].position.set(sep, 0, 0);
          if (ev.spinGroup.children[1]) ev.spinGroup.children[1].position.set(-sep, 0, 0);
        } else if (ev.spinGroup.userData.fastOrbit) {
          ev.spinGroup.rotation.y += dtRender * (ev.spinGroup.userData.fastOrbit as number) * cosmos.globalTimeDir;
        }
      }
      const maxVis = ex.kind === 'quasar' || ex.kind === 'einstein_cluster' ? 38000 : 12000;
      const alpha = dist > ex.radius * 1.15 && dist < maxVis ? Math.min(0.86, (dist - ex.radius * 0.9) / 280) : 0;
      const isSelEx = selected?.kind === 'exotic' && selected.exoticId === ex.id;
      projectLabel(ev.labelBtn, rx, ry + Math.max(8, ex.radius * 0.5), rz, (bandVis && (this.overlays.showLabels || !hideDeepLabels || isSelEx)) ? alpha : 0, isSelEx);
    }

    // Volumetric 3D Nebulae: NO rigid vinyl-record spinning! Real slow radial expansion on SN/planetary nebulae!
    for (const n of cosmos.nebulae) {
      const nv = this.nebulaVisuals.get(n.id);
      if (!nv) continue;
      const rx = n.origin.x - this.camPos.x, ry = n.origin.y - this.camPos.y, rz = n.origin.z - this.camPos.z;
      const dist = Math.hypot(rx, ry, rz);
      nv.root.position.set(rx, ry, rz);
      if (nv.spinGroup && !cosmos.globalPaused && (n.kind === 'supernova_remnant' || n.kind === 'ring' || n.kind === 'helix')) {
        // Real slow outward radial expansion pulse (Crab expands ~1,500 km/s!)
        const expand = 1.0 + 0.08 * ((elapsed * 0.06) % 1.0);
        nv.spinGroup.scale.setScalar(expand);
      }
      const alpha = dist > n.radius * 0.9 && dist < 11000 ? Math.min(0.82, (dist - n.radius * 0.8) / 350) : 0;
      const isSelNeb = selected?.kind === 'nebula' && selected.nebulaId === n.id;
      projectLabel(nv.labelBtn, rx, ry + n.radius * 0.45, rz, (this.overlays.showLabels || !hideDeepLabels || isSelNeb) ? alpha : 0, isSelNeb);
    }

    // 3D Star Clusters: NO solid-body spinning! Gentle subtle internal star breathing instead.
    for (const c of cosmos.clusters) {
      const cv = this.clusterVisuals.get(c.id);
      if (!cv) continue;
      const rx = c.origin.x - this.camPos.x, ry = c.origin.y - this.camPos.y, rz = c.origin.z - this.camPos.z;
      const dist = Math.hypot(rx, ry, rz);
      cv.root.position.set(rx, ry, rz);
      const alpha = dist > c.radius * 0.9 && dist < 14000 ? Math.min(0.8, (dist - c.radius * 0.8) / 380) : 0;
      const isSelClu = selected?.kind === 'cluster' && selected.clusterId === c.id;
      projectLabel(cv.labelBtn, rx, ry + c.radius * 0.45, rz, (this.overlays.showLabels || !hideDeepLabels || isSelClu) ? alpha : 0, isSelClu);
    }

    // Live N-body Star Systems & Black Holes
    const seenLabels = new Set<string>();
    const activeRegion = cosmos.getActiveRegion();
    for (const region of cosmos.regions) {
      const rv = this.regionVisuals.get(region.id);
      if (!rv) continue;
      const rx = region.origin.x - this.camPos.x, ry = region.origin.y - this.camPos.y, rz = region.origin.z - this.camPos.z;
      const dist = Math.hypot(rx, ry, rz);
      rv.root.position.set(rx, ry, rz);

      const far = Math.max(0, Math.min(1, (dist - region.systemRadius * 0.8) / 480));
      (rv.beaconSprite.material as THREE.SpriteMaterial).opacity = far * 0.88;
      rv.beaconSprite.scale.setScalar(Math.max(16, Math.min(150, dist * 0.024)));
      rv.beaconSprite.visible = far > 0.02 && dist < 14000;
      const beaconAlpha = dist > region.systemRadius * 1.05 && dist < 12000 ? Math.min(0.86, far * 0.88) : 0;
      const isSelReg = selected?.kind === 'region' && selected.regionId === region.id;
      projectLabel(rv.labelBtn, rx, ry + Math.max(8, dist * 0.015), rz, (this.overlays.showLabels || !hideDeepLabels || isSelReg) ? beaconAlpha : 0, isSelReg);

      const world = region.world;
      const scale = world.config.sceneScale;
      if (dist > 3600) {
        for (const bv of rv.bodies.values()) {
          bv.group.visible = false;
          if (bv.trailLine) bv.trailLine.visible = false;
          if (bv.velLine) bv.velLine.visible = false;
        }
        if (rv.dustPoints) rv.dustPoints.visible = false;
        continue;
      }

      const mainStar = world.bodies.find((b) => b.alive && (b.kind === 'star' || b.kind === 'red_giant' || b.kind === 'white_dwarf'));
      const lightWorld = mainStar
        ? new THREE.Vector3(rx + mainStar.x * scale, ry + mainStar.y * scale, rz + mainStar.z * scale)
        : new THREE.Vector3(rx, ry, rz);

      const dust: Body[] = [];
      const activeIds = new Set<string>();
      for (const body of world.bodies) {
        if (!body.alive) continue;
        if (body.isTestParticle && body.kind !== 'comet' && body.kind !== 'moon') { dust.push(body); continue; }
        activeIds.add(body.id);

        let bv = rv.bodies.get(body.id);
        if (!bv || bv.kindSnapshot !== body.kind) {
          if (bv) { rv.root.remove(bv.group); if (bv.trailLine) rv.root.remove(bv.trailLine); if (bv.velLine) rv.root.remove(bv.velLine); }
          bv = this.createBodyVisual(region, rv, body);
          rv.bodies.set(body.id, bv);
        }

        let lx = body.x * scale, ly = body.y * scale, lz = body.z * scale;
        // Optional retarded light-travel delay: render body at (t - d/c) relative to observer camera!
        if (this.overlays.showLightDelay && region.id === 'solar_system' && region.world.config.units === 'au_yr_msun') {
          const camDistAU = Math.hypot((this.camPos.x - region.origin.x) / scale - body.x, (this.camPos.y - region.origin.y) / scale - body.y, (this.camPos.z - region.origin.z) / scale - body.z);
          const delayYr = camDistAU / ASTRO.C_AU;
          lx = (body.x - body.vx * delayYr) * scale;
          ly = (body.y - body.vy * delayYr) * scale;
          lz = (body.z - body.vz * delayYr) * scale;
        }
        bv.group.visible = true;
        // In True Scale (1:1) mode, snap Moon to exact 0.00257 AU (384,400 km) from Earth!
        if (body.id === 'moon' && this.overlays.trueScale) {
          const earthB = world.bodies.find((e) => e.id === 'earth');
          if (earthB) {
            const dx = body.x - earthB.x, dy = body.y - earthB.y, dz = body.z - earthB.z;
            const dLen = Math.hypot(dx, dy, dz) || 1;
            const realRatio = 0.00257 / dLen;
            bv.group.position.set(
              (earthB.x + dx * realRatio) * scale,
              (earthB.y + dy * realRatio) * scale,
              (earthB.z + dz * realRatio) * scale,
            );
          } else {
            bv.group.position.set(lx, ly, lz);
          }
        } else {
          bv.group.position.set(lx, ly, lz);
        }

        // True-Scale (1:1 real physical radius relative to AU) vs readable scaled mode!
        const realR = REAL_RADII_AU[body.id];
        const effectiveVisR =
          this.overlays.trueScale && realR && region.id === 'solar_system'
            ? Math.max(realR * scale, 0.0008)
            : body.visualRadius;
        bv.group.scale.setScalar(effectiveVisR);

        // Subtle natural sunlight glint only when planet is far away (solid globe up close!)
        if (bv.glintSprite) {
          const camDist = Math.hypot(rx + lx, ry + ly, rz + lz);
          const glintAlpha = Math.max(0, Math.min(0.62, (camDist - effectiveVisR * 22) / (effectiveVisR * 65)));
          (bv.glintSprite.material as THREE.SpriteMaterial).opacity = glintAlpha;
          const glintScale = Math.max(1.4, Math.min(14, camDist * 0.018 / Math.max(effectiveVisR, 0.05)));
          bv.glintSprite.scale.setScalar(glintScale);
          bv.glintSprite.visible = glintAlpha > 0.03;
        }
        if (bv.orbitRing) {
          bv.orbitRing.visible = this.overlays.showTrails && dist < 850;
          if (this.overlays.showTrails) {
            if (body.id === 'moon') {
              const earthB = world.bodies.find((e) => e.id === 'earth');
              if (earthB) {
                bv.orbitRing.position.set(earthB.x * scale, earthB.y * scale, earthB.z * scale);
                const rRingAU = this.overlays.trueScale ? 0.002569555 : 0.165;
                bv.orbitRing.scale.setScalar(1.0);
                // Recompute live precessing elliptical lunar orbit ring periodically (e=0.0549, 18.6-yr nodes!)
                this.moonRingTimer += dtRender;
                if (this.moonRingTimer > 0.25 || (bv.orbitRing.userData.lastTrueScale !== this.overlays.trueScale)) {
                  this.moonRingTimer = 0;
                  bv.orbitRing.userData.lastTrueScale = this.overlays.trueScale;
                  const pa = bv.orbitRing.geometry.attributes.position as THREE.BufferAttribute;
                  const baseDate = new Date(cosmos.epochDateMs);
                  const siderealYr = 27.321661 / 365.25;
                  for (let k = 0; k <= 72; k++) {
                    const mSt = computeMoonRelativeStateAU(baseDate, world.simTime + (k / 72) * siderealYr, rRingAU);
                    pa.setXYZ(k, mSt.x * scale, mSt.y * scale, mSt.z * scale);
                  }
                  pa.needsUpdate = true;
                }
              }
            } else if (body.primaryId) {
              const parentB = world.bodies.find((p) => p.id === body.primaryId);
              if (parentB) {
                bv.orbitRing.position.set(parentB.x * scale, parentB.y * scale, parentB.z * scale);
              }
            }
          }
        }

        // Exact Tidal Locking for Earth's Moon: near side (0° prime meridian on +X in SphereGeometry) ALWAYS faces Earth!
        if (body.id === 'moon' && bv.spinMesh) {
          const earthB = world.bodies.find((e) => e.id === 'earth');
          if (earthB) {
            bv.spinMesh.lookAt(rx + earthB.x * scale, ry + earthB.y * scale, rz + earthB.z * scale);
            bv.spinMesh.rotateY(-Math.PI / 2); // Align SphereGeometry 0° prime meridian (+X) straight at Earth!
          }
        } else if (body.id === 'earth' && bv.spinMesh) {
          // Exact IAU GMST locked directly to selected Ephemeris Date + live simulation time!
          const curSimDate = new Date(cosmos.epochDateMs + world.simTime * 365.25 * 86400000);
          bv.spinMesh.rotation.y = computeGMSTRad(curSimDate) + Math.PI;
          if (bv.cloudMesh) {
            bv.cloudMesh.rotation.y = bv.spinMesh.rotation.y + world.simTime * 18.0;
          }
        } else if (bv.spinMesh) {
          const poleQ = region.id === 'solar_system' ? this.getPoleQuaternion(body.id) : null;
          if (poleQ) {
            // Exact IAU 2015 / Archinal et al. (2018) WGCCRE pole orientation + prime meridian W(d)!
            const curSimDate = new Date(cosmos.epochDateMs + world.simTime * 365.25 * 86400000);
            this.tmpSpinQuat.setFromAxisAngle(this.yUpAxis, computeIAUSpinAngleRad(body.id, curSimDate));
            bv.spinMesh.quaternion.copy(poleQ).multiply(this.tmpSpinQuat);
            if (bv.cloudMesh) {
              this.tmpSpinQuat.setFromAxisAngle(this.yUpAxis, computeIAUSpinAngleRad(body.id, curSimDate) + world.simTime * 8.0);
              bv.cloudMesh.quaternion.copy(poleQ).multiply(this.tmpSpinQuat);
            }
          } else if (!cosmos.globalPaused) {
            const periodHrs = REAL_ROTATION_HOURS[body.id];
            const rawSimDays = Math.min(2.0, cosmos.globalSpeedMult * 0.025);
            const spinRad = periodHrs ? ((rawSimDays * 24) / periodHrs) * Math.PI * 2 * dtRender * 4 : dtRender * 0.12;
            bv.spinMesh.rotation.y += spinRad * cosmos.globalTimeDir;
          }
        }
        if (bv.cloudMesh && body.id !== 'earth' && !this.getPoleQuaternion(body.id) && !cosmos.globalPaused) {
          bv.cloudMesh.rotation.y += dtRender * 0.145 * cosmos.globalTimeDir;
        }

        const cMat = bv.coreMesh.material;
        if (cMat instanceof THREE.ShaderMaterial) {
          if (cMat.uniforms.uTime) cMat.uniforms.uTime.value = elapsed;
          if (cMat.uniforms.uColor && bv.colorSnapshot !== body.color) { cMat.uniforms.uColor.value.set(body.color); bv.colorSnapshot = body.color; }
          if (cMat.uniforms.uLightPos) cMat.uniforms.uLightPos.value.copy(lightWorld);
          if (cMat.uniforms.uCloudShift && bv.cloudMesh && bv.spinMesh) {
            cMat.uniforms.uCloudShift.value = (bv.cloudMesh.rotation.y - bv.spinMesh.rotation.y) / (Math.PI * 2);
          }
          if (cMat.uniforms.uMarsSeason && body.id === 'mars') {
            cMat.uniforms.uMarsSeason.value = Math.sin(Math.atan2(body.z, body.x));
          }
          // Wire analytical ring-on-planet shadow bands (Saturn, Uranus, Haumea, Quaoar, Chariklo)!
          if (cMat.uniforms.uHasRingShadow && bv.ringMesh) {
            cMat.uniforms.uHasRingShadow.value = 1.0;
            cMat.uniforms.uPlanetCenter.value.set(rx + lx, ry + ly, rz + lz);
            const rNorm = new THREE.Vector3(0, 1, 0).applyQuaternion(bv.ringMesh.quaternion).normalize();
            cMat.uniforms.uRingNormal.value.copy(rNorm);
            cMat.uniforms.uRingInWorld.value = (body.ringInner ?? 1.32) * effectiveVisR;
            cMat.uniforms.uRingOutWorld.value = (body.ringOuter ?? 2.38) * effectiveVisR;
          }
          // Update active anti-solar comet ion & dust tails!
          const cTail = this.cometTails.get(body.id);
          if (cTail && mainStar) {
            cTail.group.position.set(lx, ly, lz);
            const awayX = lx - mainStar.x * scale;
            const awayY = ly - mainStar.y * scale;
            const awayZ = lz - mainStar.z * scale;
            const dSunAU = Math.hypot(body.x - mainStar.x, body.y - mainStar.y, body.z - mainStar.z);
            const activity = Math.max(0.18, Math.min(1.15, 2.4 / Math.max(dSunAU, 0.8)));
            cTail.group.lookAt(rx + lx + awayX, ry + ly + awayY, rz + lz + awayZ);
            cTail.group.scale.setScalar(activity);
            cTail.group.visible = dist < 800;
          }
          // Wire real-time eclipses & Galilean/Titan moon transit shadows (up to 4 occluders)!
          if (cMat.uniforms.uOccCount) {
            const occPosArr = cMat.uniforms.uOccPos.value as THREE.Vector3[];
            const occRadArr = cMat.uniforms.uOccRad.value as number[];
            let occN = 0;
            if (body.id === 'earth' || body.id === 'moon') {
              const occId = body.id === 'earth' ? 'moon' : 'earth';
              const occ = world.bodies.find((o) => o.alive && o.id === occId);
              if (occ) {
                const occRealR = REAL_RADII_AU[occ.id];
                const occEffR =
                  this.overlays.trueScale && occRealR && region.id === 'solar_system'
                    ? Math.max(occRealR * scale, 0.0008)
                    : occ.visualRadius;
                const occBv = rv.bodies.get(occId);
                if (occBv) {
                  occPosArr[0].set(rx + occBv.group.position.x, ry + occBv.group.position.y, rz + occBv.group.position.z);
                } else {
                  occPosArr[0].set(rx + occ.x * scale, ry + occ.y * scale, rz + occ.z * scale);
                }
                occRadArr[0] = occEffR;
                occN = 1;
              }
            } else if (body.id === 'jupiter' || body.id === 'saturn') {
              const tmpW = new THREE.Vector3();
              for (const mo of this.moonOrbits) {
                if (mo.spec.hostId === body.id && occN < 4) {
                  // For Saturn (7 moons), prioritize the 4 largest so Titan always casts a transit shadow!
                  if (body.id === 'saturn' && mo.spec.radiusScale < 0.107) continue;
                  mo.mesh.getWorldPosition(tmpW);
                  occPosArr[occN].copy(tmpW);
                  occRadArr[occN] = mo.moonScale * effectiveVisR;
                  occN++;
                }
              }
            }
            cMat.uniforms.uOccCount.value = occN;
          }
        }
        if (bv.bhMesh && bv.bhMesh.material instanceof THREE.ShaderMaterial) {
          const u = bv.bhMesh.material.uniforms;
          const spinA = body.id === 'cyx1_bh' ? 0.95 : body.id === 'sgr_a' ? 0.90 : 0.72;
          u.uTime.value = elapsed; u.uFlare.value = body.accretionFlare ?? 0;
          u.uCenterWorld.value.set(rx + lx, ry + ly, rz + lz); u.uRs.value = effectiveVisR;
          if (u.uSpin) u.uSpin.value = spinA;
          if (u.uIscoRs) u.uIscoRs.value = kerrISCORadiusInRs(spinA);
          if (u.uSkyTex && this.milkyWayTex) {
            u.uSkyTex.value = this.milkyWayTex;
            u.uHasSky.value = 1.0;
            if (u.uSkyInvMat) u.uSkyInvMat.value.copy(this.skyInvMat);
          }
        }
        if (bv.atmoMesh && bv.atmoMesh.material instanceof THREE.ShaderMaterial) bv.atmoMesh.material.uniforms.uLightPos.value.copy(lightWorld);
        if (bv.ringMesh && bv.ringMesh.material instanceof THREE.ShaderMaterial) {
          const u = bv.ringMesh.material.uniforms;
          u.uPlanetPos.value.set(rx + lx, ry + ly, rz + lz); u.uPlanetRadius.value = effectiveVisR; u.uLightPos.value.copy(lightWorld);
        }
        for (const extra of bv.extraMeshes) {
          if (extra instanceof THREE.Mesh && extra.material instanceof THREE.ShaderMaterial && extra.material.uniforms.uTime) extra.material.uniforms.uTime.value = elapsed;
          if (extra.userData.isPulsar) extra.rotation.y += dtRender * 9.0;
          if (extra.userData.isISS && !cosmos.globalPaused) extra.rotation.y += dtRender * 0.65 * cosmos.globalTimeDir;
          if (extra.userData.isShaderTime && extra instanceof THREE.Mesh && extra.material instanceof THREE.ShaderMaterial && extra.material.uniforms.uTime) {
            extra.material.uniforms.uTime.value = elapsed;
          }
        }
        // Delta Cephei real pulsating standard-candle brightness/radius cycle!
        if (body.id === 'delta_cephei_s' && bv.coreMesh.material instanceof THREE.ShaderMaterial) {
          const pWave = 0.5 + 0.5 * Math.sin(elapsed * 1.17);
          bv.coreMesh.material.uniforms.uIntensity.value = 1.45 + pWave * 1.05;
          bv.group.scale.setScalar(effectiveVisR * (0.94 + pWave * 0.14));
        }
        // Vega rapid-rotation equatorial oblateness (~20%)!
        if (body.id === 'vega_s') bv.coreMesh.scale.y = 0.81;

        if (body.supernovaTimer && body.supernovaTimer > 0) {
          let shock = bv.group.getObjectByName('supernova_shock') as THREE.Mesh | undefined;
          if (!shock) {
            shock = new THREE.Mesh(this.sphereGeo, new THREE.MeshBasicMaterial({ color: body.kind === 'white_dwarf' ? '#a5f3fc' : '#60a5fa', transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
            shock.name = 'supernova_shock'; bv.group.add(shock);
          }
          const prog = 1 - Math.min(1, body.supernovaTimer / 5.0);
          shock.scale.setScalar(1.8 + prog * 28.0);
          (shock.material as THREE.MeshBasicMaterial).opacity = (1 - prog) * 0.55;
        } else {
          const s = bv.group.getObjectByName('supernova_shock'); if (s) bv.group.remove(s);
        }

        if (bv.trailLine) {
          const showT = this.overlays.showTrails && dist < 1100;
          bv.trailLine.visible = showT;
          if (showT && body.trail.length >= 6) {
            const pAttr = bv.trailLine.geometry.attributes.position as THREE.BufferAttribute;
            const cAttr = bv.trailLine.geometry.attributes.color as THREE.BufferAttribute;
            const cnt = Math.min(Math.floor(body.trail.length / 3), 180);
            const bc = new THREE.Color(body.kind === 'black_hole' || body.kind === 'smbh' ? '#fb923c' : '#cbd5e1');
            for (let p = 0; p < cnt; p++) {
              pAttr.setXYZ(p, body.trail[p * 3] * scale, body.trail[p * 3 + 1] * scale, body.trail[p * 3 + 2] * scale);
              const f = Math.pow((p + 1) / cnt, 1.8);
              cAttr.setXYZ(p, bc.r * f, bc.g * f, bc.b * f);
            }
            pAttr.needsUpdate = true; cAttr.needsUpdate = true;
            bv.trailLine.geometry.setDrawRange(0, cnt);
          } else bv.trailLine.geometry.setDrawRange(0, 0);
        }

        if (bv.velLine) {
          const showV = this.overlays.showVelocityVectors && dist < 800;
          bv.velLine.visible = showV;
          if (showV) {
            const pAttr = bv.velLine.geometry.attributes.position as THREE.BufferAttribute;
            const vm = Math.hypot(body.vx, body.vy, body.vz);
            const len = Math.min(6, Math.max(0.9, Math.log10(vm * scale + 1) * 2.2));
            const inv = vm > 1e-12 ? len / vm : 0;
            pAttr.setXYZ(0, lx, ly, lz); pAttr.setXYZ(1, lx + body.vx * inv, ly + body.vy * inv, lz + body.vz * inv);
            pAttr.needsUpdate = true;
          }
        }

        if (this.overlays.showLabels && dist < region.systemRadius * 2.4) {
          const key = `${region.id}:${body.id}`;
          seenLabels.add(key);
          let lbl = this.bodyLabels.get(key);
          if (!lbl) {
            lbl = this.makeSpaceLabel(
              body.name, 'body-label',
              () => this.onLabelSelect?.({ kind: 'body', regionId: region.id, bodyId: body.id }, false),
              () => this.onLabelSelect?.({ kind: 'body', regionId: region.id, bodyId: body.id }, true),
            );
            this.bodyLabels.set(key, lbl);
          }
          projectLabel(lbl, rx + lx, ry + ly + body.visualRadius * 1.45, rz + lz, 0.86, selected?.kind === 'body' && selected.regionId === region.id && selected.bodyId === body.id);
        }
      }

      for (const [bid, bv] of rv.bodies.entries()) {
        if (!activeIds.has(bid)) {
          rv.root.remove(bv.group); if (bv.trailLine) rv.root.remove(bv.trailLine); if (bv.velLine) rv.root.remove(bv.velLine); if (bv.orbitRing) rv.root.remove(bv.orbitRing);
          rv.bodies.delete(bid);
        }
      }
      this.syncRegionDust(rv, dust, scale);

      // Live Roche-lobe plasma accretion stream flowing from supergiant HDE 226868 -> Cygnus X-1!
      if (region.id === 'cygnus_x1') {
        const donor = world.bodies.find((b) => b.id === 'hde_226868' && b.alive);
        const bh = world.bodies.find((b) => b.id === 'cyx1_bh' && b.alive);
        if (donor && bh) {
          if (!this.cygnusStream) {
            const sGeo = new THREE.BufferGeometry().setFromPoints(Array.from({ length: 24 }, () => new THREE.Vector3()));
            this.cygnusStream = new THREE.Line(
              sGeo,
              new THREE.LineBasicMaterial({ color: '#7dd3fc', transparent: true, opacity: 0.72, blending: THREE.AdditiveBlending }),
            );
            this.cygnusStream.frustumCulled = false;
            rv.root.add(this.cygnusStream);
          }
          const pa = this.cygnusStream.geometry.attributes.position as THREE.BufferAttribute;
          const sx = donor.x * scale, sy = donor.y * scale, sz = donor.z * scale;
          const tx = bh.x * scale, ty = bh.y * scale, tz = bh.z * scale;
          const mx = (sx + tx) * 0.5, my = (sy + ty) * 0.5, mz = (sz + tz) * 0.5;
          // Bow curve sideways via angular momentum offset
          const px = -(tz - sz) * 0.24, pz = (tx - sx) * 0.24;
          for (let i = 0; i < 24; i++) {
            const t = i / 23;
            const omt = 1 - t;
            pa.setXYZ(
              i,
              omt * omt * sx + 2 * omt * t * (mx + px) + t * t * tx,
              omt * omt * sy + 2 * omt * t * my + t * t * ty,
              omt * omt * sz + 2 * omt * t * (mz + pz) + t * t * tz,
            );
          }
          pa.needsUpdate = true;
          this.cygnusStream.visible = dist < 1200;
        }
      }
    }

    for (const [k, l] of this.bodyLabels.entries()) {
      if (!seenLabels.has(k)) { l.style.opacity = '0'; l.style.pointerEvents = 'none'; }
    }

    this.updateLocalOverlays(activeRegion);
    this.composer.render();
  }

  private syncRegionDust(rv: RegionVisual, particles: Body[], scale: number): void {
    const n = particles.length;
    if (n === 0) { if (rv.dustPoints) rv.dustPoints.visible = false; return; }
    const sig = String(n);
    if (rv.dustSig !== sig || !rv.dustPoints) {
      rv.dustSig = sig;
      if (rv.dustPoints) { rv.dustPoints.geometry.dispose(); rv.root.remove(rv.dustPoints); }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
      const cols = new Float32Array(n * 3);
      const sizes = new Float32Array(n);
      const alphas = new Float32Array(n);
      const c = new THREE.Color();
      for (let i = 0; i < n; i++) {
        c.set(particles[i].color);
        cols[i * 3] = c.r; cols[i * 3 + 1] = c.g; cols[i * 3 + 2] = c.b;
        sizes[i] = 0.85; alphas[i] = 0.58;
      }
      geo.setAttribute('aColor', new THREE.BufferAttribute(cols, 3));
      geo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
      geo.setAttribute('aAlpha', new THREE.BufferAttribute(alphas, 1));
      rv.dustPoints = new THREE.Points(geo, createGalaxyPointsMaterial(1.05, true));
      rv.dustPoints.frustumCulled = false;
      rv.root.add(rv.dustPoints);
    }
    rv.dustPoints.visible = true;
    const pAttr = rv.dustPoints.geometry.attributes.position as THREE.BufferAttribute;
    const arr = pAttr.array as Float32Array;
    for (let i = 0; i < n; i++) {
      arr[i * 3] = particles[i].x * scale; arr[i * 3 + 1] = particles[i].y * scale; arr[i * 3 + 2] = particles[i].z * scale;
    }
    pAttr.needsUpdate = true;
  }

  private updateLocalOverlays(region: StarSystemRegion): void {
    const rx = region.origin.x - this.camPos.x, ry = region.origin.y - this.camPos.y, rz = region.origin.z - this.camPos.z;
    const dist = Math.hypot(rx, ry, rz);
    const scale = region.world.config.sceneScale;

    if (this.gravityGridMesh && this.gravityGridBasePos) {
      this.gravityGridMesh.visible = this.overlays.showGravityGrid && dist < 800;
      if (this.gravityGridMesh.visible) {
        this.gravityGridMesh.position.set(rx, ry - 3.0, rz);
        const geo = this.gravityGridMesh.geometry;
        const pAttr = geo.attributes.position as THREE.BufferAttribute;
        const cAttr = geo.attributes.color as THREE.BufferAttribute;
        const massive = region.world.bodies.filter((b) => b.alive && !b.isTestParticle && b.mass > 0);
        const G = getG(region.world.config.units);
        let maxM = 1e-6;
        for (const m of massive) if (m.mass > maxM) maxM = m.mass;
        const wellScale = 8.0 / Math.max((G * maxM) / scale, 1e-12);
        const base = this.gravityGridBasePos;
        for (let i = 0; i < pAttr.count; i++) {
          let phi = 0;
          for (let m = 0; m < massive.length; m++) {
            const b = massive[m];
            const d = Math.sqrt((base[i * 3] - b.x * scale) ** 2 + (base[i * 3 + 2] - b.z * scale) ** 2 + 3.2);
            phi += (G * b.mass) / (d * scale);
          }
          const dip = Math.min(18, phi * wellScale);
          pAttr.setY(i, -dip);
          const t = Math.min(1, dip / 12);
          cAttr.setXYZ(i, 0.14 + 0.55 * t, 0.35 + 0.25 * (1 - t), 0.72 + 0.25 * t);
        }
        pAttr.needsUpdate = true; cAttr.needsUpdate = true;
      }
    }

    this.habitableZoneGroup.visible = this.overlays.showHabitableZone && dist < 600 && region.world.config.units === 'au_yr_msun';
    if (this.habitableZoneGroup.visible) {
      const star = region.world.bodies.find((b) => b.alive && (b.kind === 'star' || b.kind === 'red_giant') && (b.luminosityLsun ?? 0) > 0);
      if (!star) this.habitableZoneGroup.visible = false;
      else {
        const L = star.luminosityLsun ?? 1;
        const rIn = 0.95 * Math.sqrt(L) * scale, rOut = 1.67 * Math.sqrt(L) * scale;
        this.habitableZoneGroup.position.set(rx + star.x * scale, ry + star.y * scale, rz + star.z * scale);
        const ex = this.habitableZoneGroup.getObjectByName('hz_ring') as THREE.Mesh | undefined;
        if (!ex || Math.abs((ex.userData.rIn as number) - rIn) > 0.05) {
          if (ex) { ex.geometry.dispose(); this.habitableZoneGroup.remove(ex); }
          const hzGeo = new THREE.RingGeometry(Math.max(0.1, rIn), Math.max(0.2, rOut), 128);
          hzGeo.rotateX(-Math.PI / 2);
          const mesh = new THREE.Mesh(hzGeo, new THREE.MeshBasicMaterial({ color: '#10b981', side: THREE.DoubleSide, transparent: true, opacity: 0.09, depthWrite: false }));
          mesh.name = 'hz_ring'; mesh.userData.rIn = rIn;
          this.habitableZoneGroup.add(mesh);
        }
      }
    }
  }

  public resize(): void {
    const w = Math.max(this.container.clientWidth, 1);
    const h = Math.max(this.container.clientHeight, 1);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
  }
}
