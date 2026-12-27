import * as THREE from 'three';

/**
 * Custom GLSL shader for rotating quadrupole Gravitational Wave ripples
 * radiating outward from merging binary black holes (GW150914 analog).
 */
export function createGravWaveMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      uniform float uTime;
      varying float vWave;
      varying float vRadius;
      void main() {
        vec3 p = position;
        float r = length(p.xz);
        float angle = atan(p.z, p.x);
        float phase = 2.0 * angle - r * 0.42 + uTime * 3.8;
        float amp = 1.6 / (1.0 + r * 0.085);
        float wave = sin(phase) * amp;
        p.y += wave;
        vWave = sin(phase) * 0.5 + 0.5;
        vRadius = r;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(p, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying float vWave;
      varying float vRadius;
      void main() {
        float fade = smoothstep(58.0, 6.0, vRadius) * smoothstep(1.8, 5.0, vRadius);
        vec3 col = mix(vec3(0.18, 0.35, 0.85), vec3(0.55, 0.88, 1.0), vWave);
        float alpha = (0.08 + 0.42 * vWave * vWave) * fade;
        gl_FragColor = vec4(col * (0.9 + vWave * 0.8), alpha);
      }
    `,
  });
}

/**
 * Custom GLSL shader for concentric HL Tauri-style Protoplanetary Accretion Disk
 * with dark gaps carved by newly forming exoplanets.
 */
export function createProtoDiskMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocal;
      void main() {
        vLocal = position;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec3 vLocal;
      void main() {
        float r = length(vLocal.xz);
        float normR = clamp((r - 2.0) / 18.0, 0.0, 1.0);
        if (normR <= 0.0 || normR >= 1.0) discard;
        float angle = atan(vLocal.z, vLocal.x) + uTime * (1.2 / (r * 0.3 + 0.5));
        float spiral = 0.5 + 0.5 * sin(angle * 3.0 + r * 1.4);

        // Richer multi-ring dust ringlets & dark planetary gaps (ALMA HL Tauri style!)
        float gap1 = 1.0 - exp(-((normR - 0.24) * (normR - 0.24)) * 1200.0);
        float gap2 = 1.0 - exp(-((normR - 0.44) * (normR - 0.44)) * 850.0);
        float gap3 = 1.0 - exp(-((normR - 0.62) * (normR - 0.62)) * 700.0);
        float gap4 = 1.0 - exp(-((normR - 0.78) * (normR - 0.78)) * 580.0);
        float fineRings = 0.58 + 0.26 * sin(normR * 78.0) + 0.16 * cos(normR * 132.0);
        float rings = fineRings * gap1 * gap2 * gap3 * gap4;

        float fade = smoothstep(0.0, 0.07, normR) * (1.0 - smoothstep(0.76, 1.0, normR));
        vec3 col = mix(vec3(1.0, 0.90, 0.68), vec3(0.92, 0.44, 0.14), smoothstep(0.0, 0.55, normR));
        col = mix(col, vec3(0.48, 0.14, 0.06), smoothstep(0.55, 1.0, normR));
        float alpha = fade * rings * (0.68 + 0.32 * spiral) * 0.92;
        gl_FragColor = vec4(col * (1.28 + spiral * 0.35), alpha);
      }
    `,
  });
}

/**
 * Custom GLSL shader for Galaxy Cluster Einstein Ring / Gravitational Lensing Arcs.
 */
export function createEinsteinRingMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      varying vec2 vUv;
      void main() {
        vec2 p = (vUv - 0.5) * 2.0;
        float d = length(p);
        float a = atan(p.y, p.x);
        // Multiple broken tangential Einstein lensing arcs!
        float ring1 = exp(-((d - 0.58) * (d - 0.58)) * 220.0);
        float ring2 = exp(-((d - 0.74) * (d - 0.74)) * 180.0);
        float arcMask1 = smoothstep(0.15, 0.85, sin(a * 2.0 + 0.7) * 0.5 + 0.5);
        float arcMask2 = smoothstep(0.32, 0.92, cos(a * 3.0 - 0.4) * 0.5 + 0.5);
        float pulse = 0.9 + 0.1 * sin(uTime * 0.6 + a * 2.0);
        vec3 col = vec3(0.45, 0.74, 1.0) * ring1 * arcMask1 * 1.45 +
                   vec3(0.76, 0.86, 1.0) * ring2 * arcMask2 * 0.95;
        float alpha = clamp((ring1 * arcMask1 + ring2 * arcMask2) * 0.85 * pulse, 0.0, 1.0);
        if (alpha < 0.01) discard;
        gl_FragColor = vec4(col, alpha);
      }
    `,
  });
}

/**
 * Cosmic Microwave Background (CMB) edge-of-observable-universe sphere.
 * Fades in seamlessly only at extreme intergalactic distances (> 38,000 units)
 * or when rolling the Cosmic Timeline back toward the Big Bang!
 */
export function createCMBMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    uniforms: {
      uOpacity: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uOpacity;
      varying vec3 vDir;

      float hash3(vec3 p) {
        p = fract(p * 0.1031);
        p += dot(p, p.yzx + 33.33);
        return fract((p.x + p.y) * p.z);
      }
      float n3(vec3 x) {
        vec3 i = floor(x);
        vec3 f = fract(x);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(mix(hash3(i), hash3(i+vec3(1.0,0.0,0.0)), f.x), mix(hash3(i+vec3(0.0,1.0,0.0)), hash3(i+vec3(1.0,1.0,0.0)), f.x), f.y),
          mix(mix(hash3(i+vec3(0.0,0.0,1.0)), hash3(i+vec3(1.0,0.0,1.0)), f.x), mix(hash3(i+vec3(0.0,1.0,1.0)), hash3(i+vec3(1.0,1.0,1.0)), f.x), f.y),
          f.z
        );
      }
      float fbm(vec3 p) {
        float v = 0.0; float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * n3(p);
          p = p * 2.15 + vec3(4.1, 7.2, 2.9);
          a *= 0.5;
        }
        return v;
      }

      void main() {
        if (uOpacity <= 0.005) discard;
        // Planck-inspired multi-scale acoustic-peak (l~220) CMB temperature anisotropy!
        float t =
          fbm(vDir * 6.0) * 0.38 +
          fbm(vDir * 16.0) * 0.34 +
          fbm(vDir * 36.0) * 0.28;
        vec3 cold = vec3(0.03, 0.14, 0.48);
        vec3 cyan = vec3(0.08, 0.52, 0.72);
        vec3 mid = vec3(0.42, 0.78, 0.58);
        vec3 warm = vec3(0.96, 0.68, 0.16);
        vec3 hot = vec3(0.88, 0.16, 0.10);
        vec3 col = mix(cold, cyan, smoothstep(0.26, 0.42, t));
        col = mix(col, mid, smoothstep(0.42, 0.54, t));
        col = mix(col, warm, smoothstep(0.54, 0.68, t));
        col = mix(col, hot, smoothstep(0.68, 0.84, t));
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
  });
}

/**
 * Create a curved animated plasma spaghettification ribbon spiraling from a
 * disrupted star straight into a black hole's accretion disk!
 */
export function createTDEStreamMesh(lengthScale = 1.0): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 56; i++) {
    const t = i / 56; // 0 = star, 1 = event horizon
    const r = (1.0 - t * 0.88) * 14.0 * lengthScale;
    const angle = t * Math.PI * 3.8;
    const y = (1.0 - t) * 1.4 * lengthScale * Math.sin(t * 5.0);
    pts.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 112, 0.38 * lengthScale, 12, false);
  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTime: { value: 0 },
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
      uniform float uTime;
      varying vec2 vUv;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      void main() {
        // Animated hot plasma knots flowing inward from disrupted star (u=0) -> black hole (u=1)
        float flow = 0.6 + 0.4 * sin(vUv.x * 28.0 - uTime * 5.2) * cos(vUv.x * 13.0 + uTime * 2.1);
        float core = pow(abs(dot(normalize(vNormal), normalize(vViewDir))), 1.35);
        float ends = smoothstep(0.0, 0.08, vUv.x) * smoothstep(1.0, 0.9, vUv.x);
        vec3 col = mix(vec3(1.0, 0.56, 0.16), vec3(1.0, 0.94, 0.78), smoothstep(0.35, 0.98, vUv.x));
        float alpha = core * ends * flow * 0.85;
        gl_FragColor = vec4(col * (1.1 + vUv.x * 0.8), alpha);
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.userData.isShaderTime = true;
  return mesh;
}
