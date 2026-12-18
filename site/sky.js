// The hero: a magpie collects the shiny things scattered across the sky and carries them to its nest.
// That is magnest: scattered references, gathered into one place. Drawn at 1/4 resolution, scaled up crisp,
// coloured from CSS custom properties so it follows the light and dark themes.
// MAGPIE (perched) and PALETTE are injected at build time from src/banner.ts, the terminal banner's grid.
/* global MAGPIE, PALETTE */
(() => {
  const canvas = document.querySelector("canvas.sky");
  if (!canvas) return;
  const ctx = canvas.getContext("2d");
  const PX = 4; // CSS pixels per scene pixel
  const still = matchMedia("(prefers-reduced-motion: reduce)");

  // flying, facing right: wings up, wings down. Y is the shiny thing in its beak.
  const FLY = [
    [
      "..........BBBB..........",
      ".........BBBBB..........",
      "........BBBBB.......KK..",
      "PGGTTT..BWWWKKKKKKKKKKK.",
      ".....TTTTKWWWWWKKKKKKK..",
      "..........WWWWWWKK......",
    ],
    [
      "........................",
      "....................KK..",
      "PGGTTT..KKKKKKKKKKKKKKK.",
      ".....TTTTKWWWWWKKKKKKK..",
      ".........BBWWWWWKK......",
      "........BBBBB...........",
      ".........BBBB...........",
      "..........BB............",
    ],
  ];

  const BAYER = [0, 8, 2, 10, 12, 4, 14, 6, 3, 11, 1, 9, 15, 7, 13, 5].map((v) => (v + 0.5) / 16);
  const dither = (x, y) => BAYER[(y & 3) * 4 + (x & 3)];
  const hash = (x, y) => {
    let h = (x * 374761393 + y * 668265263) ^ 0x5bd1e995;
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return ((h ^ (h >>> 16)) >>> 0) / 4294967295;
  };
  let seed = 7;
  const rnd = () => ((seed = (seed * 16807) % 2147483647) - 1) / 2147483646;
  const css = (name) => getComputedStyle(document.documentElement).getPropertyValue(name).trim();
  const hex = (h) => [1, 3, 5].map((i) => parseInt(h.slice(i, i + 2), 16));

  let S = 1, W = 0, H = 0, img, theme, stars = [], clouds = [], hill = [], nest, bird, sparks = [], lastT = 0;

  function cloudSprite(w, h) {
    const bumps = [[0.3, 0.55, 0.32], [0.55, 0.35, 0.36], [0.78, 0.6, 0.26]];
    return Array.from({ length: h }, (_, y) =>
      Array.from({ length: w }, (_, x) => {
        const inside = bumps.some(([cx, cy, r]) => {
          const dx = (x / w - cx) / r, dy = (y / h - cy) / (r * 1.6);
          return dx * dx + dy * dy <= 1;
        }) || (y > h * 0.62 && x > w * 0.08 && x < w * 0.95);
        return inside ? (y > h * 0.72 ? 2 : 1) : 0;
      })
    );
  }

  const newStar = () => ({
    x: 4 + Math.floor(rnd() * (W - 8)),
    y: 3 + Math.floor(rnd() * H * 0.5),
    big: rnd() < 0.18,
    phase: rnd() * Math.PI * 2,
    speed: 0.6 + rnd() * 1.6,
  });

  function setup() {
    const r = canvas.getBoundingClientRect();
    W = Math.max(60, Math.ceil(r.width / PX));
    H = Math.max(50, Math.ceil(r.height / PX));
    canvas.width = W;
    canvas.height = H;
    img = ctx.createImageData(W, H);
    S = W >= 220 ? 2 : 1; // the bird and its nest are drawn chunkier on wide screens
    seed = 7;
    stars = Array.from({ length: Math.round((W * H) / 220) }, newStar);
    clouds = [
      { s: cloudSprite(30, 12), x: W * 0.05, y: H * 0.5, v: 0.9 },
      { s: cloudSprite(22, 9), x: W * 0.4, y: H * 0.28, v: 1.3 },
    ];
    hill = Array.from({ length: W }, (_, x) =>
      Math.round(H * 0.78 - Math.sin(x / 17) * 3 - Math.sin(x / 41 + 2) * 4)
    );
    // the nest sits in the fork of a bare tree, right of centre, high enough to stay clear of the fade
    const nx = Math.round(W * (W < 120 ? 0.7 : 0.78)), ny = Math.round(H * 0.42);
    nest = { x: nx, y: ny, rx: 12 * S, ry: 5 * S, glints: [] };
    for (let i = 0; i < 5; i++) addGlint();
    const perch = perchPoint();
    bird = { state: "perched", until: 2, x: perch.x, y: perch.y, carry: false, face: 1 };
    readTheme();
  }

  function addGlint() {
    if (nest.glints.length >= 16) nest.glints.shift();
    nest.glints.push({
      x: nest.x - nest.rx + 4 + Math.floor(rnd() * (nest.rx * 2 - 8)),
      y: nest.y - nest.ry + 1 + Math.floor(rnd() * 3),
      phase: rnd() * 6,
    });
  }

  // where the perched sprite's top-left goes so its feet stand on the nest rim, left of centre
  const perchPoint = () => ({ x: nest.x - 24 * S, y: nest.y - nest.ry - (MAGPIE.length - 2) * S });

  function readTheme() {
    const dark = css("--sky-mode") === "dark";
    theme = {
      dark,
      sky: [1, 2, 3, 4].map((i) => hex(css(`--sky-${i}`))),
      star: hex(css("--sky-star")),
      cloud: hex(css("--sky-cloud")),
      shade: hex(css("--sky-cloud-shade")),
      hill: hex(css("--sky-hill-near")),
      orb: hex(css("--sky-orb")),
      twig: [hex(css("--sky-twig")), hex(css("--sky-twig-light"))],
      gold: hex(css("--sky-gold")),
      bird: Object.fromEntries(Object.entries(PALETTE).map(([k, v]) => [k, hex(v)])),
    };
    theme.bird.Y = theme.gold;
    if (!dark) theme.bird.K = hex("#1d2233"); // black reads black on a day sky
  }

  function put(x, y, c) {
    x = Math.round(x);
    y = Math.round(y);
    if (x < 0 || y < 0 || x >= W || y >= H) return;
    const i = (y * W + x) * 4;
    img.data[i] = c[0];
    img.data[i + 1] = c[1];
    img.data[i + 2] = c[2];
    img.data[i + 3] = 255;
  }

  function line(x0, y0, x1, y1, c) {
    const n = Math.max(Math.abs(x1 - x0), Math.abs(y1 - y0));
    for (let i = 0; i <= n; i++) put(x0 + ((x1 - x0) * i) / n, y0 + ((y1 - y0) * i) / n, c);
  }

  function sprite(rows, x, y, flip) {
    const w = rows[0].length;
    x = Math.round(x);
    y = Math.round(y);
    rows.forEach((row, ry) =>
      [...row].forEach((k, rx) => {
        if (k === "." || !theme.bird[k]) return;
        const px = x + (flip ? w - 1 - rx : rx) * S, py = y + ry * S;
        for (let i = 0; i < S; i++) for (let j = 0; j < S; j++) put(px + i, py + j, theme.bird[k]);
      })
    );
  }

  // the bird's day: perch, fly to a star, take it, fly home, drop it in the nest
  function step(t) {
    const dt = Math.min(0.2, t - lastT);
    lastT = t;
    const b = bird;
    if (b.state === "perched") {
      if (t > b.until) {
        const pool = stars.filter((s) => s.y < nest.y - 6 && (theme.dark || s.big));
        const target = pool[Math.floor(rnd() * pool.length)];
        if (target) {
          const from = { x: nest.x - 10 * S, y: nest.y - nest.ry - 6 * S };
          Object.assign(b, { state: "out", target, from, x: from.x, y: from.y, k: 0, dur: Math.hypot(target.x - from.x, target.y - from.y) / (14 * S) });
        }
      }
    } else {
      b.k += dt / b.dur;
      const to = b.state === "out" ? b.target : { x: nest.x - 4, y: nest.y - nest.ry - 3 };
      const k = Math.min(1, b.k);
      const mx = (b.from.x + to.x) / 2, my = Math.min(b.from.y, to.y) - 10; // a shallow arc
      const x = (1 - k) * (1 - k) * b.from.x + 2 * (1 - k) * k * mx + k * k * to.x;
      const y = (1 - k) * (1 - k) * b.from.y + 2 * (1 - k) * k * my + k * k * to.y;
      if (Math.abs(x - b.x) > 0.01) b.face = x > b.x ? 1 : -1;
      b.x = x;
      b.y = y;
      if (k >= 1) {
        if (b.state === "out") {
          const i = stars.indexOf(b.target);
          if (i >= 0) stars.splice(i, 1);
          sparks.push({ x: b.target.x, y: b.target.y, until: t + 0.4 });
          const home = { x: nest.x - 4, y: nest.y - nest.ry - 3 };
          Object.assign(b, { state: "home", from: { x: b.x, y: b.y }, k: 0, carry: true, dur: Math.hypot(home.x - b.x, home.y - b.y) / (14 * S) });
        } else {
          addGlint();
          sparks.push({ x: nest.x - 4, y: nest.y - nest.ry, until: t + 0.5 });
          Object.assign(b, { state: "perched", carry: false, until: t + 2.5 + rnd() * 3 });
        }
      }
    }
    // the sky keeps scattering new things
    if (stars.length < Math.round((W * H) / 220) && rnd() < dt * 0.6) stars.push(newStar());
  }

  function draw(t) {
    const { sky } = theme;
    for (let y = 0; y < H; y++) {
      const f = (y / H) * (sky.length - 1);
      const i = Math.min(sky.length - 2, Math.floor(f));
      for (let x = 0; x < W; x++) put(x, y, dither(x, y) < f - i ? sky[i + 1] : sky[i]);
    }
    // the shiny things: stars at night, glints by day
    for (const s of stars) {
      if (!theme.dark && !s.big) continue;
      if (Math.sin(t * s.speed + s.phase) < (theme.dark ? -0.6 : 0.2)) continue;
      put(s.x, s.y, theme.star);
      if (s.big) for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) put(s.x + dx, s.y + dy, theme.star);
    }
    // moon or sun
    const ox = Math.round(W * 0.12), oy = Math.round(H * 0.22), r = 7;
    for (let y = -r; y <= r; y++) {
      for (let x = -r; x <= r; x++) {
        const d = Math.hypot(x, y) / r;
        if (d > 1 || (theme.dark && Math.hypot(x + 4, y - 2) / r < 0.75)) continue;
        if (d > 0.82 && dither(ox + x, oy + y) < (d - 0.82) / 0.18) continue;
        put(ox + x, oy + y, theme.orb);
      }
    }
    for (const c of clouds) {
      const w = c.s[0].length;
      const cx = Math.round(((c.x + t * c.v) % (W + w)) - w);
      c.s.forEach((row, y) => row.forEach((v, x) => v && put(cx + x, Math.round(c.y) + y, v === 2 ? theme.shade : theme.cloud)));
    }
    // ground
    for (let x = 0; x < W; x++) {
      for (let y = hill[x]; y < H; y++) if (!(y === hill[x] && dither(x, y) < 0.5)) put(x, y, theme.hill);
    }
    // the tree: a trunk from the ground, a fork, bare branches
    const { x: nx, y: ny, rx, ry } = nest;
    const tw = theme.twig[0];
    for (let w = 0; w < 2 + S; w++) line(nx + 2 + w, H, nx + 1 + w, ny + ry - 1, tw);
    for (let w = 0; w < S; w++) {
      line(nx + 1 + w, ny + 2, nx - rx - 8 * S + w, ny - ry - 9 * S, tw);
      line(nx + 3 + w, ny + 1, nx + rx + 9 * S + w, ny - ry - 12 * S, tw);
    }
    line(nx - rx - 3 * S, ny - ry - 4 * S, nx - rx - 9 * S, ny - ry - 3 * S, tw);
    line(nx + rx + 4 * S, ny - ry - 7 * S, nx + rx + 11 * S, ny - ry - 8 * S, tw);
    line(nx + 4, ny + ry + 6 * S, nx + rx + 12 * S, ny + 2, tw);
    // the nest: a heap of twigs, ragged at the edge
    for (let y = -ry - 2; y <= ry + 1; y++) {
      for (let x = -rx - 2; x <= rx + 2; x++) {
        const d = (x * x) / (rx * rx) + (y * y) / (ry * ry);
        const h = hash(nx + x, ny + y);
        if (d > 1 + h * 0.5) continue;
        put(nx + x, ny + y, h < 0.55 ? theme.twig[0] : theme.twig[1]);
      }
    }
    // what it has gathered glints at the rim
    for (const g of nest.glints) put(g.x, g.y, Math.sin(t * 2 + g.phase) > 0.3 ? theme.star : theme.gold);
    // sparkles where something was taken or dropped
    sparks = sparks.filter((s) => s.until > t);
    for (const s of sparks) {
      for (const [dx, dy] of [[0, -2], [0, 2], [-2, 0], [2, 0], [1, -1], [-1, 1], [1, 1], [-1, -1]]) put(s.x + dx, s.y + dy, theme.gold);
    }
    // the magpie
    if (bird.state === "perched") {
      const p = perchPoint();
      const hop = !still.matches && Math.sin(t * 1.3) > 0.985 ? 1 : 0;
      sprite(MAGPIE, p.x, p.y - hop, false);
    } else {
      const frame = FLY[Math.floor(t * 6) % 2].map((row, i) => (bird.carry && i === 3 ? row.replace(/\.$/, "Y") : row));
      sprite(frame, bird.x - 12 * S, bird.y - 4 * S, bird.face < 0);
    }
    ctx.putImageData(img, 0, 0);
  }

  let raf = 0, last = 0, visible = true;
  function loop(now) {
    raf = requestAnimationFrame(loop);
    if (now - last < 80) return; // ~12 fps: pixel art moves in steps
    last = now;
    const t = now / 1000;
    step(t);
    draw(t);
  }
  function start() {
    cancelAnimationFrame(raf);
    if (still.matches || !visible) return draw(0);
    lastT = performance.now() / 1000;
    raf = requestAnimationFrame(loop);
  }

  setup();
  start();
  new ResizeObserver(() => { setup(); start(); }).observe(canvas);
  new IntersectionObserver(([e]) => { visible = e.isIntersecting; start(); }).observe(canvas);
  document.addEventListener("visibilitychange", () => (document.hidden ? cancelAnimationFrame(raf) : start()));
  still.addEventListener("change", start);
  document.addEventListener("themechange", () => { readTheme(); start(); });
  matchMedia("(prefers-color-scheme: dark)").addEventListener("change", () => { readTheme(); start(); });
})();
