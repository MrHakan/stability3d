// Three.js scene: opaque painted crude-oil tanker hull lofted from Bonjean sections, optional
// cargo-region X-ray cutaway with tank liquid levels, deflection-tracking superstructure & deck
// pipe rack, stress heat map, shader-lit ocean surface and gradient sky dome.
// Mapping: ship (x, y, z) → three (x, z, y) [aft −X, fwd +X, up +Y, port −Z, starboard +Z].

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { lerp } from '../engine/interp.js';
import { trochoid } from '../engine/wave.js';
import { deflection, hullSections, liquidLevel, tankBoxes } from './geometry.js';

const HEAT_STOPS = [
  [0.0, new THREE.Color(0x2b4fd8)],
  [0.35, new THREE.Color(0x34b6e0)],
  [0.6, new THREE.Color(0x4cc38a)],
  [0.85, new THREE.Color(0xe2a33e)],
  [1.0, new THREE.Color(0xe5484d)],
];

/** Blue → cyan → green → amber → red for a ratio 0 … 1 (≥ 1 saturates red). */
export function heatColor(ratio, out = new THREE.Color()) {
  const r = Math.max(0, Math.min(1, ratio));
  for (let i = 1; i < HEAT_STOPS.length; i += 1) {
    if (r <= HEAT_STOPS[i][0]) {
      const t = (r - HEAT_STOPS[i - 1][0]) / (HEAT_STOPS[i][0] - HEAT_STOPS[i - 1][0]);
      return out.copy(HEAT_STOPS[i - 1][1]).lerp(HEAT_STOPS[i][1], t);
    }
  }
  return out.copy(HEAT_STOPS[HEAT_STOPS.length - 1][1]);
}

const LIQUID = {
  cargo: 0xb8762c,
  ballast: 0x2a95b0,
  fuel: 0x332b26,
  diesel: 0x907432,
  lube: 0xa28336,
  freshWater: 0x5ca8f4,
  misc: 0x6b7280,
};

// Display-only paint palette (crude-oil tanker).
const PAINT = {
  antifouling: new THREE.Color(0x7e2725),
  boottop: new THREE.Color(0x3a1c1f),
  topsides: new THREE.Color(0x1b2431),
  deck: new THREE.Color(0x2d4a42),
  deckEdge: new THREE.Color(0x3a4757),
  cargoDeckXray: new THREE.Color(0x2c4740),
};

// Cargo-region longitudinal bounds (Frame 54 engine-room bulkhead to Frame 96 forepeak bulkhead).
const CARGO_AFT = -82.15;
const CARGO_FWD = 119.45;
const DECK_MARGIN = 3.0; // m, display-only outer deck band over wing tanks

const smoothstep = (e0, e1, x) => {
  const t = Math.max(0, Math.min(1, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** Hull ring sampling: half-breadths at nz heights for a longitudinal position. */
function sectionAt(sec, model, x) {
  const { xs, half, zs } = sec;
  const { aft, fwd } = model.ends;
  if (x >= xs[0] && x <= xs[xs.length - 1]) return zs.map((_, j) => lerp(xs, half.map((h) => h[j]), x));
  if (x < xs[0]) {
    // Stern overhang above a smooth rising cut-up line, carrying the AP transom shape aft.
    const t = (xs[0] - x) / (xs[0] - aft);
    const cut = 5.5 + 8.5 * t;
    return zs.map((z, j) => {
      const k = smoothstep(cut - 2.2, cut + 2.2, z);
      return half[0][j] * (1 - 0.24 * t * t) * k;
    });
  }
  // Bow beyond FP: smooth raked stem above, bulbous bow below, closing cleanly to the forward end.
  const t = (x - xs[xs.length - 1]) / (fwd - xs[xs.length - 1]);
  const last = half[half.length - 1];
  return zs.map((z, j) => {
    const bulb = z < 11.5 ? Math.max(0, 1 - (t * 1.15) ** 1.4) * smoothstep(11.5, 8.5, z) : 0;
    const stemLimit = 1 - 0.35 * ((model.depth - z) / model.depth);
    const stem = z >= 8.5 ? Math.max(0, 1 - (t / Math.max(0.25, stemLimit)) ** 1.35) * smoothstep(8.5, 11.5, z) : 0;
    return last[j] * Math.min(1, bulb + stem);
  });
}

/** Build sorted hull longitudinal x-stations pinned cleanly at engine-room and forepeak bulkheads. */
function buildHullStations(model) {
  const { aft, fwd } = model.ends;
  const seg = (a, b, steps, includeLast) => {
    const out = [];
    for (let i = 0; i < (includeLast ? steps + 1 : steps); i += 1) out.push(a + ((b - a) * i) / steps);
    return out;
  };
  const aftSteps = 22;
  const cargoSteps = 76;
  const fwdSteps = 16;
  const xs = [
    ...seg(aft, CARGO_AFT, aftSteps, false),
    ...seg(CARGO_AFT, CARGO_FWD, cargoSteps, false),
    ...seg(CARGO_FWD, fwd, fwdSteps, true),
  ];
  return { xs, cargoI0: aftSteps, cargoI1: aftSteps + cargoSteps };
}

/** Build low-poly display-only tanker superstructure, funnel, lifeboat, cranes, forecastle and stern appendages. */
function buildSuperstructure(model) {
  const D = model.depth;
  const whiteMat = new THREE.MeshStandardMaterial({ color: 0xe6ecf4, roughness: 0.55, metalness: 0.05 });
  const lightGreyMat = new THREE.MeshStandardMaterial({ color: 0xc5cedb, roughness: 0.6, metalness: 0.08 });
  const deckMat = new THREE.MeshStandardMaterial({ color: 0x2d4a42, roughness: 0.72, metalness: 0.05 });
  const windowMat = new THREE.MeshStandardMaterial({ color: 0x131c28, roughness: 0.2, metalness: 0.4 });
  const funnelMat = new THREE.MeshStandardMaterial({ color: 0x25303f, roughness: 0.55, metalness: 0.12 });
  const funnelBandMat = new THREE.MeshStandardMaterial({ color: 0xb83c32, roughness: 0.5, metalness: 0.08 });
  const funnelTopMat = new THREE.MeshStandardMaterial({ color: 0x141820, roughness: 0.65, metalness: 0.15 });
  const steelMat = new THREE.MeshStandardMaterial({ color: 0x4b5668, roughness: 0.5, metalness: 0.35 });
  const craneMat = new THREE.MeshStandardMaterial({ color: 0xc89a42, roughness: 0.5, metalness: 0.2 });
  const lifeboatMat = new THREE.MeshStandardMaterial({ color: 0xd95b26, roughness: 0.45, metalness: 0.05 });
  const rudderMat = new THREE.MeshStandardMaterial({ color: 0x7e2725, roughness: 0.6, metalness: 0.1 });
  const propMat = new THREE.MeshStandardMaterial({ color: 0xb68a44, roughness: 0.35, metalness: 0.6 });

  const box = (w, h, d, mat, x, y, z) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    m.position.set(x, y, z);
    return m;
  };

  // ── Aft accommodation block & funnel (display-only, x ≈ −129 … −99 m) ──
  const aftGroup = new THREE.Group();
  const aftPivotX = -112;
  aftGroup.position.set(aftPivotX, D, 0);
  const ax = (x) => x - aftPivotX;

  // Poop deck & stepped white accommodation tiers (display-only dimensions)
  aftGroup.add(box(25, 5.8, 30, whiteMat, ax(-111.5), 2.9, 0));
  aftGroup.add(box(20, 5.4, 24.5, whiteMat, ax(-111), 8.5, 0));
  aftGroup.add(box(16.5, 3.6, 19.5, whiteMat, ax(-110.5), 13.0, 0));
  // Subtle porthole / cabin window bands on tiers
  aftGroup.add(box(20.2, 0.85, 24.7, windowMat, ax(-111), 7.6, 0));
  aftGroup.add(box(20.2, 0.85, 24.7, windowMat, ax(-111), 10.1, 0));
  aftGroup.add(box(16.7, 0.85, 19.7, windowMat, ax(-110.5), 13.3, 0));

  // Navigation bridge & full-breadth bridge wings (display-only)
  aftGroup.add(box(11.5, 3.4, 18.5, whiteMat, ax(-107.8), 16.5, 0));
  aftGroup.add(box(11.7, 1.15, 18.7, windowMat, ax(-107.8), 16.9, 0));
  aftGroup.add(box(3.8, 1.5, 45.0, whiteMat, ax(-105.0), 15.6, 0));
  aftGroup.add(box(4.0, 0.45, 45.2, lightGreyMat, ax(-105.0), 16.55, 0));

  // Radar mast & cross-arm above compass deck (display-only)
  aftGroup.add(box(0.8, 7.5, 0.8, lightGreyMat, ax(-108.5), 21.8, 0));
  aftGroup.add(box(0.5, 0.45, 7.0, lightGreyMat, ax(-108.5), 23.6, 0));

  // Engine casing & raked tanker funnel aft of house (display-only)
  aftGroup.add(box(8.8, 11.2, 9.0, lightGreyMat, ax(-124.2), 5.6, 0));
  const funnel = new THREE.Group();
  funnel.position.set(ax(-125.6), 11.2, 0);
  funnel.rotation.z = 0.08; // subtle aft rake
  funnel.add(box(7.2, 5.2, 5.8, funnelMat, 0, 2.6, 0));
  funnel.add(box(7.25, 2.2, 5.85, funnelBandMat, 0, 6.2, 0));
  funnel.add(box(7.0, 1.8, 5.6, funnelTopMat, 0, 8.2, 0));
  const pipeGeo = new THREE.CylinderGeometry(0.42, 0.48, 2.0, 8);
  const p1 = new THREE.Mesh(pipeGeo, funnelTopMat);
  p1.position.set(-0.6, 9.6, -1.0);
  const p2 = new THREE.Mesh(pipeGeo, funnelTopMat);
  p2.position.set(-0.6, 9.6, 1.0);
  funnel.add(p1, p2);
  aftGroup.add(funnel);

  // Free-fall lifeboat on stern ramp (display-only)
  const boat = box(6.5, 1.8, 2.2, lifeboatMat, ax(-131.5), 2.5, 0);
  boat.rotation.z = 0.32;
  aftGroup.add(boat);

  // ── Midship cargo manifold & hose-handling cranes (display-only, x ≈ +12 m) ──
  const manifoldGroup = new THREE.Group();
  const manifoldPivotX = 12;
  manifoldGroup.position.set(manifoldPivotX, D, 0);
  manifoldGroup.add(box(6.5, 1.6, 26.0, steelMat, 0, 0.8, 0));
  manifoldGroup.add(box(2.2, 2.2, 30.0, lightGreyMat, 0, 1.3, 0));
  const pedGeo = new THREE.CylinderGeometry(0.95, 1.2, 6.0, 10);
  for (const s of [-1, 1]) {
    const ped = new THREE.Mesh(pedGeo, craneMat);
    ped.position.set(0, 3.0, s * 11.5);
    const house = box(2.8, 2.4, 2.2, craneMat, 0, 6.8, s * 11.5);
    const boom = box(14.5, 0.85, 0.85, craneMat, 6.4, 9.2, s * 11.5);
    boom.rotation.z = 0.24;
    manifoldGroup.add(ped, house, boom);
  }

  // ── Forecastle deck & foremast (display-only, x ≈ +121 … +136 m) ──
  const foreGroup = new THREE.Group();
  const forePivotX = 127;
  foreGroup.position.set(forePivotX, D, 0);
  // Stepped forecastle bulwark/windlass block following the bow taper
  foreGroup.add(box(8.5, 1.8, 13.5, deckMat, -1.5, 0.9, 0));
  foreGroup.add(box(5.5, 1.8, 7.5, deckMat, 4.5, 0.9, 0));
  foreGroup.add(box(2.8, 1.4, 5.2, steelMat, 0.5, 2.3, 0));
  foreGroup.add(box(0.55, 9.5, 0.55, lightGreyMat, 2.5, 6.4, 0));
  foreGroup.add(box(0.4, 0.35, 3.6, lightGreyMat, 2.5, 9.5, 0));

  // ── Rudder & propeller (display-only, shaft height from ship.json) ──
  const sternAppendages = new THREE.Group();
  const sternPivotX = -130;
  sternAppendages.position.set(sternPivotX, 0, 0);
  const shaftZ = model.propeller?.shaftAboveBL ?? 4.5;
  const propR = (model.propeller?.diameter ?? 8.2) / 2;
  sternAppendages.add(box(4.2, 8.6, 0.9, rudderMat, -3.2, shaftZ + 0.6, 0));
  const boss = new THREE.Mesh(new THREE.CylinderGeometry(0.9, 0.9, 2.2, 10), propMat);
  boss.rotation.z = Math.PI / 2;
  boss.position.set(2.0, shaftZ, 0);
  sternAppendages.add(boss);
  for (let b = 0; b < 4; b += 1) {
    const blade = box(0.35, propR * 0.95, 1.35, propMat, 2.0, shaftZ, 0);
    blade.rotation.x = (b * Math.PI) / 2 + 0.35;
    blade.position.y = shaftZ + Math.cos(blade.rotation.x) * (propR * 0.48);
    blade.position.z = Math.sin(blade.rotation.x) * (propR * 0.48);
    sternAppendages.add(blade);
  }

  return {
    aftGroup,
    aftPivotX,
    manifoldGroup,
    manifoldPivotX,
    foreGroup,
    forePivotX,
    sternAppendages,
    sternPivotX,
  };
}

/** Build a flexible central pipe rack & catwalk strip along the cargo deck (display-only). */
function buildPipeRack(model) {
  const N = 28;
  const x0 = CARGO_AFT + 1.5;
  const x1 = CARGO_FWD - 2.5;
  const baseY = model.depth + 0.75;
  const xs = Array.from({ length: N }, (_, i) => x0 + ((x1 - x0) * i) / (N - 1));
  // 3 parallel strips: central catwalk + port & starboard cargo header pipes
  const strips = [
    { z0: -2.5, z1: -1.65, yOff: 0.15, color: new THREE.Color(0x6c788a) },
    { z0: -0.95, z1: 0.95, yOff: 0.45, color: new THREE.Color(0x4b5869) },
    { z0: 1.65, z1: 2.5, yOff: 0.15, color: new THREE.Color(0x6c788a) },
  ];
  const vertsPerStrip = N * 2;
  const totalVerts = strips.length * vertsPerStrip;
  const pos = new Float32Array(totalVerts * 3);
  const basePos = new Float32Array(totalVerts * 3);
  const col = new Float32Array(totalVerts * 3);
  const idx = [];
  strips.forEach((s, si) => {
    const off = si * vertsPerStrip;
    for (let i = 0; i < N; i += 1) {
      const a = (off + i * 2) * 3;
      const b = a + 3;
      basePos[a] = xs[i];
      basePos[a + 1] = baseY + s.yOff;
      basePos[a + 2] = s.z0;
      basePos[b] = xs[i];
      basePos[b + 1] = baseY + s.yOff;
      basePos[b + 2] = s.z1;
      col[a] = col[b] = s.color.r;
      col[a + 1] = col[b + 1] = s.color.g;
      col[a + 2] = col[b + 2] = s.color.b;
      if (i < N - 1) {
        const v0 = off + i * 2;
        const v1 = v0 + 1;
        const v2 = v0 + 2;
        const v3 = v0 + 3;
        idx.push(v0, v1, v2, v1, v3, v2);
      }
    }
  });
  pos.set(basePos);
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.48, metalness: 0.35, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geo, mat);
  return { mesh, geo, pos, basePos, xs, stripsCount: strips.length };
}

/** Build sky gradient dome so the sea blends smoothly into a maritime horizon. */
function buildSkyDome(horizonColor, sunDir) {
  const geo = new THREE.SphereGeometry(2200, 24, 16);
  const mat = new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    depthTest: false,
    fog: false,
    uniforms: {
      uZenith: { value: new THREE.Color(0x070c14) },
      uMidSky: { value: new THREE.Color(0x111d2e) },
      uHorizon: { value: horizonColor.clone() },
      uNadir: { value: new THREE.Color(0x08131f) },
      uSunDir: { value: sunDir.clone().normalize() },
    },
    vertexShader: `
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }
    `,
    fragmentShader: `
      uniform vec3 uZenith;
      uniform vec3 uMidSky;
      uniform vec3 uHorizon;
      uniform vec3 uNadir;
      uniform vec3 uSunDir;
      varying vec3 vDir;
      void main() {
        vec3 d = normalize(vDir);
        float h = d.y;
        vec3 col;
        if (h >= 0.0) {
          float t1 = smoothstep(0.0, 0.16, h);
          float t2 = smoothstep(0.14, 0.72, h);
          col = mix(uHorizon, uMidSky, t1);
          col = mix(col, uZenith, t2);
        } else {
          col = mix(uHorizon, uNadir, smoothstep(0.0, 0.25, -h));
        }
        float sunGlow = pow(max(dot(d, uSunDir), 0.0), 10.0) * smoothstep(-0.08, 0.25, h);
        col += vec3(0.03, 0.055, 0.09) * sunGlow * 0.55;
        gl_FragColor = vec4(col, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });
  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = -10;
  mesh.frustumCulled = false;
  return mesh;
}

/** Build single-plane shader ocean with precomputed trochoidal profile, fresnel, ripples and waterline halo. */
function buildWater(model, horizonColor, sunDir) {
  const WX = 1700;
  const WZ = 1100;
  const segX = 180;
  const segZ = 44;
  const geo = new THREE.PlaneGeometry(WX, WZ, segX, segZ);
  geo.rotateX(-Math.PI / 2);
  const posAttr = geo.attributes.position;
  const count = posAttr.count;
  const waveY = new Float32Array(count);
  const waveSlope = new Float32Array(count);
  geo.setAttribute('aWaveY', new THREE.BufferAttribute(waveY, 1));
  geo.setAttribute('aWaveSlope', new THREE.BufferAttribute(waveSlope, 1));

  // Column X values along the first row (segX + 1 unique x positions).
  const cols = segX + 1;
  const rows = segZ + 1;
  const colXs = new Float64Array(cols);
  for (let i = 0; i < cols; i += 1) colXs[i] = posAttr.getX(i);

  const uniforms = {
    uTime: { value: 0 },
    uHasWave: { value: 0 },
    uWaveHeight: { value: 0 },
    uSunDir: { value: sunDir.clone().normalize() },
    uHorizon: { value: horizonColor.clone() },
    uDeepCol: { value: new THREE.Color(0x0a253a) },
    uMidCol: { value: new THREE.Color(0x114563) },
    uCrestCol: { value: new THREE.Color(0x227494) },
    uFoamCol: { value: new THREE.Color(0x8ec8dd) },
    uSpecCol: { value: new THREE.Color(0xc4e5f7) },
    uHullHalfLen: { value: (model.ends.fwd - model.ends.aft) * 0.5 },
    uHullHalfBeam: { value: model.breadth * 0.5 },
  };

  const mat = new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
    uniforms,
    vertexShader: `
      attribute float aWaveY;
      attribute float aWaveSlope;
      uniform float uTime;
      uniform float uHasWave;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vWaveY;
      void main() {
        vec3 p = position;
        float amp = mix(0.20, 0.28, uHasWave);
        float p1 = p.x * 0.048 + p.z * 0.022 + uTime * 0.9;
        float p2 = p.x * -0.026 + p.z * 0.062 - uTime * 0.65;
        float ripple = amp * (0.62 * sin(p1) + 0.38 * cos(p2));
        float dRdx = amp * (0.62 * 0.048 * cos(p1) - 0.38 * -0.026 * sin(p2));
        float dRdz = amp * (0.62 * 0.022 * cos(p1) - 0.38 * 0.062 * sin(p2));
        p.y = aWaveY + ripple;
        vWaveY = aWaveY;
        vNormal = normalize(vec3(-(aWaveSlope + dRdx), 1.0, -dRdz));
        vec4 wp = modelMatrix * vec4(p, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: `
      uniform float uTime;
      uniform float uHasWave;
      uniform float uWaveHeight;
      uniform vec3 uSunDir;
      uniform vec3 uHorizon;
      uniform vec3 uDeepCol;
      uniform vec3 uMidCol;
      uniform vec3 uCrestCol;
      uniform vec3 uFoamCol;
      uniform vec3 uSpecCol;
      uniform float uHullHalfLen;
      uniform float uHullHalfBeam;
      varying vec3 vWorldPos;
      varying vec3 vNormal;
      varying float vWaveY;

      void main() {
        vec3 V = normalize(cameraPosition - vWorldPos);
        // Fine animated surface texture so still water and wave slopes read clearly.
        float f1 = sin(vWorldPos.x * 0.16 + vWorldPos.z * 0.09 + uTime * 1.15);
        float f2 = cos(vWorldPos.x * -0.11 + vWorldPos.z * 0.19 - uTime * 0.85);
        float f3 = sin(vWorldPos.x * 0.31 - vWorldPos.z * 0.27 + uTime * 1.6);
        vec3 N = normalize(vNormal + vec3((f1 * 0.032 + f3 * 0.016), 0.0, (f2 * 0.032 - f3 * 0.016)));

        // Depth & crest/trough tinting: makes the trochoidal crest and trough easy to read.
        float hScale = max(3.5, uWaveHeight * 0.55);
        float crestT = smoothstep(-hScale, hScale, vWaveY);
        vec3 baseCol = mix(uDeepCol, uMidCol, mix(0.55, crestT, uHasWave));
        baseCol = mix(baseCol, uCrestCol, smoothstep(0.52, 1.0, crestT) * uHasWave);

        // Diffuse lighting from sun & subtle trough darkening.
        float ndl = max(dot(N, uSunDir), 0.0);
        vec3 col = baseCol * (0.65 + 0.65 * ndl);

        // Subtle crest ridge sheen in wave modes.
        float crestFoam = smoothstep(0.76, 1.0, crestT) * uHasWave * (0.14 + 0.06 * f3);
        col = mix(col, uFoamCol, crestFoam);

        // Fresnel sky reflection.
        float fresnel = pow(1.0 - max(dot(N, V), 0.0), 3.4);
        col = mix(col, uHorizon * 1.45, fresnel * 0.62);

        // Sun specular glint.
        vec3 H = normalize(uSunDir + V);
        float spec = pow(max(dot(N, H), 0.0), 64.0) * 0.48 + pow(max(dot(N, H), 0.0), 14.0) * 0.12;
        col += uSpecCol * spec;

        // Faint waterline foam meniscus following the tanker hull footprint.
        vec2 q = abs(vWorldPos.xz) - vec2(uHullHalfLen - 18.0, uHullHalfBeam - 18.0);
        float hullDist = length(max(q, 0.0)) + min(max(q.x, q.y), 0.0) - 18.0;
        float wlLine = exp(-abs(hullDist) * 0.55) * smoothstep(-2.5, 1.8, hullDist);
        col = mix(col, uFoamCol, wlLine * 0.30);

        // Smooth radial horizon fog so the ocean never ends in a hard rectangle.
        float dist = length(vWorldPos.xz);
        float fogT = smoothstep(320.0, 760.0, dist);
        col = mix(col, uHorizon, fogT);

        // Slightly translucent right near the ship so the submerged red hull reads underwater.
        float alpha = mix(0.84, 1.0, smoothstep(140.0, 320.0, dist));
        gl_FragColor = vec4(col, alpha);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `,
  });

  const mesh = new THREE.Mesh(geo, mat);
  mesh.renderOrder = 1;

  function setWave(waveFn, waveHeight) {
    const colEta = new Float64Array(cols);
    const colSlope = new Float64Array(cols);
    if (waveFn) {
      for (let i = 0; i < cols; i += 1) colEta[i] = waveFn(colXs[i]);
      for (let i = 0; i < cols; i += 1) {
        const i0 = Math.max(0, i - 1);
        const i1 = Math.min(cols - 1, i + 1);
        colSlope[i] = (colEta[i1] - colEta[i0]) / (colXs[i1] - colXs[i0]);
      }
    }
    for (let r = 0; r < rows; r += 1) {
      const base = r * cols;
      for (let c = 0; c < cols; c += 1) {
        waveY[base + c] = colEta[c];
        waveSlope[base + c] = colSlope[c];
      }
    }
    geo.attributes.aWaveY.needsUpdate = true;
    geo.attributes.aWaveSlope.needsUpdate = true;
    uniforms.uHasWave.value = waveFn ? 1 : 0;
    uniforms.uWaveHeight.value = waveHeight || 0;
  }

  return { mesh, uniforms, setWave };
}

export function createScene(canvas, model) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.08;

  const reducedMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
  const horizonColor = new THREE.Color(0x18293b);
  const sunDir = new THREE.Vector3(150, 250, -230).normalize();

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x0b111a);
  scene.fog = new THREE.Fog(horizonColor, 520, 1420);
  scene.add(buildSkyDome(horizonColor, sunDir));

  // Initial camera: three-quarter view from the port quarter (−X aft, +Y above, −Z port).
  const camera = new THREE.PerspectiveCamera(35, 1, 1, 4500);
  camera.position.set(-225, 114, -278);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(-10, 4, 0);
  controls.enableDamping = !reducedMotion;
  controls.dampingFactor = 0.08;
  controls.maxPolarAngle = Math.PI * 0.49;
  controls.minDistance = 70;
  controls.maxDistance = 1100;

  scene.add(new THREE.HemisphereLight(0xd6ecff, 0x162436, 0.95));
  const sun = new THREE.DirectionalLight(0xfff7ec, 1.85);
  sun.position.copy(sunDir).multiplyScalar(360);
  scene.add(sun);
  const rim = new THREE.DirectionalLight(0x7ab4de, 0.65);
  rim.position.set(-220, 120, 220);
  scene.add(rim);

  // ── Hull shell (razor-sharp paint breaks + opaque ends/sheer + X-ray cargo sides) ──
  const D = model.depth;
  // Height stops with tight seams at 15.55/15.65 (antifouling→boot-top), 16.35/16.45 (boot-top→topsides),
  // and 20.6/20.7 (lower topsides→sheer strake).
  const zs = [0, 1.0, 2.0, 3.0, 5.2, 7.6, 10.2, 12.8, 15.1, 15.55, 15.65, 16.35, 16.45, 18.4, 20.6, 20.7, 22.2, D];
  const sec = hullSections(model, zs);
  const nz = sec.zs.length; // 18
  const ring = 2 * nz; // 36: port deck (j=0) → keel (nz-1, nz) → stbd deck (ring-1)
  const { xs: hullXs, cargoI0, cargoI1 } = buildHullStations(model);
  const NX = hullXs.length;

  const base = new Float32Array(NX * ring * 3);
  const positions = new Float32Array(NX * ring * 3);
  const colors = new Float32Array(NX * ring * 3);
  const deckHalfB = new Float32Array(NX);

  for (let i = 0; i < NX; i += 1) {
    const hb = sectionAt(sec, model, hullXs[i]);
    deckHalfB[i] = hb[nz - 1];
    for (let j = 0; j < nz; j += 1) {
      const zP = sec.zs[nz - 1 - j];
      const yP = -hb[nz - 1 - j];
      const zS = sec.zs[j];
      const yS = hb[j];
      const kP = (i * ring + j) * 3;
      const kS = (i * ring + nz + j) * 3;
      base[kP] = hullXs[i];
      base[kP + 1] = zP;
      base[kP + 2] = yP;
      base[kS] = hullXs[i];
      base[kS + 1] = zS;
      base[kS + 2] = yS;
    }
  }
  positions.set(base);

  // Split side-shell indices into opaque (ends, bottom, sheer strake) vs cargo-region cutaway.
  const zBottomIdx = 3; // z = 3.0 m
  const zLowerTopIdx = 14; // z = 20.6 m
  const portCutMin = nz - 1 - zLowerTopIdx; // 3
  const portCutMax = nz - 1 - zBottomIdx - 1; // 13
  const stbdCutMin = nz + zBottomIdx; // 21
  const stbdCutMax = nz + zLowerTopIdx - 1; // 31

  const opaqueIdx = [];
  const cutawayIdx = [];
  const allSideIdx = [];
  for (let i = 0; i < NX - 1; i += 1) {
    const inCargo = i >= cargoI0 && i < cargoI1;
    for (let j = 0; j < ring - 1; j += 1) {
      const a = i * ring + j;
      const b = (i + 1) * ring + j;
      allSideIdx.push(a, b, a + 1, b, b + 1, a + 1);
      const isCut = inCargo && ((j >= portCutMin && j <= portCutMax) || (j >= stbdCutMin && j <= stbdCutMax));
      (isCut ? cutawayIdx : opaqueIdx).push(a, b, a + 1, b, b + 1, a + 1);
    }
  }

  const posAttr = new THREE.BufferAttribute(positions, 3);
  const colAttr = new THREE.BufferAttribute(colors, 3);
  // Helper geometry over the entire side shell gives smooth, consistent normals across the cutaway seam.
  const normalGeo = new THREE.BufferGeometry();
  normalGeo.setAttribute('position', posAttr);
  normalGeo.setIndex(allSideIdx);
  normalGeo.computeVertexNormals();
  const normAttr = normalGeo.attributes.normal;

  const hullOpaqueGeo = new THREE.BufferGeometry();
  hullOpaqueGeo.setAttribute('position', posAttr);
  hullOpaqueGeo.setAttribute('color', colAttr);
  hullOpaqueGeo.setAttribute('normal', normAttr);
  hullOpaqueGeo.setIndex(opaqueIdx);

  const hullCutawayGeo = new THREE.BufferGeometry();
  hullCutawayGeo.setAttribute('position', posAttr);
  hullCutawayGeo.setAttribute('color', colAttr);
  hullCutawayGeo.setAttribute('normal', normAttr);
  hullCutawayGeo.setIndex(cutawayIdx);

  const hullOpaqueMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.56,
    metalness: 0.14,
    side: THREE.DoubleSide,
  });
  const hullCutawayMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.52,
    metalness: 0.14,
    transparent: true,
    opacity: 0.28,
    depthWrite: false,
    side: THREE.FrontSide,
  });

  const hullOpaque = new THREE.Mesh(hullOpaqueGeo, hullOpaqueMat);
  hullOpaque.renderOrder = 0;
  const hullCutaway = new THREE.Mesh(hullCutawayGeo, hullCutawayMat);
  hullCutaway.renderOrder = 2;

  // ── Stern transom cap (dedicated normals facing −X) ────────────────────
  const transomBase = new Float32Array(ring * 3);
  const transomPos = new Float32Array(ring * 3);
  const transomCol = new Float32Array(ring * 3);
  transomBase.set(base.subarray(0, ring * 3));
  transomPos.set(transomBase);
  const transomIdx = [];
  for (let k = 0; k < nz - 1; k += 1) {
    const p0 = k;
    const p1 = k + 1;
    const s0 = ring - 1 - k;
    const s1 = ring - 2 - k;
    transomIdx.push(p0, p1, s0, p1, s1, s0);
  }
  const transomGeo = new THREE.BufferGeometry();
  transomGeo.setAttribute('position', new THREE.BufferAttribute(transomPos, 3));
  transomGeo.setAttribute('color', new THREE.BufferAttribute(transomCol, 3));
  transomGeo.setIndex(transomIdx);
  transomGeo.computeVertexNormals();
  const transomMesh = new THREE.Mesh(transomGeo, hullOpaqueMat);

  // ── Separate flat deck (crisp +Y normals: opaque margins/ends + cutaway cargo center) ──
  const deckBase = new Float32Array(NX * 4 * 3);
  const deckPos = new Float32Array(NX * 4 * 3);
  const deckCol = new Float32Array(NX * 4 * 3);
  const deckNorm = new Float32Array(NX * 4 * 3);
  for (let i = 0; i < NX; i += 1) {
    const hb = deckHalfB[i];
    const inner = Math.max(0, hb - DECK_MARGIN);
    const ys = [-hb, -inner, inner, hb];
    for (let k = 0; k < 4; k += 1) {
      const o = (i * 4 + k) * 3;
      deckBase[o] = hullXs[i];
      deckBase[o + 1] = D;
      deckBase[o + 2] = ys[k];
      deckNorm[o] = 0;
      deckNorm[o + 1] = 1;
      deckNorm[o + 2] = 0;
    }
  }
  deckPos.set(deckBase);
  const deckOpaqueIdx = [];
  const deckCutIdx = [];
  for (let i = 0; i < NX - 1; i += 1) {
    const inCargo = i >= cargoI0 && i < cargoI1;
    for (let k = 0; k < 3; k += 1) {
      const a = i * 4 + k;
      const b = (i + 1) * 4 + k;
      const target = inCargo && k === 1 ? deckCutIdx : deckOpaqueIdx;
      target.push(a, a + 1, b, a + 1, b + 1, b);
    }
  }
  const deckPosAttr = new THREE.BufferAttribute(deckPos, 3);
  const deckColAttr = new THREE.BufferAttribute(deckCol, 3);
  const deckNormAttr = new THREE.BufferAttribute(deckNorm, 3);

  const deckOpaqueGeo = new THREE.BufferGeometry();
  deckOpaqueGeo.setAttribute('position', deckPosAttr);
  deckOpaqueGeo.setAttribute('color', deckColAttr);
  deckOpaqueGeo.setAttribute('normal', deckNormAttr);
  deckOpaqueGeo.setIndex(deckOpaqueIdx);

  const deckCutGeo = new THREE.BufferGeometry();
  deckCutGeo.setAttribute('position', deckPosAttr);
  deckCutGeo.setAttribute('color', deckColAttr);
  deckCutGeo.setAttribute('normal', deckNormAttr);
  deckCutGeo.setIndex(deckCutIdx);

  const deckOpaqueMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.68,
    metalness: 0.08,
    side: THREE.DoubleSide,
  });
  const deckCutMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    roughness: 0.65,
    metalness: 0.08,
    transparent: true,
    opacity: 0.14,
    depthWrite: false,
    side: THREE.DoubleSide,
  });

  const deckOpaque = new THREE.Mesh(deckOpaqueGeo, deckOpaqueMat);
  deckOpaque.renderOrder = 0;
  const deckCutaway = new THREE.Mesh(deckCutGeo, deckCutMat);
  deckCutaway.renderOrder = 2;

  // ── Superstructure, cranes, forecastle, pipe rack & stern appendages ───
  const superParts = buildSuperstructure(model);
  const pipeRack = buildPipeRack(model);

  // ── Tanks ──────────────────────────────────────────────────────────────
  const tankGroup = new THREE.Group();
  const tankViews = [];
  const shellSelectedMat = new THREE.MeshBasicMaterial({ color: 0x62cfe9, transparent: true, opacity: 0.22, depthWrite: false });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x9fb3c8, transparent: true, opacity: 0.14 });
  const edgeSelectedMat = new THREE.LineBasicMaterial({ color: 0x62cfe9, transparent: true, opacity: 0.95 });
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitEdges = new THREE.EdgesGeometry(unitBox);

  for (const t of model.tanks) {
    const boxes = tankBoxes(model, t);
    const liquidMat = new THREE.MeshStandardMaterial({
      color: LIQUID[t.group] ?? 0x888888,
      roughness: 0.36,
      metalness: 0.06,
    });
    const parts = boxes.map((b) => {
      const shell = new THREE.Mesh(unitBox, shellSelectedMat);
      shell.scale.set(b.x1 - b.x0, b.z1 - b.z0, b.y1 - b.y0);
      shell.position.set((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, (b.y0 + b.y1) / 2);
      shell.visible = false;
      shell.renderOrder = 2;
      const edges = new THREE.LineSegments(unitEdges, edgeMat);
      edges.scale.copy(shell.scale);
      edges.position.copy(shell.position);
      edges.renderOrder = 2;
      const liquid = new THREE.Mesh(unitBox, liquidMat);
      liquid.visible = false;
      tankGroup.add(shell, edges, liquid);
      return { box: b, shell, edges, liquid };
    });
    tankViews.push({ tank: t, boxes, parts, liquidMat, xc: (t.xAft + t.xFwd) / 2 });
  }

  // Ship group: pivot at the midship waterline; contents offset down by the draft.
  const pivot = new THREE.Group();
  const shipBody = new THREE.Group();
  shipBody.add(
    tankGroup,
    hullOpaque,
    transomMesh,
    deckOpaque,
    hullCutaway,
    deckCutaway,
    pipeRack.mesh,
    superParts.aftGroup,
    superParts.manifoldGroup,
    superParts.foreGroup,
    superParts.sternAppendages,
  );
  pivot.add(shipBody);
  scene.add(pivot);

  // ── Water ──────────────────────────────────────────────────────────────
  const waterObj = buildWater(model, horizonColor, sunDir);
  scene.add(waterObj.mesh);

  // ── State and updates ──────────────────────────────────────────────────
  let last = null;
  let view = { exaggeration: 25, heat: 'bm', limits: 'sea', wave: 'still', xray: true, selectedTank: null };
  let dirty = true;
  const tmpHeat = new THREE.Color();
  const tmpCol = new THREE.Color();

  function allowAt(points, key, x, positive) {
    const pts = points.filter((p) => p.allow[key]);
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => Math.abs(p.allow[key][positive ? 0 : 1]));
    if (x <= xs[0]) return ys[0];
    if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
    return lerp(xs, ys, x);
  }

  function applyXrayMode() {
    const xray = view.xray !== false;
    hullCutawayMat.transparent = xray;
    hullCutawayMat.opacity = xray ? 0.28 : 1.0;
    hullCutawayMat.depthWrite = !xray;
    hullCutawayMat.side = xray ? THREE.FrontSide : THREE.DoubleSide;
    hullCutawayMat.needsUpdate = true;
    hullCutaway.renderOrder = xray ? 2 : 0;

    deckCutMat.transparent = xray;
    deckCutMat.opacity = xray ? 0.14 : 1.0;
    deckCutMat.depthWrite = !xray;
    deckCutMat.needsUpdate = true;
    deckCutaway.renderOrder = xray ? 2 : 0;

    tankGroup.visible = xray;
  }

  function applySelection() {
    const sel = view.selectedTank;
    for (const tv of tankViews) {
      const isSel = sel != null && tv.tank.id === sel;
      tv.liquidMat.emissive.setHex(isSel ? 0x1d5d73 : 0x000000);
      for (const p of tv.parts) {
        p.shell.visible = isSel;
        p.edges.material = isSel ? edgeSelectedMat : edgeMat;
      }
    }
  }

  function applyHull() {
    if (!last) return;
    const res = last;
    const src = res.wave ?? res.strength;
    const xs = src.x;
    const xLo = xs[0];
    const xHi = xs[xs.length - 1];
    const ap = model.stations[0].x;
    const fp = model.stations[model.stations.length - 1].x;
    const w = deflection(xs, src.bm, ap, fp);
    const exag = view.exaggeration;
    const port = view.limits === 'port';
    const metric = view.heat;
    const isHeat = metric !== 'none';
    const key = metric === 'sf' ? (port ? 'sfPort' : 'sfSea') : port ? 'bmPort' : 'bmSea';
    const curve = metric === 'sf' ? src.sf : src.bm;

    const dzAt = (x) => lerp(xs, w, Math.max(xLo, Math.min(xHi, x))) * exag;
    const slopeAt = (x) => {
      const dx = 4;
      return Math.atan((dzAt(x + dx) - dzAt(x - dx)) / (2 * dx));
    };

    for (let i = 0; i < NX; i += 1) {
      const x = hullXs[i];
      const dz = dzAt(x);
      if (isHeat) {
        const v = lerp(xs, curve, Math.max(xLo, Math.min(xHi, x)));
        const allow = allowAt(src.points, key, x, v >= 0);
        heatColor(allow > 0 ? Math.abs(v) / allow : 0, tmpHeat);
      }
      for (let j = 0; j < ring; j += 1) {
        const k = (i * ring + j) * 3;
        const z = base[k + 1];
        positions[k + 1] = z + dz;
        if (z <= 15.56) {
          // Antifouling red below design waterline; light hint of heat map when active.
          tmpCol.copy(PAINT.antifouling);
          if (isHeat) tmpCol.lerp(tmpHeat, 0.22);
        } else if (z <= 16.36) {
          // Boot-top band around the 16 m design waterline.
          tmpCol.copy(PAINT.boottop);
          if (isHeat) tmpCol.lerp(tmpHeat, 0.35);
        } else if (isHeat) {
          // Topsides & sheer strake carry the vivid stress heat map.
          tmpCol.copy(tmpHeat);
        } else {
          tmpCol.copy(PAINT.topsides);
        }
        colors[k] = tmpCol.r;
        colors[k + 1] = tmpCol.g;
        colors[k + 2] = tmpCol.b;
      }

      // Deck vertices (outer margins carry the heat band; inner deck stays muted maritime green).
      for (let m = 0; m < 4; m += 1) {
        const o = (i * 4 + m) * 3;
        deckPos[o + 1] = deckBase[o + 1] + dz;
        const isOuter = m === 0 || m === 3;
        if (isHeat && isOuter) {
          tmpCol.copy(tmpHeat);
        } else if (isHeat) {
          tmpCol.copy(PAINT.deck).lerp(tmpHeat, 0.24);
        } else {
          tmpCol.copy(isOuter ? PAINT.deckEdge : PAINT.deck);
        }
        deckCol[o] = tmpCol.r;
        deckCol[o + 1] = tmpCol.g;
        deckCol[o + 2] = tmpCol.b;
      }
    }

    // Update transom cap to match station 0.
    const dz0 = dzAt(hullXs[0]);
    for (let j = 0; j < ring; j += 1) {
      const k = j * 3;
      transomPos[k + 1] = transomBase[k + 1] + dz0;
      transomCol[k] = colors[k];
      transomCol[k + 1] = colors[k + 1];
      transomCol[k + 2] = colors[k + 2];
    }
    transomGeo.attributes.position.needsUpdate = true;
    transomGeo.attributes.color.needsUpdate = true;

    posAttr.needsUpdate = true;
    colAttr.needsUpdate = true;
    normalGeo.computeVertexNormals();

    deckPosAttr.needsUpdate = true;
    deckColAttr.needsUpdate = true;

    // Bend central pipe rack smoothly with the hull girder.
    const prN = pipeRack.xs.length;
    for (let i = 0; i < prN; i += 1) {
      const dz = dzAt(pipeRack.xs[i]);
      for (let s = 0; s < pipeRack.stripsCount; s += 1) {
        const a = (s * prN * 2 + i * 2) * 3;
        pipeRack.pos[a + 1] = pipeRack.basePos[a + 1] + dz;
        pipeRack.pos[a + 4] = pipeRack.basePos[a + 4] + dz;
      }
    }
    pipeRack.geo.attributes.position.needsUpdate = true;

    // Keep superstructure, cranes, forecastle and rudder/propeller seated on the deflected hull.
    superParts.aftGroup.position.y = D + dzAt(superParts.aftPivotX);
    superParts.aftGroup.rotation.z = slopeAt(superParts.aftPivotX);
    superParts.manifoldGroup.position.y = D + dzAt(superParts.manifoldPivotX);
    superParts.manifoldGroup.rotation.z = slopeAt(superParts.manifoldPivotX);
    superParts.foreGroup.position.y = D + dzAt(superParts.forePivotX);
    superParts.foreGroup.rotation.z = slopeAt(superParts.forePivotX);
    superParts.sternAppendages.position.y = dzAt(superParts.sternPivotX);

    // Tanks follow the deflection at their centre.
    for (const tv of tankViews) {
      const dz = dzAt(tv.xc);
      for (const p of tv.parts) {
        p.shell.position.y = (p.box.z0 + p.box.z1) / 2 + dz;
        p.edges.position.y = p.shell.position.y;
        if (p.liquid.visible) p.liquid.position.y = p.liquidMid + dz;
      }
    }
  }

  function applyTanks(loaded) {
    const states = new Map(loaded.items.filter((i) => i.kind === 'tank').map((i) => [i.id, i]));
    for (const tv of tankViews) {
      const s = states.get(tv.tank.id);
      const level = liquidLevel(tv.tank, s, tv.boxes);
      for (const p of tv.parts) {
        const b = p.box;
        if (level == null || level <= b.z0) {
          p.liquid.visible = false;
          continue;
        }
        const top = Math.min(level, b.z1);
        p.liquid.visible = true;
        p.liquid.scale.set(Math.max(0.1, b.x1 - b.x0 - 0.2), Math.max(0.05, top - b.z0), Math.max(0.1, b.y1 - b.y0 - 0.2));
        p.liquidMid = (b.z0 + top) / 2;
        p.liquid.position.set((b.x0 + b.x1) / 2, p.liquidMid, (b.y0 + b.y1) / 2);
      }
    }
  }

  function applyPose() {
    if (!last) return;
    const fl = last.wave ? { draftMoulded: last.wave.draftMoulded, trim: last.wave.trim } : last.float;
    shipBody.position.y = -fl.draftMoulded;
    pivot.rotation.z = -Math.atan(fl.trim / model.lbp);
    pivot.rotation.x = (last.list * Math.PI) / 180;
  }

  function update(result, opts) {
    last = result;
    view = { ...view, ...opts };
    const waveFn = result.wave ? trochoid(result.wave.length, result.wave.height, result.wave.crestX) : null;
    waterObj.setWave(waveFn, result.wave?.height ?? 0);
    applyXrayMode();
    applyTanks(result.loaded);
    applySelection();
    applyHull();
    applyPose();
    dirty = true;
  }

  function setView(opts) {
    view = { ...view, ...opts };
    applyXrayMode();
    applySelection();
    applyHull();
    dirty = true;
  }

  // ── Loop ───────────────────────────────────────────────────────────────
  const fpsEl = document.getElementById('fps');
  let frames = 0;
  let fpsT = performance.now();
  let raf = 0;
  let running = true;
  const timeScale = reducedMotion ? 0.25 : 1.0;

  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    const aspect = w / h;
    camera.aspect = aspect;
    // Keep horizontal FOV wide enough on narrow phones so the entire ship stays in frame.
    camera.fov = aspect < 1.55 ? Math.min(52, (2 * Math.atan(0.495 / aspect) * 180) / Math.PI) : 35;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);

  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!running) return;
    controls.update();
    waterObj.uniforms.uTime.value = (now / 1000) * timeScale;
    renderer.render(scene, camera);
    dirty = false;
    frames += 1;
    if (now - fpsT > 1000) {
      const fps = (frames * 1000) / (now - fpsT);
      if (fpsEl) fpsEl.textContent = `${fps.toFixed(0)} fps`;
      canvas.dataset.fps = fps.toFixed(1);
      frames = 0;
      fpsT = now;
    }
  }
  resize();
  raf = requestAnimationFrame(frame);
  document.addEventListener('visibilitychange', () => {
    running = !document.hidden;
  });

  return {
    update,
    setView,
    resize,
    get dirty() {
      return dirty;
    },
    dispose() {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.dispose();
    },
    three: { scene, camera, renderer, controls, hull: hullOpaque, water: waterObj.mesh, pivot },
  };
}
