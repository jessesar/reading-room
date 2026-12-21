// The cloud: every page a light in a dark field. Following a link in the page
// you are reading flies you through the cloud to it. Reads only; it never
// opens a page for you (that would mark it read), it only peeks.
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

const $ = (s, el = document) => el.querySelector(s);
const root = $('.cloud');
const canvas = $('.cloud-canvas');
const labelsEl = $('.cloud-labels');
const panel = $('.cloud-panel');
const panelBody = $('.cloud-panel-body');
const trailEl = $('.cloud-trail');
const escH = (s) => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// Voices, as light. Brighter cousins of the cloth colours.
const VOICE = {
  own: '#E6A6D2',      // your own experience: rose
  outside: '#9CC0FF',  // a teacher, a tradition: pale blue
  session: '#FFCF86',  // a session with a practitioner: gold
  question: '#C6E59A', // a question you are holding: moss light
  craft: '#8DF0E0',    // a way of working: teal
  map: '#F1EEFF',      // maps and threads: starlight
};

const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
const small = Math.min(innerWidth, innerHeight) < 700;

// ---------- the stage ----------

const renderer = new THREE.WebGLRenderer({ canvas, antialias: true, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, 2));
renderer.setSize(innerWidth, innerHeight);
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.05;

const scene = new THREE.Scene();
// How much bigger than the layout the cloud is drawn: huge, so a page you are
// reading stands nearly alone and its neighbours are far-off lights.
const S = 7;
const camera = new THREE.PerspectiveCamera(55, innerWidth / innerHeight, 0.5, 80000);
camera.position.set(0, 60 * S, 620 * S);

const controls = new OrbitControls(camera, canvas);
controls.enableDamping = true;
controls.dampingFactor = 0.06;
controls.rotateSpeed = 0.55;
controls.zoomSpeed = 0.7;
controls.minDistance = 8;
controls.maxDistance = 1000 * S;
controls.enablePan = false;
controls.autoRotate = !reduced;
controls.autoRotateSpeed = 0.18;

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.95, 0.7, 0.04);
bloom.resolution.set(innerWidth / 2, innerHeight / 2);
composer.addPass(bloom);
composer.addPass(new OutputPass());

const uniforms = {
  uTime: { value: 0 },
  uPixel: { value: renderer.getPixelRatio() },
  uWarp: { value: 0 },
  uReach: { value: 3000 }, // camera to what it looks at: how far the eye reaches
  uNow: { value: 1e6 },     // the day the cloud is shown at, in days since the first page
};

// ---------- the sky: a slow nebula on the inside of a sphere ----------

const NOISE = `
  float hash(vec3 p){ p = fract(p*0.3183099 + .1); p *= 17.0; return fract(p.x*p.y*p.z*(p.x+p.y+p.z)); }
  float noise(vec3 x){ vec3 i=floor(x); vec3 f=fract(x); f=f*f*(3.0-2.0*f);
    return mix(mix(mix(hash(i+vec3(0,0,0)),hash(i+vec3(1,0,0)),f.x), mix(hash(i+vec3(0,1,0)),hash(i+vec3(1,1,0)),f.x),f.y),
               mix(mix(hash(i+vec3(0,0,1)),hash(i+vec3(1,0,1)),f.x), mix(hash(i+vec3(0,1,1)),hash(i+vec3(1,1,1)),f.x),f.y),f.z); }
  float fbm(vec3 p){ float v=0.0; float a=0.5; for(int i=0;i<5;i++){ v+=a*noise(p); p*=2.03; a*=0.5; } return v; }
`;
const sky = new THREE.Mesh(
  new THREE.SphereGeometry(40000, 48, 32),
  new THREE.ShaderMaterial({
    side: THREE.BackSide,
    depthWrite: false,
    uniforms,
    vertexShader: `varying vec3 vDir; void main(){ vDir = normalize(position); gl_Position = projectionMatrix * modelViewMatrix * vec4(position,1.0); }`,
    fragmentShader: `
      uniform float uTime; varying vec3 vDir; ${NOISE}
      void main(){
        vec3 d = normalize(vDir);
        float t = uTime*0.006;
        float n = fbm(d*2.2 + vec3(t, -t*0.7, t*0.4));
        float m = fbm(d*4.5 - vec3(t*0.5, t, 0.0) + n);
        vec3 deep = vec3(0.0008, 0.001, 0.004);
        vec3 violet = vec3(0.022, 0.006, 0.045);
        vec3 teal = vec3(0.002, 0.018, 0.026);
        vec3 rose = vec3(0.04, 0.008, 0.02);
        vec3 c = deep;
        c = mix(c, violet, smoothstep(0.45, 0.85, n) * 0.75);
        c = mix(c, teal, smoothstep(0.5, 0.9, m) * 0.6);
        c += rose * pow(smoothstep(0.55, 0.95, n*m*1.6), 2.0) * 0.6;
        gl_FragColor = vec4(c, 1.0);
      }`,
  })
);
scene.add(sky);

// ---------- the pages ----------

const graph = await fetch('/api/cloud').then(r => r.json());
const N = graph.nodes.length;
graph.nodes.forEach(n => { n.p = n.p.map(c => c * S); });
const nodes = graph.nodes.map((n, i) => ({ ...n, i, pos: new THREE.Vector3(...n.p), nb: [] }));
const byTitle = new Map(nodes.map(n => [n.t, n]));
const byLower = new Map(nodes.map(n => [n.t.toLowerCase(), n]));
for (const [a, b] of graph.edges) { nodes[a].nb.push(b); nodes[b].nb.push(a); }
const DAY = 86400000;
const FIRST = Math.min(...nodes.map(n => n.a));
nodes.forEach(n => { n.bd = (n.a - FIRST) / DAY; });
const LAST_DAY = Math.max(...nodes.map(n => n.bd));
const visibleNow = (n) => n.bd <= uniforms.uNow.value + 0.5;

const sizeOf = (n) => (n.hub ? 30 : 7 + Math.sqrt(n.d) * 2.6);

const starGeo = new THREE.BufferGeometry();
{
  const pos = new Float32Array(N * 3), col = new Float32Array(N * 3), size = new Float32Array(N), phase = new Float32Array(N), glow = new Float32Array(N);
  const read = new Float32Array(N), haze = new Float32Array(N), born = new Float32Array(N);
  const c = new THREE.Color();
  nodes.forEach((n, i) => {
    pos.set(n.p, i * 3);
    c.set(VOICE[n.v] || VOICE.map);
    col.set([c.r, c.g, c.b], i * 3);
    size[i] = sizeOf(n);
    phase[i] = Math.random() * 100;
    glow[i] = 0.75;
    read[i] = n.r ? 1 : 0;
    haze[i] = n.q || 0;
    born[i] = n.bd;
  });
  starGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  starGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  starGeo.setAttribute('size', new THREE.BufferAttribute(size, 1));
  starGeo.setAttribute('phase', new THREE.BufferAttribute(phase, 1));
  starGeo.setAttribute('glow', new THREE.BufferAttribute(glow, 1));
  starGeo.setAttribute('read', new THREE.BufferAttribute(read, 1));
  starGeo.setAttribute('haze', new THREE.BufferAttribute(haze, 1));
  starGeo.setAttribute('born', new THREE.BufferAttribute(born, 1));
}
const stars = new THREE.Points(starGeo, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms,
  vertexShader: `
    uniform float uTime; uniform float uPixel; uniform float uReach; uniform float uNow;
    attribute vec3 color; attribute float size; attribute float phase; attribute float glow;
    attribute float read; attribute float haze; attribute float born;
    varying vec3 vC; varying float vG; varying float vFar; varying float vSmall;
    varying float vRead; varying float vHaze; varying float vPh; varying float vVis;
    void main(){
      vec4 mv = modelViewMatrix * vec4(position,1.0);
      float d = -mv.z;
      // pages you have read breathe slowly and steadily; the rest flicker a little
      float amp = mix(0.15, 0.05, read);
      float breathe = 1.0 + amp*sin(uTime*(0.6+fract(phase)*0.9) + phase);
      vVis = smoothstep(born - 0.5, born + 2.5, uNow);
      gl_PointSize = size * breathe * (1.0 + haze*0.7) * (0.55 + glow*0.75) * uPixel * (300.0 / max(d, 1.0)) * mix(0.3, 1.0, vVis);
      vSmall = 1.0 - smoothstep(3.0, 14.0, gl_PointSize / uPixel);
      gl_PointSize = clamp(gl_PointSize, 3.2 * uPixel, 220.0 * uPixel);
      vC = color; vG = glow; vRead = read; vHaze = haze; vPh = phase;
      vFar = smoothstep(uReach*5.0 + 260.0, uReach*0.7, d) * smoothstep(1.0, 14.0, d);
      gl_Position = projectionMatrix * mv;
    }`,
  fragmentShader: `
    uniform float uTime;
    varying vec3 vC; varying float vG; varying float vFar; varying float vSmall;
    varying float vRead; varying float vHaze; varying float vPh; varying float vVis;
    void main(){
      float d = length(gl_PointCoord - 0.5);
      // an open question has no clear centre yet: a slow, pulsing haze
      float core = exp(-d*d*140.0) * (1.0 - vHaze*0.85);
      float pulse = 0.6 + 0.4*sin(uTime*0.55 + vPh);
      float halo = exp(-d*d*mix(14.0, 7.0, vHaze)) * (0.42 + vHaze*0.3*pulse);
      // a page you have read keeps a faint ring, like a star you have visited
      float ring = exp(-pow((d-0.33)*16.0, 2.0)) * (0.08 * vG + 0.16 * vRead);
      float flicker = mix(0.82 + 0.18*sin(uTime*2.1 + vPh*7.0), 1.0, vRead);
      float a = (core*1.25 + halo + ring) * vFar * (0.25 + vG) * flicker;
      // far-off pages: a steady pinprick rather than a vanishing core
      a = mix(a, exp(-d*d*10.0) * vFar * (0.35 + vG*0.8), vSmall);
      a *= vVis;
      vec3 c = mix(vC, vec3(1.0), core*0.65);
      gl_FragColor = vec4(c*a, a);
    }`,
}));
scene.add(stars);

// Nebulae: a soft cloud of colour around each book.
{
  const centres = graph.books.map(() => []);
  nodes.forEach(n => { if (n.b >= 0) centres[n.b].push(n.pos); });
  const g = new THREE.BufferGeometry();
  const pos = [], col = [], size = [];
  const c = new THREE.Color();
  centres.forEach((ps, b) => {
    if (!ps.length) return;
    const m = ps.reduce((a, p) => a.add(p), new THREE.Vector3()).divideScalar(ps.length);
    c.set(graph.books[b].nebula);
    // a few overlapping puffs per book, drawn from its own pages
    for (let k = 0; k < 7; k++) {
      const p = k === 0 ? m : ps[Math.floor(Math.random() * ps.length)].clone().lerp(m, 0.4);
      pos.push(p.x, p.y, p.z); col.push(c.r, c.g, c.b); size.push((k === 0 ? 900 : 420 + Math.random() * 300) * S);
    }
  });
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  g.setAttribute('size', new THREE.Float32BufferAttribute(size, 1));
  scene.add(new THREE.Points(g, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms,
    vertexShader: `uniform float uPixel; attribute vec3 color; attribute float size; varying vec3 vC; varying float vA;
      void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); float d=-mv.z;
        gl_PointSize = min(size*uPixel*(300.0/max(d,1.0)), 1400.0*uPixel); vC=color; vA = smoothstep(560.0, 3600.0, d) * (1.0 - smoothstep(9800.0, 15400.0, d));
        gl_Position = projectionMatrix*mv; }`,
    fragmentShader: `uniform float uTime; varying vec3 vC; varying float vA; ${NOISE}
      void main(){ vec2 q = gl_PointCoord-0.5; float d = length(q);
        float n = fbm(vec3(q*3.0, uTime*0.03));
        float a = exp(-d*d*11.0) * pow(n, 1.8) * 0.014 * vA;
        gl_FragColor = vec4(vC*a, a); }`,
  })));
}

// Threads: one faint line per link, a light running along the ones that matter.
const E = graph.edges.length;
const edgeGeo = new THREE.BufferGeometry();
const edgeGlow = new Float32Array(E * 2);
{
  const pos = new Float32Array(E * 6), col = new Float32Array(E * 6), t = new Float32Array(E * 2), eb = new Float32Array(E * 2);
  const ca = new THREE.Color(), cb = new THREE.Color();
  graph.edges.forEach(([a, b], i) => {
    pos.set(nodes[a].p, i * 6); pos.set(nodes[b].p, i * 6 + 3);
    ca.set(VOICE[nodes[a].v]); cb.set(VOICE[nodes[b].v]);
    col.set([ca.r, ca.g, ca.b, cb.r, cb.g, cb.b], i * 6);
    t[i * 2] = 0; t[i * 2 + 1] = 1;
    eb[i * 2] = eb[i * 2 + 1] = Math.max(nodes[a].bd, nodes[b].bd);
  });
  edgeGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  edgeGeo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  edgeGeo.setAttribute('lt', new THREE.BufferAttribute(t, 1));
  edgeGeo.setAttribute('glow', new THREE.BufferAttribute(edgeGlow, 1));
  edgeGeo.setAttribute('born', new THREE.BufferAttribute(eb, 1));
}
const threads = new THREE.LineSegments(edgeGeo, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms,
  vertexShader: `uniform float uReach; uniform float uNow; attribute vec3 color; attribute float lt; attribute float glow; attribute float born; varying vec3 vC; varying float vT; varying float vG; varying float vFar; varying float vVis;
    void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0); vC=color; vT=lt; vG=glow; vVis = smoothstep(born + 0.5, born + 4.0, uNow);
      vFar = smoothstep(uReach*5.0 + 260.0, uReach*0.5, -mv.z); gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `uniform float uTime; varying vec3 vC; varying float vT; varying float vG; varying float vFar; varying float vVis;
    void main(){
      float g = abs(vG);
      // light runs outward from the page you are at
      float t = vG < 0.0 ? 1.0 - vT : vT;
      float run = pow(max(0.0, sin((t - uTime*0.35)*6.2832*1.5)), 18.0);
      float a = (0.045 + g*0.32 + g*run*0.9) * vFar * vVis;
      gl_FragColor = vec4(vC*a, a);
    }`,
}));
scene.add(threads);

// ---------- labels ----------

const labelPool = [];
function label(i) {
  let el = labelPool[i];
  if (!el) {
    el = document.createElement('span');
    el.className = 'cloud-label';
    labelsEl.appendChild(el);
    labelPool[i] = el;
  }
  return el;
}

// ---------- focus ----------

let focus = null;     // node we are at
let hover = null;
const glowTarget = new Float32Array(N).fill(0.75);
const glowNow = starGeo.attributes.glow.array;
const edgeTarget = new Float32Array(E * 2);

let lit = new Set();  // pages lit together: a thread you are travelling, or what the librarian read

function setFocus(n) {
  focus = n;
  refreshGlow();
}

function setLit(indices) {
  lit = new Set(indices);
  refreshGlow();
}

function refreshGlow() {
  const n = focus;
  const near = new Set(n ? n.nb : []);
  for (let i = 0; i < N; i++) {
    let g = 0.75;
    if (n) g = i === n.i ? 1.6 : near.has(i) ? 1.0 : 0.22;
    else if (lit.size) g = 0.3;
    if (lit.has(i) && !(n && i === n.i)) g = Math.max(g, 1.45);
    glowTarget[i] = g;
  }
  graph.edges.forEach(([a, b], k) => {
    let g = 0;
    if (n && (a === n.i || b === n.i)) g = a === n.i ? 1 : -1;
    else if (lit.has(a) && lit.has(b)) g = 0.5;
    edgeTarget[k * 2] = g; edgeTarget[k * 2 + 1] = g;
  });
}

// ---------- the way you came: a trail of light that slowly fades ----------

const TRAIL_MAX = 6000; // segments
const trailGeo = new THREE.BufferGeometry();
const trailPos = new Float32Array(TRAIL_MAX * 6);
const trailBorn = new Float32Array(TRAIL_MAX * 2);
trailGeo.setAttribute('position', new THREE.BufferAttribute(trailPos, 3));
trailGeo.setAttribute('born', new THREE.BufferAttribute(trailBorn, 1));
trailGeo.setDrawRange(0, 0);
let trailCount = 0;
const trailLine = new THREE.LineSegments(trailGeo, new THREE.ShaderMaterial({
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms,
  vertexShader: `uniform float uTime; uniform float uReach; attribute float born; varying float vA;
    void main(){ vec4 mv = modelViewMatrix*vec4(position,1.0);
      float age = uTime - born;
      vA = step(0.0, age) * (0.16 + 0.6*exp(-age/90.0)) * smoothstep(uReach*8.0 + 600.0, uReach*0.3, -mv.z);
      gl_Position = projectionMatrix*mv; }`,
  fragmentShader: `varying float vA; void main(){ gl_FragColor = vec4(vec3(1.0, 0.86, 0.62)*vA, vA); }`,
}));
trailLine.frustumCulled = false;
scene.add(trailLine);

function addTrail(a, b, seconds) {
  const span = a.distanceTo(b);
  const mid = a.clone().lerp(b, 0.5);
  const off = new THREE.Vector3(Math.random() - 0.5, Math.random() - 0.5, Math.random() - 0.5).normalize().multiplyScalar(span * 0.22);
  const ctrl = mid.add(off);
  const STEPS = 64;
  const t0 = uniforms.uTime.value;
  let prev = a.clone();
  for (let k = 1; k <= STEPS; k++) {
    const t = k / STEPS;
    const p = a.clone().lerp(ctrl, t).lerp(ctrl.clone().lerp(b, t), t);
    const i = trailCount % TRAIL_MAX;
    trailPos.set([prev.x, prev.y, prev.z, p.x, p.y, p.z], i * 6);
    const at = t0 + seconds * ease((k - 1) / STEPS);
    trailBorn[i * 2] = at; trailBorn[i * 2 + 1] = t0 + seconds * ease(t);
    trailCount++;
    prev = p;
  }
  trailGeo.attributes.position.needsUpdate = true;
  trailGeo.attributes.born.needsUpdate = true;
  trailGeo.setDrawRange(0, Math.min(trailCount, TRAIL_MAX) * 2);
}

// The line a thread draws through the cloud while you travel it.
const threadLine = new THREE.Line(new THREE.BufferGeometry(), new THREE.LineBasicMaterial({ color: 0xffd9a0, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false }));
threadLine.frustumCulled = false;
scene.add(threadLine);

// ---------- flight ----------

let flight = null;
const tmpV = new THREE.Vector3();
const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

function viewDistance(n) { return n.hub ? 95 : 42 + Math.sqrt(n.d) * 3; }

function flyTo(n, { push = true, instant = false, journeyStep = false } = {}) {
  if (!n) return;
  if (journey && !journeyStep) endJourney(false);
  const prevFocus = focus;
  // leaving what the librarian lit for somewhere else lets it rest
  if (!journeyStep && lit.size && !lit.has(n.i)) lit = new Set();
  const from = camera.position.clone();
  const fromTarget = controls.target.clone();
  // Arrive on the near side, a little above, looking at the page.
  let dir = from.clone().sub(n.pos);
  if (dir.lengthSq() < 1) dir.set(0, 0.3, 1);
  dir.normalize();
  dir.y += 0.18;
  dir.normalize();
  const to = n.pos.clone().add(dir.multiplyScalar(viewDistance(n)));
  const span = from.distanceTo(to);
  // Swing wide through the cloud rather than straight at it.
  const mid = from.clone().lerp(to, 0.5);
  const side = new THREE.Vector3().crossVectors(to.clone().sub(from), camera.up).normalize();
  if (side.lengthSq() < 0.5) side.set(1, 0, 0);
  const swing = Math.min(160 * S, span * 0.32) * (Math.random() < 0.5 ? -1 : 1);
  const ctrl = mid.add(side.multiplyScalar(swing)).add(new THREE.Vector3(0, span * 0.12, 0));
  const duration = instant || reduced ? 0 : Math.min(4.6, 1.8 + span / 1400);
  flight = { from, ctrl, to, fromTarget, toTarget: n.pos.clone(), t0: performance.now(), duration: duration * 1000, node: n };
  if (prevFocus && prevFocus !== n) addTrail(prevFocus.pos, n.pos, Math.max(duration, 0.01));
  sound.depart();
  controls.enabled = false;
  setFocus(n);
  showPanel(n);
  if (push) history.pushState({ at: n.t }, '', `/cloud?at=${encodeURIComponent(n.t)}`);
  root.classList.add('travelling');
  hideIntro();
}

function stepFlight(now) {
  if (!flight) return;
  const f = flight;
  const raw = f.duration ? Math.min(1, (now - f.t0) / f.duration) : 1;
  const t = ease(raw);
  // quadratic bezier
  const a = f.from.clone().lerp(f.ctrl, t);
  const b = f.ctrl.clone().lerp(f.to, t);
  camera.position.copy(a.lerp(b, t));
  controls.target.copy(f.fromTarget.clone().lerp(f.toTarget, ease(Math.min(1, raw * 1.25))));
  const w = Math.sin(raw * Math.PI);
  uniforms.uWarp.value = w;
  camera.fov = 55 + w * 16;
  camera.updateProjectionMatrix();
  bloom.strength = 0.95 + w * 0.6;
  sound.warp(w);
  if (raw >= 1) {
    if (f.node) { sound.arrive(f.node.v); if (journey && journey.waiting) { journey.waiting = false; journey.arrivedAt = now; } }
    flight = null;
    controls.enabled = true;
    root.classList.remove('travelling');
    uniforms.uWarp.value = 0;
  }
}

// ---------- the page you are at ----------

const trail = [];
let panelReq = 0;

async function showPanel(n) {
  if (trail[trail.length - 1] !== n.t) trail.push(n.t);
  if (trail.length > 6) trail.shift();
  trailEl.innerHTML = trail.length > 1
    ? trail.map((t, k) => (k === trail.length - 1 ? `<b>${escH(t)}</b>` : `<a href="#" data-to="${escH(t)}">${escH(t)}</a>`)).join('<span aria-hidden="true"> · </span>')
    : '';
  const req = ++panelReq;
  panel.classList.add('fading');
  const [res] = await Promise.all([
    fetch(`/api/peek?t=${encodeURIComponent(n.t)}`).then(r => r.json()).catch(() => null),
    new Promise(r => setTimeout(r, 260)),
  ]);
  if (req !== panelReq) return;
  panelBody.innerHTML = res?.html || `<p class="cloud-missing">This page could not be read just now.</p>`;
  panelBody.scrollTop = 0;
  panel.classList.add('on');
  panel.classList.remove('fading');
  panel.setAttribute('aria-hidden', 'false');
}

function closePanel() {
  if (journey) endJourney(false);
  panel.classList.remove('on');
  panel.setAttribute('aria-hidden', 'true');
  setFocus(null);
  focus = null;
  // drift back a little, so the cloud opens up around you
  const back = camera.position.clone().sub(controls.target).normalize().multiplyScalar(900).add(controls.target);
  flight = { from: camera.position.clone(), ctrl: camera.position.clone().lerp(back, 0.5), to: back, fromTarget: controls.target.clone(), toTarget: controls.target.clone(), t0: performance.now(), duration: reduced ? 0 : 1600 };
  controls.enabled = false;
  history.pushState({}, '', '/cloud');
}

// Links in the page fly you to their page instead of opening it. Capture
// runs before the reading room's own peek handler.
panel.addEventListener('click', (e) => {
  const a = e.target.closest('a');
  if (!a) return;
  const t = a.dataset.peek || (a.getAttribute('href') || '').match(/^\/(?:p|book)\/([^#?]+)/)?.[1];
  if (!t) return;
  const n = byTitle.get(a.dataset.peek || decodeURIComponent(t)) || byLower.get(decodeURIComponent(t).toLowerCase());
  if (!n || a.closest('.peek-open')) return; // "Open this page" really opens it
  e.preventDefault();
  e.stopPropagation();
  flyTo(n);
}, true);
$('.cloud-panel-close').addEventListener('click', closePanel);
trailEl.addEventListener('click', (e) => {
  const a = e.target.closest('a[data-to]');
  if (!a) return;
  e.preventDefault();
  flyTo(byTitle.get(a.dataset.to));
});
addEventListener('popstate', (e) => {
  const t = e.state?.at || new URL(location.href).searchParams.get('at');
  const n = t && byTitle.get(t);
  if (n) flyTo(n, { push: false });
  else if (panel.classList.contains('on')) { panel.classList.remove('on'); setFocus(null); }
});
addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && panel.classList.contains('on') && !document.querySelector('.peek.on, .drawer.on, .ask.on')) closePanel();
});

// ---------- touching the lights ----------

const pointer = { x: 0, y: 0, down: null, inside: false };
const screen = new Float32Array(N * 3); // x, y, radius in px; refreshed each frame

let shownLabels = new Set();

function pick(x, y) {
  // A page's name is as good as its light.
  for (const i of shownLabels) {
    const el = labelPool[i];
    if (!el || parseFloat(el.style.opacity) < 0.15 || !visibleNow(nodes[i])) continue;
    const r = el.getBoundingClientRect();
    if (x >= r.left - 6 && x <= r.right + 6 && y >= r.top - 5 && y <= r.bottom + 5) return nodes[i];
  }
  let best = null, bestD = Infinity;
  for (let i = 0; i < N; i++) {
    const r = screen[i * 3 + 2];
    if (r <= 0 || !visibleNow(nodes[i])) continue;
    const dx = screen[i * 3] - x, dy = screen[i * 3 + 1] - y;
    const d = Math.hypot(dx, dy);
    const reach = Math.max(r, 16);
    if (d < reach && d - reach * 0.3 < bestD) { best = nodes[i]; bestD = d - reach * 0.3; }
  }
  return best;
}

canvas.addEventListener('pointermove', (e) => {
  pointer.x = e.clientX; pointer.y = e.clientY; pointer.inside = true;
  if (e.pointerType === 'mouse') {
    hover = pick(e.clientX, e.clientY);
    canvas.style.cursor = hover ? 'pointer' : '';
  }
});
canvas.addEventListener('pointerleave', () => { pointer.inside = false; hover = null; });
canvas.addEventListener('pointerdown', (e) => { pointer.down = { x: e.clientX, y: e.clientY, t: performance.now() }; pauseDrift(); });
canvas.addEventListener('pointerup', (e) => {
  const d = pointer.down;
  pointer.down = null;
  if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.t > 600) return;
  const n = pick(e.clientX, e.clientY);
  if (n) flyTo(n);
});
canvas.addEventListener('wheel', pauseDrift, { passive: true });

let driftTimer = 0;
function pauseDrift() {
  controls.autoRotate = false;
  clearTimeout(driftTimer);
  if (!reduced) driftTimer = setTimeout(() => { controls.autoRotate = true; }, 9000);
}

// ---------- seeking a page by name ----------

const seek = $('.cloud-seek');
const seekField = $('input', seek);
const found = $('.cloud-found');
seekField.addEventListener('input', () => {
  const q = seekField.value.trim().toLowerCase();
  if (!q) { found.hidden = true; return; }
  const hits = nodes.filter(n => n.t.toLowerCase().includes(q))
    .sort((a, b) => a.t.toLowerCase().indexOf(q) - b.t.toLowerCase().indexOf(q) || b.d - a.d).slice(0, 7);
  found.innerHTML = hits.map(n => `<li><button type="button" data-to="${escH(n.t)}" style="--light:${VOICE[n.v]}">${escH(n.t)}</button></li>`).join('');
  found.hidden = !hits.length;
});
found.addEventListener('click', (e) => {
  const b = e.target.closest('button[data-to]');
  if (!b) return;
  found.hidden = true; seekField.value = ''; seekField.blur();
  flyTo(byTitle.get(b.dataset.to));
});
seek.addEventListener('submit', (e) => {
  e.preventDefault();
  $('button', found)?.click();
});

// ---------- sound: a low drone that swells in flight, a chime on arrival ----------
// Made here in the browser; nothing is downloaded. Off until you turn it on.

const NOTE = { own: 659.25, outside: 880.0, session: 739.99, question: 587.33, craft: 987.77, map: 493.88 };

const sound = (() => {
  let ctx = null, master, filter, wet, on = false;
  function build() {
    ctx = new (window.AudioContext || window.webkitAudioContext)();
    master = ctx.createGain(); master.gain.value = 0; master.connect(ctx.destination);
    filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 380; filter.Q.value = 0.7;
    const drone = ctx.createGain(); drone.gain.value = 0.55;
    filter.connect(drone); drone.connect(master);
    for (const [f, type, g] of [[55, 'sine', 0.5], [82.41, 'triangle', 0.22], [110.3, 'sine', 0.18], [164.8, 'sine', 0.06]]) {
      const o = ctx.createOscillator(); o.type = type; o.frequency.value = f;
      const og = ctx.createGain(); og.gain.value = g;
      const lfo = ctx.createOscillator(); lfo.frequency.value = 0.05 + Math.random() * 0.08;
      const lg = ctx.createGain(); lg.gain.value = g * 0.5;
      lfo.connect(lg); lg.connect(og.gain);
      o.connect(og); og.connect(filter); o.start(); lfo.start();
    }
    // a long echo for the chimes, so they hang in the air
    const delay = ctx.createDelay(2); delay.delayTime.value = 0.42;
    const fb = ctx.createGain(); fb.gain.value = 0.5;
    const tone = ctx.createBiquadFilter(); tone.type = 'lowpass'; tone.frequency.value = 2200;
    wet = ctx.createGain(); wet.gain.value = 0.7;
    wet.connect(delay); delay.connect(tone); tone.connect(fb); fb.connect(delay); tone.connect(master);
  }
  return {
    get on() { return on; },
    set(v) {
      on = v;
      localStorage.setItem('rr-cloud-sound', v ? '1' : '0');
      if (v && !ctx) build();
      if (!ctx) return;
      if (v) ctx.resume();
      master.gain.setTargetAtTime(v ? 0.09 : 0, ctx.currentTime, v ? 1.5 : 0.3);
    },
    warp(w) {
      if (!on || !ctx) return;
      filter.frequency.setTargetAtTime(380 + w * 1500, ctx.currentTime, 0.1);
    },
    depart() {},
    arrive(voice) {
      if (!on || !ctx) return;
      const t = ctx.currentTime, f = NOTE[voice] || NOTE.map;
      for (const [mult, g] of [[1, 0.09], [1.5, 0.03], [2.003, 0.018]]) {
        const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = f * mult;
        const e = ctx.createGain();
        e.gain.setValueAtTime(0, t); e.gain.linearRampToValueAtTime(g, t + 0.015); e.gain.exponentialRampToValueAtTime(0.0001, t + 3.2);
        o.connect(e); e.connect(master); e.connect(wet);
        o.start(t); o.stop(t + 3.3);
      }
    },
  };
})();

// ---------- the dock: seek, threads, time, sound ----------

const dock = $('.cloud-dock');
const pops = [...document.querySelectorAll('.cloud-pop')];
function openPop(name) {
  for (const p of pops) {
    const show = p.dataset.pop === name && p.hidden;
    p.hidden = !show;
    dock.querySelector(`[data-pop-open="${p.dataset.pop}"]`)?.setAttribute('aria-expanded', String(show));
  }
}
dock.addEventListener('click', (e) => {
  const b = e.target.closest('[data-pop-open]');
  if (b) { e.stopPropagation(); openPop(b.dataset.popOpen); }
});
canvas.addEventListener('pointerdown', () => openPop(null));

const soundBtn = $('[data-sound]');
function paintSound() { soundBtn.setAttribute('aria-pressed', String(sound.on)); soundBtn.textContent = sound.on ? 'Sound on' : 'Sound'; }
soundBtn.addEventListener('click', () => { sound.set(!sound.on); paintSound(); });
// Browsers only allow sound after a touch: if it was on last time, it wakes with the first one.
if (localStorage.getItem('rr-cloud-sound') === '1') {
  addEventListener('pointerdown', () => { if (!sound.on) { sound.set(true); paintSound(); } }, { once: true });
}

// ---------- threads: travel one, page by page ----------

const DWELL = 22000; // how long to stay at each page before drifting on
const journeyEl = $('.cloud-journey');
const threadList = $('.cloud-threads');
threadList.innerHTML = (graph.threads || []).map((th, k) =>
  `<li><button type="button" data-thread="${k}"><span class="ct-title">${escH(th.title)}</span><span class="ct-about">${escH(th.about)}</span><span class="ct-count">${th.pages.length} pages</span></button></li>`).join('');
threadList.addEventListener('click', (e) => {
  const b = e.target.closest('[data-thread]');
  if (!b) return;
  openPop(null);
  startJourney(graph.threads[Number(b.dataset.thread)]);
});

let journey = null;

function startJourney(th) {
  if (journey) endJourney(false);
  journey = { th, k: 0, paused: false, waiting: true, arrivedAt: 0, pausedAt: 0 };
  setLit(th.pages);
  const pts = th.pages.map(i => nodes[i].pos);
  threadLine.geometry.dispose();
  threadLine.geometry = new THREE.BufferGeometry().setFromPoints(pts);
  journeyEl.hidden = false;
  root.classList.add('journeying');
  $('.cj-title', journeyEl).textContent = th.title;
  goJourney(0);
}

function goJourney(k) {
  if (!journey) return;
  journey.k = Math.max(0, Math.min(journey.th.pages.length - 1, k));
  journey.waiting = true;
  journey.paused = false;
  paintJourney();
  flyTo(nodes[journey.th.pages[journey.k]], { journeyStep: true });
}

function endJourney(keepLit) {
  if (!journey) return;
  journey = null;
  journeyEl.hidden = true;
  root.classList.remove('journeying');
  if (!keepLit) setLit([]);
}

function paintJourney() {
  if (!journey) return;
  $('.cj-step', journeyEl).textContent = `${journey.k + 1} of ${journey.th.pages.length}`;
  $('[data-j="pause"]', journeyEl).textContent = journey.paused ? 'Go on' : 'Stay here';
  $('[data-j="prev"]', journeyEl).disabled = journey.k === 0;
  $('[data-j="next"]', journeyEl).disabled = journey.k === journey.th.pages.length - 1;
}

function tickJourney(now) {
  threadLine.material.opacity += ((journey ? 0.3 : 0) - threadLine.material.opacity) * 0.04;
  if (!journey) return;
  const bar = $('.cj-bar i', journeyEl);
  if (journey.waiting) { bar.style.transform = 'scaleX(0)'; return; }
  if (journey.paused) return;
  const p = Math.min(1, (now - journey.arrivedAt) / DWELL);
  bar.style.transform = `scaleX(${p.toFixed(3)})`;
  if (p >= 1) {
    if (journey.k < journey.th.pages.length - 1) goJourney(journey.k + 1);
    else { journey.paused = true; $('.cj-step', journeyEl).textContent = 'The end of the thread'; }
  }
}

journeyEl.addEventListener('click', (e) => {
  const b = e.target.closest('[data-j]');
  if (!b || !journey) return;
  const act = b.dataset.j;
  if (act === 'prev') goJourney(journey.k - 1);
  else if (act === 'next') goJourney(journey.k + 1);
  else if (act === 'end') endJourney(false);
  else if (act === 'pause') {
    const now = performance.now();
    if (journey.paused) { journey.arrivedAt += now - journey.pausedAt; journey.paused = false; }
    else { journey.paused = true; journey.pausedAt = now; }
    paintJourney();
  }
});
// Reading on in the panel means you want to stay.
panelBody.addEventListener('wheel', () => { if (journey && !journey.paused && !journey.waiting) { journey.paused = true; journey.pausedAt = performance.now(); paintJourney(); } }, { passive: true });
panelBody.addEventListener('touchmove', () => { if (journey && !journey.paused && !journey.waiting) { journey.paused = true; journey.pausedAt = performance.now(); paintJourney(); } }, { passive: true });

// ---------- time: watch the cloud grow ----------

const timeRange = $('.cloud-time input');
const timeDate = $('.cloud-time .ctime-date');
const timeCount = $('.cloud-time .ctime-count');
const playBtn = $('.cloud-time [data-play]');
timeRange.max = String(Math.ceil(LAST_DAY));
timeRange.value = timeRange.max;
let growing = false;

function paintTime() {
  const v = Number(timeRange.value);
  const all = v >= Number(timeRange.max);
  uniforms.uNow.value = all ? 1e6 : v;
  const shown = nodes.filter(n => n.bd <= v + 0.5).length;
  timeDate.textContent = all ? 'Today' : new Date(FIRST + v * DAY).toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' });
  timeCount.textContent = `${shown} pages`;
}
timeRange.addEventListener('input', () => { growing = false; playBtn.textContent = 'Watch it grow'; paintTime(); });
playBtn.addEventListener('click', () => {
  growing = !growing;
  if (growing && Number(timeRange.value) >= Number(timeRange.max)) timeRange.value = '0';
  playBtn.textContent = growing ? 'Stop' : 'Watch it grow';
  paintTime();
});
function tickTime(dt) {
  if (!growing) return;
  // the whole history in about thirty seconds
  const v = Math.min(Number(timeRange.max), Number(timeRange.value) + dt * Number(timeRange.max) / 30);
  timeRange.value = String(v);
  if (v >= Number(timeRange.max)) { growing = false; playBtn.textContent = 'Watch it grow'; }
  paintTime();
}
paintTime();

// ---------- the librarian, seen from the cloud ----------
// The pages the librarian reads light up where they live.

function frameNodes(list) {
  if (!list.length || journey) return;
  const c = list.reduce((a, n) => a.add(n.pos), new THREE.Vector3()).divideScalar(list.length);
  const r = Math.max(120, ...list.map(n => n.pos.distanceTo(c)));
  const dir = camera.position.clone().sub(c).normalize();
  const to = c.clone().add(dir.multiplyScalar(r * 2.6 + 200));
  const from = camera.position.clone();
  flight = { from, ctrl: from.clone().lerp(to, 0.5).add(new THREE.Vector3(0, r * 0.4, 0)), to, fromTarget: controls.target.clone(), toTarget: c, t0: performance.now(), duration: reduced ? 0 : 2600 };
  controls.enabled = false;
}
document.addEventListener('rr:ask-pages', (e) => {
  const found = (e.detail?.titles || []).map(t => byTitle.get(t)).filter(Boolean);
  if (!found.length) return;
  if (journey) endJourney(false);
  const idx = found.map(n => n.i);
  setLit(e.detail.more ? [...lit, ...idx] : idx);
  if (!e.detail.more && !focus) frameNodes(found);
});

// ---------- arriving ----------

const intro = $('.cloud-intro');
function hideIntro() { intro.classList.add('gone'); }
if (matchMedia('(pointer: fine)').matches) $('.cloud-hint', intro).insertAdjacentHTML('beforeend', '<span class="cloud-keys">Or fly with W A S D.</span>');
setTimeout(hideIntro, 5200);

addEventListener('resize', () => {
  camera.aspect = innerWidth / innerHeight;
  camera.updateProjectionMatrix();
  renderer.setSize(innerWidth, innerHeight);
  composer.setSize(innerWidth, innerHeight);
  bloom.resolution.set(innerWidth / 2, innerHeight / 2);
});

// ---------- flying by hand: W A S D, with Q and E for down and up ----------
// The camera and the point it circles move together, so dragging still turns you
// around wherever you have flown to. Shift flies faster.

const FLY_KEYS = { KeyW: 'f', KeyS: 'b', KeyA: 'l', KeyD: 'r', KeyE: 'u', KeyQ: 'd', ArrowUp: 'f', ArrowDown: 'b', ArrowLeft: 'l', ArrowRight: 'r' };
const held = new Set();
let boost = false;
const flyVel = new THREE.Vector3();
const flyFwd = new THREE.Vector3();
const flyRight = new THREE.Vector3();
const flyWant = new THREE.Vector3();
const cloudHeart = nodes.reduce((c, n) => c.add(n.pos), new THREE.Vector3()).divideScalar(Math.max(1, N));

function typingSomewhere(e) {
  const t = e.target;
  if (t && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return true;
  return !!document.querySelector('.peek.on, .drawer.on, .ask.on');
}

function takeTheWheel() {
  pauseDrift();
  hideIntro();
  openPop(null);
  if (flight) {
    flight = null;
    controls.enabled = true;
    root.classList.remove('travelling');
    uniforms.uWarp.value = 0;
    bloom.strength = 0.95;
    camera.fov = 55;
    camera.updateProjectionMatrix();
    sound.warp(0);
  }
  if (journey && !journey.paused) {
    const now = performance.now();
    if (journey.waiting) { journey.waiting = false; journey.arrivedAt = now; } // stopped mid-flight: a full stay when you go on
    journey.paused = true; journey.pausedAt = now; paintJourney();
  }
}

addEventListener('keydown', (e) => {
  boost = e.shiftKey;
  const k = FLY_KEYS[e.code];
  if (!k || e.metaKey || e.ctrlKey || e.altKey || typingSomewhere(e)) return;
  // arrow keys keep scrolling the open page when it has the focus
  if (e.code.startsWith('Arrow') && panel.contains(document.activeElement)) return;
  e.preventDefault();
  if (!held.size) takeTheWheel();
  held.add(k);
});
addEventListener('keyup', (e) => {
  boost = e.shiftKey;
  const k = FLY_KEYS[e.code];
  if (k) held.delete(k);
});
addEventListener('blur', () => { held.clear(); boost = false; });

function tickFly(dt) {
  flyWant.set(0, 0, 0);
  if (held.size) {
    camera.getWorldDirection(flyFwd);
    flyRight.crossVectors(flyFwd, camera.up).normalize();
    if (held.has('f')) flyWant.add(flyFwd);
    if (held.has('b')) flyWant.sub(flyFwd);
    if (held.has('r')) flyWant.add(flyRight);
    if (held.has('l')) flyWant.sub(flyRight);
    if (held.has('u')) flyWant.add(camera.up);
    if (held.has('d')) flyWant.sub(camera.up);
    if (flyWant.lengthSq() > 0) {
      // speed follows how far you are from the cloud: quick out in the dark, easing in as
      // you arrive, slow enough among the pages to read their names
      const away = camera.position.distanceTo(cloudHeart);
      const speed = THREE.MathUtils.clamp(away * 0.8 + 25, 25, 3000) * (boost ? 3 : 1);
      flyWant.normalize().multiplyScalar(speed);
      pauseDrift();
    }
  }
  // ease into and out of motion rather than starting and stopping dead
  flyVel.lerp(flyWant, 1 - Math.exp(-dt * (held.size ? 6 : 4)));
  if (flyVel.lengthSq() < 0.01) { flyVel.set(0, 0, 0); return; }
  const step = flyVel.clone().multiplyScalar(dt);
  camera.position.add(step);
  controls.target.add(step);
}

// ---------- each frame ----------

const clock = new THREE.Timer();
const proj = new THREE.Vector3();
const LABELS = small ? 9 : 16;
const viewShift = { x: 0, y: 0 };

function frame(now) {
  clock.update(now);
  const dt = Math.min(0.05, clock.getDelta());
  uniforms.uTime.value += dt;
  stepFlight(now);
  tickJourney(now);
  tickTime(dt);
  if (!flight) tickFly(dt);
  controls.update();
  // With the page open, the view slides so the light sits in the open space beside it.
  {
    const open = panel.classList.contains('on');
    const wide = innerWidth > 760;
    const tx = open && wide ? (panel.offsetWidth + 24) / 2 : 0;
    const ty = open && !wide ? panel.offsetHeight / 2 : 0;
    const k2 = 1 - Math.exp(-dt * 3);
    viewShift.x += (tx - viewShift.x) * k2;
    viewShift.y += (ty - viewShift.y) * k2;
    if (Math.abs(viewShift.x) + Math.abs(viewShift.y) > 0.5) camera.setViewOffset(innerWidth, innerHeight, viewShift.x, viewShift.y, innerWidth, innerHeight);
    else if (camera.view?.enabled) camera.clearViewOffset();
  }
  uniforms.uReach.value = camera.position.distanceTo(controls.target);

  // glows ease toward their targets
  let dirty = false;
  const k = 1 - Math.exp(-dt * 4);
  for (let i = 0; i < N; i++) {
    const d = glowTarget[i] - glowNow[i];
    if (Math.abs(d) > 0.002) { glowNow[i] += d * k; dirty = true; }
  }
  if (dirty) starGeo.attributes.glow.needsUpdate = true;
  dirty = false;
  for (let i = 0; i < edgeGlow.length; i++) {
    const d = edgeTarget[i] - edgeGlow[i];
    if (Math.abs(d) > 0.002) { edgeGlow[i] += d * k; dirty = true; }
  }
  if (dirty) edgeGeo.attributes.glow.needsUpdate = true;

  // where each light is on screen, for touching and naming
  const h = innerHeight / 2, w = innerWidth / 2;
  const scale = h / Math.tan(THREE.MathUtils.degToRad(camera.fov / 2));
  const cands = [];
  for (let i = 0; i < N; i++) {
    const n = nodes[i];
    proj.copy(n.pos).applyMatrix4(camera.matrixWorldInverse);
    const depth = -proj.z;
    if (depth < 1) { screen[i * 3 + 2] = 0; continue; }
    proj.applyMatrix4(camera.projectionMatrix);
    const x = (proj.x + 1) * w, y = (1 - proj.y) * h;
    const r = (sizeOf(n) * 0.5 * (300 / depth)) * 0.35 * (0.55 + glowNow[i] * 0.75);
    screen[i * 3] = x; screen[i * 3 + 1] = y; screen[i * 3 + 2] = x < -50 || x > innerWidth + 50 || y < -50 || y > innerHeight + 50 ? 0 : r;
    if (screen[i * 3 + 2] > 0 && visibleNow(n)) {
      let weight = sizeOf(n) * 40 / depth;
      if (lit.has(i)) weight *= 8;
      if (focus) weight *= n === focus ? 100 : focus.nb.includes(i) ? 4 : 0.3;
      if (n === hover) weight *= 1000;
      cands.push([weight, i, depth]);
    }
  }
  cands.sort((a, b) => b[0] - a[0]);
  const shown = new Set();
  const boxes = [];
  for (const [, i, depth] of cands) {
    if (shown.size >= LABELS) break;
    const n = nodes[i];
    // the page you are at: its name sits below the glow, not inside it
    const isFocus = n === focus;
    const ps = Math.min(220, sizeOf(n) * (0.55 + glowNow[i] * 0.75) * (300 / depth));
    const x = screen[i * 3], y = screen[i * 3 + 1] + (isFocus ? ps * 0.42 + 18 : screen[i * 3 + 2] * 0.5 + 12);
    const wd = Math.min(260, n.t.length * 7.2);
    if (boxes.some(b => Math.abs(b.x - x) < (b.w + wd) / 2 && Math.abs(b.y - y) < 20)) continue;
    boxes.push({ x, y, w: wd });
    shown.add(i);
    const el = label(i);
    if (el.textContent !== n.t) el.textContent = n.t;
    const near = n === focus || n === hover;
    const op = near ? 1 : Math.max(0, Math.min(0.7, 1.6 - depth / (uniforms.uReach.value * 3 + 120))) * (focus && !focus.nb.includes(i) && !lit.has(i) ? 0.45 : 1);
    el.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, 0)`;
    el.style.opacity = op.toFixed(2);
    el.style.setProperty('--light', VOICE[n.v]);
    el.classList.toggle('is-near', near);
    el.classList.toggle('is-hub', !!n.hub);
    el.classList.toggle('is-hover', n === hover);
    el.classList.toggle('is-focus', isFocus);
  }
  labelPool.forEach((el, i) => { if (el && !shown.has(i)) el.style.opacity = '0'; });
  shownLabels = shown;

  composer.render();
  requestAnimationFrame(frame);
}

// Where the camera comes to rest. Four books are framed by hand; any other
// number makes a smaller or larger cloud, so rest where most of it fills the view.
const rest = new THREE.Vector3(0, 50 * S, 430 * S);
if (graph.books.length !== 4 && N > 1) {
  const reach = nodes.map(n => n.pos.length()).sort((a, b) => a - b)[Math.floor(N * 0.95)];
  const fit = reach / (0.66 * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * Math.min(1, camera.aspect));
  rest.setLength(Math.min(rest.length(), Math.max(controls.minDistance * 4, fit)));
}

// Start: from far out, the cloud comes to meet you. With ?at=, fly to that page.
const startAt = new URL(location.href).searchParams.get('at');
root.classList.add('ready');
requestAnimationFrame(frame);
if (startAt && byTitle.get(startAt)) {
  history.replaceState({ at: startAt }, '', location.href);
  setTimeout(() => flyTo(byTitle.get(startAt), { push: false }), 500);
} else if (!reduced) {
  flight = { from: new THREE.Vector3(0, 220 * S, 1500 * S), ctrl: new THREE.Vector3(-300 * S, 120 * S, 900 * S), to: rest.clone(), fromTarget: new THREE.Vector3(), toTarget: new THREE.Vector3(), t0: performance.now(), duration: 5200 };
  controls.enabled = false;
} else {
  camera.position.copy(rest);
}
