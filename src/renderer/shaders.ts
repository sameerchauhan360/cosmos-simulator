import * as THREE from 'three';

const NOISE_GLSL = /* glsl */ `
  float hash31(vec3 p) {
    p = fract(p * 0.1031);
    p += dot(p, p.yzx + 33.33);
    return fract((p.x + p.y) * p.z);
  }

  float noise3(vec3 x) {
    vec3 i = floor(x);
    vec3 f = fract(x);
    f = f * f * (3.0 - 2.0 * f);
    return mix(
      mix(
        mix(hash31(i + vec3(0.0,0.0,0.0)), hash31(i + vec3(1.0,0.0,0.0)), f.x),
        mix(hash31(i + vec3(0.0,1.0,0.0)), hash31(i + vec3(1.0,1.0,0.0)), f.x),
        f.y
      ),
      mix(
        mix(hash31(i + vec3(0.0,0.0,1.0)), hash31(i + vec3(1.0,0.0,1.0)), f.x),
        mix(hash31(i + vec3(0.0,1.0,1.0)), hash31(i + vec3(1.0,1.0,1.0)), f.x),
        f.y
      ),
      f.z
    );
  }

  float fbm3(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 4; i++) {
      v += a * noise3(p);
      p = p * 2.05 + vec3(13.1, 7.7, 5.3);
      a *= 0.5;
    }
    return v;
  }

  float fbm5(vec3 p) {
    float v = 0.0;
    float a = 0.5;
    for (int i = 0; i < 5; i++) {
      v += a * noise3(p);
      p = p * 2.07 + vec3(9.2, 4.1, 11.7);
      a *= 0.5;
    }
    return v;
  }
`;

/**
 * Photorealistic Deep-Space Milky Way Panorama Skybox Shader.
 * Features tilted galactic plane, warm Sagittarius bulge, dark molecular dust rifts,
 * and delicate deep-indigo / amber nebula washes over pure black space void.
 */
export function createSkyboxMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {},
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vDir;
      ${NOISE_GLSL}

      void main() {
        // Tilt galactic plane ~60 degrees like the real Milky Way across Earth's sky
        float ca = cos(0.55);
        float sa = sin(0.55);
        vec3 d = vec3(
          vDir.x,
          vDir.y * ca - vDir.z * sa,
          vDir.y * sa + vDir.z * ca
        );

        // Galactic latitude band
        float b1 = d.y * 4.8;
        float b2 = d.y * 2.1;
        float band = exp(-(b1 * b1));
        float wideBand = exp(-(b2 * b2));

        // Galactic center bulge direction (Sagittarius)
        float bulge = pow(max(dot(d, normalize(vec3(0.75, 0.02, -0.66))), 0.0), 5.0);

        float cloud1 = fbm5(d * 3.8 + vec3(2.1, 0.4, -1.7));
        float cloud2 = fbm5(d * 8.5 - vec3(1.2, 3.3, 2.5));
        float dr = d.y * 9.5;
        float dustRift = smoothstep(0.42, 0.68, fbm5(d * 6.2 + vec3(0.0, 2.0, 4.0))) * exp(-(dr * dr));

        // Ultra-dark real deep-space void base
        vec3 col = vec3(0.002, 0.003, 0.007);

        // Subtle cool-indigo outer Milky Way star haze
        vec3 outerGlow = vec3(0.042, 0.056, 0.098) * wideBand * (0.25 + 0.75 * cloud1);
        // Brighter Milky Way spiral arm star-clouds
        vec3 armGlow = vec3(0.11, 0.125, 0.17) * band * smoothstep(0.28, 0.85, cloud1 * 0.65 + cloud2 * 0.45);
        // Warm golden-sepia Sagittarius core dust glow
        float cb = d.y * 3.2;
        vec3 coreGlow = vec3(0.22, 0.145, 0.095) * bulge * (0.45 + 0.55 * cloud1) * exp(-(cb * cb));
        // Very subtle H-II rose/magenta nebula wisps inside galactic plane
        float h2 = smoothstep(0.66, 0.88, fbm3(d * 7.2 + vec3(5.4, 0.2, -3.1))) * band;
        vec3 nebulaTint = vec3(0.12, 0.035, 0.068) * h2 * 0.55;

        col += outerGlow + armGlow + coreGlow + nebulaTint;

        // Carve realistic dark absorption dust lanes (Great Rift!)
        col *= (1.0 - dustRift * 0.72);

        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Physical Star Photosphere Shader with fine granulation, limb darkening,
 * magnetic sunspot darkening, and chromospheric rim brightening.
 */
export function createStarMaterial(hexColor: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(hexColor) },
      uIntensity: { value: 1.9 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      void main() {
        vLocalPos = position;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform vec3 uColor;
      uniform float uIntensity;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      ${NOISE_GLSL}

      void main() {
        vec3 p = normalize(vLocalPos);
        // Domain-warped convective granulation cells
        float w = fbm3(p * 4.0 + vec3(uTime * 0.04, -uTime * 0.03, uTime * 0.02));
        float g1 = fbm5(p * 9.0 + vec3(w * 0.85 + uTime * 0.07));
        float g2 = fbm3(p * 20.0 - vec3(uTime * 0.12));
        float plasma = mix(g1, g2, 0.35);

        // Occasional cooler magnetic sunspot regions
        float spots = smoothstep(0.28, 0.42, fbm3(p * 5.2 + vec3(1.7, 0.2, 4.1)));

        float mu = max(dot(normalize(vNormal), normalize(vViewDir)), 0.0);
        // Realistic solar Eddington limb darkening
        float limbDark = 0.28 + 0.72 * pow(mu, 0.58);
        float chromoRim = pow(1.0 - mu, 3.8);

        vec3 coreWhite = mix(uColor, vec3(1.0, 0.99, 0.95), 0.78);
        vec3 midCol = mix(uColor * 0.78, coreWhite, smoothstep(0.25, 0.82, plasma));
        vec3 spotCol = uColor * 0.32;
        vec3 surf = mix(spotCol, midCol, 0.45 + 0.55 * spots);

        vec3 col = surf * limbDark + uColor * chromoRim * 1.15;
        gl_FragColor = vec4(col * uIntensity, 1.0);
      }
    `,
  });
}

/** Soft volumetric Fresnel gaseous corona shell surrounding a star */
export function createCoronaMaterial(hexColor: string): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(hexColor) },
      uTime: { value: 0 },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      void main() {
        vLocalPos = position;
        vNormal = normalize(normalMatrix * normal);
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewDir = normalize(-mvPos.xyz);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      varying vec3 vNormal;
      varying vec3 vViewDir;
      varying vec3 vLocalPos;
      ${NOISE_GLSL}
      void main() {
        float rim = pow(clamp(0.62 - dot(-vNormal, vViewDir), 0.0, 1.0), 3.6);
        float rays = 0.7 + 0.3 * fbm3(normalize(vLocalPos) * 5.0 + vec3(uTime * 0.08));
        vec3 col = mix(uColor, vec3(1.0, 0.96, 0.88), 0.25);
        gl_FragColor = vec4(col * rim * rays * 1.4, rim * 0.85);
      }
    `,
  });
}

/** Rayleigh Atmospheric Scattering halo shell for planets */
export function createAtmosphereMaterial(hexColor: string, intensity = 0.85): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uColor: { value: new THREE.Color(hexColor) },
      uLightPos: { value: new THREE.Vector3(0, 0, 0) },
      uIntensity: { value: intensity },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform vec3 uLightPos;
      uniform float uIntensity;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vec3 vDir = normalize(cameraPosition - vWorldPos);
        vec3 lDir = normalize(uLightPos - vWorldPos);
        float rim = pow(clamp(0.66 - dot(-vWorldNormal, vDir), 0.0, 1.0), 3.5);
        float sunWrap = smoothstep(-0.35, 0.55, dot(vWorldNormal, lDir));
        float alpha = rim * (0.12 + 0.88 * sunWrap) * uIntensity;
        // Subtle golden-amber scattering along terminator!
        float termQ = dot(vWorldNormal, lDir) * 3.8;
        float terminator = exp(-(termQ * termQ));
        vec3 col = mix(uColor, vec3(1.0, 0.52, 0.25), terminator * 0.22);
        gl_FragColor = vec4(col * alpha * 1.45, alpha);
      }
    `,
  });
}

/**
 * Custom Planet Surface Shader combining PBR texture, specular ocean glint,
 * subtle bump-normal perturbation feel, night-side city lights (Earth),
 * crisp terminator twilight warmth, and subtle atmospheric rim scattering!
 */
export function createEarthLikeMaterial(opts: {
  map: THREE.Texture;
  roughnessMap?: THREE.Texture;
  nightMap?: THREE.Texture;
  atmosphereColor: string;
  atmoStrength: number;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: opts.map },
      uHasRough: { value: opts.roughnessMap ? 1.0 : 0.0 },
      uRoughMap: { value: opts.roughnessMap ?? opts.map },
      uHasNight: { value: opts.nightMap ? 1.0 : 0.0 },
      uNightMap: { value: opts.nightMap ?? opts.map },
      uLightPos: { value: new THREE.Vector3(0, 0, 0) },
      uAtmoCol: { value: new THREE.Color(opts.atmosphereColor) },
      uAtmoStr: { value: opts.atmoStrength },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        vWorldNormal = normalize(mat3(modelMatrix) * normal);
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uMap;
      uniform sampler2D uRoughMap;
      uniform sampler2D uNightMap;
      uniform float uHasRough;
      uniform float uHasNight;
      uniform vec3 uLightPos;
      uniform vec3 uAtmoCol;
      uniform float uAtmoStr;
      varying vec2 vUv;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uLightPos - vWorldPos);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 H = normalize(L + V);

        vec3 albedo = texture2D(uMap, vUv).rgb;
        float ndotl = dot(N, L);
        float diff = smoothstep(-0.08, 0.92, ndotl) * 1.18;

        // Subtle ocean specular sun glint
        float rough = uHasRough > 0.5 ? texture2D(uRoughMap, vUv).r : 0.92;
        float specPow = mix(48.0, 6.0, rough);
        float spec = pow(max(dot(N, H), 0.0), specPow) * (1.0 - rough) * max(ndotl, 0.0) * 0.85;

        // Day-side Rayleigh Fresnel scattering
        float ndotv = max(dot(N, V), 0.0);
        float fresnel = pow(1.0 - ndotv, 3.4);
        vec3 dayAtmo = uAtmoCol * fresnel * smoothstep(-0.2, 0.45, ndotl) * uAtmoStr * 0.72;

        // Night-side city lights (Earth only)
        vec3 nightGlow = vec3(0.0);
        if (uHasNight > 0.5) {
          float nightMask = smoothstep(0.08, -0.22, ndotl);
          nightGlow = texture2D(uNightMap, vUv).rgb * nightMask * 0.95;
        }

        // Deep space ambient floor kept very dark for dramatic real photography contrast!
        vec3 ambient = albedo * 0.032;
        vec3 lit = albedo * diff + ambient + vec3(1.0, 0.97, 0.92) * spec + dayAtmo + nightGlow;
        gl_FragColor = vec4(lit, 1.0);
      }
    `,
  });
}

/**
 * Planetary Ring Shader with radial UV texture AND realistic planet shadow casting
 * across the night-side arc of the rings!
 */
export function createRingShadowMaterial(
  ringTex: THREE.Texture,
  innerRadius: number,
  outerRadius: number,
  planetRadius: number,
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    side: THREE.DoubleSide,
    depthWrite: false,
    uniforms: {
      uRingTex: { value: ringTex },
      uInner: { value: innerRadius },
      uOuter: { value: outerRadius },
      uPlanetPos: { value: new THREE.Vector3() },
      uPlanetRadius: { value: planetRadius },
      uLightPos: { value: new THREE.Vector3(0, 0, 0) },
    },
    vertexShader: /* glsl */ `
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;
      void main() {
        vLocalPos = position;
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uRingTex;
      uniform float uInner;
      uniform float uOuter;
      uniform vec3 uPlanetPos;
      uniform float uPlanetRadius;
      uniform vec3 uLightPos;
      varying vec3 vLocalPos;
      varying vec3 vWorldPos;

      void main() {
        float r = length(vLocalPos.xz);
        float u = clamp((r - uInner) / (uOuter - uInner), 0.0, 1.0);
        vec4 tex = texture2D(uRingTex, vec2(u, 0.5));
        if (tex.a < 0.02) discard;

        // Ray from ring fragment toward light source -> check intersection with planet sphere!
        vec3 toLight = normalize(uLightPos - vWorldPos);
        vec3 toCenter = uPlanetPos - vWorldPos;
        float proj = dot(toCenter, toLight);
        float shadow = 1.0;
        if (proj > 0.0) {
          float d2 = dot(toCenter, toCenter) - proj * proj;
          float pr = uPlanetRadius;
          shadow = smoothstep(pr * 0.94, pr * 1.06, sqrt(max(d2, 0.0)));
        }

        // Back-scattering phase brightening
        vec3 vDir = normalize(cameraPosition - vWorldPos);
        float forwardScatter = pow(max(dot(-vDir, toLight), 0.0), 3.0) * 0.25;
        vec3 lit = tex.rgb * (0.08 + 0.95 * shadow + forwardScatter * shadow);
        gl_FragColor = vec4(lit, tex.a);
      }
    `,
  });
}

/**
 * Custom ShaderMaterial for crisp HDR pinpoint galactic stars with distance attenuation.
 */
export function createGalaxyPointsMaterial(baseSize = 2.6, additive = true): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uScale: { value: baseSize },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 aColor;
      attribute float aAlpha;
      varying vec3 vColor;
      varying float vAlpha;
      uniform float uScale;
      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
        float dist = max(-mvPos.z, 1.0);
        gl_PointSize = clamp(aSize * uScale * (220.0 / dist), 1.0, 48.0);
      }
    `,
    fragmentShader: /* glsl */ `
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5;
        float d = length(c) * 2.0;
        if (d > 1.0) discard;
        // Sharp bright pinpoint core + ultra-soft halo falloff
        float core = exp(-d * d * 9.0);
        float halo = pow(max(0.0, 1.0 - d), 2.8) * 0.45;
        float alpha = (core + halo) * vAlpha;
        gl_FragColor = vec4(vColor * (0.7 + core * 0.95), alpha);
      }
    `,
  });
}

/** Soft additive translucent volumetric nebula gas puffs for galactic spiral arms */
export function createNebulaPointsMaterial(tex: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTex: { value: tex },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 aColor;
      attribute float aAlpha;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mvPos;
        float dist = max(-mvPos.z, 2.0);
        gl_PointSize = clamp(aSize * (340.0 / dist), 2.0, 180.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform sampler2D uTex;
      varying vec3 vColor;
      varying float vAlpha;
      void main() {
        vec4 t = texture2D(uTex, gl_PointCoord);
        if (t.a < 0.01) discard;
        gl_FragColor = vec4(vColor, t.a * vAlpha);
      }
    `,
  });
}
