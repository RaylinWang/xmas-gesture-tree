import * as THREE from 'three';
import { EffectComposer } from 'three/addons/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/addons/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/addons/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/addons/postprocessing/OutputPass.js';

/* =========================================================
   基础工具
   ========================================================= */
const $ = (s) => document.querySelector(s);
const TAU = Math.PI * 2;
const rand = Math.random;
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
let lastProblem = '';
function noteProblem(msg) {
  lastProblem = `${new Date().toLocaleTimeString('zh-CN', { hour12: false })} ${msg}`;
  console.warn('[圣诞手势树]', msg);
}
addEventListener('error', (e) => noteProblem('脚本错误：' + (e.message || e.error)));
addEventListener('unhandledrejection', (e) => noteProblem('异步错误：' + ((e.reason && e.reason.message) || e.reason)));
const damp = (cur, target, rate, dt) => cur + (target - cur) * (1 - Math.exp(-rate * dt));
const smooth = (a, b, x) => { const t = clamp((x - a) / (b - a), 0, 1); return t * t * (3 - 2 * t); };
const gauss = () => { let u = 0, v = 0; while (!u) u = rand(); while (!v) v = rand(); return Math.sqrt(-2 * Math.log(u)) * Math.cos(TAU * v); };

const reduceMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;
const isSmall = Math.min(innerWidth, innerHeight) < 600 || matchMedia('(pointer: coarse)').matches;
const COUNT = isSmall ? 4400 : 7800;
const SNOW_COUNT = isSmall ? 700 : 1500;
const TRAIL_COUNT = 1800;
const AUTO_SPIN = reduceMotion ? 0.05 : 0.16;

const SETTINGS_KEY = 'xmas-gesture-tree-settings';
const settings = { snow: !reduceMotion, cam: true };
try { Object.assign(settings, JSON.parse(localStorage.getItem(SETTINGS_KEY) || '{}')); } catch { /* 隐私模式等情况下忽略 */ }
const saveSettings = () => { try { localStorage.setItem(SETTINGS_KEY, JSON.stringify(settings)); } catch { /* ignore */ } };

/* =========================================================
   渲染器与场景
   ========================================================= */
// 录屏模式（网址加 ?rec）：窗口中间一个 9:16 画面，上面约 3 成是摄像头，下面是圣诞树，不显示文字和按钮
const REC = document.documentElement.classList.contains('rec');
const REC_CAM = 0.32; // 摄像头占 9:16 画面高度的比例
// 3D 画面放在哪、多大：平时铺满窗口；录屏模式是 9:16 画面的下面那部分
function sceneBox() {
  if (!REC) return { x: 0, y: 0, w: innerWidth, h: innerHeight };
  const fh = Math.min(innerHeight, innerWidth * 16 / 9), fw = fh * 9 / 16;
  const fx = (innerWidth - fw) / 2, fy = (innerHeight - fh) / 2, camH = Math.round(fh * REC_CAM);
  return { x: fx, y: fy + camH, w: fw, h: fh - camH, frame: { x: fx, y: fy, w: fw, h: fh, camH } };
}

const canvas = $('#scene');
const renderer = new THREE.WebGLRenderer({ canvas, antialias: false, powerPreference: 'high-performance' });
// 录屏时 3D 画面只占窗口中间一条，渲染量小：至少按 2 倍清晰度画（普通屏幕上也更细腻）
const MAX_PIXEL_RATIO = REC ? Math.min(Math.max(devicePixelRatio, 2), 3) : Math.min(devicePixelRatio, 2);
renderer.setPixelRatio(MAX_PIXEL_RATIO);
// 录屏模式用电影级色调映射：星星和树顶这些最亮的地方平滑过渡，不会爆成一片白
if (REC) { renderer.toneMapping = THREE.ACESFilmicToneMapping; renderer.toneMappingExposure = 1.25; }
renderer.setSize(innerWidth, innerHeight);

const scene = new THREE.Scene();
const cardScene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(42, innerWidth / innerHeight, 0.1, 200);
camera.position.set(0, 0.5, 22);

scene.background = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(256, 340, 10, 256, 300, 380);
  // 录屏时夜空更暗更平：大面积的暗色渐变被视频压缩后最容易出方块
  // 霓虹要在接近纯黑的夜空里才亮眼
  grd.addColorStop(0, '#0b0c1a');
  grd.addColorStop(0.5, '#05060d');
  grd.addColorStop(1, '#010103');
  g.fillStyle = grd; g.fillRect(0, 0, 512, 512);
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
})();

const composer = new EffectComposer(renderer);
composer.addPass(new RenderPass(scene, camera));
// 录屏时光晕范围小一点、只照最亮的地方，不发雾
const bloom = new UnrealBloomPass(new THREE.Vector2(innerWidth, innerHeight), 0.8, REC ? 0.4 : 0.55, REC ? 0.28 : 0.1);
composer.addPass(bloom);
composer.addPass(new OutputPass());

function baseZ() {
  const box = sceneBox(), aspect = box.w / box.h;
  const z = aspect < 0.95 ? Math.min(42, 22 * Math.pow(0.95 / aspect, 0.85)) : 22;
  return REC ? z * 0.86 : z; // 录屏时镜头拉近一点，树占满下面的画面
}
function visibleWidthAt(dist) {
  return 2 * dist * Math.tan(THREE.MathUtils.degToRad(camera.fov / 2)) * camera.aspect;
}

/* =========================================================
   粒子：树 / 星河 / 文字 三种形态
   ========================================================= */
const TREE_H = 10.2, TREE_BOTTOM = -5.4, TREE_R = 4.4, TIERS = 6.5;
const STAR_Y = TREE_BOTTOM + TREE_H + 0.55;
const GALAXY_TILT = 1.05, cosTilt = Math.cos(GALAXY_TILT), sinTilt = Math.sin(GALAXY_TILT);
const treeRadius = (h) => {
  const base = TREE_R * Math.pow(1 - h, 1.1) + 0.06;
  const tier = 1 - ((h * TIERS) % 1);
  return base * (0.74 + 0.26 * tier);
};

// 霓虹光绘风：整棵树由发光的灯管线条画成
const NEON_STRANDS = ['#ffc94d', '#ff2e63', '#2dff8a']; // 金、红、绿三条螺旋灯管
const NEON_RINGS = ['#ff2e63', '#ffc94d', '#45e0ff', '#ff6fd8', '#2dff8a'];
const SPIRAL_TURNS = 6.5, BEADS = 210;
const TUBE = 0.022; // 灯管粗细：粒子在灯管截面上的散布（再配合着色器里树形、爱心时放大灯管粒子）
const coneR = (h) => TREE_R * Math.pow(1 - h, 1.05) + 0.05;
// 灯管上的粒子按弧长均匀排：下面圈大、上面圈小，按高度随机取点会下面稀上面密，还会一段段断开
const STRAND_TOP = 0.95;
const strandH = (() => {
  const N = 1200, cum = new Float32Array(N + 1);
  for (let k = 1; k <= N; k++) {
    const h = (k / N) * STRAND_TOP, dh = STRAND_TOP / N;
    cum[k] = cum[k - 1] + Math.hypot(TAU * SPIRAL_TURNS * coneR(h), TREE_H) * dh;
  }
  return (u) => { // u: 0 → 1 沿灯管的位置，返回高度 h
    const target = u * cum[N];
    let lo = 0, hi = N;
    while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (cum[mid] < target) lo = mid; else hi = mid; }
    return ((lo + (target - cum[lo]) / (cum[hi] - cum[lo] || 1)) / N) * STRAND_TOP;
  };
})();
const strandSeen = [0, 0, 0];
const ORN = []; // 挂在树上的霓虹圆环
for (let k = 0; k < 22; k++) { const h = 0.08 + 0.78 * ((k + 0.5) / 22); ORN.push({ h, a: k * 2.39996, col: NEON_RINGS[k % NEON_RINGS.length] }); }

const pos = new Float32Array(COUNT * 3);
const vel = new Float32Array(COUNT * 3);
const tTree = new Float32Array(COUNT * 3);
const sR = new Float32Array(COUNT), sA = new Float32Array(COUNT), sY = new Float32Array(COUNT), sW = new Float32Array(COUNT);
const colors = new Float32Array(COUNT * 3);
const sizes = new Float32Array(COUNT);
const seeds = new Float32Array(COUNT);
const kSpring = new Float32Array(COUNT), kDamp = new Float32Array(COUNT);
// 每个粒子在树上的角色：0 针叶 1 灯串 2 彩球 3 树顶星 4 树干 5 地面光环
const role = new Float32Array(COUNT);
const strandOf = new Uint8Array(COUNT); // 第几条灯管（爱心里决定内外三条线）
const hNorm = new Float32Array(COUNT);   // 在树上的高度：0 底 → 1 顶。点灯、成形都从下往上
const alt = new Float32Array(COUNT);     // 水晶球里当雪花的那部分针叶
const tDust = new Float32Array(COUNT * 3);
const tHeart = new Float32Array(COUNT * 3);
const dHeart = new Float32Array(COUNT); // 爱心成形先后：0 先到，1 最后到
const shellDir = new Float32Array(COUNT * 3);
const gPart = new Float32Array(COUNT);   // 在水晶球里的角色：0 小树 1 玻璃壳 2 雪 3 底座

const STAR_POLY = (() => {
  const pts = [];
  for (let k = 0; k < 10; k++) {
    const a = Math.PI / 2 + k * Math.PI / 5;
    const r = k % 2 === 0 ? 0.8 : 0.33;
    pts.push([Math.cos(a) * r, Math.sin(a) * r]);
  }
  return pts;
})();
// 星星轮廓上的一点（scale 缩放，用来画内外两层）
function starEdge(scale) {
  const k = (rand() * 10) | 0, t = rand();
  const [x1, y1] = STAR_POLY[k], [x2, y2] = STAR_POLY[(k + 1) % 10];
  return [(x1 + (x2 - x1) * t) * scale, (y1 + (y2 - y1) * t) * scale];
}
function inPoly(x, y, poly) {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const [xi, yi] = poly[i], [xj, yj] = poly[j];
    if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

const tmpColor = new THREE.Color();
function setColor(i, hex, mul) {
  tmpColor.set(hex);
  colors[i * 3] = tmpColor.r * mul; colors[i * 3 + 1] = tmpColor.g * mul; colors[i * 3 + 2] = tmpColor.b * mul;
}

function galaxyTarget(i, t, out) {
  const a = sA[i] + sW[i] * t, r = sR[i];
  const x = Math.cos(a) * r, z = Math.sin(a) * r, y = sY[i];
  out[0] = x; out[1] = y * cosTilt - z * sinTilt; out[2] = y * sinTilt + z * cosTilt;
}

for (let i = 0; i < COUNT; i++) {
  const i3 = i * 3, r = rand();
  let x, y, z, s, c, m, ringK = (rand() * 5) | 0;
  if (r < 0.62) { // 三条螺旋灯管，一条线连着一条线
    const strand = (rand() * 3) | 0, h = strandH((strandSeen[strand]++ * 0.6180339887 + strand * 0.31) % 1);
    const a = h * TAU * SPIRAL_TURNS + strand * TAU / 3, R = coneR(h) + gauss() * TUBE;
    x = Math.cos(a) * R; z = Math.sin(a) * R; y = TREE_BOTTOM + h * TREE_H + gauss() * TUBE;
    c = NEON_STRANDS[strand]; m = 0.8 + rand() * 0.2; s = 1 + rand() * 0.25;
    strandOf[i] = strand; ringK = strand;
  } else if (r < 0.73) { // 白色珠串灯：一颗颗灯珠，夹在灯管之间
    const b = (rand() * BEADS) | 0, h = ((b + 0.5) / BEADS) * 0.93;
    const a = h * TAU * SPIRAL_TURNS + TAU / 6, R = coneR(h) * 0.98;
    x = Math.cos(a) * R + gauss() * 0.03; z = Math.sin(a) * R + gauss() * 0.03; y = TREE_BOTTOM + h * TREE_H + gauss() * 0.03;
    c = '#eafcff'; m = 1.1; s = 1.1 + rand() * 0.4; ringK = 3;
  } else if (r < 0.83) { // 霓虹圆环挂饰：环面朝外
    const o = ORN[(rand() * ORN.length) | 0], R0 = coneR(o.h) * 1.02, ca = Math.cos(o.a), sa = Math.sin(o.a);
    const t = rand() * TAU, rr = o.h < 0.5 ? 0.27 : 0.21;
    x = ca * R0 - sa * Math.cos(t) * rr; z = sa * R0 + ca * Math.cos(t) * rr; y = TREE_BOTTOM + o.h * TREE_H + Math.sin(t) * rr;
    c = o.col; m = 1.15; s = 0.9 + rand() * 0.3; ringK = 4;
  } else if (r < 0.88) { // 树顶星：内外两层轮廓
    const p = starEdge(rand() < 0.62 ? 1 : 0.72);
    x = p[0]; y = STAR_Y + p[1]; z = (rand() - 0.5) * 0.04;
    c = rand() < 0.75 ? '#ffd76a' : '#ffffff'; m = 1.35; s = 1 + rand() * 0.4;
  } else if (r < 0.92) { // 树干：上下两圈加四根竖线的琥珀色灯管
    const u = rand(), R = 0.3;
    if (u < 0.5) { const a = ((rand() * 4) | 0) * (TAU / 4) + 0.4; x = Math.cos(a) * R; z = Math.sin(a) * R; y = TREE_BOTTOM - rand() * 0.85; }
    else { const a = rand() * TAU; x = Math.cos(a) * R; z = Math.sin(a) * R; y = u < 0.75 ? TREE_BOTTOM : TREE_BOTTOM - 0.85; }
    c = '#ff8a3d'; m = 0.9; s = 0.9;
  } else { // 地面：两圈冰蓝、紫色的霓虹光环
    const ring = rand() < 0.55 ? 0 : 1, a = rand() * TAU, R = ring ? 5.4 : 4.6;
    x = Math.cos(a) * R; z = Math.sin(a) * R; y = TREE_BOTTOM - 0.85 + gauss() * 0.01;
    c = ring ? '#45e0ff' : '#7a6bff'; m = ring ? 0.75 : 0.6; s = 0.8 + rand() * 0.3;
  }
  tTree[i3] = x; tTree[i3 + 1] = y; tTree[i3 + 2] = z;
  role[i] = r < 0.62 ? 0 : r < 0.73 ? 1 : r < 0.83 ? 2 : r < 0.88 ? 3 : r < 0.92 ? 4 : 5;
  alt[i] = role[i] === 0 && rand() < 0.2 ? 1 : 0;
  setColor(i, c, m);
  sizes[i] = s;
  seeds[i] = rand();
  const k = 3 + rand() * 7;
  kSpring[i] = k; kDamp[i] = 2 * Math.sqrt(k) * 0.72;
  // 散开：变成几圈倾斜的霓虹轨道（同一条灯管一个颜色一圈），照片在轨道之间飘
  if (role[i] === 3) { sR[i] = 1.1; sY[i] = 0; } else { sR[i] = 2.6 + ringK * 2.1; sY[i] = gauss() * 0.02; }
  sA[i] = rand() * TAU;
  sW[i] = 0.32 / Math.sqrt(sR[i] + 0.8);
}

// 树上的高度（点灯、成形顺序用）
const H_LO = TREE_BOTTOM - 0.9, H_HI = STAR_Y + 0.85;
for (let i = 0; i < COUNT; i++) hNorm[i] = clamp((tTree[i * 3 + 1] - H_LO) / (H_HI - H_LO), 0, 1);

// 开场星尘：铺满画面，慢慢飘
for (let i = 0; i < COUNT; i++) {
  tDust[i * 3] = (rand() - 0.5) * 34; tDust[i * 3 + 1] = (rand() - 0.5) * 19; tDust[i * 3 + 2] = -12 + rand() * 17;
}

// 水晶球：地面光环和四成针叶当玻璃壳，雪和底座各有来源，剩下的缩成球里的小树
for (let i = 0; i < COUNT; i++) {
  gPart[i] = role[i] === 5 ? 1 : role[i] === 4 ? 3 : alt[i] ? 2 : role[i] === 0 && rand() < 0.4 ? 1 : 0;
}
// 玻璃壳画成霓虹线框球：四条经线 + 三条纬线
{
  let j = 0;
  for (let i = 0; i < COUNT; i++) {
    if (gPart[i] !== 1) continue;
    const ring = j++ % 7, a = rand() * TAU;
    let dx, dy, dz;
    if (ring < 4) { const ph = ring * Math.PI / 4; dx = Math.cos(a) * Math.cos(ph); dy = Math.sin(a); dz = Math.cos(a) * Math.sin(ph); }
    else { const y0 = [-0.5, 0, 0.5][ring - 4], rr = Math.sqrt(1 - y0 * y0); dx = Math.cos(a) * rr; dy = y0; dz = Math.sin(a) * rr; }
    shellDir[i * 3] = dx; shellDir[i * 3 + 1] = dy; shellDir[i * 3 + 2] = dz;
  }
}

/* ---------- 爱心花环 ---------- */
const HEART_S = 0.34, HEART_OFF = 1.6, HEART_CY = HEART_OFF - 2.5 * HEART_S, HEART_N = 720;
// 沿爱心轮廓等距取点：每个点存 x, y 和朝外的法线 nx, ny
const HEART_TAB = (() => {
  const N = 2000, raw = [];
  for (let k = 0; k <= N; k++) {
    const t = (k / N) * TAU, s = Math.sin(t);
    raw.push([16 * s * s * s * HEART_S, (13 * Math.cos(t) - 5 * Math.cos(2 * t) - 2 * Math.cos(3 * t) - Math.cos(4 * t)) * HEART_S + HEART_OFF]);
  }
  const cum = [0];
  for (let k = 1; k <= N; k++) cum.push(cum[k - 1] + Math.hypot(raw[k][0] - raw[k - 1][0], raw[k][1] - raw[k - 1][1]));
  const L = cum[N], tab = new Float32Array(HEART_N * 4);
  let j = 0;
  for (let m = 0; m < HEART_N; m++) {
    const target = (m / HEART_N) * L;
    while (j < N - 1 && cum[j + 1] < target) j++;
    const f = (target - cum[j]) / (cum[j + 1] - cum[j] || 1);
    const dx = raw[j + 1][0] - raw[j][0], dy = raw[j + 1][1] - raw[j][1], len = Math.hypot(dx, dy) || 1;
    tab[m * 4] = raw[j][0] + dx * f; tab[m * 4 + 1] = raw[j][1] + dy * f;
    tab[m * 4 + 2] = -dy / len; tab[m * 4 + 3] = dx / len; // 曲线顺时针走，朝外的法线是 (-dy, dx)
  }
  return tab;
})();
function heartAt(u, out) {
  const m = ((Math.floor(u * HEART_N) % HEART_N) + HEART_N) % HEART_N;
  out[0] = HEART_TAB[m * 4]; out[1] = HEART_TAB[m * 4 + 1]; out[2] = HEART_TAB[m * 4 + 2]; out[3] = HEART_TAB[m * 4 + 3];
  return out;
}
{
  const hp = [0, 0, 0, 0], poly = [];
  for (let m = 0; m < HEART_N; m += 6) poly.push([HEART_TAB[m * 4], HEART_TAB[m * 4 + 1]]);
  const notchY = HEART_TAB[1], tipY = heartAt(0.5, hp)[1];
  for (let i = 0; i < COUNT; i++) {
    const i3 = i * 3, ro = role[i];
    let x, y, z, d;
    const inner = (k) => { // 缩小的爱心轮廓，k 是大小
      const u = rand(); heartAt(u, hp);
      x = hp[0] * k; y = (hp[1] - HEART_CY) * k + HEART_CY; z = 0; d = Math.min(u, 1 - u) * 2;
    };
    if (ro === 0) { // 三条灯管：贴着爱心轮廓并排三条
      const u = rand(); heartAt(u, hp);
      const across = (strandOf[i] - 1) * 0.3 + gauss() * TUBE * 0.6;
      x = hp[0] + hp[2] * across; y = hp[1] + hp[3] * across; z = gauss() * TUBE * 0.6;
      d = Math.min(u, 1 - u) * 2;
    } else if (ro === 1) { // 灯珠：最外面一圈虚线
      const b = (rand() * 90) | 0, u = (b + 0.5) / 90; heartAt(u, hp);
      x = hp[0] + hp[2] * 0.78 + gauss() * 0.025; y = hp[1] + hp[3] * 0.78 + gauss() * 0.025; z = 0;
      d = Math.min(u, 1 - u) * 2;
    } else if (ro === 2) inner(0.72); // 金色的中间一层
    else if (ro === 5) inner(0.46); // 紫色的最里一层
    else if (ro === 3) { // 树顶星：放到爱心顶部的凹口
      const p = starEdge(rand() < 0.62 ? 1.2 : 0.86);
      x = p[0]; y = notchY + 0.45 + p[1]; z = 0; d = 0;
    } else { // 树干：变成底部的蝴蝶结轮廓
      const by = tipY + 0.15, k = rand();
      if (k < 0.72) { // 两个圈
        const side = k < 0.36 ? -1 : 1, a = rand() * TAU;
        const ex = Math.cos(a) * 0.72, ey = Math.sin(a) * 0.38, rot = side * 0.38;
        x = side * 0.78 + ex * Math.cos(rot) - ey * Math.sin(rot); y = by + 0.12 + ex * Math.sin(rot) + ey * Math.cos(rot);
      } else if (k < 0.84) { // 中间的结
        const a = rand() * TAU; x = Math.cos(a) * 0.2; y = by + Math.sin(a) * 0.2;
      } else { // 两条飘带
        const side = rand() < 0.5 ? -1 : 1, l = rand();
        x = side * (0.12 + l * 0.5) + Math.sin(l * 5) * 0.06; y = by - l * 1.05;
      }
      z = 0.3; d = 1;
    }
    tHeart[i3] = x; tHeart[i3 + 1] = y; tHeart[i3 + 2] = z; dHeart[i] = d;
  }
}

// 一开始是满屏星尘
pos.set(tDust);

const pGeo = new THREE.BufferGeometry();
pGeo.setAttribute('position', new THREE.BufferAttribute(pos, 3).setUsage(THREE.DynamicDrawUsage));
pGeo.setAttribute('aColor', new THREE.BufferAttribute(colors, 3));
pGeo.setAttribute('aSize', new THREE.BufferAttribute(sizes, 1));
pGeo.setAttribute('aSeed', new THREE.BufferAttribute(seeds, 1));
pGeo.setAttribute('aH', new THREE.BufferAttribute(hNorm, 1));
pGeo.setAttribute('aRole', new THREE.BufferAttribute(role, 1));
pGeo.setAttribute('aAlt', new THREE.BufferAttribute(alt, 1));
pGeo.setAttribute('aGlass', new THREE.BufferAttribute(gPart.map((v) => (v === 1 ? 1 : 0)), 1));
pGeo.boundingSphere = new THREE.Sphere(new THREE.Vector3(), 40);

const GLOW_FRAG = /* glsl */`
  uniform float uCrisp;
  varying vec3 vColor; varying float vAlpha;
  #ifdef TUBE
  varying float vTube;
  #endif
  void main() {
    vec2 c = gl_PointCoord - 0.5;
    float d2 = dot(c, c);
    if (d2 > 0.25) discard;
    // uCrisp = 1（录屏模式）：亮核更小更亮、柔光更窄，一颗颗光点分得清，不会糊成一团雾
    float kc = mix(40.0, 65.0, uCrisp), kh = mix(9.0, 20.0, uCrisp);
    float gc = mix(1.5, 1.9, uCrisp), gh = mix(0.4, 0.28, uCrisp);
    #ifdef TUBE
    // 灯管粒子：亮核更宽更柔，相邻的连成一整根灯管
    kc = mix(kc, 14.0, vTube); kh = mix(kh, 5.0, vTube); gc = mix(gc, 0.4, vTube); gh = mix(gh, 0.07, vTube);
    #endif
    float core = exp(-d2 * kc);
    float halo = exp(-d2 * kh) * gh;
    gl_FragColor = vec4(vColor * (core * gc + halo) * vAlpha, 1.0);
  }`;
const TUBE_FRAG = '#define TUBE\n' + GLOW_FRAG;

const pMat = new THREE.ShaderMaterial({
  uniforms: {
    uTime: { value: 0 }, uScale: { value: 60 }, uGold: { value: 0 }, uDim: { value: 1 }, uMaxSize: { value: 90 },
    uLit: { value: -0.2 }, uDust: { value: 1 }, uTreeW: { value: 0 }, uGlobe: { value: 0 }, uHeart: { value: 0 }, uFlash: { value: 0 },
    uOrb: { value: 0 }, uCrisp: { value: REC ? 1 : 0 }, uRefl: { value: 1 }, uGround: { value: TREE_BOTTOM - 0.85 },
    uGlobeC: { value: new THREE.Vector3() },
  },
  vertexShader: /* glsl */`
    attribute vec3 aColor; attribute float aSize; attribute float aSeed; attribute float aH; attribute float aRole; attribute float aAlt; attribute float aGlass;
    uniform float uTime, uScale, uGold, uDim, uMaxSize, uLit, uDust, uTreeW, uGlobe, uHeart, uFlash, uOrb, uCrisp, uRefl, uGround;
    uniform vec3 uGlobeC;
    varying vec3 vColor; varying float vAlpha; varying float vTube;
    float isRole(float r) { return 1.0 - step(0.5, abs(aRole - r)); }
    void main() {
      vec3 p = position;
      // 树形、爱心里的灯管：不抖不快闪，亮度稳，看起来才像一整根灯管而不是一串碎光点
      float tubeT = isRole(0.0) * uTreeW, tubeH = isRole(0.0) * uHeart, tubeW = max(tubeT, tubeH);
      // 录屏模式（uCrisp = 1）几乎不抖、不快闪：画面里到处细碎地变，视频一压缩就糊
      float wob = 0.025 * (1.0 - 0.8 * max(uCrisp, tubeW));
      p.x += sin(uTime * 0.9 + aSeed * 31.0) * wob;
      p.y += cos(uTime * 0.7 + aSeed * 17.0) * wob;
      vec4 mv = modelViewMatrix * vec4(p, 1.0);
      gl_Position = projectionMatrix * mv;
      float tw = mix(0.72 + 0.28 * sin(uTime * (1.2 + aSeed * 3.5) + aSeed * 60.0),
                     0.88 + 0.12 * sin(uTime * (0.35 + aSeed * 0.6) + aSeed * 60.0), max(uCrisp, tubeW));
      float depth = -mv.z;

      // 点灯：还没亮的部分很暗，正在亮起的那一圈最亮
      // 没点亮的灯管：像没通电的霓虹管，只剩一点暗光
      float unlit = 0.07 * isRole(0.0) + 0.05 * isRole(1.0) + 0.08 * isRole(2.0) + 0.06 * isRole(3.0) + 0.12 * isRole(4.0) + 0.1 * isRole(5.0);
      float lit = smoothstep(aH - 0.035, aH + 0.035, uLit);
      vec3 col = aColor * mix(unlit, 1.0, lit);
      float d = (aH - uLit) / 0.03;
      col += vec3(1.0, 0.82, 0.5) * exp(-d * d) * step(-0.05, uLit) * step(uLit, 1.08) * 1.2;
      // 灯串上的流水灯
      float chase = 0.4 + 1.3 * pow(0.5 + 0.5 * sin(aH * 46.0 - uTime * 5.5 + aSeed * 0.8), 6.0);
      col *= mix(1.0, chase, isRole(1.0) * uTreeW * lit);
      // 开场星尘
      col = mix(col, vec3(0.95, 0.88, 0.72) * (0.3 + 0.45 * aSeed), uDust);
      // 开场蓄力：所有粒子聚成一颗金色能量球
      col = mix(col, vec3(1.0, 0.84, 0.55) * (0.6 + 0.8 * aSeed), uOrb);
      // 霓虹爱心：外圈三条粉红灯管、中间金色、最里紫色，蝴蝶结金色
      col = mix(col, vec3(1.0, 0.22, 0.5) * (0.62 + 0.1 * aSeed), isRole(0.0) * uHeart);
      col = mix(col, vec3(1.0, 0.76, 0.3), (isRole(2.0) + isRole(4.0)) * uHeart);
      col = mix(col, vec3(0.6, 0.42, 1.0), isRole(5.0) * uHeart);
      // 水晶球：玻璃壳冰蓝、边缘更亮（像真的玻璃球），左上一块高光；雪是白的，底座金色
      vec3 nw = normalize(mat3(modelMatrix) * (p - uGlobeC) + vec3(1e-4));
      vec3 vd = normalize(cameraPosition - (modelMatrix * vec4(p, 1.0)).xyz);
      float rim = pow(1.0 - abs(dot(nw, vd)), 2.0);
      float glint = pow(max(dot(nw, normalize(vec3(-0.45, 0.65, 0.6))), 0.0), 12.0);
      col = mix(col, vec3(0.3, 0.88, 1.0) * (0.7 + 0.8 * rim) + vec3(1.0) * glint * 1.2, aGlass * uGlobe); // 冰蓝色的霓虹线框
      col = mix(col, vec3(1.15), aAlt * uGlobe);
      col = mix(col, vec3(1.0, 0.74, 0.3) * 0.85, isRole(4.0) * uGlobe);

      // 写字时粒子变小、颜色偏金，笔画才清楚；水晶球里粒子挤在一起，也要变小
      float s = mix(aSize, min(aSize, 1.1), uGold) * mix(1.0, 0.8, uGold);
      s *= mix(1.0, 0.5 + 0.3 * aGlass + 0.45 * aAlt, uGlobe);
      s *= mix(1.0, 0.75, uDust);
      s *= mix(1.0, 0.55, uOrb) * mix(1.0, 1.3, uCrisp);
      // 圣诞树、爱心里的灯管粒子放大，连成粗灯管；能量球、水晶球、散开时不放大
      // 爱心一圈比树上的螺旋短得多，粒子挤得密，放大少一点，不然三条灯管糊成一条白带
      s *= 1.0 + 2.0 * tubeT + 0.7 * tubeH + 0.2 * isRole(1.0) * max(uTreeW, uHeart);
      vTube = tubeW;
      gl_PointSize = min(s * uScale * tw / depth, uMaxSize);
      vColor = mix(col, vec3(1.0, 0.62, 0.22), uGold * 0.55) * (1.0 + uFlash);
      vAlpha = uDim * (0.55 + 0.45 * tw) * smoothstep(1.5, 7.0, depth) * mix(1.0, 0.28, uOrb);
      // 地面倒影（uRefl < 1）：离地面越远越淡
      if (uRefl < 0.999) vAlpha *= uRefl * smoothstep(uGround - 5.5, uGround, (modelMatrix * vec4(p, 1.0)).y); // 能量球里粒子挤得很密，调暗才不会冲成一片白
    }`,
  fragmentShader: TUBE_FRAG,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
});

const treeGroup = new THREE.Group();
scene.add(treeGroup);
const points = new THREE.Points(pGeo, pMat);
points.frustumCulled = false;
treeGroup.add(points);
// 地面倒影：同一批粒子上下翻转画在地面下面，很淡
const reflGroup = new THREE.Group();
reflGroup.scale.y = -1; reflGroup.position.y = 2 * (TREE_BOTTOM - 0.85);
const reflMat = new THREE.ShaderMaterial({
  uniforms: { ...pMat.uniforms, uRefl: { value: 0 } },
  vertexShader: pMat.vertexShader, fragmentShader: TUBE_FRAG,
  transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
});
const reflPoints = new THREE.Points(pGeo, reflMat);
reflPoints.frustumCulled = false;
reflGroup.add(reflPoints);
scene.add(reflGroup);

// 树顶星的光晕
const starGlow = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 256;
  const g = c.getContext('2d');
  const grd = g.createRadialGradient(128, 128, 0, 128, 128, 128);
  grd.addColorStop(0, 'rgba(255,250,230,1)');
  grd.addColorStop(0.18, 'rgba(255,214,120,0.75)');
  grd.addColorStop(0.5, 'rgba(255,170,60,0.16)');
  grd.addColorStop(1, 'rgba(255,170,60,0)');
  g.fillStyle = grd; g.fillRect(0, 0, 256, 256);
  g.globalCompositeOperation = 'lighter';
  for (const [w, h] of [[256, 5], [5, 256]]) {
    const lg = g.createRadialGradient(128, 128, 0, 128, 128, 128);
    lg.addColorStop(0, 'rgba(255,240,200,0.9)'); lg.addColorStop(1, 'rgba(255,240,200,0)');
    g.fillStyle = lg; g.fillRect(128 - w / 2, 128 - h / 2, w, h);
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
  s.position.set(0, STAR_Y, 0); s.scale.setScalar(3.6);
  treeGroup.add(s);
  return s;
})();

// 树顶星点亮后的长光芒，慢慢转
const starRays = (() => {
  const c = document.createElement('canvas'); c.width = c.height = 512;
  const g = c.getContext('2d');
  g.translate(256, 256); g.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 12; k++) {
    g.save(); g.rotate((k / 12) * TAU);
    const len = k % 3 === 0 ? 250 : k % 3 === 1 ? 150 : 100, w = k % 3 === 0 ? 5 : 3;
    const lg = g.createLinearGradient(0, 0, len, 0);
    lg.addColorStop(0, 'rgba(255,236,190,0.95)'); lg.addColorStop(1, 'rgba(255,200,120,0)');
    g.fillStyle = lg; g.beginPath(); g.moveTo(0, -w); g.lineTo(len, 0); g.lineTo(0, w); g.closePath(); g.fill();
    g.restore();
  }
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0 }));
  s.position.set(0, STAR_Y, 0); s.scale.setScalar(6);
  treeGroup.add(s);
  return s;
})();

/* ---------- 雪 ---------- */
const snow = (() => {
  const p = new Float32Array(SNOW_COUNT * 3), sd = new Float32Array(SNOW_COUNT), sp = new Float32Array(SNOW_COUNT);
  for (let i = 0; i < SNOW_COUNT; i++) {
    p[i * 3] = (rand() - 0.5) * 46; p[i * 3 + 1] = (rand() - 0.5) * 28; p[i * 3 + 2] = -14 + rand() * 30;
    sd[i] = rand(); sp[i] = 0.5 + rand() * 1.1;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
  geo.setAttribute('aSpeed', new THREE.BufferAttribute(sp, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uTime: { value: 0 }, uScale: { value: 60 }, uOpacity: { value: settings.snow ? 1 : 0 } },
    vertexShader: /* glsl */`
      attribute float aSeed; attribute float aSpeed;
      uniform float uTime, uScale, uOpacity;
      varying float vAlpha;
      void main() {
        vec3 p = position;
        p.y = mod(p.y - uTime * aSpeed + 14.0, 28.0) - 14.0;
        p.x += sin(uTime * 0.5 + aSeed * 20.0) * 0.7;
        p.z += cos(uTime * 0.3 + aSeed * 11.0) * 0.5;
        vec4 mv = modelViewMatrix * vec4(p, 1.0);
        gl_Position = projectionMatrix * mv;
        float depth = -mv.z;
        gl_PointSize = min((0.6 + aSeed * 1.1) * uScale / depth, 40.0);
        vAlpha = uOpacity * (0.3 + aSeed * 0.45) * smoothstep(2.0, 8.0, depth);
      }`,
    fragmentShader: /* glsl */`
      varying float vAlpha;
      void main() {
        vec2 c = gl_PointCoord - 0.5; float d2 = dot(c, c);
        if (d2 > 0.25) discard;
        gl_FragColor = vec4(vec3(0.88, 0.94, 1.0) * exp(-d2 * 18.0) * vAlpha, 1.0);
      }`,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
  scene.add(pts);
  return mat;
})();

/* ---------- 星光拖尾 ---------- */
const trail = (() => {
  const p = new Float32Array(TRAIL_COUNT * 3), v = new Float32Array(TRAIL_COUNT * 3);
  const life = new Float32Array(TRAIL_COUNT), span = new Float32Array(TRAIL_COUNT);
  const sz = new Float32Array(TRAIL_COUNT), col = new Float32Array(TRAIL_COUNT * 3);
  const palette = ['#fff6dc', '#ffd27a', '#ffe9b0', '#ffffff', '#ffb35c', '#9fe0ff'];
  for (let i = 0; i < TRAIL_COUNT; i++) {
    tmpColor.set(palette[(rand() * palette.length) | 0]);
    col[i * 3] = tmpColor.r * 1.3; col[i * 3 + 1] = tmpColor.g * 1.3; col[i * 3 + 2] = tmpColor.b * 1.3;
    sz[i] = 1.8 + rand() * 2.8;
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aLife', new THREE.BufferAttribute(life, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 60 } },
    vertexShader: /* glsl */`
      attribute float aLife; attribute float aSize; attribute vec3 aColor;
      uniform float uScale;
      varying vec3 vColor; varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aLife > 0.0 ? min(aSize * uScale * (0.35 + 0.65 * aLife) / -mv.z, 60.0) : 0.0;
        vColor = aColor; vAlpha = aLife * aLife;
      }`,
    fragmentShader: GLOW_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
  scene.add(pts);
  let head = 0;
  return {
    mat,
    emit(at, n, spread = 0.18) {
      for (let k = 0; k < n; k++) {
        const i = head; head = (head + 1) % TRAIL_COUNT;
        p[i * 3] = at.x + gauss() * spread; p[i * 3 + 1] = at.y + gauss() * spread; p[i * 3 + 2] = at.z + gauss() * spread;
        v[i * 3] = gauss() * 0.35; v[i * 3 + 1] = gauss() * 0.35 + 0.15; v[i * 3 + 2] = gauss() * 0.35;
        life[i] = 1; span[i] = 0.7 + rand() * 1.3;
      }
    },
    update(dt) {
      for (let i = 0; i < TRAIL_COUNT; i++) {
        if (life[i] <= 0) continue;
        life[i] = Math.max(0, life[i] - dt / span[i]);
        v[i * 3 + 1] -= 0.35 * dt;
        p[i * 3] += v[i * 3] * dt; p[i * 3 + 1] += v[i * 3 + 1] * dt; p[i * 3 + 2] += v[i * 3 + 2] * dt;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aLife.needsUpdate = true;
    },
  };
})();

/* ---------- 光圈冲击波 ---------- */
const rings = (() => {
  const geo = new THREE.RingGeometry(0.85, 1, 128, 1);
  const list = [];
  for (let k = 0; k < 6; k++) {
    const mat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color() }, uAlpha: { value: 0 } },
      vertexShader: /* glsl */`
        varying float vR;
        void main() { vR = length(position.xy); gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
      fragmentShader: /* glsl */`
        uniform vec3 uColor; uniform float uAlpha; varying float vR;
        void main() { float a = smoothstep(0.85, 0.95, vR) * smoothstep(1.0, 0.95, vR); gl_FragColor = vec4(uColor * a * uAlpha, 1.0); }`,
      transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
    });
    const m = new THREE.Mesh(geo, mat);
    m.visible = false; m.frustumCulled = false;
    scene.add(m);
    list.push({ m, t: 0, dur: 1, size: 1, on: false });
  }
  let head = 0;
  return {
    spawn(at, color, size = 10, dur = 1.1) {
      if (reduceMotion) return;
      const r = list[head]; head = (head + 1) % list.length;
      r.on = true; r.t = 0; r.dur = dur; r.size = size;
      r.m.position.copy(at); r.m.material.uniforms.uColor.value.set(color); r.m.visible = true;
    },
    update(dt) {
      for (const r of list) {
        if (!r.on) continue;
        r.t += dt;
        const p = r.t / r.dur;
        if (p >= 1) { r.on = false; r.m.visible = false; continue; }
        r.m.scale.setScalar(0.2 + r.size * (1 - Math.pow(1 - p, 3)));
        r.m.quaternion.copy(camera.quaternion);
        r.m.material.uniforms.uAlpha.value = Math.pow(1 - p, 1.8) * 0.85;
      }
    },
  };
})();

/* ---------- 烟花与流星 ---------- */
const FW_COUNT = isSmall ? 5200 : 12000; // 压轴时同时开很多朵，粒子池要够大
// 烟花炸开的形状（单位大小的轮廓）
const SHAPE_POLYS = {
  star: STAR_POLY.map(([x, y]) => [x / 0.8, y / 0.8]),
  bell: [[0, 1], [0.2, 0.95], [0.33, 0.78], [0.4, 0.5], [0.44, 0.15], [0.52, -0.2], [0.68, -0.42], [0.8, -0.55], [-0.8, -0.55], [-0.68, -0.42], [-0.52, -0.2], [-0.44, 0.15], [-0.4, 0.5], [-0.33, 0.78], [-0.2, 0.95]],
  tree: [[0, 1], [0.35, 0.5], [0.18, 0.5], [0.55, 0], [0.3, 0], [0.75, -0.55], [0.12, -0.55], [0.12, -0.8], [-0.12, -0.8], [-0.12, -0.55], [-0.75, -0.55], [-0.3, 0], [-0.55, 0], [-0.18, 0.5], [-0.35, 0.5]],
};
const SHAPE_EDGES = {};
for (const [name, poly] of Object.entries(SHAPE_POLYS)) {
  const cum = [0];
  for (let k = 0; k < poly.length; k++) {
    const a = poly[k], b = poly[(k + 1) % poly.length];
    cum.push(cum[k] + Math.hypot(b[0] - a[0], b[1] - a[1]));
  }
  SHAPE_EDGES[name] = { poly, cum, total: cum[poly.length] };
}
function burstPoint(shape, out) {
  if (shape === 'snowflake') {
    const a = ((rand() * 6) | 0) * (Math.PI / 3) + Math.PI / 2;
    if (rand() < 0.6) { const l = 0.08 + rand() * 0.92; out[0] = Math.cos(a) * l; out[1] = Math.sin(a) * l; }
    else {
      const l0 = rand() < 0.5 ? 0.45 : 0.72, side = rand() < 0.5 ? -1 : 1, b = rand() * 0.34 * (1.15 - l0), d = a + side * Math.PI / 4;
      out[0] = Math.cos(a) * l0 + Math.cos(d) * b; out[1] = Math.sin(a) * l0 + Math.sin(d) * b;
    }
    out[2] = 0;
  } else if (shape === 'peony') {
    const u = rand() * 2 - 1, a = rand() * TAU, r = Math.sqrt(1 - u * u), l = 0.82 + rand() * 0.18;
    out[0] = Math.cos(a) * r * l; out[1] = u * l; out[2] = Math.sin(a) * r * l;
  } else if (shape === 'ring') {
    const a = rand() * TAU;
    out[0] = Math.cos(a); out[1] = Math.sin(a) * 0.92; out[2] = Math.sin(a) * 0.25;
  } else {
    const { poly, cum, total } = SHAPE_EDGES[shape];
    const r = rand() * total;
    let k = 0;
    while (cum[k + 1] < r) k++;
    const f = (r - cum[k]) / (cum[k + 1] - cum[k] || 1), a = poly[k], b = poly[(k + 1) % poly.length];
    out[0] = a[0] + (b[0] - a[0]) * f; out[1] = a[1] + (b[1] - a[1]) * f; out[2] = 0;
    if (shape === 'bell' && rand() < 0.1) { const t = rand() * TAU, rr = rand() * 0.12; out[0] = Math.cos(t) * rr; out[1] = -0.72 + Math.sin(t) * rr; }
    if (shape !== 'star') out[1] -= 0.08;
  }
  return out;
}
const FW_PALETTES = {
  snowflake: ['#d6ecff', '#ffffff', '#9fd4ff'],
  star: ['#ffc23d', '#fff0b0', '#ffd977'],
  bell: ['#ffc23d', '#ffe29a', '#ff2d48'],
  tree: ['#19d66c', '#8affc0', '#ffc23d'],
  peony: ['#ff2d48', '#19d66c', '#ffc23d', '#ffffff'],
  ring: ['#ff2d48', '#ff8a9a', '#ffd0d6'],
  glass: ['#cfe8ff', '#ffffff', '#a8d8ff'],
  willow: ['#ffd27a', '#ffb347', '#fff0c0'],
  gold: ['#ffe7a0', '#ffffff', '#ffc23d'],
  violet: ['#b98cff', '#6fb8ff', '#ffffff'],
  ruby: ['#ff2d48', '#ffc23d', '#fff0b0'],
  jade: ['#19d66c', '#9fffd0', '#ffffff'],
};
const fx = (() => {
  const N = FW_COUNT;
  const p = new Float32Array(N * 3), v = new Float32Array(N * 3), life = new Float32Array(N), span = new Float32Array(N);
  const sz = new Float32Array(N), col = new Float32Array(N * 3), grav = new Float32Array(N), drag = new Float32Array(N), sd = new Float32Array(N);
  for (let i = 0; i < N; i++) sd[i] = rand();
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(p, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aLife', new THREE.BufferAttribute(life, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSize', new THREE.BufferAttribute(sz, 1).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aColor', new THREE.BufferAttribute(col, 3).setUsage(THREE.DynamicDrawUsage));
  geo.setAttribute('aSeed', new THREE.BufferAttribute(sd, 1));
  const mat = new THREE.ShaderMaterial({
    uniforms: { uScale: { value: 60 }, uTime: { value: 0 }, uCrisp: { value: REC ? 1 : 0 } },
    vertexShader: /* glsl */`
      attribute float aLife; attribute float aSize; attribute vec3 aColor; attribute float aSeed;
      uniform float uScale, uTime;
      varying vec3 vColor; varying float vAlpha;
      void main() {
        vec4 mv = modelViewMatrix * vec4(position, 1.0);
        gl_Position = projectionMatrix * mv;
        gl_PointSize = aLife > 0.0 ? min(aSize * uScale * (0.4 + 0.6 * aLife) / -mv.z, 70.0) : 0.0;
        // 快熄灭时噼里啪啦地闪
        float crackle = aLife < 0.3 ? step(0.45, fract(sin(aSeed * 91.7 + uTime * 33.0) * 43758.5)) : 1.0;
        vColor = aColor; vAlpha = pow(aLife, 1.2) * crackle;
      }`,
    fragmentShader: GLOW_FRAG,
    transparent: true, depthWrite: false, blending: THREE.AdditiveBlending,
  });
  const pts = new THREE.Points(geo, mat); pts.frustumCulled = false;
  scene.add(pts);
  let head = 0, active = 0;
  const c3 = new THREE.Color(), tmp = [0, 0, 0];
  function spawn(x, y, z, vx, vy, vz, lifeS, size, hex, g, dr) {
    const i = head; head = (head + 1) % N;
    p[i * 3] = x; p[i * 3 + 1] = y; p[i * 3 + 2] = z;
    v[i * 3] = vx; v[i * 3 + 1] = vy; v[i * 3 + 2] = vz;
    life[i] = 1; span[i] = lifeS; sz[i] = size; grav[i] = g; drag[i] = dr;
    c3.set(hex); col[i * 3] = c3.r * 1.25; col[i * 3 + 1] = c3.g * 1.25; col[i * 3 + 2] = c3.b * 1.25;
    active = 2;
  }
  const meteors = [];
  const rockets = [];
  return {
    mat,
    // 烟花弹：从 from 拖着火星升到 to，到了就调 onBoom 炸开
    rocket(from, to, dur, onBoom) {
      rockets.push({ from: from.clone(), to: to.clone(), dur, t: 0, cur: new THREE.Vector3(), onBoom });
    },
    // style 'willow'：金色垂柳，飞得慢、落得久，像一大片金雨往下垂
    burst(at, shape, scale = 1, count = 0, palette = '', style = '') {
      const willow = style === 'willow';
      const n = count || (isSmall ? 260 : 440), pal = FW_PALETTES[palette || shape] || FW_PALETTES.peony;
      const rot = (rand() - 0.5) * 0.5, cr = Math.cos(rot), sr = Math.sin(rot), spd = (willow ? 4.4 : 5.4) * scale;
      for (let k = 0; k < n; k++) {
        burstPoint(shape, tmp);
        const x = tmp[0] * cr - tmp[1] * sr, y = tmp[0] * sr + tmp[1] * cr, j = 0.96 + rand() * 0.08, glitter = rand() < 0.12;
        spawn(at.x, at.y, at.z, x * spd * j + gauss() * 0.12, y * spd * j + gauss() * 0.12, tmp[2] * spd * j + gauss() * 0.25,
          willow ? 2.8 + rand() * 1.4 : 1.6 + rand() * 1.0, glitter ? 1.2 : (willow ? 1.3 : 1.8) + rand(),
          glitter ? '#ffffff' : pal[(rand() * pal.length) | 0], willow ? 2.0 : 1.1, willow ? 1.0 : 1.5);
      }
    },
    meteor() {
      const dir = rand() < 0.5 ? -1 : 1;
      meteors.push({
        start: new THREE.Vector3(-dir * (6 + rand() * 10), 5 + rand() * 4, -10 - rand() * 4),
        vel: new THREE.Vector3(dir * (11 + rand() * 6), -(4 + rand() * 3), 0),
        t: 0, dur: 0.7 + rand() * 0.4, cur: new THREE.Vector3(),
      });
    },
    update(dt, t) {
      mat.uniforms.uTime.value = t;
      for (let m = meteors.length - 1; m >= 0; m--) {
        const k = meteors[m];
        k.t += dt;
        k.cur.copy(k.start).addScaledVector(k.vel, k.t);
        for (let s2 = 0; s2 < 3; s2++) {
          spawn(k.cur.x + gauss() * 0.03, k.cur.y + gauss() * 0.03, k.cur.z, -k.vel.x * 0.03, -k.vel.y * 0.03, 0, 0.5, 1.3, '#e8f4ff', 0, 2);
        }
        spawn(k.cur.x, k.cur.y, k.cur.z, 0, 0, 0, 0.06, 2.4, '#ffffff', 0, 0);
        if (k.t > k.dur) meteors.splice(m, 1);
      }
      for (let r = rockets.length - 1; r >= 0; r--) {
        const k = rockets[r];
        k.t += dt;
        const u = Math.min(1, k.t / k.dur), e = 1 - (1 - u) * (1 - u); // 先快后慢，像真的往上冲
        k.cur.lerpVectors(k.from, k.to, e);
        for (let s2 = 0; s2 < 2; s2++) {
          spawn(k.cur.x + gauss() * 0.04, k.cur.y, k.cur.z + gauss() * 0.04, gauss() * 0.25, -0.6 - rand() * 0.6, gauss() * 0.25, 0.45 + rand() * 0.3, 1.1, '#ffd98a', 1.2, 1.5);
        }
        spawn(k.cur.x, k.cur.y, k.cur.z, 0, 0, 0, 0.05, 2.2, '#fff6dc', 0, 0);
        if (u >= 1) { rockets.splice(r, 1); k.onBoom(k.to); }
      }
      if (!active) return; // 全部熄灭后就不用再更新了
      let alive = 0;
      for (let i = 0; i < N; i++) {
        if (life[i] <= 0) continue;
        alive++;
        life[i] = Math.max(0, life[i] - dt / span[i]);
        const dk = Math.exp(-drag[i] * dt), i3 = i * 3;
        v[i3] *= dk; v[i3 + 1] = v[i3 + 1] * dk - grav[i] * dt; v[i3 + 2] *= dk;
        p[i3] += v[i3] * dt; p[i3 + 1] += v[i3 + 1] * dt; p[i3 + 2] += v[i3 + 2] * dt;
      }
      geo.attributes.position.needsUpdate = true;
      geo.attributes.aLife.needsUpdate = true;
      geo.attributes.aSize.needsUpdate = true;
      geo.attributes.aColor.needsUpdate = true;
      if (!alive) active--;
    },
  };
})();

/* =========================================================
   照片卡片
   ========================================================= */
const SCRIPT_FONT = '"Snell Roundhand","Apple Chancery","Segoe Script","Brush Script MT",cursive';
function roundRect(g, x, y, w, h, r) {
  g.beginPath(); g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r); g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r); g.arcTo(x, y, x + w, y, r); g.closePath();
}
function starPath(g, cx, cy, R, r, n = 5) {
  g.beginPath();
  for (let k = 0; k < n * 2; k++) {
    const a = -Math.PI / 2 + k * Math.PI / n, rr = k % 2 ? r : R;
    g.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr);
  }
  g.closePath();
}
function bg(g, x, y, w, h, top, bottom) {
  const grd = g.createLinearGradient(0, y, 0, y + h);
  grd.addColorStop(0, top); grd.addColorStop(1, bottom);
  g.fillStyle = grd; g.fillRect(x, y, w, h);
}
function bokeh(g, x, y, w, h, cols, n = 22, alpha = 0.5) {
  g.save(); g.globalCompositeOperation = 'lighter';
  for (let k = 0; k < n; k++) {
    const cx = x + rand() * w, cy = y + rand() * h, r = 10 + rand() * 46;
    const grd = g.createRadialGradient(cx, cy, 0, cx, cy, r);
    const col = cols[(rand() * cols.length) | 0];
    grd.addColorStop(0, col); grd.addColorStop(1, 'rgba(0,0,0,0)');
    g.globalAlpha = alpha * (0.4 + rand() * 0.6);
    g.fillStyle = grd; g.beginPath(); g.arc(cx, cy, r, 0, TAU); g.fill();
  }
  g.restore();
}
function flake(g, cx, cy, r, lw) {
  g.save(); g.translate(cx, cy); g.lineWidth = lw; g.lineCap = 'round';
  for (let k = 0; k < 6; k++) {
    g.rotate(Math.PI / 3);
    g.beginPath(); g.moveTo(0, 0); g.lineTo(0, -r);
    for (const f of [0.45, 0.72]) {
      g.moveTo(0, -r * f); g.lineTo(-r * 0.22, -r * (f + 0.18));
      g.moveTo(0, -r * f); g.lineTo(r * 0.22, -r * (f + 0.18));
    }
    g.stroke();
  }
  g.restore();
}
function sparkles(g, x, y, w, h, n, col = '#fff') {
  g.save(); g.fillStyle = col;
  for (let k = 0; k < n; k++) { g.globalAlpha = 0.4 + rand() * 0.6; starPath(g, x + rand() * w, y + rand() * h, 3 + rand() * 6, 1.2, 4); g.fill(); }
  g.restore();
}

const PAINTERS = [
  { caption: 'Let it snow', paint(g, x, y, w, h) {
    bg(g, x, y, w, h, '#1b2b55', '#0b1330');
    bokeh(g, x, y, w, h, ['rgba(140,190,255,1)', 'rgba(255,255,255,1)'], 14, 0.25);
    g.fillStyle = '#eef4ff';
    g.beginPath(); g.moveTo(x, y + h * 0.82);
    g.quadraticCurveTo(x + w * 0.3, y + h * 0.7, x + w * 0.62, y + h * 0.8);
    g.quadraticCurveTo(x + w * 0.85, y + h * 0.86, x + w, y + h * 0.76);
    g.lineTo(x + w, y + h); g.lineTo(x, y + h); g.fill();
    g.strokeStyle = '#ffffff';
    flake(g, x + w * 0.5, y + h * 0.4, w * 0.2, 7);
    flake(g, x + w * 0.2, y + h * 0.22, w * 0.07, 3.5);
    flake(g, x + w * 0.82, y + h * 0.3, w * 0.09, 4);
    flake(g, x + w * 0.78, y + h * 0.6, w * 0.05, 3);
    flake(g, x + w * 0.16, y + h * 0.58, w * 0.05, 3);
  } },
  { caption: 'Ho Ho Ho', paint(g, x, y, w, h) {
    bg(g, x, y, w, h, '#a3172b', '#5b0a17');
    bokeh(g, x, y, w, h, ['rgba(255,200,120,1)', 'rgba(255,120,120,1)'], 16, 0.3);
    const bx = x + w * 0.24, by = y + h * 0.42, bw = w * 0.52, bh = h * 0.38;
    g.fillStyle = '#1e7a4a'; g.fillRect(bx, by, bw, bh);
    g.fillStyle = '#25965b'; g.fillRect(bx - 10, by - 34, bw + 20, 40);
    g.fillStyle = '#f3c66b'; g.fillRect(bx + bw / 2 - 16, by - 34, 32, bh + 34);
    g.fillStyle = '#f3c66b';
    for (const s of [-1, 1]) {
      g.beginPath(); g.ellipse(x + w / 2 + s * 44, by - 54, 46, 24, s * 0.5, 0, TAU); g.fill();
    }
    g.fillStyle = '#d9a64a'; g.beginPath(); g.arc(x + w / 2, by - 40, 16, 0, TAU); g.fill();
    sparkles(g, x, y, w, h * 0.35, 14, '#ffe6a8');
  } },
  { caption: 'Merry Christmas', paint(g, x, y, w, h) {
    bg(g, x, y, w, h, '#0f3b2b', '#06170f');
    bokeh(g, x, y, w, h, ['rgba(255,210,120,1)', 'rgba(120,255,180,1)'], 18, 0.22);
    const cx = x + w / 2;
    for (let k = 0; k < 3; k++) {
      const top = y + h * (0.2 + k * 0.17), bot = top + h * 0.3, half = w * (0.17 + k * 0.08);
      const grd = g.createLinearGradient(0, top, 0, bot);
      grd.addColorStop(0, '#36c27c'); grd.addColorStop(1, '#137345');
      g.fillStyle = grd; g.beginPath(); g.moveTo(cx, top); g.lineTo(cx + half, bot); g.lineTo(cx - half, bot); g.fill();
    }
    g.fillStyle = '#6b3b1c'; g.fillRect(cx - 18, y + h * 0.84, 36, h * 0.09);
    g.fillStyle = '#ffd36b'; starPath(g, cx, y + h * 0.17, 30, 13); g.fill();
    for (let k = 0; k < 16; k++) {
      const yy = y + h * (0.32 + rand() * 0.48), spread = (yy - y - h * 0.2) / (h * 0.64) * w * 0.3;
      g.fillStyle = ['#ff3b52', '#ffc247', '#7fd0ff', '#ffffff'][k % 4];
      g.beginPath(); g.arc(cx + (rand() - 0.5) * spread * 1.5, yy, 6, 0, TAU); g.fill();
    }
  } },
  { caption: 'Warm wishes', paint(g, x, y, w, h) {
    bg(g, x, y, w, h, '#3a1d0c', '#140904');
    bokeh(g, x, y, w, h, ['rgba(255,190,90,1)', 'rgba(255,150,60,1)', 'rgba(255,230,170,1)'], 34, 0.55);
    const cx = x + w / 2, cy = y + h * 0.55;
    const grd = g.createRadialGradient(cx, cy - 70, 0, cx, cy - 70, 130);
    grd.addColorStop(0, 'rgba(255,220,140,0.9)'); grd.addColorStop(1, 'rgba(255,160,60,0)');
    g.fillStyle = grd; g.fillRect(x, y, w, h);
    g.fillStyle = '#f6ecd8'; roundRect(g, cx - 34, cy - 20, 68, 150, 8); g.fill();
    g.fillStyle = '#ffb648'; g.beginPath();
    g.moveTo(cx, cy - 92); g.quadraticCurveTo(cx + 22, cy - 50, cx, cy - 28); g.quadraticCurveTo(cx - 22, cy - 50, cx, cy - 92); g.fill();
    g.fillStyle = '#fff3cf'; g.beginPath(); g.ellipse(cx, cy - 46, 7, 14, 0, 0, TAU); g.fill();
  } },
  { caption: 'Hello 2026', paint(g, x, y, w, h) {
    bg(g, x, y, w, h, '#101a3c', '#050915');
    sparkles(g, x, y, w, h, 40, '#ffe6a8');
    g.save();
    const grd = g.createLinearGradient(0, y + h * 0.3, 0, y + h * 0.65);
    grd.addColorStop(0, '#ffe8a8'); grd.addColorStop(1, '#d99a3a');
    g.fillStyle = grd; g.font = `italic 700 ${Math.round(w * 0.3)}px Georgia, serif`;
    g.textAlign = 'center'; g.textBaseline = 'middle';
    g.shadowColor = 'rgba(255,200,100,0.7)'; g.shadowBlur = 30;
    g.fillText('2026', x + w / 2, y + h * 0.5);
    g.restore();
  } },
  { caption: 'Jingle bells', paint(g, x, y, w, h) {
    bg(g, x, y, w, h, '#2a0f2e', '#12061a');
    bokeh(g, x, y, w, h, ['rgba(255,120,180,1)', 'rgba(255,210,120,1)'], 18, 0.3);
    const drawBell = (cx, top, s, rot) => {
      g.save(); g.translate(cx, top); g.rotate(rot); g.scale(s, s);
      const grd = g.createLinearGradient(-90, 0, 90, 0);
      grd.addColorStop(0, '#b87a24'); grd.addColorStop(0.45, '#ffe08a'); grd.addColorStop(1, '#a86a1c');
      g.fillStyle = grd; g.beginPath(); g.moveTo(0, 0);
      g.bezierCurveTo(70, 0, 62, 110, 100, 150); g.lineTo(-100, 150); g.bezierCurveTo(-62, 110, -70, 0, 0, 0); g.fill();
      g.fillStyle = '#c98b2e'; g.beginPath(); g.ellipse(0, 152, 102, 14, 0, 0, TAU); g.fill();
      g.fillStyle = '#8a5a18'; g.beginPath(); g.arc(0, 168, 16, 0, TAU); g.fill();
      g.restore();
    };
    drawBell(x + w * 0.38, y + h * 0.3, 0.9, -0.25);
    drawBell(x + w * 0.64, y + h * 0.33, 0.8, 0.22);
    g.fillStyle = '#e0334b';
    for (const s of [-1, 1]) { g.beginPath(); g.ellipse(x + w * 0.51 + s * 34, y + h * 0.26, 38, 18, s * 0.4, 0, TAU); g.fill(); }
    g.beginPath(); g.arc(x + w * 0.51, y + h * 0.27, 13, 0, TAU); g.fill();
  } },
  { caption: 'Silent night', paint(g, x, y, w, h) {
    bg(g, x, y, w, h, '#0c1838', '#1d2f5c');
    sparkles(g, x, y, w, h * 0.6, 34);
    g.fillStyle = '#fff2c4'; g.beginPath(); g.arc(x + w * 0.7, y + h * 0.26, 52, 0, TAU); g.fill();
    g.fillStyle = '#0f1c40'; g.beginPath(); g.arc(x + w * 0.66, y + h * 0.23, 46, 0, TAU); g.fill();
    g.fillStyle = '#08112a';
    const houses = [[0.04, 0.7, 0.2], [0.22, 0.64, 0.17], [0.4, 0.72, 0.22], [0.64, 0.66, 0.18], [0.82, 0.71, 0.2]];
    for (const [hx, hy, hw] of houses) {
      g.fillRect(x + w * hx, y + h * hy, w * hw, h);
      g.beginPath(); g.moveTo(x + w * hx - 8, y + h * hy); g.lineTo(x + w * (hx + hw / 2), y + h * (hy - 0.09)); g.lineTo(x + w * (hx + hw) + 8, y + h * hy); g.fill();
    }
    g.fillStyle = '#ffd27a';
    for (const [hx, hy, hw] of houses) { g.fillRect(x + w * (hx + hw * 0.3), y + h * (hy + 0.06), 14, 16); g.fillRect(x + w * (hx + hw * 0.6), y + h * (hy + 0.06), 14, 16); }
    g.fillStyle = '#eef4ff'; g.fillRect(x, y + h * 0.9, w, h * 0.1);
  } },
  { caption: 'For you', paint(g, x, y, w, h) {
    bg(g, x, y, w, h, '#0d2a33', '#06141a');
    bokeh(g, x, y, w, h, ['rgba(255,80,100,1)', 'rgba(255,200,90,1)', 'rgba(90,220,160,1)', 'rgba(120,190,255,1)'], 40, 0.55);
    g.strokeStyle = 'rgba(255,255,255,0.85)';
    flake(g, x + w * 0.5, y + h * 0.5, w * 0.12, 5);
  } },
];
const PHOTO_CAPTIONS = ['Merry Christmas', 'With love', 'Best wishes', 'Happy holidays'];

function makeCardTexture(paint, caption) {
  const W = 512, H = 640, c = document.createElement('canvas'); c.width = W; c.height = H;
  const g = c.getContext('2d');
  // 黑底卡片 + 金色霓虹边框，和霓虹树一个风格
  g.fillStyle = '#07070d'; roundRect(g, 0, 0, W, H, 22); g.fill();
  g.save(); roundRect(g, 30, 30, 452, 452, 8); g.clip(); paint(g, 30, 30, 452, 452); g.restore();
  g.save(); g.shadowColor = 'rgba(255,201,77,0.95)'; g.shadowBlur = 22;
  g.strokeStyle = '#ffd77a'; g.lineWidth = 7; roundRect(g, 12, 12, W - 24, H - 24, 18); g.stroke(); g.stroke(); g.restore();
  g.shadowColor = 'rgba(255,46,99,0.9)'; g.shadowBlur = 16;
  g.fillStyle = '#ff7fa3'; g.textAlign = 'center'; g.textBaseline = 'middle';
  let s = 54; g.font = `${s}px ${SCRIPT_FONT}`;
  while (g.measureText(caption).width > 440 && s > 24) { s -= 3; g.font = `${s}px ${SCRIPT_FONT}`; }
  g.fillText(caption, W / 2, 566); g.shadowBlur = 0;
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.anisotropy = renderer.capabilities.getMaxAnisotropy();
  return tex;
}
function photoPainter(bmp) {
  return (g, x, y, w, h) => {
    const s = Math.max(w / bmp.width, h / bmp.height);
    const dw = bmp.width * s, dh = bmp.height * s;
    g.drawImage(bmp, x + (w - dw) / 2, y + (h - dh) / 2, dw, dh);
  };
}

const cardGeo = new THREE.PlaneGeometry(1.2, 1.5);
const userPhotos = [];
let cards = [];
let focused = null;

function rebuildCards() {
  for (const c of cards) { cardScene.remove(c.mesh); c.mesh.material.map.dispose(); c.mesh.material.dispose(); }
  focused = null;
  const sources = [
    ...userPhotos.map((bmp, i) => ({ paint: photoPainter(bmp), caption: PHOTO_CAPTIONS[i % PHOTO_CAPTIONS.length] })),
    ...PAINTERS,
  ].slice(0, Math.max(8, Math.min(14, userPhotos.length)));
  const n = sources.length;
  cards = sources.map((src, j) => {
    const mat = new THREE.MeshBasicMaterial({ map: makeCardTexture(src.paint, src.caption), transparent: true, opacity: 0, side: THREE.DoubleSide, toneMapped: false });
    const mesh = new THREE.Mesh(cardGeo, mat);
    cardScene.add(mesh);
    const h = 0.12 + 0.64 * ((j + 0.5) / n);
    const a = j * 2.39996;
    const R = treeRadius(h) + 0.3;
    const tree = new THREE.Vector3(Math.cos(a) * R, TREE_BOTTOM + h * TREE_H, Math.sin(a) * R);
    return {
      mesh, tree,
      r: 5.4 + (j % 2) * 1.4 + rand() * 0.6, a: (j / n) * TAU + rand() * 0.3, y: ((j * 0.618) % 1 - 0.5) * 5,
      pos: tree.clone(), scale: 0.01, phase: rand() * TAU, flip: 0,
    };
  });
}
rebuildCards();

/* ---------- 自己的照片：存在这台电脑的浏览器里，下次打开还在 ---------- */
const MAX_PHOTOS = 14;
const photoBlobs = []; // 和 userPhotos 一一对应：缩小后的 JPG，用来保存
const PHOTO_DB = 'xmas-gesture-tree', PHOTO_STORE = 'photos';
function openPhotoDB() {
  return new Promise((resolve, reject) => {
    if (!window.indexedDB) { reject(new Error('浏览器不支持本地保存')); return; }
    const req = indexedDB.open(PHOTO_DB, 1);
    req.onupgradeneeded = () => req.result.createObjectStore(PHOTO_STORE, { autoIncrement: true });
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}
async function savePhotos() {
  const db = await openPhotoDB();
  await new Promise((resolve, reject) => {
    const tx = db.transaction(PHOTO_STORE, 'readwrite'), st = tx.objectStore(PHOTO_STORE);
    st.clear();
    photoBlobs.forEach((b) => st.add(b));
    tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); tx.onabort = () => reject(tx.error);
  });
  db.close();
}
async function loadSavedPhotos() {
  try {
    const db = await openPhotoDB();
    const blobs = await new Promise((resolve, reject) => {
      const req = db.transaction(PHOTO_STORE, 'readonly').objectStore(PHOTO_STORE).getAll();
      req.onsuccess = () => resolve(req.result || []); req.onerror = () => reject(req.error);
    });
    db.close();
    for (const b of blobs.slice(-MAX_PHOTOS)) {
      try { userPhotos.push(await createImageBitmap(b)); photoBlobs.push(b); } catch { /* 坏掉的跳过 */ }
    }
    if (userPhotos.length) rebuildCards();
  } catch (e) { noteProblem('读取保存的照片失败：' + ((e && e.message) || e)); }
  updatePhotoNotes();
}
// 照片只用来贴在卡片上，缩到最长边 1024 像素再存，省空间
async function shrinkPhoto(file) {
  const src = await createImageBitmap(file);
  const k = Math.min(1, 1024 / Math.max(src.width, src.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(src.width * k)); c.height = Math.max(1, Math.round(src.height * k));
  c.getContext('2d').drawImage(src, 0, 0, c.width, c.height);
  if (src.close) src.close();
  const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.88));
  return { blob, bmp: await createImageBitmap(c) };
}
async function addPhotos(fileList) {
  const files = [...fileList].filter((f) => f.type.startsWith('image/') || /\.(heic|heif)$/i.test(f.name));
  if (!files.length) return;
  let failed = 0;
  for (const f of files) {
    try {
      const { blob, bmp } = await shrinkPhoto(f);
      userPhotos.push(bmp); photoBlobs.push(blob);
    } catch { failed++; }
  }
  const dropped = Math.max(0, userPhotos.length - MAX_PHOTOS);
  userPhotos.splice(0, dropped); photoBlobs.splice(0, dropped);
  rebuildCards();
  photoIdx = -1; // 点赞从第一张自己的照片开始抽
  const ok = files.length - failed;
  let saved = true;
  try { await savePhotos(); } catch (e) { saved = false; noteProblem('保存照片失败：' + ((e && e.message) || e)); }
  updatePhotoNotes();
  if (ok) toast(`加了 ${ok} 张照片，已经挂到树上了。` + (saved ? '下次打开还在。' : '这次能用，但没存住，下次要重新选。') + (dropped ? `最多放 ${MAX_PHOTOS} 张，最早的 ${dropped} 张换掉了。` : ''), 4500);
  if (failed) toast(`有 ${failed} 张图片读不出来。HEIC 格式请先导出成 JPG 或 PNG。`, 5000);
}
async function clearPhotos() {
  userPhotos.length = 0; photoBlobs.length = 0; photoIdx = -1;
  rebuildCards();
  try { await savePhotos(); } catch { /* 没存过就算了 */ }
  updatePhotoNotes();
}
// 开场卡片上显示选了几张
function updatePhotoNotes() {
  const note = document.getElementById('introPhotosNote'), btn = document.getElementById('btnIntroPhotosLabel');
  if (!note) return;
  const n = userPhotos.length;
  note.textContent = n ? `已选 ${n} 张，打开后会挂到树上${n < 8 ? `，不够 8 张的用默认卡片补上` : ''}。` : '不选的话先用默认卡片。最多 14 张。';
  if (btn) btn.textContent = n ? '再加几张' : '选自己的照片';
}

/* =========================================================
   声音：只有手势和动效的音效，没有背景音乐
   ========================================================= */
const NOTE = { A6: 1760, E7: 2637.02, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, G2: 98, C3: 130.81, D3: 146.83, F3: 174.61, G3: 196, C6: 1046.5, E6: 1318.5, G6: 1568, C7: 2093, A5: 880, D6: 1174.7 };

const sound = {
  ctx: null, on: false,
  init() {
    if (this.ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    const ctx = this.ctx = new AC();
    const master = ctx.createGain(); master.gain.value = 0.6;
    const comp = ctx.createDynamicsCompressor();
    master.connect(comp); comp.connect(ctx.destination);
    const bus = ctx.createGain(); bus.connect(master);
    const delay = ctx.createDelay(1); delay.delayTime.value = 0.27;
    const fb = ctx.createGain(); fb.gain.value = 0.28;
    const wet = ctx.createGain(); wet.gain.value = 0.3;
    bus.connect(delay); delay.connect(fb); fb.connect(delay); delay.connect(wet); wet.connect(master);
    this.sfx = ctx.createGain(); this.sfx.gain.value = 0.7; this.sfx.connect(bus);
    const len = ctx.sampleRate;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0); for (let i = 0; i < len; i++) d[i] = rand() * 2 - 1;
    return true;
  },
  bell(freq, t, dur, vol, dest) {
    const ctx = this.ctx;
    [[1, 1], [2, 0.32], [3.01, 0.12], [4.2, 0.05]].forEach(([mul, g]) => {
      const o = ctx.createOscillator(); o.type = 'sine'; o.frequency.value = freq * mul;
      const env = ctx.createGain();
      env.gain.setValueAtTime(0.0001, t);
      env.gain.exponentialRampToValueAtTime(vol * g, t + 0.006);
      env.gain.exponentialRampToValueAtTime(0.0001, t + dur / (mul > 1 ? mul * 0.8 : 1));
      o.connect(env); env.connect(dest);
      o.start(t); o.stop(t + dur + 0.05);
    });
  },
  setOn(on) {
    if (on && !this.init()) return;
    this.on = on;
    if (on) this.ctx.resume();
    $('#btnSound').setAttribute('aria-pressed', String(on));
    $('#soundLabel').textContent = on ? '声音开' : '声音关';
  },
  noiseHit(t, dur, vol, type, f0, f1, q = 1) {
    const ctx = this.ctx, src = ctx.createBufferSource(); src.buffer = this.noise; src.loop = true; // 噪声只有 1 秒，长音要循环
    const f = ctx.createBiquadFilter(); f.type = type; f.Q.value = q;
    f.frequency.setValueAtTime(f0, t);
    if (f1) f.frequency.exponentialRampToValueAtTime(f1, t + dur);
    const env = ctx.createGain();
    env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(vol, t + 0.012); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    src.connect(f); f.connect(env); env.connect(this.sfx); src.start(t); src.stop(t + dur + 0.05);
  },
  sweep(t, f0, f1, dur, vol, type = 'sine') {
    const ctx = this.ctx, o = ctx.createOscillator(), env = ctx.createGain();
    o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur);
    env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(vol, t + 0.03); env.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(env); env.connect(this.sfx); o.start(t); o.stop(t + dur + 0.05);
  },
  // 张开手掌时把蓄力的嗡鸣立刻收掉
  stopCharge() {
    const env = this.chargeEnv; this.chargeEnv = null;
    if (!env || !this.ctx) return;
    const t = this.ctx.currentTime;
    env.gain.cancelScheduledValues(t); env.gain.setValueAtTime(Math.max(env.gain.value, 0.0001), t); env.gain.exponentialRampToValueAtTime(0.0001, t + 0.15);
  },
  play(kind, arg = 0) {
    if (!this.on || !this.ctx) return;
    const t = this.ctx.currentTime;
    const up = (notes, gap, dur, vol, t0 = t) => notes.forEach((n, k) => this.bell(NOTE[n], t0 + k * gap, dur, vol, this.sfx));
    if (kind === 'form') { this.noiseHit(t, 1.1, 0.12, 'bandpass', 4000, 300, 0.9); up(['C5', 'G5', 'C6'], 0.12, 2.2, 0.07, t + 0.5); return; }
    if (kind === 'light') { const sc = ['C5', 'D5', 'E5', 'G5', 'A5', 'C6', 'D6', 'E6', 'G6', 'A6']; this.bell(NOTE[sc[Math.min(arg, 9)]], t, 1.6, 0.1, this.sfx); return; }
    if (kind === 'ignite') { up(['C6', 'E6', 'G6', 'C7', 'E7'], 0.05, 2.6, 0.11); this.noiseHit(t, 1.4, 0.06, 'highpass', 6000, 0, 0.7); return; }
    if (kind === 'charge') { // 蓄力：越来越高、越来越响的嗡鸣，加上越来越密的叮叮声
      const ctx = this.ctx, o = ctx.createOscillator(), o2 = ctx.createOscillator(), lp = ctx.createBiquadFilter(), env = ctx.createGain();
      o.type = 'sawtooth'; o2.type = 'sine';
      o.frequency.setValueAtTime(70, t); o.frequency.exponentialRampToValueAtTime(260, t + 1.5);
      o2.frequency.setValueAtTime(140, t); o2.frequency.exponentialRampToValueAtTime(880, t + 1.5);
      lp.type = 'lowpass'; lp.frequency.setValueAtTime(300, t); lp.frequency.exponentialRampToValueAtTime(3200, t + 1.5);
      env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.2, t + 1.4);
      env.gain.exponentialRampToValueAtTime(0.07, t + 4); env.gain.exponentialRampToValueAtTime(0.0001, t + 8.5);
      o.connect(lp); o2.connect(lp); lp.connect(env); env.connect(this.sfx);
      o.start(t); o2.start(t); o.stop(t + 8.6); o2.stop(t + 8.6);
      this.chargeEnv = env;
      const ns = ['C6', 'E6', 'G6', 'C7'];
      for (let k = 0; k < 12; k++) this.bell(NOTE[ns[k % 4]], t + 1.4 * Math.sqrt(k / 12), 0.5, 0.03 + 0.004 * k, this.sfx);
      return;
    }
    if (kind === 'launch') { // arg：升空要多久
      const d = arg || 1;
      this.sweep(t, 520, 2400, d, 0.07, 'triangle');              // 往上蹿的哨声
      this.noiseHit(t, d, 0.14, 'bandpass', 900, 4200, 0.9);      // 尾焰的呼呼声
      return;
    }
    if (kind === 'boom') { // arg：力度，1 是普通，大金柳收尾更响
      const v = Math.min(1.3, arg || 1);
      this.sweep(t, 170, 30, 1.0, 0.95 * v);                       // 低沉的「咚」
      this.noiseHit(t, 1.8, 0.7 * v, 'lowpass', 2400, 80, 0.8);    // 炸开的「轰」，慢慢散去
      this.noiseHit(t, 0.18, 0.45 * v, 'highpass', 2000, 0, 0.7);  // 爆点的「啪」
      const pops = Math.round(26 * v);
      for (let k = 0; k < pops; k++) this.noiseHit(t + 0.35 + rand() * 1.5, 0.025 + rand() * 0.03, 0.12 + rand() * 0.14, 'highpass', 3000 + rand() * 3500, 0, 0.6); // 噼里啪啦
      return;
    }
    if (kind === 'heart') {
      const ns = ['E6', 'G6', 'A6', 'C7', 'E7'];
      for (let k = 0; k < 12; k++) this.bell(NOTE[ns[(rand() * ns.length) | 0]], t + k * 0.045 + rand() * 0.02, 0.35, 0.05, this.sfx);
      up(['C6', 'E6', 'G6'], 0.02, 2.2, 0.08, t + 0.55);
      return;
    }
    if (kind === 'globe') { this.bell(1760, t, 2.8, 0.1, this.sfx); this.bell(2637, t + 0.08, 2.4, 0.07, this.sfx); return; }
    if (kind === 'shatter') { this.noiseHit(t, 0.7, 0.3, 'highpass', 2500, 0, 0.6); for (let k = 0; k < 16; k++) this.bell(2000 + rand() * 3500, t + rand() * 0.35, 0.4, 0.04, this.sfx); return; }
    if (kind === 'dust') { up(['G6', 'E6', 'C6', 'G5'], 0.12, 1.6, 0.06); return; }
    if (kind === 'tree') ['C6', 'E6', 'G6', 'C7'].forEach((n, k) => this.bell(NOTE[n], t + k * 0.07, 1.4, 0.12, this.sfx));
    else if (kind === 'text') ['G5', 'C6', 'E6', 'G6'].forEach((n, k) => this.bell(NOTE[n], t + k * 0.03, 1.8, 0.09, this.sfx));
    else if (kind === 'grab') this.bell(NOTE.G6, t, 0.5, 0.1, this.sfx);
    else if (kind === 'scatter') {
      const src = this.ctx.createBufferSource(); src.buffer = this.noise;
      const bp = this.ctx.createBiquadFilter(); bp.type = 'bandpass'; bp.Q.value = 1.2;
      bp.frequency.setValueAtTime(500, t); bp.frequency.exponentialRampToValueAtTime(5000, t + 0.6);
      const env = this.ctx.createGain();
      env.gain.setValueAtTime(0.0001, t); env.gain.exponentialRampToValueAtTime(0.22, t + 0.08); env.gain.exponentialRampToValueAtTime(0.0001, t + 0.8);
      src.connect(bp); bp.connect(env); env.connect(this.sfx); src.start(t); src.stop(t + 0.85);
      const pent = ['C6', 'D6', 'E6', 'G6', 'A5', 'C7'];
      for (let k = 0; k < 7; k++) this.bell(NOTE[pent[(rand() * pent.length) | 0]], t + 0.05 + k * 0.06, 0.9, 0.05, this.sfx);
    }
  },
};

/* =========================================================
   状态与交互
   ========================================================= */
let mode = 'dust';
let inputMode = 'none'; // none | camera | mouse
// 开场：dust 星尘 → dark 树刚聚好 → lighting 自动从下往上点灯 → lit 自由玩
let stage = 'dust';
let modeT0 = 0;           // 当前形态开始的时间（秒），成形动画按它算
let litLevel = -0.2, lightT0 = 0, lightNote = 0, starIgnited = false, darkSince = 0;
let dustW = 1, starOn = 0, starFlash = 0, cardsOn = 0, globeW = 0, heartW = 0;
let flash = 0, bloomPulse = 0, shakeAmp = 0, cineLookY = -0.4, cineDolly = 0, nextMeteor = Infinity;
// 水晶球：世界坐标里的球心、半径、晃动程度、里面小树的转角
const gC = new THREE.Vector3(0, -0.3, 0);
let gR = 3.8, gShake = 0, gSpin = 0, manualShake = 0;
let theta = 0, spinVel = AUTO_SPIN;
let treeW = 0, dimV = 1;
let camX = 0, camY = 0, zoomWheel = 0;

const MODE_INFO = {
  tree: { g: '✊ 握拳', key: '按 1', big: '圣诞树' },
  scatter: { g: '🖐️ 张开手掌', key: '按 2', big: '散成照片' },
  heart: { g: '✌️ 比耶', key: '按 3', big: '心形' },
  globe: { g: '👌 OK', key: '按 4', big: '水晶球' },
};
const RING_COLOR = { tree: '#ffd98a', scatter: '#cfe3ff', heart: '#ff8fb0', globe: '#bfe3ff' };

function setMode(m, quiet) {
  if (m === mode) return;
  if (mode === 'globe') burstGlobe(); // 离开水晶球时，球「碎开」再变成下一个形态
  mode = m;
  modeT0 = performance.now() / 1000;
  if (m === 'heart' || m === 'globe') spinVel = 0;
  if (m === 'scatter' || m === 'dust') {
    for (let i = 0; i < COUNT; i++) {
      const i3 = i * 3, x = pos[i3], y = pos[i3 + 1], z = pos[i3 + 2];
      const len = Math.hypot(x, y, z) || 1, f = (m === 'dust' ? 1 : 3) + rand() * (m === 'dust' ? 3 : 7);
      vel[i3] += (x / len) * f; vel[i3 + 1] += (y / len) * f; vel[i3 + 2] += (z / len) * f;
    }
  } else if (m === 'tree') {
    for (let i = 0; i < COUNT; i++) {
      const i3 = i * 3;
      vel[i3] += -pos[i3 + 2] * 0.6; vel[i3 + 2] += pos[i3] * 0.6;
    }
  }
  if (m === 'globe') releaseCard();
  // 每次变形都从中心荡开一圈光
  if (RING_COLOR[m] && stage !== 'dust') {
    const at = m === 'heart' ? tmpV.set(0, HEART_CY, 0) : m === 'globe' ? gC : tmpV.set(0, 0, 0);
    rings.spawn(at, RING_COLOR[m], m === 'scatter' ? 14 : 9, 1.2);
    bloomPulse = Math.max(bloomPulse, 0.25);
  }
  if (!quiet && MODE_INFO[m]) {
    const info = MODE_INFO[m];
    showBanner(inputMode === 'camera' ? info.g : info.key, info.big);
    sound.play(m);
  }
  updateChips();
}

/* ---------- 开场：星尘 → 握拳蓄力成能量球 → 张开手掌炸开成圣诞树 → 自动点灯 ---------- */
const STAGE_HINT = {
  dust: { cam: '✊ 握拳蓄力，再张开手掌', mouse: '点「握拳」或按 1，让圣诞树出现',
    camTip: '先握拳蓄力，再张开手掌放出圣诞树。', mouseTip: '先点「握拳」或按 1，让圣诞树出现。' },
  charge: { cam: '🖐️ 张开手掌，放出圣诞树', mouse: '蓄力中…', camTip: '张开手掌，放出圣诞树。', mouseTip: '蓄力中…' },
};
const ORB_Y = 0.3, ORB_R = 1.5;
let chargeT0 = 0, chargeLevel = 0, orbW = 0, nextChargeRing = 0, releaseTimer = 0;
// 握拳：星尘旋转着吸进中间，聚成一颗越来越亮的能量球
function startCharge() {
  if (stage !== 'dust') return;
  stage = 'charge'; chargeT0 = performance.now() / 1000; chargeLevel = 0; nextChargeRing = 0;
  setMode('orb', true);
  sound.play('charge');
  refreshStageHint();
  updateChips();
}
// 张开手掌：能量球炸开，粒子从下往上旋成圣诞树。蓄力不到半秒就等到半秒再炸
function releaseCharge() {
  if (stage !== 'charge' || releaseTimer) return;
  const wait = 0.5 - (performance.now() / 1000 - chargeT0);
  if (wait > 0) { releaseTimer = setTimeout(() => { releaseTimer = 0; releaseCharge(); }, wait * 1000); return; }
  const power = 0.6 + 0.6 * chargeLevel;
  for (let i = 0; i < COUNT; i++) {
    const i3 = i * 3, dx = pos[i3], dy = pos[i3 + 1] - ORB_Y, dz = pos[i3 + 2];
    const len = Math.hypot(dx, dy, dz) || 1, f = (7 + rand() * 9) * power;
    vel[i3] += (dx / len) * f; vel[i3 + 1] += (dy / len) * f + 2; vel[i3 + 2] += (dz / len) * f;
  }
  flash = 0.9; bloomPulse = 1.4; shakeAmp = Math.max(shakeAmp, 0.55);
  rings.spawn(tmpV.set(0, ORB_Y, 0), '#ffffff', 18, 1.2);
  rings.spawn(tmpV.set(0, ORB_Y, 0), '#ffd98a', 12, 1.5);
  sound.stopCharge();
  sound.play('boom', 1.3);
  formTree();
}
const stageHintEl = $('#stageHint'), stageHintText = $('#stageHintText');
function refreshStageHint() {
  const h = STAGE_HINT[stage];
  if (!h || inputMode === 'none') { stageHintEl.hidden = true; return; }
  stageHintText.textContent = inputMode === 'mouse' ? h.mouse : h.cam;
  stageHintEl.hidden = false;
}
let lastStageTip = -Infinity;
function hintStage() {
  const h = STAGE_HINT[stage], now = performance.now();
  if (!h || now - lastStageTip < 2500) return;
  lastStageTip = now;
  toast(inputMode === 'mouse' ? h.mouseTip : h.camTip, 2600);
  stageHintEl.classList.remove('nudge'); void stageHintEl.offsetWidth; stageHintEl.classList.add('nudge');
}
// 手势、按钮、键盘想切换形态时都走这里：开场时先要握拳，点灯时等它点完
function requestMode(m) {
  if (stage === 'dust') { if (m === 'tree') startCharge(); else hintStage(); return; }
  if (stage === 'charge') { if (m === 'scatter') releaseCharge(); return; }
  if (stage !== 'lit') return;
  setMode(m);
}
function formTree() {
  if (stage !== 'dust' && stage !== 'charge') return;
  stage = 'dark'; darkSince = performance.now() / 1000;
  setMode('tree', true);
  showBanner(inputMode === 'camera' ? '🖐️ 张开手掌' : '按 1', '圣诞树出现了');
  sound.play('form');
  stageHintEl.hidden = true;
  updateChips();
}
// 树聚好后自动点灯（主循环里到点调用）
function startLighting() {
  if (stage !== 'dark') return;
  stage = 'lighting';
  lightT0 = performance.now() / 1000; lightNote = 0; litLevel = -0.08;
  if (mode !== 'tree') setMode('tree', true);
  updateChips();
}
function igniteStar() {
  starIgnited = true; starFlash = 1; flash = 0.5; bloomPulse = 0.9; shakeAmp = Math.max(shakeAmp, 0.18);
  rings.spawn(tmpV.set(0, STAR_Y, 0), '#ffd98a', 9, 1.3);
  rings.spawn(tmpV.set(0, STAR_Y, 0), '#ffffff', 5, 0.9);
  sound.play('ignite');
}
function finishLighting() {
  stage = 'lit'; litLevel = 1.3;
  showBanner('🎄 Merry Christmas', '圣诞树点亮啦');
  setTimeout(() => {
    if (stage === 'lit') toast(inputMode === 'camera' ? '试试：张开手掌、伸出食指、比耶、比 OK、点赞。' : '按 2、3、4、5 试试，移动鼠标会拖出星光。', 6000);
  }, 1700);
  nextMeteor = performance.now() / 1000 + 4;
  // 点亮后两边各放一朵烟花庆祝
  setTimeout(() => launchFirework(-1, 'peony', 1.1), 200);
  setTimeout(() => launchFirework(1, 'willow', 1.1), 450);
  updateChips();
}
// 重新开场：回到星尘，方便录第二遍
function restartOpening() {
  releaseCard();
  clearTimeout(releaseTimer); releaseTimer = 0; sound.stopCharge();
  stage = 'dust'; starIgnited = false; litLevel = -0.2; nextMeteor = Infinity;
  setMode('dust', true);
  sound.play('dust');
  refreshStageHint();
  banner.classList.remove('show');
  updateChips();
}
// 画面出错自动刷新后，直接跳过开场
function skipOpening() {
  stage = 'lit'; litLevel = 1.3; starIgnited = true; dustW = 0; starOn = 1; cardsOn = 1;
  setMode('tree', true);
  stageHintEl.hidden = true;
  nextMeteor = performance.now() / 1000 + 4;
  updateChips();
}

const banner = $('#banner');
let bannerTimer = 0;
function showBanner(eyebrow, big) {
  $('#bannerEyebrow').textContent = eyebrow;
  $('#bannerBig').textContent = big;
  banner.classList.add('show');
  clearTimeout(bannerTimer);
  bannerTimer = setTimeout(() => banner.classList.remove('show'), 1800);
}
const toastEl = $('#toast');
let toastTimer = 0;
function toast(msg, ms = 3200) {
  toastEl.textContent = msg;
  toastEl.classList.add('show');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toastEl.classList.remove('show'), ms);
}

// 七个手势：四个切换形态，食指画星光，点赞抽照片，比六放烟花
const MODE_OF_GESTURE = { fist: 'tree', open: 'scatter', victory: 'heart', ok: 'globe' };
const STAGE_OPEN = { dust: ['fist', 'point'], charge: ['open', 'point'], dark: ['point'], lighting: ['point'] }; // 开场时能用的手势
function updateChips() {
  document.querySelectorAll('.chip').forEach((el) => {
    const g = el.dataset.g, open = STAGE_OPEN[stage];
    el.classList.toggle('is-mode', stage === 'lit' && (MODE_OF_GESTURE[g] === mode || (g === 'thumb' && !!focused)));
    el.classList.toggle('is-locked', !!open && !open.includes(g));
    el.classList.toggle('is-next', (stage === 'dust' && g === 'fist') || (stage === 'charge' && g === 'open'));
    el.classList.toggle('is-live', inputMode === 'camera' && hand.gesture === g);
  });
}
function setChipLabels() {
  document.querySelectorAll('.act[data-cam]').forEach((el) => {
    el.textContent = inputMode === 'mouse' ? el.dataset.mouse : el.dataset.cam;
  });
}

/* ---------- 烟花：比六时一直放，越放越密；按 6 或点按钮放一整轮 ---------- */
const FW_SHOW = ['peony', 'willow', 'ring', 'star', 'peony', 'snowflake', 'willow', 'bell', 'peony', 'tree'];
const FW_PEONY_PALS = ['peony', 'violet', 'ruby', 'jade'];
let fwIdx = 0, nextFirework = Infinity, fwSince = 0, fwSide = 1;
const fwFrom = new THREE.Vector3(), fwTo = new THREE.Vector3();
// 一朵烟花炸开：外圈一大朵，里面再开一层不同颜色的花心
function fireworkBurst(kind, at, power) {
  const sc = (isSmall ? 1.0 : 1.25) * (0.9 + rand() * 0.3) * power, n = isSmall ? 380 : 650;
  const pal = FW_PEONY_PALS[(rand() * FW_PEONY_PALS.length) | 0];
  if (kind === 'willow') fx.burst(at, 'peony', sc, Math.round(n * 1.1), 'willow', 'willow');
  else if (kind === 'peony') { fx.burst(at, 'peony', sc, n, pal); fx.burst(at, 'peony', sc * 0.45, Math.round(n * 0.35), 'gold'); }
  else if (kind === 'ring') { fx.burst(at, 'ring', sc * 1.1, Math.round(n * 0.7)); fx.burst(at, 'peony', sc * 0.4, Math.round(n * 0.3), 'snowflake'); }
  else { fx.burst(at, kind, sc, n); fx.burst(at, 'peony', sc * 0.35, Math.round(n * 0.25), 'gold'); }
  flash = Math.max(flash, 0.2 * power); bloomPulse = Math.max(bloomPulse, 0.55 * power); shakeAmp = Math.max(shakeAmp, 0.14 * power);
  sound.play('boom', power);
}
// side：-1 左边、1 右边。烟花在那一侧的夜空升空，避开中间的树和星星
function launchFirework(side, kind = '', power = 1) {
  if (stage !== 'lit') return;
  const x = 0.5 + side * (0.17 + rand() * 0.2);
  screenToWorld(x + (rand() - 0.5) * 0.05, 1.02, fwFrom, -6);
  screenToWorld(x, 0.18 + rand() * 0.18, fwTo, -6);
  const k = kind || FW_SHOW[fwIdx++ % FW_SHOW.length], dur = 0.9 + rand() * 0.3;
  fx.rocket(fwFrom, fwTo, dur, (at) => fireworkBurst(k, at, power));
  sound.play('launch', dur);
}
const sideOf = (nx) => (nx < 0.5 ? -1 : 1);
// 比六：先两边齐放三发开场；比着不放手就一直放，3 秒后进入两边同时升空的压轴
function startFireworks(nx) {
  if (stage !== 'lit') { hintStage(); return false; }
  showBanner(inputMode === 'camera' ? '🤙 比六' : '按 6', '放烟花');
  const side = sideOf(nx);
  launchFirework(side);
  setTimeout(() => launchFirework(-side), 180);
  setTimeout(() => launchFirework(side), 360);
  fwSince = performance.now() / 1000; fwSide = -side;
  return true;
}
// 比着比六时每次该放下一发就调这里，返回下一发的时间
function holdFireworks(t, nx) {
  const finale = t - fwSince > 3;
  launchFirework(fwSide, finale && rand() < 0.35 ? 'willow' : '');
  if (finale && rand() < 0.5) launchFirework(-fwSide);
  fwSide = rand() < 0.65 ? -fwSide : sideOf(nx);
  return t + (finale ? 0.45 + rand() * 0.15 : 0.8 + rand() * 0.2);
}
// 按 6 或点按钮：一整轮，最后两边各一朵大金柳收尾
function fireworksVolley() {
  if (!startFireworks(rand())) return;
  [[-1, 700], [1, 1000], [-1, 1300], [1, 1500]].forEach(([sd, ms]) => setTimeout(() => launchFirework(sd), ms));
  setTimeout(() => { launchFirework(-1, 'willow', 1.25); launchFirework(1, 'willow', 1.25); }, 2100);
}

/* ---------- 抽照片 ---------- */
const tmpV = new THREE.Vector3(), tmpV2 = new THREE.Vector3();
function focusCard(card) {
  if (!card || mode === 'globe' || stage !== 'lit') return;
  focused = card;
  card.flip = Math.PI; // 抽出来的照片翻个面飞过来
  sound.play('grab');
  trail.emit(card.pos, 40, 0.5);
  updateChips();
}
function releaseCard() {
  if (!focused) return;
  focused = null;
  updateChips();
}
// 点赞一次抽一张：按顺序轮流，自己加的照片排在最前面
let photoIdx = -1;
function grabNextPhoto() {
  if (stage !== 'lit') { hintStage(); return; }
  if (mode === 'globe') setMode('scatter', true);
  if (!cards.length) return;
  photoIdx = (photoIdx + 1) % cards.length;
  focusCard(cards[photoIdx]);
}

/* =========================================================
   手势识别（MediaPipe Hands，本地运行）
   ========================================================= */
const video = $('#video');
const camCanvas = $('#camCanvas');
const camCtx = camCanvas.getContext('2d');
const camStatus = $('#camStatus');
const cursorEl = $('#cursor');
const hand = { present: false, gesture: 'none', x: 0.5, y: 0.5, tipX: 0.5, tipY: 0.5, sx: 0.5, sy: 0.5 };
let handsApi = null, handsBusy = false, camState = 'off';
let VA = 4 / 3;

const CONNECTIONS = [[0, 1], [1, 2], [2, 3], [3, 4], [0, 5], [5, 6], [6, 7], [7, 8], [5, 9], [9, 10], [10, 11], [11, 12], [9, 13], [13, 14], [14, 15], [15, 16], [13, 17], [17, 18], [18, 19], [19, 20], [0, 17]];
const GESTURE_NAME = { fist: '握拳', open: '张开手掌', point: '伸出食指', victory: '比耶', ok: 'OK', thumb: '点赞', six: '比六', unknown: '看到手了', idle: '看到手了', none: '把手举到镜头前' };

const mapX = (x) => clamp((1 - x - 0.12) / 0.76, 0, 1);
const mapY = (y) => clamp((y - 0.1) / 0.72, 0, 1);
function ldist(a, b) {
  const dx = (a.x - b.x) * VA, dy = a.y - b.y, dz = (a.z - b.z) * VA;
  return Math.sqrt(dx * dx + dy * dy + dz * dz);
}
// 最近一帧的识别细节，按 F 能看到，方便调
const raw = { g: 'none', ext: [false, false, false, false], okD: 0, thumbOut: 0, thumbUp: 0 };
// 手指直还是弯，带一点“回差”：弯着的手指，指尖离手腕要超过中间指节的 1.1 倍才算伸直；
// 已经伸直的，要掉到 1.04 倍以下才算弯。手指半弯、画面抖一下时，结果不会来回跳
const EXT_ON = 1.1, EXT_OFF = 1.04;
let extPrev = [false, false, false, false];
function classify(lm) {
  const palm = ldist(lm[0], lm[9]) || 1e-3;
  // 四根手指是否伸直：指尖离手腕比中间指节离手腕远
  const ext = [[8, 6], [12, 10], [16, 14], [20, 18]].map(([tip, pip], i) =>
    ldist(lm[0], lm[tip]) > ldist(lm[0], lm[pip]) * (extPrev[i] ? EXT_OFF : EXT_ON));
  extPrev = ext;
  const nExt = ext.filter(Boolean).length;
  const okD = ldist(lm[4], lm[8]) / palm;            // 拇指尖到食指尖：比 OK 时碰在一起
  const thumbOut = ldist(lm[4], lm[5]) / palm;       // 拇指尖离食指根多远：点赞时拇指伸得远
  const thumbUp = (lm[5].y - lm[4].y) / palm;        // 拇指尖比食指根高多少：点赞时拇指朝上
  // 正在比着的手势，判定放宽一些，免得比着比着被抖掉
  const held = hand.gesture;
  const okMax = held === 'ok' ? 0.45 : 0.35;
  const thumbOutMin = held === 'thumb' ? 0.65 : 0.8, thumbUpMin = held === 'thumb' ? 0.2 : 0.35;
  const sixOutMin = held === 'six' ? 0.45 : 0.55;
  let g;
  if (okD < okMax && ext[1] && (ext[2] || ext[3])) g = 'ok';
  else if (nExt === 4) g = 'open';
  else if (nExt === 0) g = thumbOut > thumbOutMin && thumbUp > thumbUpMin && ldist(lm[0], lm[4]) > ldist(lm[0], lm[3]) ? 'thumb' : 'fist';
  else if (ext[0] && ext[1] && !ext[2] && !ext[3]) g = 'victory';
  else if (ext[0] && !ext[1] && !(ext[2] && ext[3])) g = 'point';
  else if (ext[3] && !ext[0] && !ext[1] && !ext[2] && thumbOut > sixOutMin) g = 'six';
  else g = 'unknown';
  Object.assign(raw, { g, ext, okD, thumbOut, thumbUp });
  return g;
}

// 换手势：新手势要出现够几帧才算数，防误判；中间夹着认不出的帧（unknown）不清零。
// 正在做的手势很“粘”：认不出的帧、别的手势一闪而过，都打断不了它。
// 食指、点赞、比六是比着才有效的手势，放下超过 0.35 秒才松开
const NEED_FRAMES = { point: 3, thumb: 4, six: 4 }; // 其他手势 5 帧
const HOLD_RELEASE_MS = 350;
let cand = 'none', candCount = 0, offSince = 0;
function resetGestureState() {
  cand = 'none'; candCount = 0; offSince = 0;
  extPrev = [false, false, false, false];
}
function feedGesture(g, now) {
  const cur = hand.gesture;
  if (g === cur) { cand = g; candCount = 0; offSince = 0; return; }
  if (!offSince) offSince = now;
  if (g !== 'unknown') {
    if (g === cand) candCount++; else { cand = g; candCount = 1; }
    if (candCount >= (NEED_FRAMES[g] || 5)) { offSince = 0; commitGesture(g); return; }
  }
  if ((cur === 'point' || cur === 'thumb' || cur === 'six') && now - offSince > HOLD_RELEASE_MS) { offSince = 0; commitGesture('idle'); }
}
function commitGesture(g) {
  const prev = hand.gesture;
  hand.gesture = g;
  if (prev === 'thumb' && g !== 'thumb') releaseCard(); // 放下点赞，照片放回去
  if (MODE_OF_GESTURE[g]) requestMode(MODE_OF_GESTURE[g]);
  if (g === 'thumb') grabNextPhoto();
  if (g === 'six' && startFireworks(hand.sx)) nextFirework = performance.now() / 1000 + 0.9;
  cursorEl.dataset.g = g;
  camStatus.textContent = GESTURE_NAME[g] || '看到手了';
  camStatus.classList.toggle('live', g !== 'none');
  updateChips();
}

function drawPreview(lms) {
  const W = camCanvas.width, H = camCanvas.height;
  camCtx.clearRect(0, 0, W, H);
  if (!lms || !lms.length) return;
  const k = W / Math.max(1, camCanvas.clientWidth); // 窗口大小不同，线条在屏幕上都保持差不多粗
  lms.forEach((lm, n) => {
    camCtx.lineWidth = (REC ? 3 : 2.2) * k;
    camCtx.strokeStyle = REC ? 'rgba(255,255,255,0.92)' : n ? 'rgba(160,215,255,0.95)' : 'rgba(243,198,107,0.95)';
    camCtx.beginPath();
    for (const [a, b] of CONNECTIONS) { camCtx.moveTo(lm[a].x * W, lm[a].y * H); camCtx.lineTo(lm[b].x * W, lm[b].y * H); }
    camCtx.stroke();
    camCtx.fillStyle = '#fff';
    for (const p of lm) { camCtx.beginPath(); camCtx.arc(p.x * W, p.y * H, (REC ? 4.2 : 2.6) * k, 0, TAU); camCtx.fill(); }
  });
}

const PALM_IDX = [0, 5, 9, 13, 17];

// 离开水晶球时：粒子从球心往外炸开，像球碎了一样，再飞向下一个形态
function burstGlobe() {
  const cosT = Math.cos(theta), sinT = Math.sin(theta);
  const lx = gC.x * cosT - gC.z * sinT, lz = gC.x * sinT + gC.z * cosT;
  for (let i = 0; i < COUNT; i++) {
    const i3 = i * 3, dx = pos[i3] - lx, dy = pos[i3 + 1] - gC.y, dz = pos[i3 + 2] - lz;
    const len = Math.hypot(dx, dy, dz) || 1, f = (gPart[i] === 1 || gPart[i] === 2 ? 9 : 4) + rand() * 8;
    vel[i3] += (dx / len) * f; vel[i3 + 1] += (dy / len) * f + 2; vel[i3 + 2] += (dz / len) * f;
  }
  fx.burst(gC, 'peony', gR / 3.4, isSmall ? 200 : 320, 'glass');
  rings.spawn(gC, '#bfe3ff', gR * 1.7, 0.8);
  trail.emit(gC, 160, gR * 0.5);
  flash = 0.35; bloomPulse = 0.6; shakeAmp = Math.max(shakeAmp, 0.3);
  sound.play('shatter');
}

// 手短暂没认到（挥得快有拖影、手侧过去、碰到画面边缘）时，0.7 秒内都当手还在，手势保持不变；
// 超过 0.7 秒才算手离开。按 F 能看到补上了几次、手离开了几次
const HAND_GRACE_MS = 700;
const track = { lostAt: 0, bridged: 0, left: 0, n: 0, t0: 0, rate: 0 };
function onHandResults(res) {
  const now = performance.now();
  if (!track.t0) track.t0 = now;
  track.n++; // 每秒识别了几帧
  if (now - track.t0 >= 1000) { track.rate = (track.n * 1000) / (now - track.t0); track.n = 0; track.t0 = now; }
  const lm = res.multiHandLandmarks && res.multiHandLandmarks[0];
  drawPreview(lm ? [lm] : null);
  if (!lm) {
    if (!hand.present) return;
    if (!track.lostAt) track.lostAt = now;
    if (now - track.lostAt > HAND_GRACE_MS) {
      hand.present = false; track.lostAt = 0; track.left++;
      resetGestureState(); raw.g = 'none'; commitGesture('none');
    }
    return;
  }
  if (track.lostAt) { track.lostAt = 0; track.bridged++; }
  hand.present = true;
  let px = 0, py = 0;
  for (const k of PALM_IDX) { px += lm[k].x; py += lm[k].y; }
  hand.x = mapX(px / 5); hand.y = mapY(py / 5);
  hand.tipX = mapX(lm[8].x); hand.tipY = mapY(lm[8].y);
  feedGesture(classify(lm), now);
}

async function startCamera() {
  inputMode = 'camera';
  setChipLabels();
  if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
    toast('这个浏览器打不开摄像头，请换 Chrome 或 Safari。现在先用鼠标玩。', 6000);
    return enterMouseMode();
  }
  if (typeof window.Hands !== 'function') {
    toast('手势模型没有加载成功，请检查网络后刷新页面。现在先用鼠标玩。', 6000);
    return enterMouseMode();
  }
  $('#cam').hidden = !settings.cam && !REC;
  camStatus.textContent = '正在打开摄像头…';
  let stream;
  try {
    const size = REC ? { width: { ideal: 1920 }, height: { ideal: 1080 } } : { width: { ideal: 640 }, height: { ideal: 480 } }; // 录屏时要 1080p，16:9 正好铺满上方
    stream = await navigator.mediaDevices.getUserMedia({ video: { ...size, facingMode: 'user' }, audio: false });
  } catch (e) {
    const msg = e && e.name === 'NotAllowedError'
      ? '没有拿到摄像头权限。点地址栏左侧的图标允许摄像头，再刷新页面。现在先用鼠标玩。'
      : e && e.name === 'NotFoundError' ? '没有找到摄像头。现在先用鼠标玩。'
      : '摄像头打开失败，可能正被别的应用占用。现在先用鼠标玩。';
    toast(msg, 7000);
    return enterMouseMode();
  }
  video.srcObject = stream;
  await video.play().catch(() => {});
  VA = (video.videoWidth || 640) / (video.videoHeight || 480);
  camCanvas.width = 640; camCanvas.height = Math.round(640 / VA); // 放大窗口后骨架也清楚
  camStatus.textContent = '正在加载手势模型…';
  camState = 'loading';
  try {
    await createHands();
  } catch (e) {
    console.error(e);
    camState = 'error';
    toast('手势模型加载失败，先用鼠标玩。刷新页面可以再试一次。', 6000);
    return enterMouseMode();
  }
  camState = 'ready';
  camStatus.textContent = GESTURE_NAME.none;
  toast(stage === 'dust' ? '摄像头准备好了。把手举到镜头前，握拳试试。' : '摄像头准备好了。把手举到镜头前试试。');
}
let lastHandSend = 0, handMs = 0, handFails = 0, handsGen = 0, handRestarts = [], handRestartTotal = 0;

const MP_BASE = 'https://registry.npmmirror.com/@mediapipe/hands/0.4.1675469240/files/';

// 新建一个手势识别实例。旧实例直接丢掉：它可能已经卡死，不能等它
async function createHands() {
  const gen = ++handsGen;
  const old = handsApi;
  handsApi = null; handsBusy = false; handFails = 0;
  if (old) Promise.resolve().then(() => old.close()).catch(() => {});
  const h = new window.Hands({ locateFile: (f) => MP_BASE + f });
  h.setOptions({ maxNumHands: 1, modelComplexity: isSmall ? 0 : 1, minDetectionConfidence: 0.5, minTrackingConfidence: 0.35 });
  h.onResults((res) => { if (gen === handsGen) onHandResults(res); });
  await h.initialize();
  if (gen !== handsGen) { Promise.resolve().then(() => h.close()).catch(() => {}); return; }
  handsApi = h;
}

// 识别卡住或连续出错时，清掉手势状态并重建识别。不会放弃：频繁出错时拉长间隔一直重试
let lastUnstableToast = -Infinity;
async function restartHands(reason) {
  if (camState === 'restarting') return;
  camState = 'restarting';
  noteProblem(reason);
  handRestartTotal++;
  resetGestureState();
  hand.present = false; track.lostAt = 0;
  commitGesture('none');
  drawPreview(null);
  camStatus.textContent = '手势识别重启中…';
  const now = performance.now();
  handRestarts = handRestarts.filter((t) => now - t < 60000);
  handRestarts.push(now);
  const wait = handRestarts.length > 3 ? Math.min(15000, 2000 * (handRestarts.length - 3)) : 0;
  if (wait && now - lastUnstableToast > 60000) {
    lastUnstableToast = now;
    toast('手势识别不太稳定，正在自动重试。一直不好的话，按 Cmd + Shift + R 刷新页面。', 8000);
  }
  if (wait) await new Promise((r) => setTimeout(r, wait));
  try {
    await createHands();
    camState = 'ready';
    camStatus.textContent = GESTURE_NAME.none;
  } catch (e) {
    camState = 'ready'; // 让下面的重试能再次进入
    handsApi = null;
    setTimeout(() => restartHands('识别重启失败：' + ((e && e.message) || e)), 2000);
  }
}

function pumpHands(now) {
  if (camState !== 'ready' || !handsApi || video.readyState < 2) return;
  if (handsBusy) {
    // 一次识别超过 3 秒还没回来，就当它卡死了
    if (now - lastHandSend > 3000) restartHands('识别卡住超过 3 秒，已自动重启');
    return;
  }
  if (now - lastHandSend < 30) return; // 摄像头最多 30 帧，同一帧不重复识别
  lastHandSend = now;
  handsBusy = true;
  const gen = handsGen, t0 = performance.now();
  handsApi.send({ image: video }).then(() => {
    if (gen !== handsGen) return;
    handsBusy = false; handFails = 0;
    handMs = handMs ? handMs * 0.9 + (performance.now() - t0) * 0.1 : performance.now() - t0;
  }, (e) => {
    if (gen !== handsGen) return;
    handsBusy = false;
    noteProblem('识别出错：' + ((e && e.message) || e));
    if (++handFails >= 5) restartHands('识别连续出错，已自动重启');
  });
}

/* ---------- 流畅度：掉帧时自动降低清晰度 ---------- */
let pixelRatio = MAX_PIXEL_RATIO, frameMs = 16.7, slowSince = 0, lastQualityChange = 0;
const statsEl = document.createElement('div');
statsEl.className = 'stats';
statsEl.hidden = true;
document.body.appendChild(statsEl);
function watchFrameRate(now, interval) {
  if (document.visibilityState !== 'visible' || interval <= 0 || interval > 200) { slowSince = 0; return; }
  frameMs = frameMs * 0.95 + interval * 0.05;
  // 掉帧时自动降清晰度；录屏模式不降，清晰度优先
  if (!REC && frameMs > 22 && pixelRatio > 1 && now - lastQualityChange > 2500) {
    if (!slowSince) slowSince = now;
    else if (now - slowSince > 1500) {
      pixelRatio = Math.max(1, +(pixelRatio - 0.25).toFixed(2));
      renderer.setPixelRatio(pixelRatio);
      composer.setPixelRatio(pixelRatio);
      resize();
      slowSince = 0; lastQualityChange = now; frameMs = 16.7;
    }
  } else slowSince = 0;
  if (!statsEl.hidden) {
    const fr = REC && sceneBox().frame;
    statsEl.textContent = `${Math.round(1000 / frameMs)} 帧/秒 · 识别 ${handMs ? handMs.toFixed(0) + ' 毫秒、每秒 ' + track.rate.toFixed(0) + ' 次' : '未开启'} · 清晰度 ${pixelRatio}x`
      + (fr ? ` · 录屏画面 ${Math.round(fr.w * devicePixelRatio)}×${Math.round(fr.h * devicePixelRatio)} 像素 · 摄像头 ${video.videoWidth}×${video.videoHeight}` : '')
      + (handRestartTotal ? ` · 识别重启 ${handRestartTotal} 次` : '')
      + (inputMode === 'camera' ? ` · 短暂跟丢已补上 ${track.bridged} 次 · 手离开 ${track.left} 次` : '')
      + `\n最近问题：${lastProblem || '没有'}`
      + (inputMode === 'camera' ? `\n这一帧：${GESTURE_NAME[raw.g] || raw.g} · 食中无小 ${raw.ext.map((b) => (b ? '直' : '弯')).join('')}`
        + ` · 拇指尖到食指尖 ${raw.okD.toFixed(2)}（OK 要小于 0.35） · 拇指伸出 ${raw.thumbOut.toFixed(2)}（点赞要大于 0.8，比六要大于 0.55） · 拇指朝上 ${raw.thumbUp.toFixed(2)}（点赞要大于 0.35）` : '');
  }
}

/* ---------- 鼠标 / 触屏 / 键盘 ---------- */
const pointer = { x: 0.5, y: 0.5, inside: false, down: false, lastX: 0, lastY: 0, moved: 0, lastT: 0, lastMove: 0, acc: 0 };
let dragVel = 0;
function enterMouseMode() {
  inputMode = 'mouse';
  camState = camState === 'ready' ? camState : 'off';
  setChipLabels();
  refreshStageHint();
  updateChips();
}
function screenToWorld(nx, ny, out, planeZ = 0) {
  tmpV2.set(nx * 2 - 1, -(ny * 2 - 1), 0.5).unproject(camera).sub(camera.position).normalize();
  const t = (planeZ - camera.position.z) / tmpV2.z;
  return out.copy(camera.position).addScaledVector(tmpV2, t);
}

canvas.addEventListener('pointerdown', (e) => {
  pointer.down = true; pointer.moved = 0;
  pointer.lastX = e.clientX; pointer.lastY = e.clientY; pointer.lastT = performance.now();
  dragVel = 0;
  canvas.setPointerCapture(e.pointerId);
  canvas.classList.add('dragging');
});
canvas.addEventListener('pointermove', (e) => {
  const now = performance.now();
  const dx = e.clientX - pointer.lastX, dy = e.clientY - pointer.lastY;
  const r = canvas.getBoundingClientRect();
  pointer.x = (e.clientX - r.left) / r.width; pointer.y = (e.clientY - r.top) / r.height;
  pointer.inside = true; pointer.lastMove = now;
  if (pointer.down) {
    pointer.moved += Math.abs(dx) + Math.abs(dy);
    theta += dx * 0.006;
    if (mode === 'globe') manualShake = Math.min(1, manualShake + Math.hypot(dx, dy) * 0.004); // 拖着晃水晶球
    const inst = (dx * 0.006) / Math.max((now - pointer.lastT) / 1000, 1 / 240);
    dragVel = dragVel * 0.6 + inst * 0.4;
  } else if (inputMode !== 'camera' || !hand.present) {
    pointer.acc += Math.hypot(dx, dy);
  }
  pointer.lastX = e.clientX; pointer.lastY = e.clientY; pointer.lastT = now;
});
const raycaster = new THREE.Raycaster();
function endPointer(e) {
  if (!pointer.down) return;
  pointer.down = false;
  canvas.classList.remove('dragging');
  if (pointer.moved < 6) {
    if (stage === 'dust') { startCharge(); return; }
    if (stage !== 'lit') return;
    const r = canvas.getBoundingClientRect();
    raycaster.setFromCamera(new THREE.Vector2(((e.clientX - r.left) / r.width) * 2 - 1, -((e.clientY - r.top) / r.height) * 2 + 1), camera);
    const hits = raycaster.intersectObjects(cards.filter((c) => c.mesh.material.opacity > 0.3).map((c) => c.mesh));
    const card = hits.length ? cards.find((c) => c.mesh === hits[0].object) : null;
    if (card && card !== focused) focusCard(card); else releaseCard();
  } else {
    spinVel = clamp(dragVel, -5, 5);
  }
}
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => { pointer.inside = false; });
canvas.addEventListener('wheel', (e) => { e.preventDefault(); zoomWheel = clamp(zoomWheel + e.deltaY * 0.01, -10, 12); }, { passive: false });
canvas.addEventListener('dblclick', () => { if (document.body.classList.contains('hud-hidden')) toggleHud(); });

document.querySelectorAll('button.chip').forEach((el) => {
  el.addEventListener('click', () => {
    const g = el.dataset.g;
    if (MODE_OF_GESTURE[g]) { if (stage === 'lit') releaseCard(); requestMode(MODE_OF_GESTURE[g]); }
    else if (g === 'thumb') { if (focused && stage === 'lit') releaseCard(); else grabNextPhoto(); }
    else if (g === 'six') fireworksVolley();
    else if (g === 'point') toast(inputMode === 'camera' ? '对着摄像头竖起食指，指尖朝上，在空中慢慢画，指尖会拖出一串星光。' : '直接移动鼠标就能画出星光。', 5000);
  });
});

function toggleHud() {
  const hidden = document.body.classList.toggle('hud-hidden');
  $('#panel').hidden = true;
  $('#btnSettings').setAttribute('aria-expanded', 'false');
  if (hidden) setTimeout(() => toast('界面已隐藏。按 H 或双击画面恢复。', 2200), 0);
}

addEventListener('keydown', (e) => {
  if (e.target instanceof HTMLInputElement) return;
  const k = e.key.length === 1 ? e.key.toLowerCase() : e.key;
  const KEY_MODE = { 1: 'tree', 2: 'scatter', 3: 'heart', 4: 'globe' };
  if (KEY_MODE[k]) { if (stage === 'lit') releaseCard(); requestMode(KEY_MODE[k]); }
  else if (k === '5') { if (focused && stage === 'lit') releaseCard(); else grabNextPhoto(); }
  else if (k === '6') fireworksVolley();
  else if (k === 'r') restartOpening();
  else if (k === ' ') {
    e.preventDefault();
    if (stage === 'dust') startCharge();
    else if (stage === 'lit') { releaseCard(); requestMode(mode === 'tree' ? 'scatter' : 'tree'); }
  }
  else if (k === 'Escape') { releaseCard(); $('#panel').hidden = true; $('#btnSettings').setAttribute('aria-expanded', 'false'); }
  else if (k === 'h') toggleHud();
  else if (k === 'f') statsEl.hidden = !statsEl.hidden;
});

/* ---------- 顶部按钮与设置 ---------- */
const fileInput = $('#fileInput');
$('#btnPhotos').addEventListener('click', () => fileInput.click());
$('#btnAddPhotos').addEventListener('click', () => fileInput.click());
fileInput.addEventListener('change', () => { addPhotos(fileInput.files); fileInput.value = ''; });
$('#btnResetPhotos').addEventListener('click', async () => { await clearPhotos(); toast('已恢复默认卡片，保存的照片也清掉了。'); });
$('#btnIntroPhotos').addEventListener('click', () => fileInput.click());
loadSavedPhotos();
addEventListener('dragover', (e) => e.preventDefault());
addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer && e.dataTransfer.files.length) addPhotos(e.dataTransfer.files); });

$('#btnSound').addEventListener('click', () => sound.setOn(!sound.on));
$('#btnReplay').addEventListener('click', restartOpening);
$('#btnSettings').addEventListener('click', () => {
  const p = $('#panel'); p.hidden = !p.hidden;
  $('#btnSettings').setAttribute('aria-expanded', String(!p.hidden));
});
$('#btnHideHud').addEventListener('click', toggleHud);

// 手势窗口：点一下放大，再点一下缩小，下次打开记得上次的大小
const camEl = $('#cam'), camZoom = $('#camZoom');
const ZOOM_IN_PATH = 'M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7', ZOOM_OUT_PATH = 'M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7';
function setCamBig(big) {
  camEl.classList.toggle('is-big', big);
  const label = big ? '缩小手势窗口' : '放大手势窗口';
  camZoom.setAttribute('aria-label', label); camZoom.title = label;
  camZoom.querySelector('path').setAttribute('d', big ? ZOOM_OUT_PATH : ZOOM_IN_PATH);
}
setCamBig(!!settings.camBig);
camEl.querySelector('.cam-frame').addEventListener('click', () => {
  if (REC) return;
  settings.camBig = !camEl.classList.contains('is-big'); saveSettings();
  setCamBig(settings.camBig);
});

const optSnow = $('#optSnow'), optCam = $('#optCam');
optSnow.checked = settings.snow; optCam.checked = settings.cam;
optSnow.addEventListener('change', () => { settings.snow = optSnow.checked; saveSettings(); });
optCam.addEventListener('change', () => {
  settings.cam = optCam.checked; saveSettings();
  if (inputMode === 'camera' && camState !== 'off') $('#cam').hidden = !settings.cam;
});

/* ---------- 画面出错时自动恢复 ---------- */
const RESUME_KEY = 'xmas-gesture-tree-resume';
let glLostTimer = 0;
canvas.addEventListener('webglcontextlost', (e) => {
  e.preventDefault(); // 允许浏览器把画面还回来
  noteProblem('画面渲染中断（显卡上下文丢失）');
  toast('画面出错了，正在自动恢复…', 5000);
  clearTimeout(glLostTimer);
  glLostTimer = setTimeout(() => {
    // 浏览器 4 秒内没把画面还回来：刷新页面，并自动回到刚才的玩法
    try { sessionStorage.setItem(RESUME_KEY, JSON.stringify({ input: inputMode, photos: userPhotos.length })); } catch (err) {}
    location.reload();
  }, 4000);
});
canvas.addEventListener('webglcontextrestored', () => {
  clearTimeout(glLostTimer);
  for (const c of cards) c.mesh.material.map.needsUpdate = true;
  toast('画面恢复了。', 2000);
});

/* ---------- 开场 ---------- */
function closeIntro() {
  const intro = $('#intro');
  intro.classList.add('leaving');
  setTimeout(() => { intro.hidden = true; }, 650);
  sound.setOn(true);
  if (REC) document.documentElement.classList.add('recording');
}
$('#btnStartCam').addEventListener('click', () => { closeIntro(); startCamera(); refreshStageHint(); });
// 画面出错自动刷新后，直接回到刚才的玩法
(() => {
  let resume = null;
  try { resume = JSON.parse(sessionStorage.getItem(RESUME_KEY) || 'null'); sessionStorage.removeItem(RESUME_KEY); } catch (err) {}
  if (!resume || !resume.input || resume.input === 'none') return;
  closeIntro();
  skipOpening();
  addEventListener('pointerdown', () => sound.on && sound.ctx && sound.ctx.resume(), { once: true });
  if (resume.input === 'camera') { startCamera(); refreshStageHint(); } else enterMouseMode();
  setTimeout(() => toast('刚才画面出错，页面已自动刷新。', 6000), 600);
})();
$('#btnStartMouse').addEventListener('click', () => {
  closeIntro(); enterMouseMode();
  toast('拖动画面可以旋转，滚轮可以缩放。');
});

/* =========================================================
   主循环
   ========================================================= */
const handWorld = new THREE.Vector3(), mouseWorld = new THREE.Vector3(), tipWorld = new THREE.Vector3();
const lastTip = new THREE.Vector3();
let tipActive = false;
const gOut = [0, 0, 0];
let repelStrength = 0;

function resize() {
  const box = sceneBox(), w = Math.round(box.w), h = Math.round(box.h);
  if (!w || !h) return; // 窗口还没布局好时跳过，避免零尺寸画布
  if (REC) {
    canvas.style.left = box.x + 'px'; canvas.style.top = box.y + 'px';
    const f = box.frame;
    Object.assign($('#cam').style, { left: f.x + 'px', top: f.y + 'px', width: f.w + 'px', height: f.camH + 'px' });
  }
  renderer.setSize(w, h);
  composer.setSize(w, h);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
  const scale = renderer.domElement.height * 0.06;
  pMat.uniforms.uScale.value = scale;
  snow.uniforms.uScale.value = scale;
  trail.mat.uniforms.uScale.value = scale;
  fx.mat.uniforms.uScale.value = scale;
  pMat.uniforms.uMaxSize.value = 46 * renderer.getPixelRatio();
}
resize();
addEventListener('resize', resize);

let last = performance.now();
const gTarget = new THREE.Vector3();
let lastHX = 0.5, lastHY = 0.5, handShake = 0;
const hpTmp = [0, 0, 0, 0];
const easeInOut = (x) => 0.5 - 0.5 * Math.cos(Math.PI * clamp(x, 0, 1));
// 爱心花环像心跳一样「咚咚」地跳
function heartBeat(t) {
  const p = (t * 1.15) % 1, a = (p - 0.05) / 0.05, b = (p - 0.24) / 0.05;
  return 1 + 0.045 * (Math.exp(-a * a) + 0.6 * Math.exp(-b * b));
}

function frame(now) {
  requestAnimationFrame(frame);
  const dt = clamp((now - last) / 1000, 0, 1 / 20);
  watchFrameRate(now, now - last);
  last = now;
  const t = now / 1000;

  pumpHands(now);
  // 蓄力：越蓄越亮、越震；用鼠标时 1.6 秒自动炸开，用手势时等张开手掌（最多 8 秒）
  if (stage === 'charge') {
    chargeLevel = clamp((t - chargeT0) / 1.4, 0, 1);
    shakeAmp = Math.max(shakeAmp, 0.04 + 0.12 * chargeLevel);
    if (t > nextChargeRing) { rings.spawn(tmpV.set(0, ORB_Y, 0), '#ffd98a', 2.2 + 2 * chargeLevel, 0.8); nextChargeRing = t + 0.5 - 0.2 * chargeLevel; }
    if (t - chargeT0 > (inputMode === 'camera' ? 8 : 1.6)) releaseCharge();
  }
  orbW = damp(orbW, mode === 'orb' ? 1 : 0, mode === 'orb' ? 3 : 6, dt);
  // 树聚好 1.4 秒后自动点灯
  if (stage === 'dark' && t - darkSince > 1.4) startLighting();

  // ---- 开场：从下往上点灯 ----
  if (stage === 'lighting') {
    const p = (t - lightT0) / 3.0;
    litLevel = -0.08 + 1.2 * easeInOut(p);
    const step = Math.floor(clamp(litLevel, 0, 1) * 9.99);
    while (lightNote <= step && lightNote < 10) { sound.play('light', lightNote); lightNote++; }
    if (!starIgnited && litLevel > 0.95) igniteStar();
    if (p >= 1) finishLighting();
  }
  dustW = damp(dustW, mode === 'dust' ? 1 : 0, mode === 'dust' ? 1.2 : 1.6, dt);
  starOn = damp(starOn, starIgnited ? 1 : 0, 4, dt);
  starFlash = Math.max(0, starFlash - dt * 0.8);
  cardsOn = damp(cardsOn, stage === 'lit' ? 1 : 0, 2, dt);
  flash = Math.max(0, flash - dt * 1.2);
  bloomPulse = Math.max(0, bloomPulse - dt * 1.1);
  shakeAmp = Math.max(0, shakeAmp - dt * 0.9);
  manualShake = Math.max(0, manualShake - dt * 0.8);

  // ---- 手的平滑位置 ----
  const handOn = inputMode === 'camera' && hand.present;
  if (handOn) {
    const tx = hand.gesture === 'point' ? hand.tipX : hand.x, ty = hand.gesture === 'point' ? hand.tipY : hand.y;
    hand.sx = damp(hand.sx, tx, 14, dt); hand.sy = damp(hand.sy, ty, 14, dt);
    cursorEl.style.transform = `translate(${hand.sx * innerWidth}px, ${hand.sy * innerHeight}px)`;
  }
  cursorEl.classList.toggle('on', handOn);

  // ---- 旋转：树和星河慢慢自转，爱心、水晶球正对镜头 ----
  const facing = mode === 'heart' || mode === 'globe';
  const desired = facing ? 0 : mode === 'dust' ? AUTO_SPIN * 0.4 : AUTO_SPIN;
  if (!pointer.down) { spinVel = damp(spinVel, desired, facing ? 4 : 1.6, dt); theta += spinVel * dt; }
  treeGroup.rotation.y = theta; reflGroup.rotation.y = theta;
  const cosT = Math.cos(theta), sinT = Math.sin(theta);

  // ---- 相机：点灯时的推镜、炸开时的震动；用鼠标时跟着鼠标轻轻偏一点 ----
  let parX = 0, parY = 0;
  if (pointer.inside && inputMode === 'mouse') { parX = (pointer.x - 0.5) * 0.8; parY = (0.5 - pointer.y) * 0.6; }
  if (mode === 'dust') { parX += Math.sin(t * 0.13) * 0.8; parY += Math.sin(t * 0.09) * 0.4; }
  camX = damp(camX, parX, 2, dt); camY = damp(camY, parY, 2, dt);
  cineLookY = damp(cineLookY, stage === 'lighting' ? -4.2 + 6 * clamp(litLevel, 0, 1) : stage === 'charge' ? ORB_Y : -0.4, 2.4, dt);
  cineDolly = damp(cineDolly, stage === 'lighting' ? -3.2 : stage === 'dark' ? -1.2 : stage === 'charge' ? -3.5 * chargeLevel : 0, 1.1, dt);
  const shk = reduceMotion ? 0 : shakeAmp;
  const shX = shk * (Math.sin(t * 61) * 0.6 + Math.sin(t * 23.7) * 0.4), shY = shk * (Math.sin(t * 53.3) * 0.6 + Math.sin(t * 31.1) * 0.4);
  camera.position.set(camX + shX, 0.5 + camY + shY, baseZ() + zoomWheel + cineDolly);
  camera.lookAt(shX * 0.5, cineLookY + shY * 0.5, 0);
  camera.updateMatrixWorld();

  // ---- 拨动粒子 & 星光 ----
  let repelTarget = 0;
  if (handOn && hand.gesture === 'open' && stage === 'lit') { screenToWorld(hand.sx, hand.sy, handWorld); repelTarget = 1; } // 开场张手放树时不推开粒子
  else if (!handOn && pointer.inside && !pointer.down && now - pointer.lastMove < 400) { screenToWorld(pointer.x, pointer.y, handWorld); repelTarget = 0.55; }
  if (mode === 'globe') repelTarget = 0;
  repelStrength = damp(repelStrength, repelTarget, 6, dt);

  if (handOn && hand.gesture === 'point') {
    screenToWorld(hand.sx, hand.sy, tipWorld, Math.min(5, camera.position.z - 4));
    if (tipActive) {
      const steps = Math.min(12, Math.ceil(lastTip.distanceTo(tipWorld) / 0.12));
      for (let k = 1; k <= steps; k++) trail.emit(tmpV.lerpVectors(lastTip, tipWorld, k / steps), 2, 0.05);
    }
    trail.emit(tipWorld, 3, 0.08);
    lastTip.copy(tipWorld); tipActive = true;
  } else tipActive = false;
  if (pointer.acc > 0) {
    const n = Math.min(8, Math.floor(pointer.acc / 7));
    if (n > 0) { screenToWorld(pointer.x, pointer.y, mouseWorld); trail.emit(mouseWorld, n, 0.1); pointer.acc = 0; }
  }
  trail.update(dt);
  rings.update(dt);
  fx.update(dt, t);
  if (stage === 'lit' && !reduceMotion && t > nextMeteor) { fx.meteor(); nextMeteor = t + 5 + rand() * 6; }
  if (stage === 'lit' && handOn && hand.gesture === 'six' && t > nextFirework) nextFirework = holdFireworks(t, hand.sx);

  // ---- 水晶球：比着 OK 时跟着手轻轻挪；晃手，球里的雪就飞起来 ----
  const handSpeed = handOn ? Math.hypot(hand.sx - lastHX, hand.sy - lastHY) / Math.max(dt, 1e-3) : 0;
  lastHX = hand.sx; lastHY = hand.sy;
  if (mode === 'globe') {
    if (handOn && hand.gesture === 'ok') screenToWorld(0.5 + (hand.sx - 0.5) * 0.5, clamp(0.48 + (hand.sy - 0.55) * 0.4, 0.36, 0.6), gTarget, 0);
    else gTarget.set(0, -0.3, 0);
    gC.lerp(gTarget, 1 - Math.exp(-5 * dt));
    gR = damp(gR, 3.8, 4, dt);
    handShake = Math.max(handShake * Math.exp(-3 * dt), clamp((handSpeed - 0.4) / 1.5, 0, 1));
    gShake = damp(gShake, Math.max(handShake, manualShake), 5, dt);
    gSpin += dt * (0.45 + 2.5 * gShake);
  }

  // ---- 粒子物理 ----
  const hx = handWorld.x, hy = handWorld.y, hs = repelStrength;
  const age = t - modeT0;
  // 成形时粒子按顺序到位：树从下往上、爱心从顶部凹口往下
  const delayArr = mode === 'tree' ? hNorm : mode === 'heart' ? dHeart : null;
  const span = mode === 'tree' ? 1.15 : mode === 'heart' ? 1.0 : 0.8;
  const stagger = !reduceMotion && delayArr && age < span + 0.6;
  // 聚成树的头两秒刮一阵旋风
  const vortex = !reduceMotion && mode === 'tree' && age < 2.4 ? 9 * (1 - age / 2.4) : 0;
  const hb = mode === 'heart' ? heartBeat(t) : 1;
  const gLx = gC.x * cosT - gC.z * sinT, gLz = gC.x * sinT + gC.z * cosT, gCy = gC.y;
  const gS = (gR * 1.15) / 11.6, gCos = Math.cos(gSpin), gSin = Math.sin(gSpin);
  let ax0 = 0, az0 = 0;
  for (let i = 0; i < COUNT; i++) {
    const i3 = i * 3;
    let tx, ty, tz;
    if (mode === 'tree') {
      tx = tTree[i3]; ty = tTree[i3 + 1]; tz = tTree[i3 + 2];
      if (role[i] === 3) { const X = tx, Z = tz; tx = X * cosT - Z * sinT; tz = X * sinT + Z * cosT; } // 星星一直正对镜头
    }
    else if (mode === 'scatter') { galaxyTarget(i, t, gOut); tx = gOut[0]; ty = gOut[1]; tz = gOut[2]; }
    else if (mode === 'dust') {
      const sd = seeds[i];
      tx = tDust[i3] + Math.sin(t * 0.13 + sd * 40) * 0.8; ty = tDust[i3 + 1] + Math.cos(t * 0.11 + sd * 23) * 0.6; tz = tDust[i3 + 2];
    } else if (mode === 'heart') {
      const X = tHeart[i3] * hb, Z = tHeart[i3 + 2];
      tx = X * cosT - Z * sinT; ty = (tHeart[i3 + 1] - HEART_CY) * hb + HEART_CY; tz = X * sinT + Z * cosT;
    } else if (mode === 'orb') { // 蓄力的能量球：粒子绕着球心转，越蓄转得越快
      const sd = seeds[i], a = sA[i] + t * (1.5 + sd * 2) * (1 + 1.5 * chargeLevel), el = ((sd * 7.13) % 1) * 2 - 1;
      const r = ORB_R * (0.3 + 0.7 * Math.cbrt((sd * 3.17) % 1)) * (1 + 0.06 * Math.sin(t * 9 + sd * 20) * chargeLevel);
      const rr = Math.sqrt(1 - el * el) * r;
      tx = Math.cos(a) * rr; ty = ORB_Y + el * r; tz = Math.sin(a) * rr;
    } else { // 水晶球
      const gp = gPart[i];
      if (gp === 1) { // 玻璃壳
        tx = gLx + shellDir[i3] * gR; ty = gCy + shellDir[i3 + 1] * gR; tz = gLz + shellDir[i3 + 2] * gR;
      } else if (gp === 2) { // 球里的雪：慢慢落下，晃一晃就漫天飞
        const sd = seeds[i], a = sA[i] + t * (0.3 + 3 * gShake);
        let yy = gR * (0.75 - 1.45 * ((sd * 3.7 + t * (0.05 + 0.5 * gShake)) % 1));
        yy += Math.sin(t * 2.3 + sd * 20) * gShake * gR * 0.25;
        const lim = Math.sqrt(Math.max(0, gR * gR * 0.72 - yy * yy));
        const rr = Math.min(gR * 0.8 * Math.sqrt((sd * 7.31) % 1), lim);
        tx = gLx + Math.cos(a) * rr; ty = gCy + yy; tz = gLz + Math.sin(a) * rr;
      } else if (gp === 3) { // 底座
        const fr = (seeds[i] * 5.3) % 1 < 0.5 ? 0 : 1, a = ((seeds[i] * 97.3) % 1) * TAU, rb = gR * (0.62 + 0.2 * fr); // 底座：上下两圈灯管
        tx = gLx + Math.cos(a) * rb; ty = gCy - gR * (0.94 + 0.3 * fr); tz = gLz + Math.sin(a) * rb;
      } else { // 球里的小圣诞树，慢慢转
        const X = tTree[i3] * gS, Z = tTree[i3 + 2] * gS;
        tx = gLx + X * gCos - Z * gSin; ty = gCy + (tTree[i3 + 1] + 0.27) * gS - gR * 0.1; tz = gLz + X * gSin + Z * gCos;
      }
    }
    const px = pos[i3], py = pos[i3 + 1], pz = pos[i3 + 2];
    let vx = vel[i3], vy = vel[i3 + 1], vz = vel[i3 + 2];
    let k = kSpring[i], c = kDamp[i], sf = 1;
    if (mode === 'dust') { k *= 0.22; c *= 0.5; }
    if (mode === 'orb') { // 旋涡着吸进去
      k *= 0.7;
      const rr = Math.hypot(px, pz) + 0.6;
      ax0 = (-pz / rr) * 7; az0 = (px / rr) * 7;
    }
    if (stagger) { sf = clamp((age - delayArr[i] * span) / 0.5, 0.02, 1); k *= sf; c = Math.max(0.5, c * Math.sqrt(sf)); }
    let ax = (tx - px) * k - vx * c + ax0, ay = (ty - py) * k - vy * c, az = (tz - pz) * k - vz * c + az0;
    ax0 = 0; az0 = 0;
    if (vortex) {
      const rr = Math.hypot(px, pz) + 0.6, vv = vortex * (1 - 0.8 * sf);
      ax += (-pz / rr) * vv; az += (px / rr) * vv; ay += vv * 0.08;
    }
    if (hs > 0.01) {
      const wx = px * cosT + pz * sinT, ddx = wx - hx, ddy = py - hy, d2 = ddx * ddx + ddy * ddy;
      if (d2 < 9) {
        const f = (hs * 34 * Math.exp(-d2 * 0.8)) / (Math.sqrt(d2) + 0.2);
        ax += ddx * f * cosT; ay += ddy * f; az += ddx * f * sinT;
      }
    }
    vx += ax * dt; vy += ay * dt; vz += az * dt;
    vel[i3] = vx; vel[i3 + 1] = vy; vel[i3 + 2] = vz;
    pos[i3] = px + vx * dt; pos[i3 + 1] = py + vy * dt; pos[i3 + 2] = pz + vz * dt;
  }
  pGeo.attributes.position.needsUpdate = true;

  // ---- 形态权重与着色器 ----
  treeW = damp(treeW, mode === 'tree' ? 1 : 0, 2.2, dt);
  globeW = damp(globeW, mode === 'globe' ? 1 : 0, 3, dt);
  heartW = damp(heartW, mode === 'heart' ? 1 : 0, 3, dt);
  dimV = damp(dimV, focused ? 0.4 : handOn && hand.gesture === 'point' ? 0.55 : 1, 4, dt);
  const U = pMat.uniforms;
  U.uTime.value = t; U.uDim.value = dimV;
  U.uLit.value = litLevel; U.uDust.value = dustW; U.uTreeW.value = treeW;
  U.uGlobe.value = globeW; U.uHeart.value = heartW; U.uFlash.value = flash;
  U.uOrb.value = orbW * (0.55 + 0.45 * chargeLevel);
  reflMat.uniforms.uRefl.value = 0.28 * treeW * (stage === 'lit' || stage === 'lighting' ? 1 : 0.3);
  reflPoints.visible = reflMat.uniforms.uRefl.value > 0.005;
  U.uGlobeC.value.set(gLx, gCy, gLz);
  bloom.strength = Math.max(0.2, (REC ? 0.62 : 0.8) - 0.2 * globeW + bloomPulse); // 录屏时泛光收一点，画面更通透
  // 树顶星：点亮后有光晕和慢慢转的光芒，刚点亮那一下最亮
  const starVis = treeW * starOn;
  starGlow.material.opacity = starVis * 0.42 * (0.85 + 0.15 * Math.sin(t * 2.2)) + starFlash * treeW * 0.6; // 光晕收小，露出霓虹星形轮廓
  starGlow.scale.setScalar(2.6 * (1 + 2.4 * starFlash));
  starRays.material.opacity = starVis * (0.45 + 0.15 * Math.sin(t * 1.7)) + starFlash * 0.8 * treeW;
  starRays.material.rotation = t * 0.12;
  starRays.scale.setScalar(6.5 * (1 + 1.6 * starFlash) * (0.95 + 0.05 * Math.sin(t * 2.6)));
  snow.uniforms.uTime.value = t;
  snow.uniforms.uOpacity.value = damp(snow.uniforms.uOpacity.value, settings.snow && !REC ? 1 : 0, 2, dt); // 录屏时不下满屏小雪，避免一片小白点

  // ---- 卡片 ----
  const n = cards.length;
  cards.forEach((c, j) => {
    let scale, opTarget;
    if (focused === c) {
      const fx2 = handOn ? (hand.sx - 0.5) * 1.4 : 0, fy2 = handOn ? (0.5 - hand.sy) * 1.0 : 0;
      tmpV.set(fx2, fy2, -7.5).applyMatrix4(camera.matrixWorld);
      scale = Math.min(1.9, 3.6 * camera.aspect);
      opTarget = 1;
    } else {
      if (mode === 'tree' || mode === 'dust') {
        tmpV.set(c.tree.x * cosT + c.tree.z * sinT, c.tree.y + Math.sin(t * 1.3 + c.phase) * 0.06, -c.tree.x * sinT + c.tree.z * cosT);
        scale = 0.62;
      } else if (mode === 'scatter') {
        // 照片绕着星河中心转成一圈旋转木马
        const a = c.a + 0.12 * t;
        const x = Math.cos(a) * c.r, z = Math.sin(a) * c.r, y = c.y + Math.sin(t * 0.8 + c.phase) * 0.25;
        tmpV.set(x * cosT + z * sinT, y, -x * sinT + z * cosT);
        scale = 1.4;
      } else if (mode === 'heart') {
        // 照片沿着爱心花环挂一圈
        heartAt((j + 0.5) / n, hpTmp);
        tmpV.set((hpTmp[0] + hpTmp[2] * 1.35) * hb, (hpTmp[1] + hpTmp[3] * 1.35 - HEART_CY) * hb + HEART_CY + Math.sin(t * 1.3 + c.phase) * 0.06, 0.5);
        scale = 0.6;
      } else {
        tmpV.set(Math.cos(j / n * TAU) * 2, -1, Math.sin(j / n * TAU) * 2);
        scale = 0.001;
      }
      const depthFade = 0.08 + 0.92 * smooth(-2.8, 1.4, c.pos.z);
      opTarget = depthFade * (focused ? 0.3 : 1) * (mode === 'globe' ? 0 : 1);
    }
    opTarget *= cardsOn;
    c.pos.x = damp(c.pos.x, tmpV.x, 3.2, dt); c.pos.y = damp(c.pos.y, tmpV.y, 3.2, dt); c.pos.z = damp(c.pos.z, tmpV.z, 3.2, dt);
    c.scale = damp(c.scale, scale, 4, dt);
    c.flip = damp(c.flip, 0, 4.5, dt);
    const m = c.mesh;
    m.position.copy(c.pos);
    m.scale.setScalar(Math.max(0.001, c.scale));
    m.quaternion.copy(camera.quaternion);
    m.rotateZ(focused === c ? 0 : Math.sin(t * 0.9 + c.phase) * 0.07);
    if (c.flip > 0.002) m.rotateY(c.flip);
    m.material.opacity = damp(m.material.opacity, opTarget, 5, dt);
    m.visible = m.material.opacity > 0.01;
  });

  // ---- 渲染 ----
  if (!innerWidth || !innerHeight) return;
  composer.render();
  renderer.autoClear = false;
  renderer.clearDepth();
  renderer.render(cardScene, camera);
  renderer.autoClear = true;
}
requestAnimationFrame(frame);
updateChips();
