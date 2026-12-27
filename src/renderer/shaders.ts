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
`;

/**
 * Photorealistic Deep-Space Skybox blending the real 2K Solar System Scope
 * Milky Way Panorama with velvet-black space contrast & subtle tilt.
 */
export function createSkyboxMaterial(milkyWayTex?: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms: {
      uHasTex: { value: milkyWayTex ? 1.0 : 0.0 },
      uTex: { value: milkyWayTex ?? null },
    },
    vertexShader: /* glsl */ `
      varying vec3 vDir;
      varying vec2 vUv;
      void main() {
        vDir = normalize(position);
        vUv = uv;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uHasTex;
      uniform sampler2D uTex;
      varying vec3 vDir;
      varying vec2 vUv;
      ${NOISE_GLSL}

      void main() {
        vec3 col = vec3(0.002, 0.003, 0.006);
        if (uHasTex > 0.5) {
          vec3 texCol = texture2D(uTex, vUv).rgb;
          // Deep cinematic dynamic range: keep voids true space-black while core & dust lanes glow!
          texCol = pow(max(texCol, vec3(0.0)), vec3(1.38)) * 0.78;
          col += texCol;
        } else {
          float ca = cos(0.55);
          float sa = sin(0.55);
          vec3 d = vec3(vDir.x, vDir.y * ca - vDir.z * sa, vDir.y * sa + vDir.z * ca);
          float b1 = d.y * 4.8;
          float band = exp(-(b1 * b1));
          float cloud = fbm3(d * 4.2);
          col += vec3(0.08, 0.1, 0.16) * band * cloud;
        }
        gl_FragColor = vec4(col, 1.0);
      }
    `,
  });
}

/**
 * Physical Star Photosphere Shader — blends real 2K Solar granulation map on Sol
 * with live animated convection drift, Eddington limb darkening & chromospheric rim!
 */
export function createStarMaterial(hexColor: string, surfaceTex?: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uColor: { value: new THREE.Color(hexColor) },
      uIntensity: { value: 1.85 },
      uHasTex: { value: surfaceTex ? 1.0 : 0.0 },
      uTex: { value: surfaceTex ?? null },
    },
    vertexShader: /* glsl */ `
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      varying vec2 vUv;
      void main() {
        vLocalPos = position;
        vUv = uv;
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
      uniform float uHasTex;
      uniform sampler2D uTex;
      varying vec3 vNormal;
      varying vec3 vLocalPos;
      varying vec3 vViewDir;
      varying vec2 vUv;
      ${NOISE_GLSL}

      void main() {
        vec3 p = normalize(vLocalPos);
        float w = fbm3(p * 4.0 + vec3(uTime * 0.035, -uTime * 0.025, uTime * 0.02));
        float g1 = fbm3(p * 11.0 + vec3(w * 0.75 + uTime * 0.06));
        float spots = smoothstep(0.28, 0.42, fbm3(p * 5.2 + vec3(1.7, 0.2, 4.1)));

        float mu = max(dot(normalize(vNormal), normalize(vViewDir)), 0.0);
        float limbDark = 0.26 + 0.74 * pow(mu, 0.62);
        float chromoRim = pow(1.0 - mu, 4.0);

        vec3 surf;
        if (uHasTex > 0.5) {
          // Real differential solar rotation: equator (~25 d) drifts faster than poles (~34 d)
          float lat2 = clamp(p.y * p.y, 0.0, 1.0);
          float diffRate = mix(0.0052, 0.0036, lat2);
          vec2 driftUv = vec2(fract(vUv.x + uTime * diffRate), vUv.y);
          vec3 tCol = texture2D(uTex, driftUv).rgb;
          vec3 liveCol = tCol * (0.86 + 0.28 * g1);
          surf = mix(liveCol, liveCol * uColor * 1.3, 0.28);
        } else {
          vec3 coreWhite = mix(uColor, vec3(1.0, 0.99, 0.95), 0.76);
          vec3 midCol = mix(uColor * 0.76, coreWhite, smoothstep(0.24, 0.82, g1));
          surf = mix(uColor * 0.3, midCol, 0.46 + 0.54 * spots);
        }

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
        float rim = pow(clamp(0.62 - dot(-vNormal, vViewDir), 0.0, 1.0), 3.8);
        float rays = 0.65 + 0.35 * fbm3(normalize(vLocalPos) * 6.0 + vec3(uTime * 0.08));
        vec3 col = mix(uColor, vec3(1.0, 0.95, 0.86), 0.25);
        gl_FragColor = vec4(col * rim * rays * 1.25, rim * 0.78);
      }
    `,
  });
}

/** Rayleigh Atmospheric Scattering halo shell with warm sunset terminator! */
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
        float rim = pow(clamp(0.66 - dot(-vWorldNormal, vDir), 0.0, 1.0), 3.6);
        float sunWrap = smoothstep(-0.32, 0.55, dot(vWorldNormal, lDir));
        float alpha = rim * (0.08 + 0.92 * sunWrap) * uIntensity;
        float termQ = dot(vWorldNormal, lDir) * 4.2;
        float terminator = exp(-(termQ * termQ));
        vec3 col = mix(uColor, vec3(1.0, 0.46, 0.2), terminator * 0.34);
        gl_FragColor = vec4(col * alpha * 1.48, alpha);
      }
    `,
  });
}

/**
 * Photorealistic ISS / Cassini Planet Surface Shader:
 *  - Pixel-accurate ocean specular sun glint
 *  - Screen-space micro-relief shading on rocky craters, ridges & canyons
 *  - Warm golden-coral sunset twilight band along the terminator
 *  - Soft night-side ring-shine bounce illumination (Saturn!)
 *  - Crisp amber night-side city lights (Earth!)
 */
export function createEarthLikeMaterial(opts: {
  map: THREE.Texture;
  roughnessMap?: THREE.Texture;
  nightMap?: THREE.Texture;
  cloudsMap?: THREE.Texture;
  atmosphereColor: string;
  atmoStrength: number;
  ringShine?: number;
  eclipseTint?: string;
  isSaturn?: boolean;
  isMars?: boolean;
}): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uMap: { value: opts.map },
      uHasRough: { value: opts.roughnessMap ? 1.0 : 0.0 },
      uRoughMap: { value: opts.roughnessMap ?? opts.map },
      uHasNight: { value: opts.nightMap ? 1.0 : 0.0 },
      uNightMap: { value: opts.nightMap ?? opts.map },
      uHasClouds: { value: opts.cloudsMap ? 1.0 : 0.0 },
      uCloudMap: { value: opts.cloudsMap ?? opts.map },
      uCloudShift: { value: 0.0 },
      uLightPos: { value: new THREE.Vector3(0, 0, 0) },
      uAtmoCol: { value: new THREE.Color(opts.atmosphereColor) },
      uAtmoStr: { value: opts.atmoStrength },
      uRingShine: { value: opts.ringShine ?? 0.0 },
      uOccCount: { value: 0 },
      uOccPos: { value: [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()] },
      uOccRad: { value: [0.0, 0.0, 0.0, 0.0] },
      uEclipseTint: { value: new THREE.Color(opts.eclipseTint ?? '#050508') },
      uHasRingShadow: { value: 0.0 },
      uPlanetCenter: { value: new THREE.Vector3() },
      uRingNormal: { value: new THREE.Vector3(0, 1, 0) },
      uRingInWorld: { value: 0.0 },
      uRingOutWorld: { value: 0.0 },
      uIsSaturn: { value: opts.isSaturn ? 1.0 : 0.0 },
      uIsMars: { value: opts.isMars ? 1.0 : 0.0 },
      uMarsSeason: { value: 0.0 },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;
      void main() {
        vUv = uv;
        vLocalPos = normalize(position);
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
      uniform sampler2D uCloudMap;
      uniform float uHasRough;
      uniform float uHasNight;
      uniform float uHasClouds;
      uniform float uCloudShift;
      uniform vec3 uLightPos;
      uniform vec3 uAtmoCol;
      uniform float uAtmoStr;
      uniform float uRingShine;
      uniform int uOccCount;
      uniform vec3 uOccPos[4];
      uniform float uOccRad[4];
      uniform vec3 uEclipseTint;
      uniform float uHasRingShadow;
      uniform vec3 uPlanetCenter;
      uniform vec3 uRingNormal;
      uniform float uRingInWorld;
      uniform float uRingOutWorld;
      uniform float uIsSaturn;
      uniform float uIsMars;
      uniform float uMarsSeason;
      varying vec2 vUv;
      varying vec3 vLocalPos;
      varying vec3 vWorldNormal;
      varying vec3 vWorldPos;

      void main() {
        vec3 N = normalize(vWorldNormal);
        vec3 L = normalize(uLightPos - vWorldPos);
        vec3 V = normalize(cameraPosition - vWorldPos);
        vec3 H = normalize(L + V);

        vec3 albedo = texture2D(uMap, vUv).rgb;
        // Saturn's standing 6-sided north-polar hexagonal jet stream (~78°N)
        if (uIsSaturn > 0.5 && vLocalPos.y > 0.88) {
          float hexAngle = atan(vLocalPos.z, vLocalPos.x);
          float rPole = length(vLocalPos.xz);
          float hexEdge = 0.24 + 0.028 * cos(6.0 * hexAngle);
          float dh = (rPole - hexEdge) * 26.0;
          float hexBand = exp(-(dh * dh));
          float vortex = smoothstep(0.975, 0.996, vLocalPos.y);
          albedo = mix(albedo, vec3(0.28, 0.44, 0.48), hexBand * 0.42 + vortex * 0.55);
        }
        // Mars seasonal CO2 / H2O polar-cap expansion & retreat driven by solar longitude L_s
        if (uIsMars > 0.5) {
          float nLat = 0.84 - uMarsSeason * 0.06;
          float sLat = -0.82 - uMarsSeason * 0.06;
          float frost = smoothstep(nLat, nLat + 0.07, vLocalPos.y) + smoothstep(-sLat, -sLat + 0.07, -vLocalPos.y);
          albedo = mix(albedo, vec3(0.90, 0.88, 0.86), clamp(frost, 0.0, 1.0) * 0.72);
        }
        float lum = dot(albedo, vec3(0.299, 0.587, 0.114));

        // Real-time cloud shadow projection onto Earth's oceans & continents!
        float cloudShadow = 1.0;
        if (uHasClouds > 0.5) {
          vec2 sUv = vec2(fract(vUv.x + uCloudShift + 0.004), vUv.y);
          float cAlpha = texture2D(uCloudMap, sUv).a;
          cloudShadow = 1.0 - cAlpha * 0.34;
        }

        // Real Solar / Lunar / Galilean Moon Transit Umbra & Penumbra ray-sphere occlusion (up to 4 moons!)
        float eclipseLight = 1.0;
        vec3 bloodGlow = vec3(0.0);
        for (int m = 0; m < 4; m++) {
          if (m >= uOccCount) break;
          vec3 toOcc = uOccPos[m] - vWorldPos;
          float proj = dot(toOcc, L);
          if (proj > 0.0) {
            float d2 = max(0.0, dot(toOcc, toOcc) - proj * proj);
            float dist = sqrt(d2);
            float penumbra = smoothstep(uOccRad[m] * 0.68, uOccRad[m] * 1.38, dist);
            eclipseLight *= penumbra;
            // Copper-red Rayleigh refracted light inside lunar eclipse umbra (Blood Moon!)
            bloodGlow += uEclipseTint * (1.0 - penumbra) * max(dot(N, L), 0.0) * 0.55;
          }
        }

        float dLumX = dFdx(lum);
        float dLumY = dFdy(lum);
        vec3 bumpN = normalize(N - vec3(dLumX, dLumY, 0.0) * (1.0 - step(0.1, uHasRough) * 0.45) * 1.4);

        float ndotl = dot(bumpN, L);
        // Analytical ring-on-planet shadow casting (dark ring bands across Saturn, Uranus, Haumea, Quaoar, Chariklo!)
        float ringShadow = 1.0;
        if (uHasRingShadow > 0.5 && ndotl > 0.0) {
          vec3 rn = normalize(uRingNormal);
          float denom = dot(L, rn);
          if (abs(denom) > 0.01) {
            float tHit = dot(uPlanetCenter - vWorldPos, rn) / denom;
            if (tHit > 0.0) {
              vec3 hitP = vWorldPos + L * tHit;
              float rHit = length(hitP - uPlanetCenter);
              if (rHit > uRingInWorld && rHit < uRingOutWorld) {
                float uRing = (rHit - uRingInWorld) / max(uRingOutWorld - uRingInWorld, 1e-4);
                // Cassini-style transparency gap + banded shadow depth
                float cassini = smoothstep(0.56, 0.60, uRing) * (1.0 - smoothstep(0.64, 0.68, uRing));
                float band = 0.42 + 0.35 * sin(uRing * 48.0) * sin(uRing * 13.0);
                ringShadow = mix(1.0 - band * 0.62, 0.92, cassini);
              }
            }
          }
        }
        float diff = smoothstep(-0.06, 0.92, ndotl) * 1.2 * cloudShadow * eclipseLight * ringShadow;

        float rough = uHasRough > 0.5 ? texture2D(uRoughMap, vUv).r : 0.92;
        float specPow = mix(64.0, 5.0, rough);
        float spec = pow(max(dot(N, H), 1e-5), specPow) * (1.0 - rough) * max(ndotl, 0.0) * 1.05 * cloudShadow * eclipseLight;

        float termQ = dot(N, L) * 6.5;
        float terminator = exp(-(termQ * termQ)) * uAtmoStr;
        vec3 twilight = vec3(1.0, 0.42, 0.18) * terminator * 0.16;

        float ndotv = clamp(dot(N, V), 0.0, 1.0);
        float fresnel = pow(max(1.0 - ndotv, 1e-5), 3.6);
        vec3 dayAtmo = uAtmoCol * fresnel * smoothstep(-0.18, 0.48, ndotl) * uAtmoStr * 0.78 * (0.3 + 0.7 * eclipseLight);

        vec3 rBounce = albedo * vec3(0.95, 0.86, 0.7) * uRingShine * smoothstep(0.1, -0.8, ndotl) * 0.12;

        vec3 nightGlow = vec3(0.0);
        if (uHasNight > 0.5) {
          float nightMask = smoothstep(0.06, -0.22, ndotl);
          nightGlow = texture2D(uNightMap, vUv).rgb * nightMask * 1.15;
        }

        vec3 ambient = albedo * 0.022;
        vec3 lit = albedo * diff + ambient + vec3(1.0, 0.97, 0.92) * spec + dayAtmo + twilight + rBounce + nightGlow + bloodGlow;
        gl_FragColor = vec4(lit, 1.0);
      }
    `,
  });
}

/**
 * Planetary Ring Shader with radial UV texture AND crisp planet shadow casting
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

        vec3 toLight = normalize(uLightPos - vWorldPos);
        vec3 toCenter = uPlanetPos - vWorldPos;
        float proj = dot(toCenter, toLight);
        float shadow = 1.0;
        if (proj > 0.0) {
          float d2 = dot(toCenter, toCenter) - proj * proj;
          shadow = smoothstep(uPlanetRadius * 0.96, uPlanetRadius * 1.04, sqrt(max(d2, 0.0)));
        }

        vec3 vDir = normalize(cameraPosition - vWorldPos);
        float forwardScatter = pow(max(dot(-vDir, toLight), 0.0), 3.0) * 0.28;
        vec3 lit = tex.rgb * (0.04 + 0.98 * shadow + forwardScatter * shadow);
        gl_FragColor = vec4(lit, tex.a);
      }
    `,
  });
}

export function createGalaxyPointsMaterial(baseSize = 2.6, additive = true): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
    uniforms: {
      uScale: { value: baseSize },
      uTime: { value: 0.0 },
      uDiffRot: { value: 0.0 },      // >0 enables differential flat rotation curve v(r) ≈ const!
      uCoreRadius: { value: 600.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 aColor;
      attribute float aAlpha;
      varying vec3 vColor;
      varying float vAlpha;
      uniform float uScale;
      uniform float uTime;
      uniform float uDiffRot;
      uniform float uCoreRadius;
      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        vec3 p = position;
        if (uDiffRot > 0.0) {
          // Real differential flat rotation curve: ω(r) = v0 / sqrt(r^2 + r_core^2)
          // Exact 2π modulo keeps float32 sin/cos precision crisp with zero visual jump!
          float r = length(p.xz);
          float omega = uDiffRot / sqrt(r * r + uCoreRadius * uCoreRadius);
          float ang = mod(omega * uTime, 6.283185307);
          float c = cos(ang);
          float s = sin(ang);
          p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
        }
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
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
        float core = exp(-d * d * 9.0);
        float halo = pow(max(0.0, 1.0 - d), 2.8) * 0.45;
        float alpha = (core + halo) * vAlpha;
        gl_FragColor = vec4(vColor * (0.7 + core * 0.95), alpha);
      }
    `,
  });
}

export function createNebulaPointsMaterial(tex: THREE.Texture): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uTex: { value: tex },
      uTime: { value: 0.0 },
      uDiffRot: { value: 0.0 },
      uCoreRadius: { value: 600.0 },
    },
    vertexShader: /* glsl */ `
      attribute float aSize;
      attribute vec3 aColor;
      attribute float aAlpha;
      varying vec3 vColor;
      varying float vAlpha;
      uniform float uTime;
      uniform float uDiffRot;
      uniform float uCoreRadius;
      void main() {
        vColor = aColor;
        vAlpha = aAlpha;
        vec3 p = position;
        if (uDiffRot > 0.0) {
          float r = length(p.xz);
          float omega = uDiffRot / sqrt(r * r + uCoreRadius * uCoreRadius);
          float ang = mod(omega * uTime, 6.283185307);
          float c = cos(ang);
          float s = sin(ang);
          p = vec3(p.x * c - p.z * s, p.y, p.x * s + p.z * c);
        }
        vec4 mvPos = modelViewMatrix * vec4(p, 1.0);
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
