// Three.js scene: hull lofted from the Bonjean sections, tanks with liquid levels, water surface,
// hull-girder deflection and a stress heat map. Mapping: ship (x, y, z) → three (x, z, y).

import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { lerp } from '../engine/interp.js';
import { trochoid } from '../engine/wave.js';
import { deflection, hullSections, liquidLevel, tankBoxes } from './geometry.js';

const css = (name, fallback) => getComputedStyle(document.documentElement).getPropertyValue(name).trim() || fallback;

/** Blue → cyan → green → amber → red for a ratio 0 … 1 (≥ 1 saturates red). */
export function heatColor(ratio, out = new THREE.Color()) {
  const stops = [
    [0.0, 0x2b4fd8],
    [0.35, 0x34b6e0],
    [0.6, 0x4cc38a],
    [0.85, 0xe2a33e],
    [1.0, 0xe5484d],
  ];
  const r = Math.max(0, Math.min(1, ratio));
  for (let i = 1; i < stops.length; i += 1) {
    if (r <= stops[i][0]) {
      const t = (r - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
      const a = new THREE.Color(stops[i - 1][1]);
      const b = new THREE.Color(stops[i][1]);
      return out.copy(a).lerp(b, t);
    }
  }
  return out.set(stops[stops.length - 1][1]);
}

const LIQUID = { cargo: 0x7a4a1c, ballast: 0x2f8fa8, fuel: 0x2a2420, diesel: 0x8a6d2a, lube: 0x9a7b2f, freshWater: 0x4f8fe0, misc: 0x6b6b6b };

/** Hull ring sampling: half-breadths at nz heights for a longitudinal position. */
function sectionAt(sec, model, x) {
  const { xs, half, zs } = sec;
  const { aft, fwd } = model.ends;
  if (x >= xs[0] && x <= xs[xs.length - 1]) return zs.map((_, j) => lerp(xs, half.map((h) => h[j]), x));
  if (x < xs[0]) {
    // Stern overhang above a rising cut-up line, AP section shape.
    const t = (xs[0] - x) / (xs[0] - aft);
    const cut = 6 + 8 * t;
    return zs.map((z, j) => (z < cut ? 0 : half[0][j] * (1 - 0.2 * t)));
  }
  // Bow beyond FP: stem rake above, bulb below, both closing to the ends.
  const t = (x - xs[xs.length - 1]) / (fwd - xs[xs.length - 1]);
  const last = half[half.length - 1];
  return zs.map((z, j) => {
    const bulb = z < 10 ? Math.max(0, 1 - t * 1.25) : 0;
    const stem = z >= 10 ? Math.max(0, 1 - t * (1 + (model.depth - z) / model.depth)) : 0;
    return last[j] * Math.max(bulb, stem);
  });
}

export function createScene(canvas, model) {
  const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: false, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
  renderer.outputColorSpace = THREE.SRGBColorSpace;

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(css('--scene-bg', '#0b0e14'));
  scene.fog = new THREE.Fog(scene.background, 500, 1400);

  const camera = new THREE.PerspectiveCamera(38, 1, 1, 4000);
  camera.position.set(-210, 120, 260);
  const controls = new OrbitControls(camera, canvas);
  controls.target.set(0, 4, 0);
  controls.enableDamping = true;
  controls.maxPolarAngle = Math.PI * 0.495;
  controls.minDistance = 60;
  controls.maxDistance = 1200;

  scene.add(new THREE.HemisphereLight(0xcfe8ff, 0x0b0e14, 1.1));
  const sun = new THREE.DirectionalLight(0xffffff, 1.6);
  sun.position.set(-200, 300, 150);
  scene.add(sun);

  // ── Hull ───────────────────────────────────────────────────────────────
  const NX = 140;
  const sec = hullSections(model);
  const nz = sec.zs.length;
  const ring = 2 * nz; // port deck → keel → starboard deck
  const hullXs = Array.from({ length: NX }, (_, i) => model.ends.aft + ((model.ends.fwd - model.ends.aft) * i) / (NX - 1));
  const base = new Float32Array(NX * (ring + 2) * 3); // ring + 2 deck-centre helpers unused
  const positions = new Float32Array(NX * ring * 3);
  const colors = new Float32Array(NX * ring * 3);
  for (let i = 0; i < NX; i += 1) {
    const hb = sectionAt(sec, model, hullXs[i]);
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
  positions.set(base.subarray(0, positions.length));
  const index = [];
  for (let i = 0; i < NX - 1; i += 1) {
    for (let j = 0; j < ring - 1; j += 1) {
      const a = i * ring + j;
      const b = (i + 1) * ring + j;
      index.push(a, b, a + 1, b, b + 1, a + 1);
    }
    // Deck: port deck edge (j = 0) to starboard deck edge (j = ring − 1).
    const pa = i * ring;
    const pb = (i + 1) * ring;
    const sa = i * ring + ring - 1;
    const sb = (i + 1) * ring + ring - 1;
    index.push(pa, sa, pb, pb, sa, sb);
  }
  const hullGeo = new THREE.BufferGeometry();
  hullGeo.setAttribute('position', new THREE.BufferAttribute(positions, 3));
  hullGeo.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  hullGeo.setIndex(index);
  hullGeo.computeVertexNormals();
  const hullMat = new THREE.MeshStandardMaterial({
    vertexColors: true,
    side: THREE.DoubleSide,
    transparent: true,
    opacity: 0.62,
    roughness: 0.55,
    metalness: 0.15,
    depthWrite: false,
  });
  const hull = new THREE.Mesh(hullGeo, hullMat);
  hull.renderOrder = 2;

  // ── Tanks ──────────────────────────────────────────────────────────────
  const tankGroup = new THREE.Group();
  const tankViews = [];
  const shellMat = new THREE.MeshBasicMaterial({ color: 0x9fb3c8, transparent: true, opacity: 0.05, depthWrite: false });
  const edgeMat = new THREE.LineBasicMaterial({ color: 0x9fb3c8, transparent: true, opacity: 0.22 });
  const unitBox = new THREE.BoxGeometry(1, 1, 1);
  const unitEdges = new THREE.EdgesGeometry(unitBox);
  for (const t of model.tanks) {
    const boxes = tankBoxes(model, t);
    const liquidMat = new THREE.MeshStandardMaterial({ color: LIQUID[t.group] ?? 0x888888, roughness: 0.35, metalness: 0.05 });
    const parts = boxes.map((b) => {
      const shell = new THREE.Mesh(unitBox, shellMat);
      shell.scale.set(b.x1 - b.x0, b.z1 - b.z0, b.y1 - b.y0);
      shell.position.set((b.x0 + b.x1) / 2, (b.z0 + b.z1) / 2, (b.y0 + b.y1) / 2);
      const edges = new THREE.LineSegments(unitEdges, edgeMat);
      edges.scale.copy(shell.scale);
      edges.position.copy(shell.position);
      const liquid = new THREE.Mesh(unitBox, liquidMat);
      liquid.visible = false;
      tankGroup.add(shell, edges, liquid);
      return { box: b, shell, edges, liquid };
    });
    tankViews.push({ tank: t, boxes, parts, xc: (t.xAft + t.xFwd) / 2 });
  }

  // Ship group: pivot at the midship waterline; contents offset down by the draft.
  const pivot = new THREE.Group();
  const shipBody = new THREE.Group();
  shipBody.add(tankGroup, hull);
  pivot.add(shipBody);
  scene.add(pivot);

  // ── Water ──────────────────────────────────────────────────────────────
  const WX = 1400;
  const WZ = 700;
  const waterGeo = new THREE.PlaneGeometry(WX, WZ, 280, 40);
  waterGeo.rotateX(-Math.PI / 2);
  const waterPos = waterGeo.attributes.position;
  const waterBase = Float32Array.from(waterPos.array);
  const waterMat = new THREE.MeshStandardMaterial({
    color: new THREE.Color(css('--scene-water', '#0f3a52')),
    transparent: true,
    opacity: 0.78,
    roughness: 0.25,
    metalness: 0.1,
    side: THREE.DoubleSide,
    depthWrite: false,
  });
  const water = new THREE.Mesh(waterGeo, waterMat);
  water.renderOrder = 3;
  scene.add(water);

  // ── State and updates ──────────────────────────────────────────────────
  let last = null;
  let view = { exaggeration: 25, heat: 'bm', limits: 'sea', wave: 'still' };
  let waveFn = null;
  let dirty = true;
  const tmpColor = new THREE.Color();
  const plainColor = new THREE.Color(css('--scene-hull', '#8a94a6'));

  function allowAt(points, key, x, positive) {
    const pts = points.filter((p) => p.allow[key]);
    const xs = pts.map((p) => p.x);
    const ys = pts.map((p) => Math.abs(p.allow[key][positive ? 0 : 1]));
    if (x <= xs[0]) return ys[0];
    if (x >= xs[xs.length - 1]) return ys[ys.length - 1];
    return lerp(xs, ys, x);
  }

  function applyHull() {
    if (!last) return;
    const res = last;
    const src = res.wave ?? res.strength;
    const xs = src.x;
    const ap = model.stations[0].x;
    const fp = model.stations[model.stations.length - 1].x;
    const w = deflection(xs, src.bm, ap, fp);
    const exag = view.exaggeration;
    const port = view.limits === 'port';
    const metric = view.heat;
    const key = metric === 'sf' ? (port ? 'sfPort' : 'sfSea') : port ? 'bmPort' : 'bmSea';
    const curve = metric === 'sf' ? src.sf : src.bm;
    for (let i = 0; i < NX; i += 1) {
      const x = hullXs[i];
      const dz = lerp(xs, w, Math.max(xs[0], Math.min(xs[xs.length - 1], x))) * exag;
      let c = plainColor;
      if (metric !== 'none') {
        const v = lerp(xs, curve, Math.max(xs[0], Math.min(xs[xs.length - 1], x)));
        const allow = allowAt(src.points, key, x, v >= 0);
        c = heatColor(allow > 0 ? Math.abs(v) / allow : 0, tmpColor);
      }
      for (let j = 0; j < ring; j += 1) {
        const k = (i * ring + j) * 3;
        positions[k + 1] = base[k + 1] + dz;
        colors[k] = c.r;
        colors[k + 1] = c.g;
        colors[k + 2] = c.b;
      }
    }
    hullGeo.attributes.position.needsUpdate = true;
    hullGeo.attributes.color.needsUpdate = true;
    hullGeo.computeVertexNormals();
    // Tanks follow the deflection at their centre.
    for (const tv of tankViews) {
      const dz = lerp(xs, w, Math.max(xs[0], Math.min(xs[xs.length - 1], tv.xc))) * exag;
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
        p.liquid.scale.set(b.x1 - b.x0 - 0.2, top - b.z0, b.y1 - b.y0 - 0.2);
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
    waveFn = result.wave ? trochoid(result.wave.length, result.wave.height, result.wave.crestX) : null;
    applyTanks(result.loaded);
    applyHull();
    applyPose();
    dirty = true;
  }

  function setView(opts) {
    view = { ...view, ...opts };
    applyHull();
    dirty = true;
  }

  function animateWater(time) {
    const arr = waterPos.array;
    const amp = 0.35;
    for (let k = 0; k < arr.length; k += 3) {
      const x = waterBase[k];
      const z = waterBase[k + 2];
      // Wave mode: the static design wave, exactly as used by the strength calculation.
      let y = waveFn ? waveFn(x) : 0;
      // A small decorative swell everywhere.
      y += amp * Math.sin(x * 0.045 + time * 0.8) * Math.cos(z * 0.03 + time * 0.5);
      arr[k + 1] = y;
    }
    waterPos.needsUpdate = true;
  }

  // ── Loop ───────────────────────────────────────────────────────────────
  const fpsEl = document.getElementById('fps');
  let frames = 0;
  let fpsT = performance.now();
  let raf = 0;
  let running = true;
  function resize() {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    if (!w || !h) return;
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    camera.updateProjectionMatrix();
    dirty = true;
  }
  const ro = new ResizeObserver(resize);
  ro.observe(canvas);
  function frame(now) {
    raf = requestAnimationFrame(frame);
    if (!running) return;
    controls.update();
    animateWater(now / 1000);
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
    three: { scene, camera, renderer, controls, hull, water, pivot },
  };
}
