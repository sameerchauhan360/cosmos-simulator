import * as THREE from 'three';

/**
 * True GPU Ray-Marched Schwarzschild Black Hole Shader (Interstellar / SpaceEngine style).
 *
 * Traces null geodesics from the camera through curved spacetime around the black hole
 * on a bounding sphere (`BackSide` so you can even fly right up to the event horizon!).
 *
 * Key physical visuals produced:
 *  - Pitch-black event horizon shadow (rays captured inside r <= Rs)
 *  - Gravitational lensing warping the back half of the accretion disk UP over the top
 *    and UNDER the bottom of the shadow!
 *  - Razor-sharp Einstein photon ring at ~1.5 Rs (impact parameter b = 3*sqrt(3)/2 * Rs)
 *  - Relativistic Keplerian sheared turbulent plasma with physical blackbody ramp
 *    (blazing blue-white inner ISCO -> golden amber -> crimson outer)
 *  - Relativistic Doppler beaming & beaming-induced blueshift on the approaching side
 *  - Gravitational lensing distortion of the background Milky Way band & starfield!
 */
export function createRaymarchedBlackHoleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.BackSide,
    uniforms: {
      uTime: { value: 0 },
      uFlare: { value: 0 },
      uSpin: { value: 0.9 },
      uIscoRs: { value: 1.16 },
      uCenterWorld: { value: new THREE.Vector3(0, 0, 0) },
      uRs: { value: 1.0 },
      uDiskTilt: { value: new THREE.Matrix3() },
      uHasSky: { value: 0.0 },
      uSkyTex: { value: null },
      uSkyInvMat: { value: new THREE.Matrix3() },
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uFlare;
      uniform float uSpin;
      uniform float uIscoRs;
      uniform vec3 uCenterWorld;
      uniform float uRs;
      uniform mat3 uDiskTilt;
      uniform float uHasSky;
      uniform sampler2D uSkyTex;
      uniform mat3 uSkyInvMat;
      varying vec3 vWorldPos;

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

      float fbm(vec3 p) {
        float v = 0.0;
        float a = 0.5;
        for (int i = 0; i < 4; i++) {
          v += a * noise3(p);
          p = p * 2.12 + vec3(11.3, 7.1, 5.7);
          a *= 0.5;
        }
        return v;
      }

      vec3 sampleDiskColor(float normR, float angle, float radius, float doppler, float rHorizon, float rInner) {
        // Differential Keplerian shear (inner orbits whip around faster)
        float omega = 1.4 / pow(max(radius / uRs, 1.5), 1.35);
        float swirl = angle + uTime * omega + 6.5 / max(radius / uRs, 1.2);
        vec3 p = vec3(cos(swirl) * (radius / uRs) * 0.85, sin(swirl) * (radius / uRs) * 0.85, radius / uRs * 1.15);

        float rings = 0.5 + 0.5 * sin((radius / uRs) * 4.2 + fbm(p) * 3.8);
        float wisps = fbm(p * 1.7 + vec3(uTime * 0.12, -uTime * 0.08, 0.0));
        float fine = noise3(vec3(cos(swirl * 2.0) * 5.0, sin(swirl * 2.0) * 5.0, radius / uRs * 3.5));

        // Physical Novikov–Thorne-inspired radial emissivity profile:
        // T(r) ∝ (r/r_ISCO)^(-3/4) * (1 - sqrt(r_ISCO/r))^(1/4) -> peaks cleanly just outside r_ISCO!
        float xRatio = max(radius / max(rInner, 1e-4), 1.001);
        float ntTemp = pow(xRatio, -0.75) * pow(max(0.0, 1.0 - sqrt(1.0 / xRatio)), 0.25);
        float ntBoost = clamp(ntTemp * 2.35, 0.0, 1.45);

        float density = (0.35 + 0.65 * wisps) * (0.55 + 0.45 * rings) * (0.72 + 0.35 * fine);
        float innerEdge = smoothstep(0.0, 0.05, normR);
        float outerEdge = 1.0 - smoothstep(0.32, 1.0, normR);
        density *= innerEdge * outerEdge * (0.35 + 0.85 * ntBoost);

        // Physical temperature gradient driven by Novikov–Thorne peak -> amber -> crimson outer
        vec3 cInner = vec3(1.0, 0.96, 0.88);
        vec3 cMid = vec3(1.0, 0.56, 0.18);
        vec3 cOuter = vec3(0.48, 0.09, 0.03);
        vec3 col = mix(cInner, cMid, smoothstep(0.0, 0.32, normR));
        col = mix(col, cOuter, smoothstep(0.32, 0.96, normR));

        // Relativistic Doppler beaming + horizon-referenced gravitational redshift
        float gravRedshift = sqrt(clamp(1.0 - rHorizon / max(radius, rHorizon * 1.04), 0.14, 1.0));
        float beaming = pow(clamp(1.0 + 0.52 * doppler, 0.32, 1.78), 2.15) * gravRedshift;
        col = mix(col, vec3(0.75, 0.88, 1.0), clamp(doppler * 0.45, 0.0, 0.5));
        col = mix(col, vec3(0.72, 0.16, 0.03), clamp(-doppler * 0.4 + (1.0 - gravRedshift) * 0.65, 0.0, 0.65));

        return col * density * beaming * (2.05 + uFlare * 1.15);
      }

      // Sample REAL Milky Way panorama along deflected world-space ray matching skyMesh (rotation.y = +PI/2)!
      vec3 sampleLensedBgGlow(vec3 diskDir) {
        // Transform from disk-aligned frame back to world space (transpose of orthonormal uDiskTilt)
        mat3 tiltInv = mat3(
          uDiskTilt[0][0], uDiskTilt[1][0], uDiskTilt[2][0],
          uDiskTilt[0][1], uDiskTilt[1][1], uDiskTilt[2][1],
          uDiskTilt[0][2], uDiskTilt[1][2], uDiskTilt[2][2]
        );
        vec3 w = normalize(tiltInv * diskDir);
        vec3 res = vec3(0.0);
        if (uHasSky > 0.5) {
          // Apply exact inverse of skyMesh's 60.2° Galactic->Ecliptic orientation matrix!
          vec3 n = normalize(uSkyInvMat * w);
          // Match Three.js SphereGeometry UV mapping (x = -cos(2πu)sinθ, z = sin(2πu)sinθ, uv.y = 1 - θ/π)
          float u = fract(atan(n.z, -n.x) / (2.0 * 3.14159265) + 1.0);
          float v = asin(clamp(n.y, -1.0, 1.0)) / 3.14159265 + 0.5;
          vec3 tex = texture2D(uSkyTex, vec2(u, v)).rgb;
          res = pow(max(tex, vec3(0.0)), vec3(1.45)) * 0.78;
        } else {
          float bq = (w.y * 0.9 + w.x * 0.25) * 4.5;
          float band = exp(-(bq * bq));
          float n = fbm(w * 6.0);
          res = vec3(0.09, 0.13, 0.22) * band * n * 0.55;
        }
        return res;
      }

      void main() {
        vec3 ro = cameraPosition - uCenterWorld;
        vec3 rd = normalize(vWorldPos - cameraPosition);

        float outerBound = uRs * 14.0;
        // Exact Kerr outer event horizon r_+ = (1 + sqrt(1 - a*²)) / 2 * Rs
        float aClamped = clamp(uSpin, -0.998, 0.998);
        float rPlusRs = 0.5 * (1.0 + sqrt(max(0.0, 1.0 - aClamped * aClamped)));
        float rHorizon = uRs * rPlusRs;
        // Exact Bardeen–Press–Teukolsky prograde Kerr ISCO radius supplied via uIscoRs (kept just outside r_+)
        float rInner = uRs * max(uIscoRs, rPlusRs * 1.06);
        float rOuter = uRs * 7.6;

        // If camera is far outside bounding sphere, jump ray to front of bounding sphere
        float roLen = length(ro);
        if (roLen > outerBound) {
          float b = dot(ro, rd);
          float c = dot(ro, ro) - outerBound * outerBound;
          float disc = b * b - c;
          if (disc < 0.0) discard;
          float tEntry = max(0.0, -b - sqrt(disc));
          ro = ro + rd * tEntry;
        }

        // Geodesic ray marching in Schwarzschild spacetime (using disk-aligned frame)
        vec3 pos = uDiskTilt * ro;
        vec3 dir = normalize(uDiskTilt * rd);

        vec3 accum = vec3(0.0);
        float transmittance = 1.0;
        float minDist = 1e6;
        bool hitHorizon = false;

        // Frame-dragging (Lense-Thirring) Kerr metric term: shifts shadow asymmetrically into D-shape!
        vec3 hVec = cross(pos, dir);
        float h2 = dot(hVec, hVec);
        vec3 spinAxis = vec3(0.0, 1.0, 0.0);

        const int MAX_STEPS = 76;
        for (int i = 0; i < MAX_STEPS; i++) {
          float r = length(pos);
          minDist = min(minDist, r);

          if (r < rHorizon) {
            hitHorizon = true;
            break;
          }
          if (r > outerBound * 1.08 && i > 4) {
            break;
          }

          float distToPlane = abs(pos.y);
          float stepSize = clamp(r * 0.11, uRs * 0.045, uRs * 0.65);
          if (r < rOuter * 1.15 && distToPlane < uRs * 1.2) {
            stepSize = min(stepSize, max(uRs * 0.055, distToPlane * 0.55));
          }

          // Schwarzschild geodesic term + Lense-Thirring frame-dragging twist for spinning Kerr BH!
          float r2 = r * r;
          float r5 = r2 * r2 * r;
          vec3 gravAccel = -1.5 * uRs * h2 * pos / r5;
          vec3 frameDrag = uSpin * 0.85 * uRs * uRs * cross(spinAxis, dir) / max(r2 * r, 0.05);
          vec3 prevPos = pos;
          vec3 nextDir = normalize(dir + (gravAccel + frameDrag) * stepSize);
          pos = pos + nextDir * stepSize;
          dir = nextDir;

          // Check volumetric slab + equatorial plane crossing for glowing accretion plasma
          float prevY = prevPos.y;
          float curY = pos.y;
          float midR = length((prevPos + pos) * 0.5);
          float slabHalf = uRs * (0.14 + 0.03 * (midR / uRs));

          if (midR > rInner && midR < rOuter && (abs(curY) < slabHalf || prevY * curY <= 0.0)) {
            vec3 sampleP = prevY * curY <= 0.0
              ? mix(prevPos, pos, abs(prevY) / max(abs(prevY) + abs(curY), 1e-5))
              : pos;
            float sr = length(sampleP.xz);
            if (sr > rInner && sr < rOuter) {
              float normR = (sr - rInner) / (rOuter - rInner);
              float angle = atan(sampleP.z, sampleP.x);
              // Prograde tangential velocity vector (-z, 0, x)
              vec3 tangent = normalize(vec3(-sampleP.z, 0.0, sampleP.x));
              // Dot with -dir (towards observer) gives positive Doppler blueshift when approaching!
              float doppler = dot(tangent, -dir);

              float vNorm = curY / max(slabHalf * 0.65, 1e-4);
              float verticalFade = prevY * curY <= 0.0
                ? 1.0
                : exp(-(vNorm * vNorm));
              float weight = prevY * curY <= 0.0 ? 0.68 : (stepSize / (uRs * 0.42)) * verticalFade * 0.48;

              vec3 dCol = sampleDiskColor(normR, angle, sr, doppler, rHorizon, rInner);
              accum += transmittance * dCol * weight;
              float alphaStep = clamp(length(dCol) * weight * 0.42, 0.0, 0.85);
              transmittance *= (1.0 - alphaStep);
              if (transmittance < 0.02) break;
            }
          }
        }

        // Sharp Boyer–Lindquist equatorial photon ring (prograde/retrograde asymmetry!) & real lensed Milky Way
        if (!hitHorizon) {
          float proSign = clamp(dot(normalize(cross(spinAxis, pos + vec3(1e-5, 0.0, 0.0))), -dir), -1.0, 1.0);
          float rPhPro = (1.0 + cos(0.6666667 * acos(clamp(-aClamped, -1.0, 1.0)))) * uRs;
          float rPhRetro = (1.0 + cos(0.6666667 * acos(clamp(aClamped, -1.0, 1.0)))) * uRs;
          float rPhEff = mix(rPhRetro, rPhPro, proSign * 0.5 + 0.5);
          float ringDist = abs(minDist - rPhEff) / uRs;
          float photonRing = exp(-ringDist * 22.0) * 1.55;
          float outerGlow = exp(-max(0.0, minDist - rPhEff) / (uRs * 0.72)) * 0.24;
          accum += transmittance * vec3(1.0, 0.84, 0.56) * (photonRing + outerGlow) * (1.0 + uFlare * 0.55);
          vec3 origDir = normalize(uDiskTilt * rd);
          float deflect = length(dir - origDir);
          if (deflect > 0.03) {
            accum += transmittance * sampleLensedBgGlow(dir) * smoothstep(0.03, 0.28, deflect);
          }
        }

        // Output: horizon interior MUST be opaque pitch black (alpha=1) to occlude stars behind it!
        float outAlpha = hitHorizon ? 1.0 : clamp(1.0 - transmittance + length(accum) * 0.45, 0.0, 1.0);
        if (!hitHorizon && outAlpha < 0.01) discard;

        // Soft filmic roll-off on ultra-bright core
        vec3 finalCol = accum / (1.0 + accum * 0.18);
        gl_FragColor = vec4(finalCol, outAlpha);
      }
    `,
  });
}
