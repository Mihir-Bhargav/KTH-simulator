// Facade grammar: turns OSM tags + location + hash into a building "spec" (materials, palette, window
// grammar, trims, roof). All colours are linear RGB triplets.
import * as THREE from 'three';
import { hash } from './config.js';

const L = (h) => { const c = new THREE.Color(h); return [c.r, c.g, c.b]; };
const mix = (a, b, t) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const pick = (R, arr) => arr[Math.floor(R() * arr.length) % arr.length];

// Stockholm stone-city plaster palettes: [wall, trim]  (saturated warm earth pigments, as on Östermalm)
const STUCCO = [
  ['#d6a445', '#f0e2bf'], ['#dcb25a', '#f3e6c6'], ['#c4693f', '#efdcc2'], ['#d98e6c', '#f2e1cf'], ['#a8442e', '#ead8bd'],
  ['#d2b07a', '#efe3c8'], ['#9fb08d', '#e8e9d6'], ['#8ea383', '#e4e6d4'], ['#8ea4ad', '#e6eae6'], ['#c98579', '#efdcd2'],
  ['#e3cf9f', '#b59c70'], ['#8a5a3c', '#e0ccab'], ['#e0a35f', '#f4e4c8'], ['#c9a577', '#f1e6cf'], ['#b4aea2', '#ece8df'],
  ['#cf8a4a', '#f2e3c7'], ['#b9572f', '#efdfc6'], ['#d7bb7c', '#f4ead2'], ['#a3794f', '#eee0c4'], ['#c2b089', '#f1e9d6'],
];
// dressed sandstone / limestone ashlar facades: [blocks, trim]
const STONE = [['#c8a274', '#eadcc0'], ['#c09a6c', '#e8d8b8'], ['#d0b285', '#f0e4c8'], ['#b88f63', '#e6d3b2'], ['#c7b596', '#eee6d4'], ['#bfa07c', '#efe2c6']];
const FUNC = [['#e0c98f', '#f2ead6'], ['#d6b77c', '#efe5cf'], ['#c9c2b0', '#ebe8e0'], ['#ddd5c2', '#b8b1a0'], ['#d2a35e', '#efe3c6'], ['#b6b8ae', '#e6e6e0'], ['#cf8f5a', '#efe0c8'], ['#a9b59a', '#e9ebdf'], ['#d8b2a0', '#f1e4da']];
const ROOF = { black: '#38393c', grey: '#5d6166', tile: '#a5513a', tileDark: '#7f3f2c', copper: '#6aa48c', copperDark: '#578d78', brown: '#6b3b2a', slate: '#4a4d55' };
// colour names found in building:colour mapped to architectural pigments
const COLNAME = { yellow: '#d9ac4f', white: '#e6dfcf', beige: '#d8c29a', moccasin: '#e2b77c', wheat: '#dcc08f', khaki: '#cdb27a', gray: '#b5b0a6', grey: '#b5b0a6', lightgray: '#c9c5bc', lightgrey: '#c9c5bc', silver: '#c3c1bb',
  red: '#b0533a', darkred: '#8d3a2a', brown: '#8d5a3b', orange: '#d98a45', pink: '#d9a08f', green: '#9aae8a', blue: '#93a8b3', cream: '#e6d6ad', tan: '#c9a273', salmon: '#d98e6c', ivory: '#ebe3cc', black: '#4a4a4a' };

function hsvJitter(c, R, dh, ds, dv) { // c linear rgb; small hue / saturation / value shifts
  const col = new THREE.Color(c[0], c[1], c[2]), hsl = {}; col.getHSL(hsl);
  col.setHSL((hsl.h + (R() - 0.5) * 2 * dh + 1) % 1, Math.min(1, hsl.s * (1 + (R() - 0.5) * 2 * ds)), hsl.l);
  const v = 1 + (R() - 0.5) * 2 * dv; return [col.r * v, col.g * v, col.b * v];
}

const hipProfile = (s, max) => ({ breaks: [max / s], f: (z) => Math.min(z * s, max) });
const mansardProfile = (s1, b1, s2, max) => { const top = b1 * s1; const b2 = b1 + Math.max(0.01, (max - top) / s2); return { breaks: [b1, b2], f: (z) => z < b1 ? z * s1 : Math.min(top + (z - b1) * s2, max) }; };

const CORNICE = {
  classic: [[0, -0.62], [0.05, -0.57], [0.05, -0.42], [0.15, -0.34], [0.15, -0.24], [0.46, -0.13], [0.54, -0.05], [0.54, 0.07], [0, 0.07]],
  light: [[0, -0.32], [0.08, -0.26], [0.08, -0.16], [0.3, -0.06], [0.3, 0.05], [0, 0.05]],
  corbel: [[0, -0.72], [0.07, -0.72], [0.07, -0.54], [0.14, -0.54], [0.14, -0.36], [0.22, -0.36], [0.22, 0.04], [0, 0.04]],
  slab: [[0, -0.05], [0.25, -0.05], [0.25, 0.25], [0, 0.25]],
};

function campusZone(x, z) { return x > -170 && x < 390 && z > -380 && z < 0.67 * x + 8; }

export function makeSpec(t, name, id, cx, cz, area, R) {
  const h0 = hash(id), bt = t.building, mat = (t['building:material'] || '').toLowerCase();
  const colTag = (t['building:colour'] || '').toLowerCase(), roofTag = (t['roof:colour'] || '').toLowerCase(), rs = (t['roof:shape'] || '').toLowerCase();
  let lv = parseInt(t['building:levels']); if (!lv && t.height) lv = Math.round(parseFloat(t.height) / 3.4);
  const roofLv = parseInt(t['roof:levels']) || 0;

  // ---- base spec
  const S = {
    levels: lv || 0, gH: 3.6, fH: 3.2, plinthLift: 0.45, frieze: 0.7, roof: 'pitched', parapet: 0.6, tint: 0.95 + R() * 0.1,
    wallKind: 'plaster', groundKind: null, wallCol: L('#d4bf98'), trimCol: L('#f0e7d3'), plinthCol: L('#8d8a84'), frameCol: L('#f3f0e8'),
    doorCol: L('#5b3a26'), cornerMargin: 0.9, bay: 3.2, depth: 0.26, litP: 0.42,
    win: { w: 1.25, h: 1.75, sill: 0.95, cols: 2, rows: 3 }, gwin: null, twin: null,
    surround: 'frame', noDoors: false, doorEvery: 26, doorW: 1.6, doorH: 2.7, doorArch: false, doorSurround: 'hood', stagger: false, shops: false,
    balcP: 0, balcStreet: false, balcDepth: 1.1, balcSlab: L('#cfcac0'), balcSolid: false, balcRail: L('#2b2d30'),
    pilasters: 0, pilasterEvery: 0, pilW: 0.55, pilD: 0.1, pilCol: null, quoins: false, quoinCol: null,
    plinthOut: 0.09, plinthH: 0.35, belts: [1], beltCol: null, floorBands: false, cornice: CORNICE.classic, corniceCol: null,
    copingCol: L('#b8b5ae'), flatCol: L('#77787a'), overhang: 0.45, soffitCol: L('#e8e2d4'), fasciaCol: L('#3a3b3e'),
    roofProfile: hipProfile(1.0, 4.5), roofKind: 'seam', roofCol: L(ROOF.black), chimneys: 2, chimneyCol: L('#9a5b45'),
    dormers: false, dormerEvery: 4.2, dormerZ: 1.6, dormerKind: 'smooth', dormerCol: L('#3d3f43'),
  };
  let style;
  const isSmall = /garage|garages|shed|roof|carport|kiosk|hut|service|parking/.test(bt) || area < 40;
  if (bt === 'church') style = 'church';
  else if (isSmall) style = 'shed';
  else if (bt === 'university' || bt === 'college' || name.startsWith('KTH')) style = 'kth';
  else if (bt === 'hospital' || (t.start_date === '1899')) style = 'hosp';
  else if (mat === 'concrete') style = 'brutal';
  else if (mat === 'glass') style = 'modern';
  else if (/apartments|house|dormitory|detached|school|residential|embassy/.test(bt)) style = 'stucco';
  else if (campusZone(cx, cz)) style = (h0 % 10 < 6) ? 'kth' : 'modern';
  else style = ['stucco', 'stucco', 'func', 'func', 'modern'][h0 % 5];
  if (style === 'stucco' && (h0 >>> 4) % 10 < 3) style = 'func';
  if ((style === 'stucco' || style === 'func') && mat === 'brick') style = 'brickres';
  S.style = style;

  // ---- per style grammar
  if (style === 'kth') {
    // 1917-30s national romantic campus: dark brown-red brick, stone plinth, small-paned white windows, steep red tile roofs
    S.wallKind = 'brick_kth'; S.wallCol = L('#ffffff'); S.tint = 0.92 + R() * 0.12;
    S.trimCol = L('#b9ad99'); S.plinthCol = L('#8a8378'); S.frameCol = L('#efe9dc'); S.doorCol = L('#4b3122');
    S.levels = S.levels || 4; S.gH = 4.2; S.fH = 3.7; S.bay = 3.0; S.depth = 0.3; S.plinthLift = 0.5; S.plinthH = 0.45; S.plinthOut = 0.12;
    S.win = { w: 1.3, h: 2.05, sill: 0.95, cols: 2, rows: 3 };
    S.gwin = { w: 1.4, h: 2.3, sill: 1.0, cols: 2, rows: 3, arch: (h0 % 3) === 0, archTrim: true };
    S.twin = { w: 1.2, h: 1.5, sill: 0.8, cols: 2, rows: 2 };
    S.surround = 'none'; S.belts = [1]; S.beltCol = L('#b0a592'); S.cornice = CORNICE.corbel; S.corniceCol = L('#6f3a2c');
    S.doorArch = true; S.doorSurround = 'frame'; S.doorW = 2.0; S.doorH = 3.3; S.doorEvery = 34;
    S.roofKind = 'tile'; S.roofCol = L(ROOF.tile); S.roofProfile = hipProfile(1.05, 6.5); S.overhang = 0.35; S.fasciaCol = L('#5f8f7b');
    S.soffitCol = L('#d9d0bf'); S.chimneyCol = L('#7a3a2a'); S.chimneys = 2; S.frieze = 0.9;
    S.pilasters = (h0 % 4 === 1) ? 'full' : 0; S.pilasterEvery = 2; S.pilCol = L('#6a3326'); S.pilW = 0.6; S.pilD = 0.12;
    if ((h0 >>> 6) % 3 === 0) { S.roofKind = 'seam'; S.roofCol = L(ROOF.copper); }
    S.dormers = (h0 >>> 8) % 3 === 0; S.dormerKind = 'brick_kth'; S.dormerCol = L('#ffffff'); S.dormerZ = 1.8;
    S.litP = 0.5; S.archCol = L('#6e3428');
    if (S.levels >= 4 && (h0 >>> 10) % 3 === 0) S.triple = { floor: 0, minBay: 3.0 };
  } else if (style === 'hosp') {
    // 1899 hospital pavilions: bright red brick with white plaster trims, red tile hip roofs
    S.wallKind = 'brick_red'; S.wallCol = L('#ffffff'); S.trimCol = L('#efe8da'); S.plinthCol = L('#a59f94'); S.frameCol = L('#f5f1e8');
    S.levels = S.levels || 3; S.gH = 3.9; S.fH = 3.6; S.bay = 2.8; S.win = { w: 1.2, h: 2.0, sill: 0.9, cols: 2, rows: 3, arch: false };
    S.gwin = { w: 1.2, h: 2.0, sill: 0.95, cols: 2, rows: 3, arch: true, archTrim: true };
    S.surround = 'band'; S.belts = [1, 2]; S.cornice = CORNICE.light; S.corniceCol = L('#efe8da'); S.quoins = true; S.quoinCol = L('#efe8da');
    S.roofKind = 'tile'; S.roofCol = L(ROOF.tile); S.roofProfile = hipProfile(0.9, 5.5); S.overhang = 0.5; S.fasciaCol = L('#efe8da'); S.chimneyCol = L('#9a4632');
    S.doorSurround = 'ped'; S.stepGable = (h0 >>> 12) % 2 === 0;
  } else if (style === 'church') {
    S.wallKind = 'brick_brown'; S.wallCol = L('#ffffff'); S.trimCol = L('#cfc6b6'); S.plinthCol = L('#8a857c'); S.frameCol = L('#2f3a36');
    S.levels = 1; S.gH = 13; S.fH = 4; S.bay = 4.2; S.win = { w: 1.8, h: 7.5, sill: 2.5, cols: 3, rows: 6, arch: true, archTrim: true };
    S.gwin = S.win; S.surround = 'none'; S.belts = []; S.cornice = CORNICE.corbel; S.corniceCol = L('#6b4436');
    S.roofKind = 'tile'; S.roofCol = L(ROOF.tileDark); S.roofProfile = hipProfile(1.6, 12); S.overhang = 0.4; S.chimneys = 0; S.doorArch = true; S.doorW = 2.4; S.doorH = 4.2; S.doorSurround = 'frame';
    S.litP = 0.7;
  } else if (style === 'stucco') {
    // 1890-1930 Stockholm apartment blocks
    const era = (h0 >>> 3) % 3; // 0 ornate 1890-1910, 1 1920s classicism, 2 sober
    S.era = era;
    const stone = era < 2 && (h0 >>> 13) % 10 < 3;                  // dressed sandstone / limestone front
    const pal = stone ? pick(R, STONE) : pick(R, STUCCO);
    S.wallCol = hsvJitter(L(pal[0]), R, 0.02, 0.12, 0.08); S.trimCol = L(pal[1]);
    if (stone) { S.wallKind = 'stone'; S.stone = true; }
    S.levels = S.levels || 5; S.gH = 3.8; S.fH = 3.15; S.bay = 3.05 + R() * 0.5; S.frameCol = pick(R, [L('#f3efe6'), L('#f3efe6'), L('#2f4237'), L('#5b3524'), L('#e9e3d0')]);
    S.groundKind = era === 2 ? null : (stone ? 'stone' : 'rustic'); S.belts = [1]; S.quoins = era === 0 && !stone && R() < 0.5; S.quoinCol = S.trimCol;
    S.win = { w: 1.25, h: 1.85, sill: 0.9, cols: 2, rows: 3 };
    S.gwin = { w: 1.35, h: 2.1, sill: 1.05, cols: 2, rows: 3, arch: era === 0 ? R() < 0.7 : R() < 0.3, archTrim: true, surround: 'none' };
    S.surround = era === 0 ? 'hood' : era === 1 ? 'frame' : 'none';
    if (era === 0) S.twin = { w: 1.2, h: 1.6, sill: 0.8, cols: 2, rows: 2, surround: 'frame' };
    // piano nobile: taller first floor with pedimented / arched windows
    if (era < 2 && S.levels >= 4) {
      S.pH = 3.7; S.pwin = { w: 1.35, h: 2.45, sill: 0.75, cols: 2, rows: 4, surround: pick(R, ['tri', 'seg', 'ped', 'tri']), arch: era === 0 && R() < 0.25, archTrim: true };
    }
    if (era < 2 && R() < 0.35) S.triple = { floor: 0, minBay: 3.3 };     // grouped triple arched lights on the ground floor
    S.aprons = era === 0 || (era === 1 && R() < 0.5);
    S.friezePanels = era === 0 ? pick(R, ['medallion', 'panel', 'medallion']) : era === 1 && R() < 0.5 ? 'panel' : null;
    S.frieze = S.friezePanels ? 1.0 : 0.7;
    S.floorBands = era === 0; S.cornice = era === 2 ? CORNICE.light : CORNICE.classic;
    S.pilasters = era === 0 && R() < 0.35 ? 'giant' : 0; S.pilasterEvery = 2; S.pilCol = mix(S.wallCol, S.trimCol, 0.5); S.pilW = 0.5; S.pilD = 0.08;
    S.doorEvery = 30; S.doorSurround = era === 0 ? 'ped' : 'hood'; S.doorArch = era === 0 && R() < 0.5; S.doorCol = pick(R, [L('#5b3a26'), L('#3d2a1f'), L('#2f4237'), L('#6d4b2f')]);
    S.shops = R() < 0.6;
    const rk = R();
    if (rk < 0.4) { S.roofKind = 'seam'; S.roofCol = L(R() < 0.5 ? ROOF.black : ROOF.slate); }
    else if (rk < 0.72) { S.roofKind = 'tile'; S.roofCol = L(R() < 0.6 ? ROOF.tile : ROOF.tileDark); }
    else { S.roofKind = 'seam'; S.roofCol = L(R() < 0.6 ? ROOF.copper : ROOF.copperDark); }
    if (roofLv > 0 || era === 0) { S.roofProfile = mansardProfile(2.4, 1.25, 0.42, 4.8); S.dormers = true; S.dormerKind = 'smooth'; S.dormerCol = S.roofKind === 'tile' ? S.trimCol : L('#3d3f43'); S.dormerZ = 1.3; }
    else S.roofProfile = hipProfile(0.75, 4.2);
    S.balustrade = era === 1 && R() < 0.4;
    S.turret = era === 0 && S.levels >= 4 && R() < 0.75;
    S.turretCol = R() < 0.7 ? L(ROOF.copper) : S.roofCol;
    S.overhang = 0.3; S.fasciaCol = S.roofKind === 'seam' ? S.roofCol : L('#3a3b3e'); S.chimneys = 3; S.chimneyCol = mix(S.wallCol, L('#9a5b45'), 0.4);
    S.balcP = era === 0 ? 0.12 : 0.05; S.balcSolid = false; S.balcDepth = 0.8;
  } else if (style === 'func' || style === 'brickres') {
    // 1930-60s funkis: smooth light render or brick, plain windows, balconies, low roofs
    if (style === 'brickres') { S.wallKind = R() < 0.5 ? 'brick_yellow' : 'brick_red'; S.wallCol = L('#ffffff'); S.trimCol = L('#e9e4d8'); }
    else { const pal = pick(R, FUNC); S.wallCol = hsvJitter(L(pal[0]), R, 0.02, 0.15, 0.08); S.trimCol = L(pal[1]); S.wallKind = 'plaster'; }
    S.levels = S.levels || 5; S.gH = 3.3; S.fH = 2.95; S.bay = 3.4 + R() * 0.6; S.frameCol = pick(R, [L('#f3efe6'), L('#5a3d27'), L('#3a3d40')]);
    S.win = { w: 1.5 + R() * 0.5, h: 1.45, sill: 0.85, cols: 2, rows: 1 }; S.gwin = { ...S.win };
    S.surround = 'none'; S.belts = []; S.cornice = R() < 0.5 ? CORNICE.slab : null; S.plinthH = 0.25; S.plinthLift = 0.3; S.cornerMargin = 0.7;
    S.balcP = 0.25; S.balcStreet = R() < 0.5; S.balcSolid = R() < 0.5; S.balcRail = S.balcSolid ? mix(S.wallCol, L('#ffffff'), 0.3) : L('#2b2d30'); S.balcDepth = 1.25;
    S.doorSurround = 'band'; S.shops = R() < 0.3; S.depth = 0.18;
    if (R() < 0.35) { S.roof = 'flat'; S.parapet = 0.5; S.cornice = CORNICE.slab; }
    else { S.roofKind = R() < 0.5 ? 'tile' : 'seam'; S.roofCol = L(S.roofKind === 'tile' ? ROOF.tile : ROOF.grey); S.roofProfile = hipProfile(0.5, 3.0); S.overhang = 0.6; S.fasciaCol = L('#ece8de'); }
    S.chimneys = 1; S.chimneyCol = mix(S.wallCol, L('#777'), 0.3);
  } else if (style === 'modern') {
    // office / institutional: ribbon or curtain glazing, panels
    const v = h0 % 3;
    S.levels = S.levels || 4; S.gH = 4.2; S.fH = 3.6; S.plinthLift = 0.15; S.plinthH = 0.15; S.depth = 0.2;
    S.roof = 'flat'; S.parapet = 0.7; S.cornice = null; S.belts = []; S.frieze = 0.5; S.cornerMargin = 0.4;
    if (v === 0) { S.wallKind = 'metal'; S.wallCol = L('#9aa0a4'); S.bay = 1.8; S.win = { w: 1.65, h: 2.7, sill: 0.45, cols: 1, rows: 1 }; S.frameCol = L('#2f3337'); S.surround = 'none'; S.depth = 0.12; }
    else if (v === 1) { S.wallKind = 'smooth'; S.wallCol = L('#d9d6ce'); S.bay = 2.7; S.win = { w: 2.3, h: 1.6, sill: 0.95, cols: 3, rows: 1 }; S.frameCol = L('#3a3d40'); S.surround = 'band'; S.floorBands = true; S.trimCol = L('#cfccc4'); }
    else { S.wallKind = 'brick_brown'; S.wallCol = L('#ffffff'); S.bay = 3.2; S.win = { w: 2.4, h: 2.2, sill: 0.7, cols: 2, rows: 1 }; S.frameCol = L('#2a2c2e'); S.surround = 'deep'; S.boxCol = L('#3d4144'); }
    S.gwin = { ...S.win, h: Math.min(3.2, S.win.h + 0.5) }; S.doorSurround = 'none'; S.doorW = 2.2; S.doorH = 2.8; S.shops = false; S.litP = 0.55;
    S.plinthCol = L('#5d5f61'); S.chimneys = 0;
  } else if (style === 'brutal') {
    S.wallKind = 'concrete'; S.wallCol = L('#c9c6bd'); S.trimCol = L('#bdb9ae'); S.levels = S.levels || 5; S.gH = 4.0; S.fH = 3.5; S.bay = 2.4;
    S.win = { w: 2.2, h: 1.5, sill: 1.1, cols: 2, rows: 1 }; S.gwin = { w: 2.2, h: 2.6, sill: 0.3, cols: 2, rows: 1 }; S.frameCol = L('#3b3227'); S.surround = 'none'; S.depth = 0.55;
    S.floorBands = true; S.beltCol = L('#b4b0a5'); S.roof = 'flat'; S.cornice = CORNICE.slab; S.belts = []; S.cornerMargin = 0.4; S.chimneys = 0;
  } else { // shed / garage / kiosk
    S.levels = 1; S.gH = 3.0; S.wallKind = R() < 0.5 ? 'wood' : 'plaster'; S.wallCol = S.wallKind === 'wood' ? L(pick(R, ['#8e3b2c', '#c9b48a', '#6f6a5f'])) : L('#d8d2c4');
    S.win = { w: 1.0, h: 1.0, sill: 1.2, cols: 2, rows: 1 }; S.gwin = S.win; S.bay = 4.5; S.surround = 'none'; S.belts = []; S.cornice = null; S.plinthLift = 0.1; S.plinthH = 0.1;
    S.roofProfile = hipProfile(0.6, 1.6); S.roofKind = 'seam'; S.roofCol = L(ROOF.grey); S.chimneys = 0; S.noDoors = area < 20; S.doorEvery = 99; S.frieze = 0.3; S.overhang = 0.35;
  }

  // ---- tag overrides
  if (colTag && style !== 'kth' && style !== 'hosp') {
    const cn = colTag.replace(/\s/g, '');
    if (cn.startsWith('#') || THREE.Color.NAMES[cn] !== undefined) {
      const c = L(COLNAME[cn] || cn);
      if (S.wallKind.startsWith('brick')) { if (/fire|red|brown/.test(colTag) && S.wallKind !== 'brick_red') S.wallKind = 'brick_red'; }
      else if (S.wallKind !== 'stone' && S.wallKind !== 'concrete') S.wallCol = hsvJitter(mix(c, [S.wallCol[0], S.wallCol[1], S.wallCol[2]], 0.15), R, 0.01, 0.08, 0.05);
    }
  }
  if (roofTag) {
    if (/red|brick|orange|sienna|terra/.test(roofTag)) { S.roofKind = 'tile'; S.roofCol = L(ROOF.tile); }
    else if (/brown/.test(roofTag)) { S.roofKind = 'tile'; S.roofCol = L(ROOF.brown); }
    else if (/green|aqua|copper|turq/.test(roofTag)) { S.roofKind = 'seam'; S.roofCol = L(ROOF.copper); }
    else if (/black|dark/.test(roofTag)) { S.roofKind = 'seam'; S.roofCol = L(ROOF.black); }
    else if (/gr[ae]y|silver/.test(roofTag)) { S.roofKind = 'seam'; S.roofCol = L(ROOF.grey); }
  }
  if (rs === 'flat') { S.roof = 'flat'; if (S.cornice === CORNICE.corbel) S.cornice = CORNICE.slab; }
  else if (rs && style !== 'shed' && S.roof === 'flat') { S.roof = 'pitched'; S.roofProfile = hipProfile(0.8, 4); S.roofKind = 'seam'; }
  if (rs === 'mansard' || rs === 'gambrel') { S.roofProfile = mansardProfile(2.4, 1.3, 0.4, 5); S.dormers = true; }

  // gables: tagged, or small pitched buildings by chance
  const gch = (h0 >>> 11) % 100;
  S.gable = (rs === 'gabled' || rs === 'half-hipped' || (style === 'shed' && gch < 50) || (style === 'hosp' && gch < 45) || (style === 'kth' && gch < 25) ||
    ((style === 'func' || style === 'brickres') && gch < 40) || (style === 'stucco' && S.era === 2 && gch < 25)) && S.roof !== 'flat' && rs !== 'hipped';
  if (S.gable && (style === 'kth' || style === 'brickres') && (h0 >>> 17) % 3 === 0) S.stepGable = true;
  if (!S.gable) S.stepGable = false;
  if (S.stepGable) S.overhang = 0.08;
  S.gableSlope = style === 'shed' ? 0.55 : 0.85;
  // cornice brackets
  if (S.cornice === CORNICE.classic && (style === 'stucco' || name === 'KTH: Administration')) S.modillions = { step: 0.62, y: -0.25, w: 0.13, h: 0.12, d: 0.36 };
  else if (S.cornice === CORNICE.light && style === 'stucco') S.modillions = { step: 0.3, y: -0.2, w: 0.1, h: 0.1, d: 0.2 };
  // ridge / hip caps
  S.ridgeCol = S.roofKind === 'tile' ? S.roofCol.map(v => v * 0.8) : S.roofKind === 'seam' ? S.roofCol.map(v => v * 0.85) : null;
  if (style === 'kth' && S.roofKind === 'tile') S.ridgeCol = L('#5f8f7d');
  // per-building brick firing: redder / browner / darker batches
  if (S.wallKind.startsWith('brick')) { const t = (R() - 0.5) * 2, v = 0.86 + R() * 0.24; S.wallCol = [S.wallCol[0] * v * (1 + 0.07 * t), S.wallCol[1] * v * (1 - 0.01 * t), S.wallCol[2] * v * (1 - 0.09 * t)]; }
  // ---- landmark overrides (bespoke treatment)
  landmark(S, name, L, mix);
  if (t['kth:part']) kthPart(S, t['kth:part'], L);
  S.levels = Math.max(1, Math.min(S.levels, 22));
  // very large footprints with pitched roofs: cap ridge height (the profile already plateaus)
  if (S.win.sill + S.win.h > S.fH - 0.25) S.win.h = S.fH - 0.25 - S.win.sill;
  if (S.gwin === null) S.gwin = S.win;
  if (S.gwin.sill + S.gwin.h > S.gH - 0.25) S.gwin = { ...S.gwin, h: S.gH - 0.25 - S.gwin.sill };
  if (!S.pilCol) S.pilCol = S.trimCol;
  // keep albedos in a mid range so sunlit facades do not clip to white
  const tame = (c, k) => { if (!c) return c; const m = Math.max(...c), f = Math.min(1, 0.6 / m) * k; return c.map(v => v * f); };
  if (!S.wallKind.startsWith('brick')) S.wallCol = tame(S.wallCol, 0.9);
  S.trimCol = tame(S.trimCol, 0.92); S.pilCol = tame(S.pilCol, 0.92); if (S.quoinCol) S.quoinCol = tame(S.quoinCol, 0.92);
  if (S.corniceCol) S.corniceCol = tame(S.corniceCol, 0.92); if (S.beltCol) S.beltCol = tame(S.beltCol, 0.92);
  S.frameCol = tame(S.frameCol, 0.95);
  return S;
}

// parts of the 1917 main building split out of the OSM footprint (see landmarks.js patchFootprints)
function kthPart(S, part, L) {
  const off = { dormers: false, chimneys: 0, gable: false, stepGable: false, turret: false, triple: null, arcade: null };
  if (part === 'innovation') Object.assign(S, off, { // KTH Innovation, Teknikringen 1: curved front behind grey fabric sun screens
    style: 'func', wallKind: 'metal', wallCol: L('#55585a'), frameCol: L('#8d9092'), levels: 3, gH: 3.8, fH: 3.4, bay: 2.6, cornerMargin: 0.2, depth: 0.12,
    win: { w: 2.35, h: 2.6, sill: 0.45, cols: 1, rows: 1 }, gwin: { w: 2.35, h: 2.7, sill: 0.35, cols: 1, rows: 1 }, pwin: null, surround: 'none', roof: 'flat', parapet: 0.4,
    cornice: null, belts: [], floorBands: true, beltCol: L('#9a9da0'), plinthCol: L('#8d8a84'), shops: false, balcP: 0, chimneys: 0, quoins: false, pilasters: 0, doorSurround: 'none', doorArch: false, doorCol: L('#2b2f33'), glassDoor: true });
  else if (part === 'wing') S.levels = 4;
  else if (part === 'pavilion') // south pavilion on the plaza: granite base, tall arched piano nobile, oculi mezzanine, arched top floor, steep tile hip with a clock lantern
    Object.assign(S, off, { levels: 5, gH: 4.1, pH: 4.7, fH: 3.5, fHs: { 3: 2.6 }, bay: 4.2, cornerMargin: 1.3, frieze: 1.25, groundKind: 'rustic',
      gwin: { w: 1.35, h: 1.35, sill: 1.75, cols: 2, rows: 1 }, pwin: { w: 1.85, h: 3.35, sill: 0.65, cols: 2, rows: 4, arch: true, archTrim: true },
      win: { w: 1.55, h: 2.1, sill: 0.85, cols: 2, rows: 3 }, twin: { w: 1.55, h: 2.25, sill: 0.55, cols: 2, rows: 3, arch: true, archTrim: true }, fwin: { 3: null },
      roofKind: 'tile', roofCol: L('#a5513a'), roofProfile: { breaks: [6.9], f: (z) => Math.min(z * 1.18, 8.1) }, overhang: 0.4, bespoke: 'pavilion' });
  else if (part === 'gate') // Borggården gate range: 3 storeys over the round-arched passage, hip roof with a copper lantern
    Object.assign(S, off, { custom: 'gate', bespoke: 'gate', levels: 3, gH: 4.4, pH: 4.0, fH: 3.6, pwin: null, plinthLift: 0.45, frieze: 0.55, groundKind: null,
      roofKind: 'tile', roofCol: L('#a5513a'), roofProfile: hipProfile(0.62, 4.6), overhang: 0.45, belts: [], pilasters: 0, cornice: CORNICE.corbel, plinthH: 0.3 });
}

function landmark(S, name, L, mix) {
  const PIER = (extra) => Object.assign(S, { // 1930-40s KTH brick blocks: projecting brick piers, large multi-pane windows, hipped tile roof
    style: 'kthpier', wallKind: 'brick_kth', levels: S.levels || 3, gH: 4.4, fH: 3.6, bay: 3.3, depth: 0.22, pilasters: 'full', pilasterEvery: 1, pilW: 0.6, pilD: 0.24,
    win: { w: 2.45, h: 2.3, sill: 0.65, cols: 3, rows: 3 }, gwin: { w: 2.55, h: 2.9, sill: 0.4, cols: 3, rows: 2 }, twin: null, surround: 'none', triple: null,
    cornice: [[0, -0.32], [0.1, -0.32], [0.1, -0.16], [0.22, -0.16], [0.22, 0.04], [0, 0.04]], corniceCol: L('#6f3a2c'), belts: [], frieze: 0.8, dormers: false, plinthLift: 0.3, plinthH: 0.3,
    roofKind: 'tile', roofCol: L('#a5513a'), roofProfile: { breaks: [5], f: (z) => Math.min(z * 0.75, 3.8) }, overhang: 0.55, fasciaCol: L('#5f8f7b'), doorArch: false, doorSurround: 'none', doorW: 2.4, doorH: 3.0,
  }, extra || {});
  switch (name) {
    case 'KTH: A': // Tham & Videgård architecture school 2015: weathering-steel oval, wide framed windows staggered floor to floor, penthouse box
      Object.assign(S, {
        style: 'corten', wallKind: 'metal', wallCol: L('#8a4527'), tint: 1, levels: 4, gH: 4.4, fH: 3.9, bay: 5.4, depth: 0.5, stagger: true, staggerAmt: 1.4,
        win: { w: 4.3, h: 2.3, sill: 0.75, cols: 4, rows: 1 }, gwin: { w: 4.6, h: 3.3, sill: 0.25, cols: 4, rows: 1 }, twin: null, pwin: null, pH: 0, triple: null,
        frameCol: L('#3b2417'), surround: 'deep', boxCol: L('#6a3219'), roof: 'flat', parapet: 1.0, cornice: null, belts: [], floorBands: true, beltCol: L('#7a3a1e'),
        plinthCol: L('#6a3a22'), plinthH: 0.2, plinthLift: 0.2, copingCol: L('#6e3a20'), cornerMargin: 0.4, doorSurround: 'none', doorW: 3.0, doorH: 3.0, doorArch: false, litP: 0.7, chimneys: 0, quoins: false, pilasters: 0, frieze: 0.6, shops: false, balcP: 0, bespoke: 'corten', noBasement: true,
      }); break;
    case 'KTH Entré': PIER({ spandrel: L('#c45f38'), shops: false, bespoke: 'entre', recOps: true, levels: 3, glassDoor: true, doorCol: L('#2b2f33') }); break;   // glazed aluminium entrance doors
    case 'Openlab': case 'IVL': PIER({ levels: S.levels || 3 }); break;
    case 'KTH: D': Object.assign(S, { bespoke: 'mainTower' }); break;   // north-east block: carries the domed tower
    case 'KTH: E': // the 1917 main building (Lallerstedt): dark hand-made brick, granite ground floor outside, loggia arcade on the court
      Object.assign(S, { groundKind: 'rustic', groundCol: L('#8f8a82'), gH: 4.6, arcade: { x: 300, z: -62, r: 30 }, dormers: true, roofKind: 'tile', roofCol: L('#a5513a'),
        gwin: { w: 1.45, h: 2.4, sill: 1.1, cols: 2, rows: 3, arch: true, archTrim: true }, pilasters: 0, triple: null, frieze: 1.0, plinthCol: L('#7e7a73') });
      break;
    case 'KTH: Biblioteket': // 1917 library wing: tall arched hall windows, round-arched top floor, tile roof with copper, glass entrance pavilion
      Object.assign(S, { gH: 5.2, gwin: { w: 1.8, h: 3.3, sill: 1.0, cols: 2, rows: 4, arch: true, archTrim: true }, twin: { w: 1.6, h: 2.3, sill: 0.6, cols: 2, rows: 3, arch: true, archTrim: true },
        roofKind: 'tile', roofCol: L('#a5513a'), fasciaCol: L('#5f8f7b'), pilasters: 0, triple: null, dormers: true, bespoke: 'library' });
      break;
    case 'Nymble': // 1930 student union (Sven Markelius): white functionalist, ribbon windows, flat roof terrace, entrance canopy
      Object.assign(S, { style: 'nymble', wallKind: 'smooth', wallCol: L('#ebe6da'), trimCol: L('#dcd7cb'), frameCol: L('#efeee8'), levels: 4, gH: 4.2, fH: 3.1, bay: 1.3, ribbon: true, ribbonSkip: 6,
        win: { w: 1.2, h: 1.25, sill: 1.0, cols: 1, rows: 2 }, gwin: { w: 1.2, h: 2.3, sill: 0.45, cols: 1, rows: 3 }, twin: null, pwin: null, pH: 0, triple: null, surround: 'none', depth: 0.12,
        roof: 'flat', parapet: 0.35, cornice: [[0, -0.04], [0.05, -0.04], [0.05, 0.1], [0, 0.1]], corniceCol: L('#e4dfd3'), copingCol: L('#d9d4c8'), belts: [], floorBands: false, friezePanels: null, balustrade: false, turret: false,
        groundKind: null, plinthCol: L('#9c978d'), plinthH: 0.15, plinthLift: 0.25, doorArch: false, doorSurround: 'none', doorCol: L('#3a3330'), quoins: false, pilasters: 0, aprons: false,
        shops: false, balcP: 0, chimneys: 0, dormers: false, frieze: 0.5, cornerMargin: 0.9, litP: 0.6, bespoke: 'nymble', noBasement: true, gable: false });
      break;
    case 'KTH: Arkitekturskolan': // 1969 brutalist school: board-marked concrete, grid of small deep square windows, copper entrance canopy
      Object.assign(S, { style: 'brutal', wallKind: 'concrete', wallCol: L('#bdb4a5'), depth: 0.5, bay: 2.6, win: { w: 1.25, h: 1.25, sill: 1.0, cols: 1, rows: 1 }, gwin: { w: 2.1, h: 2.6, sill: 0.3, cols: 2, rows: 1 },
        frameCol: L('#2f2a25'), floorBands: true, bespoke: 'oldArch' }); break;
    case 'KTH: Administration': // former Red Cross hospital (1927): apricot render, granite base, lintel hoods, stair tower with copper lantern
      Object.assign(S, { style: 'stucco', wallKind: 'plaster', groundKind: 'rustic', groundCol: L('#9b9488'), wallCol: L('#dba56d'), trimCol: L('#efe0c4'), frameCol: L('#f3efe6'), surround: 'hood', quoins: false,
        cornice: [[0, -0.62], [0.05, -0.57], [0.05, -0.42], [0.15, -0.34], [0.15, -0.24], [0.46, -0.13], [0.54, -0.05], [0.54, 0.07], [0, 0.07]], roofKind: 'seam', roofCol: L('#38393c'), floorBands: false, dormers: false,
        gH: 4.4, win: { w: 1.15, h: 1.75, sill: 0.9, cols: 2, rows: 3 }, gwin: { w: 1.3, h: 2.2, sill: 1.0, cols: 2, rows: 3, arch: true, archTrim: true }, twin: null, pwin: null, pH: 0, triple: null,
        friezePanels: null, balustrade: false, turret: false, aprons: false, shops: false, bespoke: 'admin', stone: false });
      break;
    case 'Engelbrektskyrkan':
      Object.assign(S, { gH: 16, roofProfile: { breaks: [9], f: (z) => Math.min(z * 1.5, 13.5) } }); break;
    case 'Sankt Georgios kyrka':
      Object.assign(S, { wallKind: 'plaster', wallCol: L('#efe8da'), trimCol: L('#d8cdb7'), frameCol: L('#4a3b2c'), roofKind: 'seam', roofCol: L('#6fa08b'), gH: 9 }); break;
  }
}
