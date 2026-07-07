/**
 * 时间的废墟 (Ruins of Time)
 * 参考小红书 deepseek+p5js 互动设计
 */

let ruins = [];
let flowers = [];
let bubbles = [];

let growthSlider, flowerSlider, particleSlider, brightnessSlider;
let resetBtn, pauseBtn, saveBtn;
let themeSelect;

let paused = false;
let theme = "cyan";

// 废墟堆积高度图（桶化采样，每 BUCKET_SIZE 像素一个桶）
let moundMap = [];
const BUCKET_SIZE = 4;
const GRAVITY = 0.12;
const SLOPE_SAMPLE_DIST = 12;
const SLOPE_THRESHOLD = 0.18;
const SLIDE_FRICTION = 0.96;

const SEGMENTS = [
  // a, b, c, d, e, f, g
  [1, 1, 1, 1, 1, 1, 0], // 0
  [0, 1, 1, 0, 0, 0, 0], // 1
  [1, 1, 0, 1, 1, 0, 1], // 2
  [1, 1, 1, 1, 0, 0, 1], // 3
  [0, 1, 1, 0, 0, 1, 1], // 4
  [1, 0, 1, 1, 0, 1, 1], // 5
  [1, 0, 1, 1, 1, 1, 1], // 6
  [1, 1, 1, 0, 0, 0, 0], // 7
  [1, 1, 1, 1, 1, 1, 1], // 8
  [1, 1, 1, 1, 0, 1, 1], // 9
];

function setup() {
  const canvas = createCanvas(windowWidth, windowHeight);
  canvas.parent("canvas-wrapper");
  angleMode(RADIANS);

  initMoundMap();
  createControls();
  initBubbles();

  fetchServerTime();
  setInterval(fetchServerTime, 1000);
}

function windowResized() {
  resizeCanvas(windowWidth, windowHeight);
  rescaleMoundMap();
}

function draw() {
  drawBackground();

  if (!paused) {
    spawnRuins();
    spawnFlowers();
    updateBubbles();
  }

  drawRuins();
  drawFlowers();
  drawBubbles();

  drawClock();
}

/* ========== 背景 ========== */
function drawBackground() {
  const bright = brightnessSlider ? brightnessSlider.value() : 1;
  const t = themeSelect ? themeSelect.value() : "cyan";
  let topC, botC;

  if (t === "cyan") {
    topC = color(40 * bright, 140 * bright, 180 * bright);
    botC = color(20 * bright, 90 * bright, 130 * bright);
  } else if (t === "dusk") {
    topC = color(80 * bright, 60 * bright, 120 * bright);
    botC = color(40 * bright, 30 * bright, 70 * bright);
  } else {
    topC = color(25 * bright, 30 * bright, 45 * bright);
    botC = color(8 * bright, 10 * bright, 18 * bright);
  }

  // 使用 background() 彻底覆盖，避免任何残影
  background(topC);

  // 再用较粗的线段绘制渐变，提高效率
  strokeWeight(2);
  for (let y = 0; y <= height; y += 2) {
    const inter = map(y, 0, height, 0, 1);
    const c = lerpColor(topC, botC, inter);
    stroke(c);
    line(0, y, width, y);
  }
}

let lastClockStr = "";
let clockSegmentStates = []; // {x, y, w, h, on} per digit per segment
let serverTime = null;       // { hour, minute, second, time }
let lastTimeFetch = 0;

/* ========== 从服务端获取实时时间 ========== */
function fetchServerTime() {
  fetch("/api/time")
    .then(res => res.json())
    .then(data => {
      serverTime = data;
      lastTimeFetch = millis();
    })
    .catch(() => {
      // 接口失败时回退到本地时间
      serverTime = null;
    });
}

function currentTimeString() {
  if (serverTime) {
    return serverTime.time;
  }
  const now = new Date();
  const h = nf(now.getHours(), 2, 0);
  const m = nf(now.getMinutes(), 2, 0);
  const s = nf(now.getSeconds(), 2, 0);
  return `${h}:${m}:${s}`;
}

/* ========== 七段数码管时钟：按实际时间显示，变化的 segment 会掉落 ========== */
function drawClock() {
  push();
  const str = currentTimeString();

  const unitW = min(width * 0.09, 70);
  const unitH = unitW * 1.6;
  const gap = unitW * 0.25;
  const totalW = str.length * (unitW + gap);
  let x = (width - totalW) / 2;
  const y = height * 0.12;

  // LED 面板背光（仅深色背景，无阴影）
  noStroke();
  fill(0, 0, 0, 30);
  rect(x - gap, y - gap, totalW + gap * 2, unitH + gap * 2, 12);

  const newStates = computeClockSegmentStates(str, x, y, unitW, unitH, gap);

  if (lastClockStr !== "" && lastClockStr !== str && clockSegmentStates.length === newStates.length) {
    for (let i = 0; i < newStates.length; i++) {
      const prev = clockSegmentStates[i];
      const curr = newStates[i];
      if (prev.on && !curr.on) {
        ruins.push(new FallingSegment(curr.x, curr.y, curr.w, curr.h));
      }
    }
  }

  clockSegmentStates = newStates;
  lastClockStr = str;

  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === ":") {
      drawColon(x + unitW * 0.35, y, unitH);
      x += unitW * 0.7 + gap;
    } else {
      const n = parseInt(ch, 10);
      if (!isNaN(n)) {
        drawDigit(x, y, n, unitW, unitH, clockSegmentStates);
      }
      x += unitW + gap;
    }
  }
  pop();
}

function computeClockSegmentStates(str, startX, y, unitW, unitH, gap) {
  const states = [];
  let x = startX;
  let digitIdx = 0;
  for (let i = 0; i < str.length; i++) {
    const ch = str[i];
    if (ch === ":") {
      x += unitW * 0.7 + gap;
      continue;
    }
    const n = parseInt(ch, 10);
    if (!isNaN(n)) {
      const segs = getSegmentPositions(x, y, unitW, unitH);
      for (let s = 0; s < 7; s++) {
        states.push({ ...segs[s], digit: digitIdx, seg: s, on: SEGMENTS[n][s] === 1 });
      }
      digitIdx++;
    }
    x += unitW + gap;
  }
  return states;
}

function getSegmentPositions(x, y, w, h) {
  const segW = w * 0.18;      // 横段宽度
  const segH = h * 0.14;      // 横段高度 / 竖段宽度
  const halfW = w / 2;
  const halfH = h / 2;
  const margin = segH * 0.6;  // 段与边框之间的间隙

  return [
    { x: x + margin, y: y, w: w - margin * 2, h: segH },                 // a (top)
    { x: x + w - segH, y: y + margin, w: segH, h: halfH - margin * 1.6 }, // b (top right)
    { x: x + w - segH, y: y + halfH + margin * 0.6, w: segH, h: halfH - margin * 1.6 }, // c (bottom right)
    { x: x + margin, y: y + h - segH, w: w - margin * 2, h: segH },       // d (bottom)
    { x: x, y: y + halfH + margin * 0.6, w: segH, h: halfH - margin * 1.6 }, // e (bottom left)
    { x: x, y: y + margin, w: segH, h: halfH - margin * 1.6 },            // f (top left)
    { x: x + margin, y: y + halfH - segH / 2, w: w - margin * 2, h: segH }, // g (middle)
  ];
}

function drawDigit(x, y, n, w, h, allStates) {
  const on = SEGMENTS[n];
  const positions = getSegmentPositions(x, y, w, h);

  // LED 发光效果：先画一层较大的半透明光晕
  noStroke();
  for (let s = 0; s < 7; s++) {
    if (on[s]) {
      const p = positions[s];
      fill(255, 200, 60, 40);
      rect(p.x - 3, p.y - 3, p.w + 6, p.h + 6, 5);
    }
  }

  // 再画实体 segment
  for (let s = 0; s < 7; s++) {
    if (on[s]) {
      const p = positions[s];
      fill(255, 220, 90);
      rect(p.x, p.y, p.w, p.h, 3);
      // 高光
      fill(255, 245, 180, 120);
      if (p.w > p.h) {
        rect(p.x + 2, p.y + 2, p.w - 4, p.h * 0.35, 2);
      } else {
        rect(p.x + 2, p.y + 2, p.w * 0.35, p.h - 4, 2);
      }
    }
  }
}

function drawColon(x, y, h) {
  const r = min(width * 0.012, 8);
  noStroke();
  // 光晕
  fill(255, 200, 60, 40);
  ellipse(x, y + h * 0.28, r * 2 + 6, r * 2 + 6);
  ellipse(x, y + h * 0.72, r * 2 + 6, r * 2 + 6);
  // 实体
  fill(255, 220, 90);
  ellipse(x, y + h * 0.28, r * 2, r * 2);
  ellipse(x, y + h * 0.72, r * 2, r * 2);
}

/* ========== 废墟系统：从时钟掉落的 segment ========== */
function spawnRuins() {
  // 额外“回声”segment：受速度滑块控制，从时钟区域随机掉落
  const speed = growthSlider ? growthSlider.value() : 1;
  const chance = (speed * 0.08) / 60;
  if (random() < chance) {
    const clockY = height * 0.12;
    const unitW = min(width * 0.09, 70);
    const unitH = unitW * 1.6;
    const clockW = 8 * (unitW + unitW * 0.25);
    const x = (width - clockW) / 2 + random(0, clockW);
    const y = clockY + random(0, unitH);
    const w = random(unitW * 0.35, unitW * 0.6);
    const h = random(unitH * 0.08, unitH * 0.14);
    ruins.push(new FallingSegment(x, y, w, h));
  }
}

class FallingSegment {
  constructor(x, y, w, h) {
    this.x = x;
    this.y = y;
    this.w = w;
    this.h = h;
    // 初始水平速度加入左偏，强化左侧堆积
    this.vx = random(-0.8, 0.4);
    this.vy = random(1, 3);
    this.rot = random(TWO_PI);
    this.rotSpeed = random(-0.05, 0.05);
    this.settled = false;
    this.golden = color(245 + random(10), 195 + random(40), 50 + random(40));
  }

  update() {
    if (this.settled) return;

    const surfaceY = ruinSurfaceY(this.x);

    if (this.y < surfaceY - 0.5) {
      // 空中下落：受重力加速度
      this.x += this.vx;
      this.y += this.vy;
      this.vy += GRAVITY;
      this.rot += this.rotSpeed;
    } else {
      // 接触表面，沿坡面滑动
      this.y = surfaceY;
      this.vy = 0;

      const slope = localSlopeAt(this.x);
      if (abs(slope) > SLOPE_THRESHOLD) {
        // 重力沿坡面的分量产生加速度
        this.vx += -slope * GRAVITY;
        this.vx *= SLIDE_FRICTION;
        this.x += this.vx;
        this.rot += this.rotSpeed;

        // 滑出画面则直接标记为定居，不再写入高度图
        if (this.x < -this.w || this.x > width + this.w) {
          this.settled = true;
        }
      } else {
        // 坡度足够平缓，真正定居并更新高度图
        this.settled = true;
        this.vx = 0;
        updateMoundMap(this);
      }
    }
  }

  draw() {
    push();
    translate(this.x, this.y);
    rotate(this.rot);
    noStroke();
    fill(this.golden);
    rect(-this.w / 2, -this.h / 2, this.w, this.h, 2);
    pop();
  }
}

function drawRuins() {
  for (let r of ruins) {
    r.update();
    r.draw();
  }
}

/* ========== 废墟堆积高度图 ========== */
function initMoundMap() {
  moundMap = new Array(ceil(width / BUCKET_SIZE) + 1).fill(0);
}

function rescaleMoundMap() {
  if (!moundMap || moundMap.length === 0) {
    initMoundMap();
    return;
  }
  const newLen = ceil(width / BUCKET_SIZE) + 1;
  const oldLen = moundMap.length;
  const scaled = new Array(newLen).fill(0);
  for (let i = 0; i < newLen; i++) {
    const src = (i / (newLen - 1)) * (oldLen - 1);
    const i0 = floor(src);
    const i1 = min(oldLen - 1, i0 + 1);
    const t = src - i0;
    scaled[i] = lerp(moundMap[i0] || 0, moundMap[i1] || 0, t);
  }
  moundMap = scaled;
}

function localMoundHeight(x) {
  if (!moundMap || moundMap.length === 0) return 0;
  const idx = x / BUCKET_SIZE;
  const i0 = floor(idx);
  const i1 = min(moundMap.length - 1, i0 + 1);
  const t = idx - i0;
  const h0 = moundMap[constrain(i0, 0, moundMap.length - 1)] || 0;
  const h1 = moundMap[i1] || 0;
  return lerp(h0, h1, t);
}

function localSlopeAt(x) {
  const hL = localMoundHeight(x - SLOPE_SAMPLE_DIST);
  const hR = localMoundHeight(x + SLOPE_SAMPLE_DIST);
  return (hR - hL) / (2 * SLOPE_SAMPLE_DIST);
}

function updateMoundMap(seg) {
  const topY = seg.y - seg.h / 2;
  const surfaceH = max(0, height - topY);
  const halfW = seg.w / 2;
  const startX = constrain(seg.x - halfW, 0, width);
  const endX = constrain(seg.x + halfW, 0, width);
  const i0 = floor(startX / BUCKET_SIZE);
  const i1 = ceil(endX / BUCKET_SIZE);
  for (let i = max(0, i0); i <= min(moundMap.length - 1, i1); i++) {
    moundMap[i] = max(moundMap[i], surfaceH);
  }
}

function getMoundHeight() {
  if (!moundMap || moundMap.length === 0) return 0;
  let maxH = 0;
  for (let h of moundMap) {
    if (h > maxH) maxH = h;
  }
  return min(height * 0.68, maxH);
}

function ruinSurfaceY(x) {
  return height - localMoundHeight(x);
}

/* ========== 花朵系统 ========== */
function spawnFlowers() {
  const density = flowerSlider ? flowerSlider.value() : 1;
  const settled = ruins.filter(r => r.settled);

  let x;
  if (settled.length > 8 && random() < 0.85) {
    // 优先在已有废墟附近生长：废墟越密集，被随机选中的概率越大
    const base = random(settled);
    x = constrain(base.x + random(-35, 35), 0, width);
  } else {
    // 少量探索废墟堆可能覆盖的区域
    const spread = width * 0.275;
    x = width / 2 + random(-spread, spread);
  }

  const localH = localMoundHeight(x);
  // 没有废墟的地方几乎不长花
  if (localH <= 2) return;

  // 非线性概率：低废墟处极少开花，高废墟处明显更密
  const normalized = localH / (height * 0.68);
  const flowerChance = pow(normalized, 1.6) * 0.14 * density;

  if (random() < flowerChance) {
    const surfaceY = ruinSurfaceY(x);
    const rootY = surfaceY + random(8, 20);
    flowers.push(new Flower(x, rootY, surfaceY));
  }

  if (flowers.length > 260) {
    flowers.splice(0, flowers.length - 260);
  }
}

class Flower {
  constructor(x, rootY, surfaceY) {
    this.x = x;
    this.rootY = rootY;
    this.surfaceY = surfaceY;
    this.stemH = random(35, 85);
    this.swayOffset = random(TWO_PI);
    this.swaySpeed = random(0.02, 0.05);
    this.petalColor = color(255, random(140, 190), random(160, 210));
    this.centerColor = color(255, 230, 120);
    this.size = random(4, 7);
    this.grow = 0; // 0 ~ 1 生长进度
  }

  update() {
    if (this.grow < 1) {
      this.grow += 0.01;
    }
  }

  draw() {
    const t = frameCount * this.swaySpeed + this.swayOffset;
    const currentStemH = this.stemH * this.grow;
    const topX = this.x + sin(t) * 8 * this.grow;
    const topY = this.surfaceY - currentStemH;

    stroke(120, 180, 120, 200);
    strokeWeight(2 * this.grow);
    noFill();
    bezier(this.x, this.rootY, this.x, this.rootY - currentStemH * 0.5, topX, topY + currentStemH * 0.3, topX, topY);

    if (this.grow < 0.3) return; // 花苞未开时不画花

    push();
    translate(topX, topY);
    noStroke();
    fill(this.petalColor);
    const bloomSize = this.size * this.grow;
    for (let i = 0; i < 5; i++) {
      const a = (TWO_PI / 5) * i;
      ellipse(cos(a) * bloomSize, sin(a) * bloomSize, bloomSize * 1.2, bloomSize * 1.2);
    }
    fill(this.centerColor);
    ellipse(0, 0, bloomSize * 0.8, bloomSize * 0.8);
    pop();
  }
}

function drawFlowers() {
  for (let f of flowers) {
    f.update();
    f.draw();
  }
}

/* ========== 漂浮气泡 ========== */
function initBubbles() {
  bubbles = [];
  for (let i = 0; i < 40; i++) {
    bubbles.push(new Bubble());
  }
}

function updateBubbles() {
  const target = particleSlider ? particleSlider.value() : 40;
  while (bubbles.length < target) bubbles.push(new Bubble());
  while (bubbles.length > target) bubbles.pop();

  for (let b of bubbles) {
    b.update();
  }
}

class Bubble {
  constructor() {
    this.reset(true);
  }

  reset(randomY = false) {
    this.x = random(width);
    this.y = randomY ? random(height) : height + random(10, 50);
    this.r = random(2, 6);
    this.speed = random(0.3, 1.2);
    this.wobble = random(TWO_PI);
    this.alpha = random(60, 160);
  }

  update() {
    this.y -= this.speed;
    this.x += sin(frameCount * 0.02 + this.wobble) * 0.3;
    if (this.y < -20) this.reset();
  }

  draw() {
    noStroke();
    fill(255, 255, 255, this.alpha);
    ellipse(this.x, this.y, this.r * 2, this.r * 2);
  }
}

function drawBubbles() {
  for (let b of bubbles) {
    b.draw();
  }
}

/* ========== 控件 ========== */
function createControls() {
  const panel = createDiv();
  panel.id("controls");

  const title = createElement("h2", "时间的废墟");
  title.parent(panel);

  createLabel(panel, "废墟生长速度");
  growthSlider = createSlider(0, 10, 6, 0.5);
  growthSlider.parent(panel);

  createLabel(panel, "花朵密度");
  flowerSlider = createSlider(0, 5, 1, 0.1);
  flowerSlider.parent(panel);

  createLabel(panel, "漂浮粒子数");
  particleSlider = createSlider(0, 120, 40, 1);
  particleSlider.parent(panel);

  createLabel(panel, "背景明暗");
  brightnessSlider = createSlider(0.3, 1.5, 1, 0.05);
  brightnessSlider.parent(panel);

  createLabel(panel, "色彩主题");
  themeSelect = createSelect();
  themeSelect.option("原帖青蓝", "cyan");
  themeSelect.option("暮色紫", "dusk");
  themeSelect.option("深夜黑", "night");
  themeSelect.selected("cyan");
  themeSelect.parent(panel);

  const row = createDiv();
  row.class("button-row");
  row.parent(panel);

  resetBtn = createButton("重置");
  resetBtn.parent(row);
  resetBtn.mousePressed(() => {
    ruins = [];
    flowers = [];
    initBubbles();
    initMoundMap();
  });

  pauseBtn = createButton("暂停");
  pauseBtn.parent(row);
  pauseBtn.mousePressed(() => {
    paused = !paused;
    pauseBtn.html(paused ? "继续" : "暂停");
  });

  saveBtn = createButton("保存");
  saveBtn.parent(row);
  saveBtn.mousePressed(() => saveCanvas("ruins_of_time", "png"));

  const hint = createP("拖动滑块或切换主题即可与画面互动。");
  hint.class("hint");
  hint.parent(panel);
}

function createLabel(parent, text) {
  const lbl = createElement("label", text);
  lbl.parent(parent);
  return lbl;
}
