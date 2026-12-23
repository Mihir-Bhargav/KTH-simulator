// Animated winter title / loading screen: twilight sky, KTH skyline silhouette, flags, snow, string lights.
const root = document.getElementById('title'), cv = document.getElementById('tcv'), ctx = cv.getContext('2d');
const fill = document.getElementById('tfill'), tip = document.getElementById('ttip');
let W = 0, H = 0, dpr = 1, mx = 0, my = 0, smx = 0, smy = 0, alive = true;
const rnd = (a, b) => a + Math.random() * (b - a);
const TIPS = [
  'Tip: press M to open the map and click anywhere to teleport',
  'Tip: Tekniska högskolan metro is right by the Entré',
  'Tip: press K to switch between winter and summer',
  'Tip: press L to change the snowfall',
  'Tip: press T to move the time of day. December days are short',
  'Tip: hop on a bike with B',
  'Tip: Café Entré and La Campus are a short walk from the main gate',
  'Tip: walk through the arch into Borggården',
];
let tipI = (Math.random() * TIPS.length) | 0;
function nextTip() { tip.style.opacity = 0; setTimeout(() => { tip.textContent = TIPS[tipI++ % TIPS.length]; tip.style.opacity = .6; }, 600); }
nextTip(); const tipTimer = setInterval(nextTip, 4200);

// ---- scene data (generated once, in normalised coordinates) ----
const stars = Array.from({ length: 140 }, () => ({ x: Math.random(), y: Math.random() * .55, r: rnd(.4, 1.3), p: rnd(0, 6.28), s: rnd(.6, 2) }));
const flakes = Array.from({ length: 260 }, () => ({ x: Math.random(), y: Math.random(), z: Math.random(), p: rnd(0, 6.28) }));
// skyline: blocks with windows, left to right; the main building with a clock tower sits in the middle-right.
const blocks = []; { let x = -0.02; while (x < 1.05) { const w = rnd(.045, .1), h = rnd(.09, .2); blocks.push({ x, w, h, win: Array.from({ length: 60 }, () => Math.random()), roof: Math.random() < .6 }); x += w * rnd(.7, 1); } }
const lamps = Array.from({ length: 7 }, (_, i) => ({ x: .08 + i * .14 + rnd(-.02, .02), p: rnd(0, 6.28) }));
const bulbCols = ['#ffd36e', '#ff8c6b', '#8fd3ff', '#fff3cf', '#ff6b8a', '#9be58b'];

function resize() { dpr = Math.min(devicePixelRatio || 1, 2); W = innerWidth; H = innerHeight; cv.width = W * dpr; cv.height = H * dpr; ctx.setTransform(dpr, 0, 0, dpr, 0, 0); }
addEventListener('resize', resize); resize();
addEventListener('pointermove', e => { mx = e.clientX / W - .5; my = e.clientY / H - .5; });

function sky(t) {
  const g = ctx.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, '#07173f'); g.addColorStop(.38, '#12378a'); g.addColorStop(.7, '#6b6fb0'); g.addColorStop(.88, '#e49a86'); g.addColorStop(1, '#ffc58a');
  ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  // aurora ribbons
  ctx.save(); ctx.globalCompositeOperation = 'lighter';
  for (let k = 0; k < 3; k++) {
    const gy = H * (.16 + k * .07), a = ctx.createLinearGradient(0, gy - H * .1, 0, gy + H * .12);
    a.addColorStop(0, 'rgba(80,255,190,0)'); a.addColorStop(.5, `rgba(${60 + k * 40},${230 - k * 40},${200 + k * 20},.10)`); a.addColorStop(1, 'rgba(120,120,255,0)');
    ctx.fillStyle = a; ctx.beginPath(); ctx.moveTo(0, gy + H * .12);
    for (let x = 0; x <= W; x += 24) ctx.lineTo(x, gy + Math.sin(x * .004 + t * .35 + k * 1.7) * H * .035 + Math.sin(x * .011 - t * .5 + k) * H * .012);
    ctx.lineTo(W, gy + H * .14); ctx.closePath(); ctx.fill();
  }
  ctx.restore();
  for (const s of stars) { ctx.globalAlpha = .35 + .65 * (.5 + .5 * Math.sin(t * s.s + s.p)); ctx.fillStyle = '#fff'; ctx.fillRect(s.x * W - smx * 6 * s.r, s.y * H - smy * 4, s.r, s.r); }
  ctx.globalAlpha = 1;
}

function skyline(t, base) {
  const ox = -smx * 22, sc = Math.min(W, H * 1.8);
  // far row (lighter, hazy)
  ctx.fillStyle = '#3d4d8c';
  for (const b of blocks) { const bw = b.w * W, bh = b.h * H * .8; ctx.fillRect(b.x * W + ox * .4, base - bh - H * .02, bw, bh + H * .02); }
  // near row with lit windows
  for (const b of blocks) {
    const bw = b.w * W, bh = b.h * H * 1.15, bx = b.x * W + ox, by = base - bh;
    ctx.fillStyle = '#16224d'; ctx.fillRect(bx, by, bw, bh + 4);
    if (b.roof) { ctx.beginPath(); ctx.moveTo(bx - 3, by); ctx.lineTo(bx + bw * .5, by - bh * .18); ctx.lineTo(bx + bw + 3, by); ctx.fill(); }
    ctx.fillStyle = '#eef3ff'; ctx.globalAlpha = .9; ctx.fillRect(bx - 3, by - 2, bw + 6, 3); ctx.globalAlpha = 1; // snow on the roof edge
    const cols = Math.max(2, (bw / 14) | 0), rows = Math.max(2, (bh / 20) | 0);
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      const v = b.win[(r * cols + c) % 60];
      if (v < .42) { ctx.fillStyle = `rgba(255,${200 + ((v * 90) | 0)},120,${.55 + .35 * Math.sin(t * .9 + v * 40)})`; ctx.fillRect(bx + 6 + c * (bw - 12) / cols, by + 8 + r * (bh - 14) / rows, 5, 8); }
    }
  }
  // the main building: long brick block, hip roof, clock tower, arch, flags
  const cx = W * .5 + ox * 1.3, bw = Math.min(W * .5, 760), bh = Math.min(H * .15, 130), bx = cx - bw / 2, by = base - bh;
  ctx.fillStyle = '#4a1f2c'; ctx.fillRect(bx, by, bw, bh + 4);
  ctx.fillStyle = '#2b1522'; ctx.beginPath(); ctx.moveTo(bx - 10, by); ctx.lineTo(bx + bw * .12, by - bh * .3); ctx.lineTo(bx + bw * .88, by - bh * .3); ctx.lineTo(bx + bw + 10, by); ctx.fill();
  ctx.fillStyle = '#eef3ff'; ctx.beginPath(); ctx.moveTo(bx - 10, by); ctx.lineTo(bx + bw * .12, by - bh * .3); ctx.lineTo(bx + bw * .88, by - bh * .3); ctx.lineTo(bx + bw + 10, by); ctx.lineTo(bx + bw + 6, by - 3); ctx.lineTo(bx + bw * .87, by - bh * .3 - 4); ctx.lineTo(bx + bw * .13, by - bh * .3 - 4); ctx.lineTo(bx - 6, by - 3); ctx.fill();
  const tx = cx, tw = bw * .08, ty = by - bh * .3 - bh * .42; // tower
  ctx.fillStyle = '#35202e'; ctx.fillRect(tx - tw / 2, ty, tw, bh * .42 + 2);
  ctx.fillStyle = '#2f7d6a'; ctx.beginPath(); ctx.moveTo(tx - tw * .6, ty); ctx.lineTo(tx, ty - bh * .26); ctx.lineTo(tx + tw * .6, ty); ctx.fill();
  ctx.fillStyle = '#ffe9a8'; ctx.beginPath(); ctx.arc(tx, ty + tw * .62, tw * .3, 0, 6.3); ctx.fill();
  ctx.strokeStyle = '#4a3a20'; ctx.lineWidth = 1.2; ctx.beginPath(); ctx.moveTo(tx, ty + tw * .62); ctx.lineTo(tx, ty + tw * .4); ctx.moveTo(tx, ty + tw * .62); ctx.lineTo(tx + tw * .17, ty + tw * .62); ctx.stroke();
  const cols = 14, rows = 3;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (Math.abs(c - (cols - 1) / 2) < 1.2 && r > 0) continue;
    const v = Math.sin(r * 12.9 + c * 4.1) * .5 + .5;
    ctx.fillStyle = v < .6 ? `rgba(255,214,140,${.7 + .25 * Math.sin(t + c)})` : '#251622';
    ctx.fillRect(bx + 14 + c * (bw - 28) / cols, by + 12 + r * (bh - 30) / rows, (bw - 28) / cols * .55, (bh - 30) / rows * .6);
  }
  ctx.fillStyle = '#12091a'; const aw = bw * .09, ah = bh * .55; // arch
  ctx.beginPath(); ctx.moveTo(cx - aw, base); ctx.lineTo(cx - aw, base - ah + aw); ctx.arc(cx, base - ah + aw, aw, Math.PI, 0); ctx.lineTo(cx + aw, base); ctx.fill();
  ctx.fillStyle = 'rgba(255,200,110,.5)'; ctx.fillRect(cx - aw * .35, base - ah * .7, aw * .7, ah * .7);
  // flags either side of the arch
  for (const sgn of [-1, 1]) {
    const px = cx + sgn * bw * .2, ph = bh * 1.45, py = base;
    ctx.strokeStyle = '#6b4a3a'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(px, py); ctx.lineTo(px, py - ph); ctx.stroke();
    const fw = bh * .55, fh = fw * .62, fx = px, fy = py - ph + 2;
    for (let i = 0; i < fw; i += 3) {
      const wv = Math.sin(i * .09 - t * 3.2 + sgn) * (3 + i * .05), x = fx + i;
      ctx.fillStyle = '#1565b3'; ctx.fillRect(x, fy + wv, 3.2, fh);
      ctx.fillStyle = '#fecc00'; ctx.fillRect(x, fy + wv + fh * .4, 3.2, fh * .2);
      if (i > fw * .28 && i < fw * .45) ctx.fillRect(x, fy + wv, 3.2, fh);
    }
  }
}

function ground(t, base) {
  const g = ctx.createLinearGradient(0, base, 0, H); g.addColorStop(0, '#dfe6f7'); g.addColorStop(1, '#a9b6d8');
  ctx.fillStyle = g; ctx.beginPath(); ctx.moveTo(0, base);
  for (let x = 0; x <= W; x += 30) ctx.lineTo(x, base + Math.sin(x * .006) * 5 - 2);
  ctx.lineTo(W, H); ctx.lineTo(0, H); ctx.fill();
  // lamp posts with warm glow
  for (const l of lamps) {
    const x = l.x * W - smx * 30, y = base + 8, h = H * .1;
    ctx.strokeStyle = '#1b2447'; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x, y - h); ctx.stroke();
    const gl = ctx.createRadialGradient(x, y - h, 0, x, y - h, h * 1.6), f = .75 + .25 * Math.sin(t * 2 + l.p);
    gl.addColorStop(0, `rgba(255,214,130,${.55 * f})`); gl.addColorStop(1, 'rgba(255,214,130,0)');
    ctx.fillStyle = gl; ctx.fillRect(x - h * 1.6, y - h * 2.6, h * 3.2, h * 3.2);
    ctx.fillStyle = '#fff3cf'; ctx.beginPath(); ctx.arc(x, y - h, 3.5, 0, 6.3); ctx.fill();
  }
}

function stringLights(t) {
  // two swags across the top, bulbs twinkle in a chase pattern
  for (let s = 0; s < 2; s++) {
    const y0 = H * (.0 + s * .045) - 6, sag = H * (.07 - s * .02), n = 26 + s * 4;
    ctx.strokeStyle = 'rgba(20,24,40,.8)'; ctx.lineWidth = 1.3; ctx.beginPath();
    for (let i = 0; i <= 60; i++) { const u = i / 60, x = u * W, y = y0 + Math.sin(u * Math.PI * 2 * 2) * 0 + (1 - Math.pow(2 * ((u * 2) % 1) - 1, 2)) * sag; i ? ctx.lineTo(x, y) : ctx.moveTo(x, y); }
    ctx.stroke();
    for (let i = 0; i < n; i++) {
      const u = (i + .5) / n, x = u * W, k = (u * 2) % 1, y = y0 + (1 - Math.pow(2 * k - 1, 2)) * sag + 6;
      const tw = .5 + .5 * Math.sin(t * 2.6 - i * .7 + s), col = bulbCols[(i + s * 2) % bulbCols.length];
      ctx.globalAlpha = .25 + .75 * tw; ctx.fillStyle = col; ctx.shadowColor = col; ctx.shadowBlur = 14; ctx.beginPath(); ctx.arc(x, y, 3.4, 0, 6.3); ctx.fill();
    }
    ctx.shadowBlur = 0; ctx.globalAlpha = 1;
  }
}

function snow(t, dt, layer) {
  ctx.fillStyle = '#fff';
  for (const f of flakes) {
    const near = f.z > .66 ? 2 : f.z > .33 ? 1 : 0; if (near !== layer) continue;
    const sp = (.04 + f.z * .09) * H; f.y += sp * dt / H * 1; f.x += Math.sin(t * .6 + f.p) * .00025 + .00008 * (1 + f.z);
    if (f.y > 1.02) { f.y = -.02; f.x = Math.random(); } if (f.x > 1.02) f.x = -.02;
    const r = .8 + f.z * 2.6; ctx.globalAlpha = .35 + f.z * .55;
    ctx.beginPath(); ctx.arc(f.x * W - smx * (10 + f.z * 40), f.y * H, r, 0, 6.3); ctx.fill();
  }
  ctx.globalAlpha = 1;
}

let last = performance.now(), T = 0;
function frame(now) {
  if (!alive) return;
  const dt = Math.min(.05, (now - last) / 1000); last = now; T += dt;
  smx += (mx - smx) * .05; smy += (my - smy) * .05;
  const base = H * .92;
  sky(T); snow(T, dt, 0); skyline(T, base); snow(T, dt, 1); ground(T, base); stringLights(T); snow(T, dt, 2);
  requestAnimationFrame(frame);
}
requestAnimationFrame(frame);

// ---- public API used by main.js ----
export function setProgress(frac, msg) { fill.style.width = Math.max(4, Math.min(100, frac * 100)) + '%'; if (msg) document.getElementById('loading').textContent = msg; }
export function setReady() { setProgress(1); root.classList.add('ready'); const b = document.getElementById('play'); b.disabled = false; setTimeout(() => b.focus({ preventScroll: true }), 300); addEventListener('keydown', onKey); }
function onKey(e) { if (e.code === 'Enter' || e.code === 'Space') { e.preventDefault(); document.getElementById('play').click(); } }
export function hideTitle() {
  removeEventListener('keydown', onKey); root.classList.add('out'); clearInterval(tipTimer);
  setTimeout(() => { alive = false; root.style.display = 'none'; }, 950);
}
