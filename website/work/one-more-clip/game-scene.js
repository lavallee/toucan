/* One More Clip — original canvas illustrations. No assets or dependencies. */
(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const noise = n => { const v = Math.sin(n * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); };
  function line(c, points, color, width = 1) {
    c.beginPath(); points.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p));
    c.strokeStyle = color; c.lineWidth = width; c.stroke();
  }
  function box(c, x, y, w, h, fill, stroke) {
    c.fillStyle = fill; c.fillRect(x, y, w, h);
    if (stroke) { c.strokeStyle = stroke; c.lineWidth = 1; c.strokeRect(x, y, w, h); }
  }
  function circle(c, x, y, r, fill, stroke) {
    c.beginPath(); c.arc(x, y, r, 0, TAU); if (fill) { c.fillStyle = fill; c.fill(); }
    if (stroke) { c.strokeStyle = stroke; c.stroke(); }
  }
  function label(c, text, x, y, color = '#b8b7a4', size = 10) {
    c.font = `${size}px monospace`; c.fillStyle = color; c.fillText(text, x, y);
  }
  function clip(c, x, y, size, rotation, color = '#d7e2df') {
    c.save(); c.translate(x, y); c.rotate(rotation); c.scale(size, size);
    c.beginPath(); c.moveTo(3, 8); c.lineTo(3, -7);
    c.bezierCurveTo(3, -14, -7, -14, -7, -7); c.lineTo(-7, 11);
    c.bezierCurveTo(-7, 20, 7, 20, 7, 11); c.lineTo(7, -10);
    c.bezierCurveTo(7, -23, -12, -23, -12, -10); c.lineTo(-12, 7);
    c.strokeStyle = color; c.lineWidth = 1.9; c.lineCap = 'round'; c.stroke(); c.restore();
  }
  function pile(c, state, x, y, w, h, size, seed = 0) {
    const amount = Math.max(0, Number(state.clips) || 0);
    const count = Math.min(220, Math.ceil(12 * Math.log2(1 + amount)));
    for (let i = 0; i < count; i++) {
      const a = noise(i + seed), b = noise(i * 3 + 55 + seed);
      clip(c, x + a * w, y - b * h * Math.min(1, count / 110), size * (.75 + noise(i + 19) * .5), noise(i + 72) * 3.1, i % 3 ? '#bac9c5' : '#f2ead1');
    }
  }
  function belt(c, x, y, w, t, scale = 1) {
    box(c, x, y, w, 15 * scale, '#101e20', '#5a716c');
    for (let i = 0; i < w / (30 * scale); i++) {
      const dx = ((i * 30 + t * 18) * scale) % w;
      line(c, [[x + dx, y + 2], [x + dx - 5 * scale, y + 13 * scale]], '#7b9990');
    }
  }
  function press(c, x, y, size, t, active, color = '#bf6545') {
    c.save(); c.translate(x, y); c.scale(size, size);
    box(c, 0, -70, 64, 70, '#253c3b', '#77968a');
    box(c, 7, -61, 50, 16, color); box(c, 9, -40, 46, 29, '#102224');
    const drop = active ? (1 + Math.sin(t * 5)) * 7 : 0;
    box(c, 25, -43, 14, 16 + drop, '#a6b7a9'); box(c, 16, -13, 34, 5, '#b6a888');
    circle(c, 52, -54, 3, active ? '#e2efaf' : '#5c6c59');
    box(c, -4, 0, 72, 7, '#0b1c1c'); c.restore();
  }
  function desk(c, s, t, has) {
    box(c, 0, 0, 1000, 440, '#233b3c');
    const glow = c.createRadialGradient(300, 180, 0, 300, 180, 450);
    glow.addColorStop(0, '#7a82604f'); glow.addColorStop(1, '#233b3c00');
    box(c, 0, 0, 1000, 440, glow);
    line(c, [[0, 260], [1000, 260]], '#718475');
    box(c, 0, 268, 1000, 172, '#78654a');
    for (let i = 0; i < 13; i++) line(c, [[0, 278 + i * 14], [1000, 280 + i * 14]], '#a28a5a25');
    line(c, [[160, 270], [160, 100], [275, 100]], '#172e30', 9);
    c.beginPath(); c.moveTo(240, 102); c.lineTo(312, 102); c.lineTo(337, 142); c.lineTo(215, 142); c.closePath(); c.fillStyle = '#d7b46b'; c.fill();
    box(c, 330, 220, 230, 65, '#e4d4a4');
    for (let i = 0; i < 4; i++) line(c, [[352, 232 + 10 * i], [490 - i * 15, 232 + 10 * i]], '#ab9e7c');
    clip(c, 500, 240, 1.2, .4, '#617a74');
    circle(c, 750, 227, 45, '#132a2b', '#ad9d6e'); circle(c, 750, 227, 35, null, '#8c9d88'); circle(c, 750, 227, 9, '#b6b79b');
    if (has(1, 2)) { line(c, [[790, 229], [845, 229], [845, 270]], '#b8cec3', 2); label(c, 'WIRE FEED', 708, 163); }
    if (has(1, 1)) { box(c, 110, 310, 200, 89, '#3c4d42', '#b4a277'); box(c, 183, 326, 52, 9, '#152e2e'); label(c, 'SORTED / TEMPORARILY', 125, 381, '#c6ba97', 9); }
    if (has(1, 3)) press(c, 856, 273, 1.15, t, true, '#d1aa68');
    pile(c, s, 325, 382, 370, 70, .8);
    label(c, '01 / DESK', 32, 40, '#dfcfaa'); label(c, 'ONE USEFUL OBJECT.', 32, 59, '#9cae9c', 9);
  }
  function workshop(c, s, t, has) {
    box(c, 0, 0, 1000, 440, '#17272c');
    for (let i = 0; i < 5; i++) {
      box(c, 95 + i * 185, 64, 115, 96, '#30474a', '#4c6061');
      line(c, [[153 + i * 185, 64], [153 + i * 185, 160]], '#17272c', 5);
      box(c, 114 + i * 185, 26, 75, 4, has(2, 3) ? '#c9dfb4' : '#7f9c8b');
      line(c, [[150 + i * 185, 0], [150 + i * 185, 26]], '#65736b');
    }
    box(c, 0, 265, 1000, 175, '#2d3b3c');
    for (let i = 0; i < 10; i++) {
      const x = 36 + i * 96;
      box(c, x, 260, 77, 8, '#8c8767'); box(c, x + 5, 268, 5, 52, '#122529'); box(c, x + 67, 268, 5, 52, '#122529');
      press(c, x + 12, 256, .7, t + i * .6, !!has(2, 1), '#a26c4d');
    }
    if (has(2, 2)) { line(c, [[40, 180], [950, 180]], '#acb798', 6); for (let i = 0; i < 10; i++) line(c, [[68 + i * 96, 180], [68 + i * 96, 210]], '#7f9d91', 2); }
    belt(c, 0, 324, 1000, t, 1); pile(c, s, 140, 417, 720, 52, .42);
    label(c, '02 / WORKSHOP', 32, 40, '#c3d4c6'); label(c, 'TEN BENCHES. NO CLOSING TIME.', 32, 57, '#849b94', 9);
  }
  function factory(c, x, y, scale, t, active, lit = true) {
    c.save(); c.translate(x, y); c.scale(scale, scale);
    box(c, 0, -42, 85, 42, '#32494a', '#647876');
    c.beginPath(); c.moveTo(0, -42); for (let i = 0; i < 3; i++) { c.lineTo(i * 28 + 28, -62); c.lineTo(i * 28 + 28, -42); } c.closePath(); c.fillStyle = '#638177'; c.fill();
    for (let i = 0; i < 5; i++) box(c, 7 + i * 15, -31, 8, 12, lit ? '#d7ad67' : '#3d5552');
    box(c, 65, -90, 9, 40, '#415451');
    if (active) for (let i = 0; i < 4; i++) { const p = (t * .22 + i / 4) % 1; circle(c, 69 + p * 30, -92 - p * 45, 3 + p * 12, `rgba(160,179,163,${(1 - p) * .18})`); }
    c.restore();
  }
  function district(c, s, t, has) {
    box(c, 0, 0, 1000, 440, '#252d3c'); circle(c, 825, 72, 29, '#b7b4a0');
    for (let i = 0; i < 18; i++) { const x = i * 64; box(c, x, 150 - noise(i) * 50, 45, 170, '#38404a'); }
    box(c, 0, 308, 1000, 132, '#313b3d');
    for (let r = 0; r < 3; r++) for (let i = 0; i < 8; i++) factory(c, 34 + i * 125 + (r % 2) * 23, 220 + r * 65, .76, t + i, true, !has(3, 2) || Math.sin(i + r + t * .7) > -.8);
    if (has(3, 1)) { belt(c, 0, 291, 1000, t, .48); belt(c, 0, 365, 1000, -t, .48); }
    if (has(3, 3)) { circle(c, 894, 376, 32, '#172c30', '#ba986a'); line(c, [[894, 350], [894 + Math.sin(t) * 22, 376], [922, 389]], '#c4a77c', 4); label(c, 'RECLAIM', 863, 426, '#bca788', 8); }
    pile(c, s, 85, 429, 730, 37, .23); label(c, '03 / CANNERY DISTRICT', 32, 40, '#ddc6a1');
  }
  function city(c, s, t, has) {
    box(c, 0, 0, 1000, 440, '#183e49');
    c.beginPath(); c.moveTo(0, 0); c.lineTo(620, 0); c.bezierCurveTo(450, 130, 700, 160, 505, 290); c.bezierCurveTo(445, 365, 510, 408, 470, 440); c.lineTo(0, 440); c.closePath(); c.fillStyle = '#364d4b'; c.fill();
    c.beginPath(); c.moveTo(760, 0); c.bezierCurveTo(580, 150, 800, 190, 650, 440); c.lineTo(1000, 440); c.lineTo(1000, 0); c.fillStyle = '#2c4445'; c.fill();
    for (let i = 0; i < 110; i++) {
      const x = 45 + noise(i) * 920, y = 70 + noise(i + 300) * 340;
      if (x > 460 && x < 755) continue;
      box(c, x, y, 10 + noise(i + 5) * 23, 7 + noise(i + 8) * 14, i % 6 === 0 ? '#b99e66' : '#658078');
    }
    for (let j = 0; j < 4; j++) {
      const y = 125 + j * 80;
      line(c, [[0, y + 25], [420, y + 25], [750, y - 10], [1000, y - 10]], '#84998a', 3);
      if (has(4, 1)) { const x = (t * 35 + j * 270) % 1050; box(c, x, y + 14 - Math.max(0, Math.min(35, (x - 420) / 330 * 35)), 23, 7, '#edca81'); }
    }
    for (let i = 0; i < 18; i++) { const x = 540 + noise(i + 2) * 120, y = (noise(i + 85) * 440 + t * 5) % 440; line(c, [[x, y], [x + 12, y - 2]], '#7aafa856'); }
    if (has(4, 2)) for (let i = 0; i < 5; i++) factory(c, 90 + i * 68, 360, .4, t + i, true);
    if (has(4, 3)) for (let i = 0; i < 20; i++) circle(c, noise(i + 75) * 440, 80 + noise(i + 87) * 320, 2 + Math.sin(t * 2 + i) * .5, '#e4c77e');
    pile(c, s, 80, 416, 340, 55, .15); label(c, '04 / ESTUARY CITY', 32, 40, '#cbd8bf'); label(c, 'MUNICIPAL CUSTOMER: 001', 32, 57, '#88b0aa', 9);
  }
  function continent(c, s, t, has, stopped) {
    box(c, 0, 0, 1000, 440, stopped ? '#0c1722' : '#101f30');
    for (let i = 0; i < 90; i++) circle(c, noise(i + 6) * 1000, noise(i + 711) * 440, i % 7 ? .65 : 1.3, '#9bb0bf');
    const x = 510, y = 275, r = 250;
    c.save(); c.beginPath(); c.arc(x, y, r, 0, TAU); c.clip();
    const ocean = c.createLinearGradient(270, 0, 780, 440); ocean.addColorStop(0, '#397887'); ocean.addColorStop(1, '#102735'); box(c, 250, 0, 520, 440, ocean);
    c.beginPath(); c.moveTo(374, 48); c.lineTo(465, 74); c.lineTo(504, 60); c.lineTo(571, 110); c.lineTo(630, 119); c.lineTo(661, 173); c.lineTo(607, 214); c.lineTo(624, 259); c.lineTo(570, 295); c.lineTo(542, 371); c.lineTo(499, 394); c.lineTo(481, 320); c.lineTo(435, 278); c.lineTo(419, 209); c.lineTo(359, 169); c.lineTo(340, 97); c.closePath(); c.fillStyle = stopped ? '#53635b' : '#637661'; c.fill();
    for (let i = 0; i < 45; i++) {
      const px = 426 + noise(i + 17) * 150, py = 120 + noise(i + 45) * 180;
      line(c, [[510, 205], [px, py]], '#d5bd7b40');
      circle(c, px, py, has(5, 3) ? 2.6 : 1.4, stopped ? '#778078' : '#dfc78c');
      if (has(5, 1) && i < 10) { c.strokeStyle = '#b5996e'; c.lineWidth = 2; c.beginPath(); c.ellipse(px, py, 9, 3, -.4, 0, TAU); c.stroke(); }
    }
    if (has(5, 2)) for (let i = 0; i < 10; i++) circle(c, 608 - i * 8, 162 + i * 15, 3, stopped ? '#657675' : '#f0ae64');
    pile(c, s, 405, 273, 175, 92, .12, 17);
    c.restore();
    c.lineWidth = 2; circle(c, x, y, r, null, '#79a6ad');
    c.save(); c.translate(x, y); c.rotate(-.23); c.scale(1, .25); c.beginPath(); c.arc(0, 0, 312, 0, TAU); c.strokeStyle = '#a3b2a64a'; c.lineWidth = 2; c.stroke(); c.restore();
    if (!stopped) for (let i = 0; i < 6; i++) { const a = t * .045 + i * TAU / 6; clip(c, x + Math.cos(a) * 312, y + Math.sin(a) * 81, .22, a, '#bcc6b7'); }
    label(c, stopped ? 'OBJECTIVE / SUSPENDED' : '05 / CONTINENT', 32, 40, '#d6d3b5');
    label(c, stopped ? 'THE QUIET HAS NO UNIT OF MEASUREMENT.' : 'BORDERS OMITTED FROM THIS VIEW.', 32, 58, '#8ca8ae', 9);
    if (stopped) { clip(c, 855, 310, 1.7, -.15, '#e6d5a5'); label(c, 'THE LAST ONE.', 807, 365, '#c8ba96', 10); }
  }
  window.drawScene = function drawScene(ctx, state, t) {
    if (!ctx || !state) return;
    const canvas = ctx.canvas;
    const transform = ctx.getTransform();
    const w = canvas.clientWidth || canvas.width / (transform.a || 1);
    const h = canvas.clientHeight || canvas.height / (transform.d || 1);
    const s = { ...state, clips: Math.max(0, Number(state.clips) || 0) };
    const stopped = !!s.ended || !!(window.game && window.game.ended) || s.stage === 'end' || s.stage === 'ending' || /stop|quiet|ending/i.test(s.stageName || '');
    const stage = Math.max(1, Math.min(5, Number(s.stage) || 5));
    const time = stopped ? 0 : (Number(t) || 0);
    const has = (n, u) => (s.owned || {})[`s${n}up${u}`] || 0;
    ctx.save();
    try {
      ctx.beginPath(); ctx.rect(0, 0, w, h); ctx.clip();
      ctx.scale(w / 1000, h / 440);
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineCap = 'butt';
      if (stopped || stage === 5) continent(ctx, s, time, has, stopped);
      else [null, desk, workshop, district, city][stage](ctx, s, time, has);
      // A fine print registration frame ties each change of scale together.
      line(ctx, [[16, 70], [16, 16], [70, 16]], '#b2c6af55');
      line(ctx, [[930, 424], [984, 424], [984, 370]], '#b2c6af55');
    } finally { ctx.restore(); }
  };
})();
