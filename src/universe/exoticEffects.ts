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

        // Dark orbital gaps carved by forming protoplanets!
        float gap1 = 1.0 - exp(-((normR - 0.28) * (normR - 0.28)) * 900.0);
        float gap2 = 1.0 - exp(-((normR - 0.51) * (normR - 0.51)) * 650.0);
        float gap3 = 1.0 - exp(-((normR - 0.72) * (normR - 0.72)) * 520.0);
        float rings = (0.65 + 0.35 * sin(normR * 52.0)) * gap1 * gap2 * gap3;

        float fade = smoothstep(0.0, 0.08, normR) * (1.0 - smoothstep(0.75, 1.0, normR));
        vec3 col = mix(vec3(1.0, 0.85, 0.55), vec3(0.88, 0.36, 0.14), normR);
        float alpha = fade * rings * (0.65 + 0.35 * spiral) * 0.85;
        gl_FragColor = vec4(col * (1.2 + spiral * 0.35), alpha);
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
        float t = fbm(vDir * 8.0) * 0.65 + fbm(vDir * 19.0) * 0.35;
        vec3 cold = vec3(0.05, 0.16, 0.42);
        vec3 mid = vec3(0.08, 0.48, 0.58);
        vec3 warm = vec3(0.92, 0.52, 0.16);
        vec3 hot = vec3(0.98, 0.22, 0.14);
        vec3 col = mix(cold, mid, smoothstep(0.28, 0.48, t));
        col = mix(col, warm, smoothstep(0.48, 0.66, t));
        col = mix(col, hot, smoothstep(0.66, 0.85, t));
        gl_FragColor = vec4(col, uOpacity);
      }
    `,
  });
}

/**
 * Create a curved glowing plasma spaghettification ribbon spiraling from a
 * disrupted star straight into a black hole's accretion disk!
 */
export function createTDEStreamMesh(lengthScale = 1.0): THREE.Mesh {
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i <= 48; i++) {
    const t = i / 48; // 0 = star, 1 = event horizon
    const r = (1.0 - t * 0.86) * 14.0 * lengthScale;
    const angle = t * Math.PI * 3.4;
    const y = (1.0 - t) * 1.4 * lengthScale * Math.sin(t * 5.0);
    pts.push(new THREE.Vector3(Math.cos(angle) * r, y, Math.sin(angle) * r));
  }
  const curve = new THREE.CatmullRomCurve3(pts);
  const geo = new THREE.TubeGeometry(curve, 96, 0.32 * lengthScale, 8, false);
  const mat = new THREE.MeshBasicMaterial({
    color: '#ff9b42',
    transparent: true,
    opacity: 0.72,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
  });
  return new THREE.Mesh(geo, mat);
}
