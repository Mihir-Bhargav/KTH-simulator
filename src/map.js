import { heightAt } from './terrain.js';
import { proj } from './config.js';

// Full-screen campus map: press M (or click the minimap) to open, scroll to zoom, drag to pan,
// click anywhere to teleport, search places on the right. Esc / M closes.
const CSS = `
#map{display:none;position:fixed;inset:0;z-index:20;background:#e9edf3;font-family:Inter,system-ui,sans-serif;color:#1f2a3a;animation:mapin .28s ease-out}
@keyframes mapin{from{opacity:0;transform:scale(1.015)}to{opacity:1;transform:none}}
#map canvas{display:block;position:absolute;inset:0;cursor:crosshair}
#map.drag canvas{cursor:grabbing}
.mglass{position:fixed;background:rgba(255,255,255,.86);backdrop-filter:blur(14px) saturate(1.3);border-radius:16px;box-shadow:0 8px 30px rgba(20,35,70,.22),0 0 0 1px rgba(20,35,70,.06)}
#maptitle{left:18px;top:18px;padding:12px 18px 12px 14px;display:flex;align-items:center;gap:12px}
#maptitle b{display:block;font-size:15px;letter-spacing:.04em}
#maptitle span{display:block;font-size:12px;opacity:.65;margin-top:2px}
#maptitle img{width:40px;height:40px;border-radius:11px;box-shadow:0 2px 8px rgba(25,84,166,.35)}
#mapside{right:18px;top:18px;bottom:18px;width:272px;display:flex;flex-direction:column;padding:12px;box-sizing:border-box}
#mapq{width:100%;box-sizing:border-box;border:0;outline:0;background:#eef1f6;border-radius:10px;padding:10px 12px;font:inherit;font-size:13px;color:#1f2a3a;margin-bottom:8px}
#mapq:focus{box-shadow:0 0 0 2px #1954a6}
#maplist{overflow:auto;flex:1;margin:0 -4px;padding:0 4px;scrollbar-width:thin}
#maplist h6{margin:10px 0 4px;font-size:10.5px;letter-spacing:.14em;opacity:.55;font-weight:700}
.mrow{display:flex;align-items:center;gap:9px;padding:6px 8px;border-radius:9px;cursor:pointer;font-size:13px;line-height:1.2}
.mrow:hover{background:#e3ebf8}
.mrow s{width:11px;height:11px;border-radius:50%;flex:none;box-shadow:0 0 0 2px #fff,0 0 0 3px rgba(0,0,0,.12)}
.mrow small{display:block;opacity:.55;font-size:11px;margin-top:1px}
#mapzoom{left:18px;bottom:46px;display:flex;flex-direction:column;overflow:hidden}
#mapzoom button{width:40px;height:40px;border:0;background:transparent;font:500 22px Inter,sans-serif;color:#1f2a3a;cursor:pointer}
#mapzoom button:hover{background:#e3ebf8}
#mapzoom button+button{border-top:1px solid rgba(20,35,70,.1)}
#mapscale{left:70px;bottom:50px;padding:6px 12px;font-size:11px;display:flex;align-items:center;gap:8px;border-radius:10px}
#mapscale div{height:6px;border:2px solid #1f2a3a;border-top:0}
#maphint{position:fixed;top:auto;left:50%;bottom:16px;transform:translateX(-50%);background:rgba(25,38,72,.88);color:#fff;padding:8px 18px;border-radius:20px;font-size:12.5px;letter-spacing:.04em;pointer-events:none}
#maptip{position:fixed;pointer-events:none;background:rgba(25,38,72,.94);color:#fff;padding:5px 11px;border-radius:8px;font-size:12px;white-space:nowrap}
#maptip:empty{display:none}
#mapcompass{right:306px;top:18px;width:46px;height:46px;border-radius:50%;display:flex;align-items:center;justify-content:center}
`;

export function setupMap(osm, world, state, blocked, area) {
  const st = document.createElement('style'); st.textContent = CSS; document.head.appendChild(st);
  const el = document.createElement('div'); el.id = 'map';
  el.innerHTML = `<canvas></canvas>
    <div id="maptitle" class="mglass"><img src="/favicon-64.png" alt="KTH"><div><b>KTH Campus</b><span>Stockholm · Valhallavägen</span></div></div>
    <div id="mapcompass" class="mglass"><svg width="30" height="30" viewBox="-15 -15 30 30"><path d="M0-12L5 2 0 -1-5 2Z" fill="#d6423a"/><path d="M0 12L5-2 0 1-5-2Z" fill="#9aa5b8"/><text y="-3" x="0" font-size="0"></text></svg></div>
    <div id="mapside" class="mglass"><input id="mapq" placeholder="Search places…  (e.g. Nymble, La Campus)" autocomplete="off" spellcheck="false"><div id="maplist"></div></div>
    <div id="mapzoom" class="mglass"><button data-z="1" title="Zoom in">+</button><button data-z="-1" title="Zoom out">−</button><button data-z="0" title="Centre on campus" style="font-size:15px">◎</button></div>
    <div id="mapscale" class="mglass"><div></div><span></span></div>
    <div id="maphint">Click anywhere to teleport · scroll to zoom · drag to pan · M / Esc to close</div><div id="maptip"></div>`;
  document.body.appendChild(el);
  const cv = el.querySelector('canvas'), ctx = cv.getContext('2d'), tip = el.querySelector('#maptip');
  const listEl = el.querySelector('#maplist'), qEl = el.querySelector('#mapq'), scaleBar = el.querySelector('#mapscale div'), scaleTxt = el.querySelector('#mapscale span');

  const items = osm.elements.filter(e => e.geometry && e.tags).map(e => ({ t: e.tags, pts: e.geometry.map(p => proj(p.lat, p.lon)) }));
  const water = items.filter(i => i.t.natural === 'water' || i.t.waterway === 'riverbank');
  const green = items.filter(i => i.t.leisure === 'park' || i.t.leisure === 'garden' || i.t.leisure === 'pitch' || i.t.landuse === 'grass' || i.t.landuse === 'forest' || i.t.natural === 'wood' || i.t.natural === 'scrub');
  const woods = new Set(green.filter(i => i.t.landuse === 'forest' || i.t.natural === 'wood'));
  const roads = items.filter(i => i.t.highway && !/steps|footway|path|pedestrian|cycleway|track|corridor/.test(i.t.highway));
  const paths = items.filter(i => i.t.highway && /footway|path|pedestrian|cycleway|track/.test(i.t.highway));
  const stairs = items.filter(i => i.t.highway === 'steps');
  const blds = items.filter(i => i.t.building);

  let sc = 1, cx = 200, cz = 40, minSc = 0.5, base = null, dirty = true, open = false, mxy = [null, null], t0 = 0, raf = 0;
  const W = () => innerWidth, H = () => innerHeight;
  const toS = (x, z) => [(x - cx) * sc + W() / 2, (z - cz) * sc + H() / 2];
  const toW = (sx, sy) => [(sx - W() / 2) / sc + cx, (sy - H() / 2) / sc + cz];
  function fit() { const ax = area.x1 - area.x0, az = area.z1 - area.z0; minSc = Math.min(W() / ax, H() / az) * 0.96; }
  function home() { fit(); sc = Math.max(minSc, Math.min(W() / 760, H() / 560)); cx = 200; cz = 40; dirty = true; }
  function clampView() { sc = Math.max(minSc, Math.min(7, sc)); cx = Math.max(area.x0, Math.min(area.x1, cx)); cz = Math.max(area.z0, Math.min(area.z1, cz)); }
  function zoomAt(f, sx, sy) { const [wx, wz] = toW(sx, sy); sc *= f; clampView(); cx = wx - (sx - W() / 2) / sc; cz = wz - (sy - H() / 2) / sc; clampView(); dirty = true; }

  // ---------------- base layer (re-rendered only when the view changes) ----------------
  function render() {
    const dpr = Math.min(devicePixelRatio || 1, 2); cv.width = W() * dpr; cv.height = H() * dpr; cv.style.width = W() + 'px'; cv.style.height = H() + 'px';
    if (!base) base = document.createElement('canvas'); base.width = cv.width; base.height = cv.height;
    const b = base.getContext('2d'); b.setTransform(dpr, 0, 0, dpr, 0, 0);
    const path = (pts, close) => { b.beginPath(); for (let i = 0; i < pts.length; i++) { const [sx, sy] = toS(pts[i][0], pts[i][1]); i ? b.lineTo(sx, sy) : b.moveTo(sx, sy); } if (close) b.closePath(); };
    // land: soft snow-white to blue-grey
    const g = b.createLinearGradient(0, 0, 0, H()); g.addColorStop(0, '#f2f4f8'); g.addColorStop(1, '#e4e9f1'); b.fillStyle = g; b.fillRect(0, 0, W(), H());
    for (const { pts } of green) { /* parks */ }
    for (const it of green) { path(it.pts, 1); b.fillStyle = woods.has(it) ? '#b8d3a6' : '#d2e6c1'; b.fill(); }
    for (const it of water) { path(it.pts, 1); b.fillStyle = '#b6d6ee'; b.fill(); b.strokeStyle = '#8fbbdc'; b.lineWidth = 1.6; b.stroke(); }
    b.lineCap = 'round'; b.lineJoin = 'round';
    const rw = t => /motorway|trunk|primary/.test(t) ? 11 : /secondary/.test(t) ? 9 : /tertiary/.test(t) ? 8 : /residential|unclassified|living/.test(t) ? 6 : 4;
    for (const pass of [0, 1]) for (const { t, pts } of roads) { const w = Math.max(1.6, rw(t.highway) * sc); path(pts, 0); b.strokeStyle = pass ? (/primary|secondary|tertiary/.test(t.highway) ? '#ffffff' : '#fbfcfe') : '#c3cad6'; b.lineWidth = pass ? w : w + 2.2; b.stroke(); }
    for (const { pts } of paths) { path(pts, 0); b.strokeStyle = 'rgba(255,255,255,.95)'; b.lineWidth = Math.max(1.6, 2.2 * sc * .8 + .8); b.stroke(); path(pts, 0); b.strokeStyle = 'rgba(214,196,160,.85)'; b.lineWidth = Math.max(.9, 1.1 * sc * .8 + .3); b.stroke(); }
    b.setLineDash([]); for (const { pts } of stairs) { path(pts, 0); b.strokeStyle = '#b9a58a'; b.lineWidth = Math.max(1.2, 2 * sc); b.setLineDash([1.5, 1.5]); b.stroke(); } b.setLineDash([]);
    // buildings: soft shadow, then fill
    b.save(); b.shadowColor = 'rgba(30,45,80,.28)'; b.shadowBlur = Math.min(8, 2 + sc * 2); b.shadowOffsetX = 1.5; b.shadowOffsetY = 2.5;
    for (const { t, pts } of blds) { path(pts, 1); b.fillStyle = '#e3d9c6'; b.fill(); } b.restore();
    for (const { t, pts } of blds) { const k = (t.name || '').startsWith('KTH'); path(pts, 1); b.fillStyle = k ? '#2f6cc0' : '#efe6d3'; b.fill(); b.strokeStyle = k ? '#1a4a93' : '#cfc3aa'; b.lineWidth = k ? 1.3 : .8; b.stroke(); }
    // labels, KTH first, de-overlapped; the smaller buildings only when zoomed in
    b.textAlign = 'center'; b.textBaseline = 'middle'; const placed = [];
    const names = world.named.filter(n => !n.poi).slice().sort((a, c) => (c.name.startsWith('KTH') | 0) - (a.name.startsWith('KTH') | 0));
    for (const n of names) {
      const k = n.name.startsWith('KTH'); if (!k && sc < 1.1) continue;
      const [sx, sy] = toS(n.x, n.z); if (sx < -40 || sy < -20 || sx > W() + 40 || sy > H() + 20) continue;
      const fs = Math.max(10, Math.min(15, 9 + sc * 1.8)); b.font = `${k ? 700 : 600} ${fs}px Inter, system-ui, sans-serif`; const w = b.measureText(n.name).width;
      if (placed.some(p => Math.abs(p[0] - sx) < (p[2] + w) / 2 + 6 && Math.abs(p[1] - sy) < fs + 4)) continue; placed.push([sx, sy, w]);
      b.lineWidth = 3.5; b.strokeStyle = 'rgba(255,255,255,.92)'; b.strokeText(n.name, sx, sy); b.fillStyle = k ? '#12408a' : '#4a5260'; b.fillText(n.name, sx, sy);
    }
    // soft vignette
    const v = b.createRadialGradient(W() / 2, H() / 2, Math.min(W(), H()) * .45, W() / 2, H() / 2, Math.max(W(), H()) * .78); v.addColorStop(0, 'rgba(25,40,80,0)'); v.addColorStop(1, 'rgba(25,40,80,.18)'); b.fillStyle = v; b.fillRect(0, 0, W(), H());
    dirty = false; labelBoxes = placed; updateScale();
  }
  let labelBoxes = [];
  function updateScale() {
    const nice = [10, 20, 50, 100, 200, 500, 1000]; let m = nice[0]; for (const n of nice) if (n * sc <= 150) m = n;
    scaleBar.style.width = m * sc + 'px'; scaleTxt.textContent = m >= 1000 ? m / 1000 + ' km' : m + ' m';
  }

  // ---------------- student-life markers (poi.js): metro, cafés, restaurants, KTH Entré ----------------
  const POIS = () => (world.pois || []).filter(p => !p.hidden);
  const STY = { metro: ['#0a7cc1', 'T'], cafe: ['#8a5a34', 'cup'], restaurant: ['#c0392b', 'fork'], kth: ['#1954a6', 'KTH'] };
  function pin(c, p, hot, taken) {
    const [sx, sy] = toS(p.x, p.z); if (sx < -30 || sy < -30 || sx > W() + 30 || sy > H() + 30) return;
    const [col, ic] = STY[p.kind] || STY.cafe, r = hot ? 14 : 12;
    c.save(); c.translate(sx, sy); c.shadowColor = 'rgba(15,25,60,.4)'; c.shadowBlur = 6; c.shadowOffsetY = 2;
    c.fillStyle = col; c.strokeStyle = '#fff'; c.lineWidth = 2.6; c.beginPath(); c.arc(0, -r - 5, r, Math.PI * .83, Math.PI * .17, false); c.lineTo(0, 0); c.closePath(); c.fill(); c.stroke(); c.shadowBlur = 0; c.shadowOffsetY = 0;
    c.translate(0, -r - 5); c.fillStyle = '#fff'; c.strokeStyle = '#fff'; c.textAlign = 'center'; c.textBaseline = 'middle';
    if (ic === 'T') { c.font = `800 ${r}px Inter, sans-serif`; c.fillText('T', 0, 1); }
    else if (ic === 'KTH') { c.font = `800 ${r - 4}px Georgia, serif`; c.fillText('KTH', 0, 1); }
    else if (ic === 'cup') { c.fillRect(-5, -3, 8, 7); c.lineWidth = 1.6; c.beginPath(); c.arc(4, 0.5, 2.5, -1.5, 1.5); c.stroke(); c.fillRect(-6, 5, 11, 1.5); }
    else { c.lineWidth = 1.8; c.beginPath(); c.moveTo(-3, -6); c.lineTo(-3, 6); c.moveTo(-5, -6); c.lineTo(-5, -2); c.moveTo(-1, -6); c.lineTo(-1, -2); c.moveTo(3, 6); c.lineTo(3, -6); c.quadraticCurveTo(6, -3, 5, 0); c.lineTo(3, 0); c.stroke(); }
    c.restore();
    c.font = '700 12px Inter, system-ui, sans-serif'; c.textAlign = 'left'; c.textBaseline = 'middle'; c.lineWidth = 3.6; c.strokeStyle = 'rgba(255,255,255,.95)'; c.fillStyle = '#17233d';
    const tw = c.measureText(p.name).width;
    for (const dy of [0, 16, -16, 32, -32]) { const R = [sx + r + 3, sy - r - 5 + dy - 8, sx + r + 8 + tw, sy - r - 5 + dy + 8]; if (!taken.some(q => R[0] < q[2] && R[2] > q[0] && R[1] < q[3] && R[3] > q[1])) { taken.push(R); c.strokeText(p.name, sx + r + 5, sy - r - 5 + dy); c.fillText(p.name, sx + r + 5, sy - r - 5 + dy); break; } }
  }
  const hotPoi = (mx, my) => { let b = null, bd = 20; for (const p of POIS()) { const [sx, sy] = toS(p.x, p.z), d = Math.hypot(sx - mx, sy - 17 - my); if (d < bd) { bd = d; b = p; } } return b; };
  function goPoi(p) { const [x, z] = spot(...(p.spot || [p.x, p.z])); teleport(x, z); if (p.face != null) { state.camYaw = p.face + Math.PI; state.yaw = p.face; } show(false); }
  function teleport(x, z) { state.x = x; state.z = z; state.y = heightAt(x, z); state.vy = 0; }

  // ---------------- side panel ----------------
  function buildList() {
    const q = qEl.value.trim().toLowerCase(), ps = POIS(), rows = [];
    const pm = ps.filter(p => !q || p.name.toLowerCase().includes(q) || (p.sub || '').toLowerCase().includes(q));
    const seen = new Set(); const nm = world.named.filter(n => { if (n.poi || !n.name || n.name.length < 3 || seen.has(n.name)) return false; if (q && !n.name.toLowerCase().includes(q)) return false; seen.add(n.name); return true; }).slice(0, q ? 30 : 12);
    if (pm.length) rows.push('<h6>STUDENT LIFE</h6>' + pm.map(p => `<div class="mrow" data-p="${ps.indexOf(p)}"><s style="background:${(STY[p.kind] || STY.cafe)[0]}"></s><div>${p.name}${p.sub ? `<small>${p.sub}</small>` : ''}</div></div>`).join(''));
    if (nm.length) rows.push('<h6>' + (q ? 'BUILDINGS' : 'LANDMARKS') + '</h6>' + nm.map((n, i) => `<div class="mrow" data-n="${world.named.indexOf(n)}"><s style="background:${n.name.startsWith('KTH') ? '#2f6cc0' : '#cbbf9f'}"></s><div>${n.name}</div></div>`).join(''));
    if (!rows.length) rows.push('<h6>NO MATCHES</h6>');
    listEl.innerHTML = rows.join('');
    listEl.querySelectorAll('.mrow').forEach(d => d.addEventListener('click', () => {
      if (d.dataset.p != null) goPoi(POIS()[+d.dataset.p]); else { const n = world.named[+d.dataset.n]; const [x, z] = spot(n.x, n.z); teleport(x, z); show(false); }
    }));
  }
  qEl.addEventListener('input', buildList); qEl.addEventListener('keydown', e => { e.stopPropagation(); if (e.code === 'Escape') { qEl.blur(); show(false); } });
  el.querySelector('#mapzoom').addEventListener('click', e => { const z = e.target.dataset && e.target.dataset.z; if (z == null) return; if (z === '0') home(); else zoomAt(z > 0 ? 1.45 : 1 / 1.45, W() / 2, H() / 2); });

  // ---------------- frame loop while open ----------------
  function overlay(now) {
    if (!open) return; raf = requestAnimationFrame(overlay);
    if (dirty || !base) render();
    ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.drawImage(base, 0, 0); const dpr = cv.width / W(); ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    const taken = labelBoxes.map(p => [p[0] - p[2] / 2 - 2, p[1] - 9, p[0] + p[2] / 2 + 2, p[1] + 9]);
    const hp = mxy[0] != null && !dragging ? hotPoi(...mxy) : null; for (const p of POIS()) if (p !== hp) pin(ctx, p, false, taken); if (hp) pin(ctx, hp, true, []);
    // player: pulsing ring + arrow
    const [px, py] = toS(state.x, state.z), ph = ((now - t0) / 1400) % 1;
    ctx.save(); ctx.translate(px, py);
    ctx.strokeStyle = `rgba(230,57,70,${.55 * (1 - ph)})`; ctx.lineWidth = 2.5; ctx.beginPath(); ctx.arc(0, 0, 10 + ph * 22, 0, 7); ctx.stroke();
    ctx.rotate(-state.yaw + Math.PI); ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 5; ctx.fillStyle = '#e63946'; ctx.strokeStyle = '#fff'; ctx.lineWidth = 2.4; ctx.lineJoin = 'round';
    ctx.beginPath(); ctx.moveTo(0, -12); ctx.lineTo(8.5, 9); ctx.lineTo(0, 4); ctx.lineTo(-8.5, 9); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore();
    if (mxy[0] != null && !dragging && !hp) { ctx.strokeStyle = 'rgba(25,84,166,.9)'; ctx.fillStyle = 'rgba(25,84,166,.12)'; ctx.lineWidth = 2; ctx.beginPath(); ctx.arc(mxy[0], mxy[1], 11, 0, 7); ctx.fill(); ctx.stroke(); ctx.beginPath(); ctx.arc(mxy[0], mxy[1], 2, 0, 7); ctx.fillStyle = '#1954a6'; ctx.fill(); }
  }
  const show = (v) => { if (v === open) return; open = v; el.style.display = v ? 'block' : 'none'; cancelAnimationFrame(raf); if (v) { home(); cx = state.x * .5 + 100; cz = state.z * .5 + 20; if (Math.hypot(state.x - 200, state.z - 40) > 420) { cx = state.x; cz = state.z; } clampView(); dirty = true; t0 = performance.now(); buildList(); raf = requestAnimationFrame(overlay); } else qEl.blur(); };
  function spot(x, z) {
    if (!blocked(x, z, 1.2)) return [x, z];
    for (let r = 2; r < 80; r += 2) for (let k = 0; k < 24; k++) { const a = x + Math.cos(k / 24 * 6.2832) * r, c = z + Math.sin(k / 24 * 6.2832) * r; if (!blocked(a, c, 1.2)) return [a, c]; }
    return [x, z];
  }
  function nearestName(x, z) { let best = null, bd = 30; for (const n of world.named) { const d = Math.hypot(n.x - x, n.z - z); if (d < bd) { bd = d; best = n; } } return best; }

  // ---------------- pointer: pan / click-to-teleport / zoom ----------------
  let dragging = false, down = null;
  cv.addEventListener('pointerdown', e => { down = [e.clientX, e.clientY, cx, cz]; cv.setPointerCapture(e.pointerId); });
  cv.addEventListener('pointermove', e => {
    mxy = [e.offsetX, e.offsetY];
    if (down) { const dx = e.clientX - down[0], dy = e.clientY - down[1]; if (dragging || Math.hypot(dx, dy) > 5) { dragging = true; el.classList.add('drag'); cx = down[2] - dx / sc; cz = down[3] - dy / sc; clampView(); dirty = true; tip.textContent = ''; return; } }
    const [wx, wz] = toW(...mxy), hp = hotPoi(...mxy), n = hp || nearestName(wx, wz);
    tip.textContent = hp ? hp.name + (hp.sub ? ' · ' + hp.sub : '') + ' · click to go' : n ? n.name : ''; tip.style.left = e.clientX + 16 + 'px'; tip.style.top = e.clientY + 12 + 'px';
  });
  cv.addEventListener('pointerup', e => {
    const was = dragging; down = null; dragging = false; el.classList.remove('drag'); if (was) return;
    const hp = hotPoi(e.offsetX, e.offsetY); if (hp) { goPoi(hp); return; }
    const [wx, wz] = toW(e.offsetX, e.offsetY), [x, z] = spot(wx, wz); teleport(x, z); show(false);
  });
  cv.addEventListener('pointerleave', () => { mxy = [null, null]; tip.textContent = ''; });
  cv.addEventListener('wheel', e => { e.preventDefault(); zoomAt(Math.exp(-e.deltaY * 0.0016), e.offsetX, e.offsetY); }, { passive: false });
  addEventListener('keydown', e => { if (document.activeElement === qEl) return; if (e.code === 'KeyM') show(!open); else if (open && e.code === 'Escape') show(false); else if (open && (e.key === '+' || e.key === '=')) zoomAt(1.3, W() / 2, H() / 2); else if (open && e.key === '-') zoomAt(1 / 1.3, W() / 2, H() / 2); });
  document.getElementById('mini').addEventListener('click', () => show(true));
  addEventListener('resize', () => { if (open) { fit(); clampView(); dirty = true; } });
  return { show, isOpen: () => open };
}
