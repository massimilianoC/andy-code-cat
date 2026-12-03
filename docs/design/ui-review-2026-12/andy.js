// Andy — 8-bit cat drawn in code (placeholder for the final sprite sheet).
// Two states: "idle" (sits, blinks, licks its paw) and "typing" (types on a typewriter).
// Usage: const a = Andy(canvasEl); a.set('typing'); a.set('idle');
function Andy(canvas, scale = 3) {
  const W = 48, H = 40;
  canvas.width = W * scale; canvas.height = H * scale;
  canvas.style.imageRendering = 'pixelated';
  const ctx = canvas.getContext('2d');
  ctx.imageSmoothingEnabled = false;
  const C = { O: '#1b1b2a', F: '#f39a2e', D: '#d0601c', W: '#f6ead0', P: '#f78fb3', GE: '#6b6b73', T: '#14b8a6', T2: '#0d9488', GP: '#5b5b63', E: '#1b1b2a', G: '#a9a9c0',
              TB: '#4c566a', TT: '#6b7489', K: '#d8dee9', PA: '#ffffff', L: '#8a90ab' };
  const px = (x, y, w, h, c) => { ctx.fillStyle = C[c] || c; ctx.fillRect(x * scale, y * scale, w * scale, h * scale); };
  const clr = (x, y) => ctx.clearRect(x * scale, y * scale, scale, scale);
  const paw = (x, y) => { px(x - 1, y - 1, 6, 5, 'O'); px(x, y, 4, 3, 'GP'); px(x + 1, y + 2, 1, 1, 'P'); px(x + 3, y + 2, 1, 1, 'P'); };

  function ear(xL, mirror) {
    for (let r = 0; r < 5; r++) {
      const w = r + 2, x = mirror ? xL - w + 1 : xL;
      px(x, 4 + r, w, 1, 'O');
      if (r >= 2) px(x + 1, 4 + r, w - 2, 1, r >= 3 ? 'GE' : 'F');
    }
  }

  function cat({ eyes = 'open', tail = 0, pawAt = null, tongue = false, paws = true }) {
    // tail (behind)
    px(10, 29, 8, 3, 'O'); px(11, 30, 6, 1, 'F'); px(13, 30, 1, 1, 'D');
    px(9, 22 + tail, 3, 9 - tail, 'O'); px(10, 23 + tail, 1, 7 - tail, 'F'); px(10, 23 + tail, 1, 1, 'D'); px(10, 26 + tail, 1, 1, 'D');
    // body
    px(15, 22, 18, 14, 'O'); px(16, 23, 16, 12, 'F'); px(20, 24, 8, 11, 'W');
    px(16, 26, 2, 1, 'D'); px(16, 29, 2, 1, 'D'); px(30, 26, 2, 1, 'D'); px(30, 29, 2, 1, 'D');
    px(15, 36, 18, 1, 'O'); px(15, 35, 5, 1, 'GP'); px(28, 35, 5, 1, 'GP');
    // head
    ear(14, false); ear(34, true);
    px(13, 8, 22, 15, 'O'); px(14, 9, 20, 13, 'F');
    [[13, 8], [34, 8], [13, 22], [34, 22]].forEach(([x, y]) => clr(x, y));
    px(14, 9, 1, 1, 'O'); px(33, 9, 1, 1, 'O'); px(14, 21, 1, 1, 'O'); px(33, 21, 1, 1, 'O');
    px(21, 9, 1, 3, 'D'); px(23, 9, 2, 3, 'D'); px(26, 9, 1, 3, 'D'); px(20, 12, 1, 1, 'D'); px(27, 12, 1, 1, 'D');
    px(18, 16, 12, 5, 'W');
    px(19, 22, 10, 2, 'T'); px(21, 24, 6, 1, 'T'); px(22, 25, 4, 1, 'T2'); px(23, 26, 2, 1, 'T2');
    // eyes
    if (eyes === 'open') { px(17, 13, 4, 2, '#fff'); px(27, 13, 4, 2, '#fff'); px(19, 13, 2, 2, 'E'); px(27, 13, 2, 2, 'E'); px(17, 12, 4, 1, 'O'); px(27, 12, 4, 1, 'O'); }
    else if (eyes === 'closed') { px(18, 14, 3, 1, 'E'); px(27, 14, 3, 1, 'E'); px(17, 13, 1, 1, 'E'); px(30, 13, 1, 1, 'E'); }
    else if (eyes === 'down') { px(17, 14, 4, 1, '#fff'); px(27, 14, 4, 1, '#fff'); px(19, 14, 2, 1, 'E'); px(28, 14, 2, 1, 'E'); px(17, 13, 4, 1, 'O'); px(27, 13, 4, 1, 'O'); }
    // nose, mouth, whiskers
    px(23, 16, 2, 1, 'P'); px(22, 18, 1, 1, 'O'); px(25, 18, 1, 1, 'O'); px(23, 17, 2, 1, 'O');
    px(9, 16, 5, 1, 'G'); px(9, 18, 5, 1, 'G'); px(34, 16, 5, 1, 'G'); px(34, 18, 5, 1, 'G');
    if (tongue) px(23, 19, 2, 2, 'P');
    if (paws) { paw(19, 33); paw(25, 33); }
    if (pawAt) paw(pawAt[0], pawAt[1]);
  }

  function typewriter(t) {
    // paper with a growing text
    px(16, 20, 16, 9, 'O'); px(17, 21, 14, 8, 'PA');
    const lines = (Math.floor(t / 6) % 5);
    for (let i = 0; i < lines; i++) px(18, 22 + i * 2 - 0, i === lines - 1 ? 4 + (t % 6) * 1.5 : 11, 1, 'L');
    // body
    px(8, 27, 32, 3, 'O'); px(9, 28, 30, 1, 'TT');
    px(7, 30, 34, 10, 'O'); px(8, 31, 32, 8, 'TB');
    for (let k = 0; k < 7; k++) { px(10 + k * 4, 32, 3, 2, 'K'); px(12 + k * 4 - 0, 35, 3, 2, 'K'); }
    px(8, 30, 1, 1, '#0000'); // keep outline crisp
  }

  let state = 'idle', t = 0;
  const IDLE = [
    { eyes: 'open', tail: 0 }, { eyes: 'open', tail: 1 }, { eyes: 'open', tail: 2 }, { eyes: 'open', tail: 1 },
    { eyes: 'closed', tail: 0 }, { eyes: 'open', tail: 0 },
    { eyes: 'open', tail: 1, pawAt: [25, 27], paws: true },
    { eyes: 'closed', tail: 2, pawAt: [22, 20] }, { eyes: 'closed', tail: 2, pawAt: [22, 19], tongue: true },
    { eyes: 'closed', tail: 1, pawAt: [22, 20] }, { eyes: 'closed', tail: 1, pawAt: [22, 19], tongue: true },
    { eyes: 'closed', tail: 0, pawAt: [22, 20] }, { eyes: 'closed', tail: 0, pawAt: [22, 19], tongue: true },
    { eyes: 'open', tail: 1, pawAt: [25, 27] },
    { eyes: 'open', tail: 2 }, { eyes: 'open', tail: 1 },
  ];
  function frame() {
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    if (state === 'idle') {
      const f = IDLE[t % IDLE.length];
      // the raised paw replaces the right resting paw
      cat({ ...f, paws: !f.pawAt });
      if (f.pawAt) paw(19, 33);
    } else {
      cat({ eyes: 'down', tail: t % 3, paws: false });
      typewriter(t);
      const up = t % 2 === 0;
      paw(13, up ? 27 : 29); paw(30, up ? 29 : 27);
    }
    t++;
  }
  frame();
  let timer = setInterval(frame, 125);
  return {
    set(s) { if (s === state) return; state = s; t = 0; clearInterval(timer); timer = setInterval(frame, s === 'typing' ? 110 : 140); frame(); },
    get state() { return state; },
  };
}
