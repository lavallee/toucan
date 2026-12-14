/* One More Clip — procedural scene art. No assets, dependencies, or game mutations.
   Coordinates use a 1000 × 420 artboard; the caller owns canvas sizing and DPR. */
(() => {
  'use strict';
  const TAU = Math.PI * 2;
  const rand = n => { const x = Math.sin(n * 127.1 + 311.7) * 43758.5453; return x - Math.floor(x); };
  function rect(c, x, y, w, h, color) { c.fillStyle = color; c.fillRect(x, y, w, h); }
  function ellipse(c, x, y, rx, ry, color) { c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, TAU); c.fillStyle = color; c.fill(); }
  function line(c, points, color, width = 1) { c.beginPath(); points.forEach((p, i) => i ? c.lineTo(...p) : c.moveTo(...p)); c.strokeStyle = color; c.lineWidth = width; c.stroke(); }
  function clip(c, x, y, size, angle = 0, color = '#d8e0dc') {
    c.save(); c.translate(x, y); c.rotate(angle); c.scale(size / 30, size / 30);
    c.beginPath(); c.moveTo(5, -8); c.lineTo(5, 9); c.bezierCurveTo(5, 19, -8, 19, -8, 9);
    c.lineTo(-8, -12); c.bezierCurveTo(-8, -25, 11, -25, 11, -12); c.lineTo(11, 10);
    c.bezierCurveTo(11, 27, -14, 27, -14, 10); c.lineTo(-14, -8);
    c.strokeStyle = color; c.lineWidth = 2; c.lineCap = 'round'; c.lineJoin = 'round'; c.stroke(); c.restore();
  }
  function glow(c, x, y, r, inner, outer) {
    const g = c.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, inner); g.addColorStop(1, outer);
    ellipse(c, x, y, r, r, g);
  }
  function stars(c, t, count = 90) {
    for (let i = 0; i < count; i++) { c.globalAlpha = .25 + .5 * (1 + Math.sin(t * .4 + i)) / 2; rect(c, rand(i) * 1000, rand(i + 200) * 420, i % 13 ? 1 : 2, i % 13 ? 1 : 2, '#e2e1ef'); }
    c.globalAlpha = 1;
  }
  function pile(c, count, x, y, spread, size, color = '#cbd5d5') {
    for (let i = 0; i < count; i++) {
      const layer = Math.sqrt(rand(i + 71));
      clip(c, x + (rand(i + 17) - .5) * spread * layer, y - rand(i + 97) * Math.min(100, count * .48), size * (.75 + rand(i + 39) * .5), rand(i + 9) * TAU, color);
    }
  }
  // Clips are a spendable balance, so purchases can deliberately shrink a pile.
  // Stage-relative compression keeps one click visible and millions affordable to draw.
  function density(state) { const unit = Math.pow(10, Math.max(0, state.stage - 1)); return Math.min(1, Math.log1p(Math.max(0, Number(state.clips) || 0) / unit) / Math.log(501)); }
  function desk(c, s, t, d) {
    rect(c, 0, 0, 1000, 420, '#33251f');
    for (let i = 0; i < 34; i++) line(c, [[0, i * 15], [360, i * 15 + Math.sin(i) * 6], [1000, i * 15 - 3]], '#443027', 1);
    glow(c, 430, 160, 470, '#96754b88', '#96754b00');
    rect(c, 219, 57, 576, 322, '#211d19'); rect(c, 210, 48, 576, 322, '#39473d');
    c.strokeStyle = '#a7a77c44'; c.lineWidth = 1; c.strokeRect(220, 58, 556, 302);
    c.save(); c.translate(657, 143); c.rotate(.1); rect(c, -60, -63, 120, 135, '#bcb59a');
    for (let i = 0; i < 5; i++) line(c, [[-42, -35 + i * 17], [35 - rand(i) * 22, -35 + i * 17]], '#797965', 1); c.restore();
    ellipse(c, 155, 265, 43, 17, '#1d1917'); ellipse(c, 150, 252, 36, 36, '#87887b');
    for (let i = 0; i < 6; i++) { c.beginPath(); c.arc(150, 252, 12 + i * 3.6, 0, TAU); c.strokeStyle = '#b8b7a4'; c.stroke(); }
    line(c, [[184, 252], [225, 261], [268, 246]], '#bfc2b4', 2);
    ellipse(c, 875, 108, 34, 34, '#201d19'); ellipse(c, 871, 103, 30, 30, '#b3aa88'); ellipse(c, 871, 103, 24, 24, '#382b22');
    line(c, [[901, 90], [921, 90], [924, 111], [903, 118]], '#b3aa88', 7);
    line(c, [[85, 0], [94, 65], [209, 115]], '#15191a', 10);
    ellipse(c, 213, 116, 55, 29, '#272c28'); ellipse(c, 217, 126, 43, 13, '#e6cd8a');
    if (Object.values(s.owned || {}).some(Boolean)) {
      rect(c, 284, 80, 105, 66, '#172b29'); rect(c, 293, 88, 85, 39, '#617575');
      ellipse(c, 310, 106, 10, 10, '#263c3b'); line(c, [[310, 106], [310 + Math.cos(t * 3) * 8, 106 + Math.sin(t * 3) * 8]], '#cad4c8', 2);
      rect(c, 357, 97, 5, 5, '#b8d7a2'); rect(c, 320, 143, 23, 15 + Math.sin(t * 6) * 3, '#c6c9b8');
    }
    if (s.clips > 0) pile(c, Math.min(180, Math.max(1, Math.ceil(d * 180))), 472, 290, 380, 22);
    // A single glint follows the light, never random frame-to-frame flicker.
    if (s.clips > 0) { c.globalAlpha = .2 + .25 * Math.sin(t * 1.8); clip(c, 472, 260, 29, -.4, '#fff1bd'); c.globalAlpha = 1; }
  }
  function office(c, s, t, d) {
    rect(c, 0, 0, 1000, 420, '#1d2b34');
    rect(c, 0, 0, 1000, 91, '#24333c');
    for (let i = 0; i < 5; i++) { rect(c, 55 + i * 212, 29, 135, 4, '#a7cbcd'); glow(c, 120 + i * 212, 31, 90, '#afdee91b', '#afdee900'); }
    // A small city is visible beyond the last shift's windows.
    for (let i = 0; i < 12; i++) { const x = i * 87; rect(c, x, 75, 75, 62, '#4e6b77'); rect(c, x + 9, 88 + rand(i) * 18, 47, 50, '#263a48'); }
    rect(c, 0, 138, 1000, 282, '#39474d');
    for (let i = -6; i < 16; i++) line(c, [[500 + (i - 5) * 28, 138], [500 + (i - 5) * 150, 420]], '#74848a20');
    for (let i = 0; i < 5; i++) line(c, [[0, 148 + i * i * 16], [1000, 148 + i * i * 16]], '#74848a20');
    for (let row = 0; row < 3; row++) {
      const scale = .5 + row * .25, y = 160 + row * 93;
      for (let col = 0; col < 5; col++) {
        const x = 36 + col * 205;
        rect(c, x + 6, y + 14, 150 * scale, 56 * scale, '#182930');
        rect(c, x, y, 155 * scale, 56 * scale, '#7b9298');
        rect(c, x + 5, y + 5, 145 * scale, 45 * scale, '#5c747b');
        rect(c, x + 17 * scale, y - 19 * scale, 32 * scale, 28 * scale, '#12282e');
        rect(c, x + 20 * scale, y - 16 * scale, 26 * scale, 20 * scale, '#9cc5bd');
        line(c, [[x + 23 * scale, y - 9 * scale], [x + 38 * scale, y - 9 * scale]], '#406c64', 1);
        clip(c, x + 85 * scale, y + 18 * scale, 9 * scale, .9);
        rect(c, x - 3, y - 28 * scale, 5, 88 * scale, '#a2b2b3');
        rect(c, x - 3, y - 28 * scale, 154 * scale, 5, '#a2b2b3');
      }
    }
    pile(c, Math.ceil(d * 160), 500, 434, 1030, 14, '#c2d4d8');
    for (let i = 0; i < 10 + d * 45; i++) {
      const y = (rand(i + 800) * 420 + t * (12 + rand(i) * 18)) % 450 - 15;
      clip(c, rand(i + 999) * 1000 + Math.sin(t * .5 + i) * 12, y, 7 + rand(i) * 7, t * .3 + i, '#c6e2e0aa');
    }
  }
  function city(c, s, t, d) {
    rect(c, 0, 0, 1000, 420, '#0b1119'); stars(c, t, 38);
    glow(c, 510, 340, 430, '#bd632126', '#bd632100');
    for (let row = 0; row < 3; row++) {
      const base = 235 + row * 75;
      for (let i = 0; i < 15; i++) {
        const x = i * 76 - row * 22, h = 38 + rand(i + row * 33) * (100 + row * 28), w = 44 + rand(i + 19) * 21;
        rect(c, x + 7, base - h - 5, w, h, '#243039');
        rect(c, x, base - h, w, h, ['#1b2730', '#263238', '#344044'][row]);
        rect(c, x + w - 7, base - h, 7, h, '#101b22');
        for (let wy = base - h + 12; wy < base - 10; wy += 16)
          for (let wx = x + 9; wx < x + w - 10; wx += 12) {
            const lit = rand(wx + wy) < .24 + .65 * d;
            clip(c, wx, wy, 3.7, 0, lit ? '#e5a763' : '#485454');
          }
        if (i % 4 === 0) { line(c, [[x + 18, base - h], [x + 18, base - h - 20]], '#607074'); ellipse(c, x + 18, base - h - 20, 1.7, 1.7, Math.sin(t * 2 + i) > 0 ? '#da785b' : '#643a38'); }
      }
      line(c, [[0, base + 9], [1000, base + 9]], '#b47b3f', 2);
      for (let j = 0; j < 12; j++) { const x = (j * 91 + t * (row % 2 ? -14 : 20) + 10000) % 1000; rect(c, x, base + 6, 6, 2, '#ffe0a0'); }
    }
    rect(c, 0, 398, 1000, 22, '#172229');
    pile(c, Math.ceil(d * 200), 500, 433, 1050, 13, '#aab9b6');
    // Converter stacks exhale thin lines rather than smoke: even waste is inventory.
    for (let i = 0; i < 3; i++) {
      rect(c, 840 + i * 24, 252 - i * 15, 12, 92 + i * 15, '#58605a');
      for (let j = 0; j < 6; j++) { const lift = (t * 13 + j * 17) % 100; c.globalAlpha = (1 - lift / 100) * .4; line(c, [[845 + i * 24, 249 - i * 15 - lift], [864 + i * 24 + lift * .25, 249 - i * 15 - lift]], '#bfac83', 1); }
      c.globalAlpha = 1;
    }
  }
  function planet(c, s, t, d) {
    rect(c, 0, 0, 1000, 420, '#080f19'); stars(c, t);
    const x = 500, y = 215, r = 152;
    glow(c, x, y, 189, '#67848b33', '#67848b00');
    ellipse(c, x, y, r + 3, r + 3, '#71919b');
    c.save(); c.beginPath(); c.arc(x, y, r, 0, TAU); c.clip();
    const g = c.createLinearGradient(350, 90, 640, 340); g.addColorStop(0, '#aeb7b3'); g.addColorStop(.55, '#5c7379'); g.addColorStop(1, '#172c3b');
    rect(c, 340, 50, 320, 330, g);
    // Invented continental plates, sliding slowly over the visible hemisphere.
    for (let i = 0; i < 19; i++) {
      const px = 338 + (rand(i + 412) * 340 + t * 1.4) % 340, py = 70 + rand(i + 112) * 290;
      c.beginPath(); for (let j = 0; j < 9; j++) { const a = j / 9 * TAU, rr = 15 + rand(i * 9 + j) * 30; const p = [px + Math.cos(a) * rr, py + Math.sin(a) * rr * .65]; j ? c.lineTo(...p) : c.moveTo(...p); }
      c.closePath(); c.fillStyle = i % 3 ? '#875d4b' : '#b18a64'; c.fill();
      for (let j = 0; j < 4; j++) line(c, [[px - 20, py - 10 + j * 5], [px + 20, py - 10 + j * 5]], '#d1b18b55');
    }
    for (let i = 0; i < 11; i++) { c.beginPath(); c.ellipse(x, 85 + i * 26, Math.sqrt(Math.max(0, r * r - (85 + i * 26 - y) ** 2)), 7, 0, 0, TAU); c.strokeStyle = '#d1dfd022'; c.lineWidth = 1; c.stroke(); }
    for (let i = 0; i < d * 260; i++) {
      const a = rand(i + 18) * TAU, rr = Math.sqrt(rand(i + 87)) * (r - 8);
      clip(c, x + Math.cos(a) * rr, y + Math.sin(a) * rr, 5.5, rand(i) * 4, '#d6d8c699');
    }
    const shadow = c.createLinearGradient(390, 150, 655, 250); shadow.addColorStop(0, '#00000000'); shadow.addColorStop(.5, '#00000008'); shadow.addColorStop(1, '#020916ed'); rect(c, 340, 50, 330, 330, shadow);
    c.restore();
    c.save(); c.translate(x, y); c.rotate(-.22);
    c.beginPath(); c.ellipse(0, 0, 236, 48, 0, 0, TAU); c.strokeStyle = '#a2b5b12a'; c.stroke();
    for (let i = 0; i < 16 + d * 110; i++) {
      const a = rand(i + 300) * TAU + t * .045, rr = 215 + rand(i + 422) * 55;
      const px = Math.cos(a) * rr, py = Math.sin(a) * 51;
      if (py > 0 || Math.abs(px) > r + 5) clip(c, px, py, 7 + rand(i) * 5, a + Math.PI / 2, '#c7d5d0');
    }
    c.restore();
  }
  function sky(c, s, t, d) {
    rect(c, 0, 0, 1000, 420, '#100f20');
    glow(c, 490, 210, 500, '#49305d55', '#21152900'); stars(c, t, 160);
    glow(c, 500, 210, 132, '#c887623b', '#c8876200');
    ellipse(c, 500, 210, 41, 41, '#a58061'); ellipse(c, 494, 205, 35, 35, '#bc9772');
    for (let orbit = 0; orbit < 4; orbit++) {
      c.save(); c.translate(500, 210); c.rotate(-.3 + orbit * .21);
      c.beginPath(); c.ellipse(0, 0, 115 + orbit * 104, 46 + orbit * 32, 0, 0, TAU); c.strokeStyle = '#b8b4d21b'; c.lineWidth = 1; c.stroke(); c.restore();
    }
    const ships = 32 + Math.ceil(d * 290);
    for (let i = 0; i < ships; i++) {
      const orbit = i % 4, a = rand(i + 919) * TAU + t * (.035 + orbit * .009), rx = 115 + orbit * 104 + rand(i + 8) * 23, ry = 46 + orbit * 32;
      const tilt = -.3 + orbit * .21;
      const u = Math.cos(a) * rx, v = Math.sin(a) * ry;
      const x = 500 + u * Math.cos(tilt) - v * Math.sin(tilt), y = 210 + u * Math.sin(tilt) + v * Math.cos(tilt);
      if (Math.hypot(x - 500, y - 210) < 44) continue;
      const sz = 4 + rand(i + 53) * 8;
      clip(c, x, y, sz, a + Math.PI / 2, i % 7 ? '#c9c8da' : '#e2c599');
      if (i % 11 === 0) { c.globalAlpha = .35 + Math.sin(t * 2 + i) * .15; line(c, [[x, y], [x - Math.cos(a) * 15, y - Math.sin(a) * 15]], '#a695d5'); c.globalAlpha = 1; }
    }
    // The original world is now only a cold speck in a much larger machine.
    ellipse(c, 126, 335, 13, 13, '#74868b'); ellipse(c, 132, 335, 10, 12, '#192032');
    pile(c, Math.ceil(d * 100), 840, 430, 290, 12, '#9796b8');
  }
  function stop(c, s, t) {
    rect(c, 0, 0, 1000, 420, '#050607');
    // Interaction stays in real HTML buttons owned by the engine.
    if (Math.floor(t * 1.25) % 2 === 0) rect(c, 495, 204, 10, 17, '#e0d9a2');
  }
  const scenes = [desk, office, city, planet, sky, stop];
  window.drawScene = function drawScene(ctx, state, t) {
    if (!ctx || !state) return;
    const transform = ctx.getTransform();
    const sx = Math.hypot(transform.a, transform.b) || 1, sy = Math.hypot(transform.c, transform.d) || 1;
    const w = ctx.canvas.width / sx, h = ctx.canvas.height / sy;
    if (!w || !h) return;
    const stage = Math.max(1, Math.min(6, Math.floor(Number(state.stage) || 1)));
    ctx.save();
    try {
      ctx.scale(w / 1000, h / 420);
      ctx.beginPath(); ctx.rect(0, 0, 1000, 420); ctx.clip();
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.lineWidth = 1;
      scenes[stage - 1](ctx, state, Number.isFinite(t) ? t : 0, density(state));
      if (stage < 6) {
        // Subtle optical edge falloff unifies the five changing scales.
        const edge = ctx.createLinearGradient(0, 0, 1000, 0);
        edge.addColorStop(0, '#05080c66'); edge.addColorStop(.18, '#05080c00'); edge.addColorStop(.82, '#05080c00'); edge.addColorStop(1, '#05080c66');
        rect(ctx, 0, 0, 1000, 420, edge);
      }
    } finally { ctx.restore(); }
  };
})();
