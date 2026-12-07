/* SANNIS homepage – scroll-scrubbed story stages, header theme, menu.
   Frames are WebP sequences exported by tools/make_frames.py. */
(() => {
  'use strict';

  const root = document.documentElement;
  const MOTION = root.classList.contains('motion');
  const header = document.querySelector('[data-header]');
  const pill = document.querySelector('[data-pill]');

  /* ---------- Mobile menu (works with or without motion) ---------- */
  const menuBtn = document.querySelector('[data-menu]');
  if (menuBtn) {
    const setMenu = (open) => {
      header.classList.toggle('menu-open', open);
      menuBtn.setAttribute('aria-expanded', String(open));
    };
    menuBtn.addEventListener('click', () => setMenu(!header.classList.contains('menu-open')));
    document.addEventListener('keydown', (e) => { if (e.key === 'Escape') setMenu(false); });
    document.querySelectorAll('#nav a').forEach((a) => a.addEventListener('click', () => setMenu(false)));
  }

  /* ---------- Frame store ---------- */
  const FW = 1280;
  const FH = 720;
  const CLIPS = {
    c1: { n: 121, ground: '#EBE6F2' },
    c2: { n: 181, ground: '#EBE6F2' },
    c3a: { n: 133, ground: '#3A2249' },
    c3b: { n: 121, ground: '#3A2249' },
    c4: { n: 97, ground: '#EDEEF4' },
    c4loop: { n: 72, ground: '#EDEEF4', fps: 12 },
  };
  // the oil drop inside clip 3A frame 60, as fractions of the frame (tools/make_drop.py)
  const DROP = { frame: 60, x: 0.42969, y: 0.25694, w: 0.14219, h: 0.39444 };
  // The golden thread: x of the oil (or seed) stream in each clip, as a fraction of the
  // frame width, keyed by frame index. Measured on the graded frames (peak column of the
  // gold mask in the band where the stream runs). Every frame is placed so this point
  // lands on one screen line, so pour, spoons, drop, seeds and press share an axis.
  const AXIS = {
    c1: [[0, 0.507], [36, 0.505], [60, 0.417], [76, 0.416], [96, 0.441], [120, 0.488]],
    c2: [[0, 0.563], [20, 0.56], [40, 0.546], [100, 0.557], [150, 0.555], [165, 0.505], [180, 0.505]],
    c3a: [[0, 0.501], [60, 0.501], [100, 0.51], [132, 0.519]],
    c3b: [[0, 0.53], [28, 0.545], [58, 0.487], [120, 0.484]],
    c4: [[0, 0.54], [96, 0.54]],
    c4loop: [[0, 0.54], [71, 0.54]],
  };

  const frames = {};
  Object.keys(CLIPS).forEach((k) => { frames[k] = new Array(CLIPS[k].n).fill(null); });
  const url = (clip, i) => `assets/frames/${clip}/${String(i).padStart(3, '0')}.webp`;

  const queue = [];
  const queued = new Set();
  let active = 0;
  const listeners = new Set();
  const enqueue = (clip, i) => {
    const key = clip + i;
    if (queued.has(key) || i < 0 || i >= CLIPS[clip].n) return;
    queued.add(key);
    queue.push([clip, i]);
  };
  const enqueueClip = (clip, step) => {
    for (let i = 0; i < CLIPS[clip].n; i += step) enqueue(clip, i);
    enqueue(clip, CLIPS[clip].n - 1);
  };
  const pump = () => {
    while (active < 6 && queue.length) {
      const [clip, i] = queue.shift();
      active++;
      const img = new Image();
      img.decoding = 'async';
      img.src = url(clip, i);
      const done = (ok) => {
        active--;
        if (ok) {
          frames[clip][i] = img;
          listeners.forEach((fn) => fn(clip, i));
        }
        pump();
      };
      img.onload = () => (img.decode ? img.decode().catch(() => {}) : Promise.resolve()).then(() => done(true));
      img.onerror = () => done(false);
    }
  };
  // nearest loaded frame, so a fast scroll never shows a hole
  const getFrame = (clip, i) => {
    const arr = frames[clip];
    i = Math.max(0, Math.min(arr.length - 1, Math.round(i)));
    if (arr[i]) return arr[i];
    for (let d = 1; d < arr.length; d++) {
      if (arr[i - d]) return arr[i - d];
      if (arr[i + d]) return arr[i + d];
    }
    return null;
  };

  /* ---------- Helpers ---------- */
  const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
  const lerp = (a, b, t) => a + (b - a) * t;
  const smooth = (t) => t * t * (3 - 2 * t);
  const easeOut = (t) => 1 - Math.pow(1 - t, 3);
  const range = (u, a, b) => clamp((u - a) / (b - a), 0, 1);
  const isNarrow = () => window.innerWidth < 761;

  const axisAt = (clip, fi) => {
    const k = AXIS[clip];
    for (let j = 1; j < k.length; j++) {
      if (fi <= k[j][0]) return lerp(k[j - 1][1], k[j][1], smooth(range(fi, k[j - 1][0], k[j][0])));
    }
    return k[k.length - 1][1];
  };

  /* ---------- Stage ---------- */
  class Stage {
    constructor(section, segments, opts = {}) {
      this.section = section;
      this.stage = section.querySelector('.stage');
      this.canvas = section.querySelector('.stage__canvas');
      this.ctx = this.canvas.getContext('2d', { alpha: false });
      this.off = document.createElement('canvas');
      this.offCtx = this.off.getContext('2d');
      this.opts = opts;
      let t = 0;
      this.segments = segments.map((s) => { const seg = { ...s, start: t }; t += s.d; return seg; });
      this.total = t;
      this.overlays = [...section.querySelectorAll('.ov')].map((el) => ({
        el, a: parseFloat(el.dataset.in), b: parseFloat(el.dataset.out),
      }));
      this.u = -1;
      this.key = '';
      this.dark = false;
      this.loopRaf = 0;
      section.style.setProperty('--story-h', `calc(${(this.total + 1).toFixed(3)} * 100svh)`);
      this.measure();
    }

    measure() {
      const r = this.section.getBoundingClientRect();
      this.top = r.top + window.scrollY;
      this.vh = this.stage.clientHeight || window.innerHeight;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.round(this.stage.clientWidth * dpr);
      const h = Math.round(this.vh * dpr);
      if (this.canvas.width !== w || this.canvas.height !== h) {
        this.canvas.width = w; this.canvas.height = h;
        this.off.width = w; this.off.height = h;
      }
      this.dpr = dpr;
      this.key = '';
    }

    progress() { return (window.scrollY - this.top) / this.vh; }

    inView() {
      const y = window.scrollY;
      return y > this.top - this.vh * 1.2 && y < this.top + (this.total + 1) * this.vh;
    }

    // where a frame lands on the canvas: the stream point of every frame sits on one
    // vertical line (right of centre on wide screens, the centre line on phones)
    fit(clip, fi) {
      const W = this.canvas.width;
      const H = this.canvas.height;
      const axis = axisAt(clip, fi);
      if (isNarrow()) {
        const topPad = (header ? header.offsetHeight : 90) * this.dpr * 0.7;
        // the opening bottle stands whole above the headline, then the frame grows
        const k = clip === 'c1' ? lerp(0.48, 0.56, smooth(range(fi, 8, 46))) : 0.56;
        const rh = H * k;
        const fw = FW * (rh / FH);
        return { x: W / 2 - fw * axis, y: topPad, w: fw, h: rh, narrow: true };
      }
      // keep the frame clear of the header so the bottle never runs under the navigation
      const top = (header ? header.offsetHeight : 100) * this.dpr * 0.82;
      const fh = H - top;
      const fw = FW * (fh / FH);
      const line = W / H > 1.2 ? W * 0.56 : W * 0.5;
      return { x: line - fw * axis, y: top, w: fw, h: fh, narrow: false };
    }

    paintGround(color) {
      this.ctx.fillStyle = color;
      this.ctx.fillRect(0, 0, this.canvas.width, this.canvas.height);
    }

    // soften the edges where the frame meets the flat ground
    feather(f, color) {
      const ctx = this.ctx;
      const W = this.canvas.width;
      const band = Math.min(f.w, f.h) * 0.12;
      const g = (x0, y0, x1, y1) => {
        const gr = ctx.createLinearGradient(x0, y0, x1, y1);
        gr.addColorStop(0, color); gr.addColorStop(1, color + '00');
        return gr;
      };
      if (f.x > -1) { ctx.fillStyle = g(f.x, 0, f.x + band, 0); ctx.fillRect(f.x - 1, f.y, band + 1, f.h); }
      if (f.x + f.w < W + 1) { ctx.fillStyle = g(f.x + f.w, 0, f.x + f.w - band, 0); ctx.fillRect(f.x + f.w - band, f.y, band + 1, f.h); }
      if (f.narrow) {
        ctx.fillStyle = g(f.x, f.y + f.h, f.x, f.y + f.h - band * 1.6);
        ctx.fillRect(0, f.y + f.h - band * 1.6, W, band * 1.6 + 1);
      }
      if (f.y > 1) {
        ctx.fillStyle = g(f.x, f.y, f.x, f.y + band * 0.8);
        ctx.fillRect(0, f.y - 1, W, band * 0.8 + 1);
      }
    }

    drawImg(img, f, alpha = 1, ctx = this.ctx) {
      if (!img) return false;
      ctx.globalAlpha = alpha;
      // the 720p frames are scaled up on large and high-density screens
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, f.x, f.y, f.w, f.h);
      ctx.globalAlpha = 1;
      return true;
    }

    // fractional frame index: blend the two neighbours for smooth slow scrolling
    drawScrub(clip, fi, alpha = 1) {
      const f = this.fit(clip, fi);
      const i0 = Math.floor(fi);
      const a = fi - i0;
      const A = getFrame(clip, i0);
      const ok = this.drawImg(A, f, alpha);
      if (a > 0.02 && frames[clip][i0 + 1]) this.drawImg(frames[clip][i0 + 1], f, a * alpha);
      return { ok, f };
    }

    render(force) {
      const u = clamp(this.progress(), 0, this.total);
      let seg = this.segments[this.segments.length - 1];
      for (const s of this.segments) { if (u < s.start + s.d) { seg = s; break; } }
      const t = clamp((u - seg.start) / seg.d, 0, 1);
      const key = `${seg.start}|${t.toFixed(4)}|${this.canvas.width}`;
      if (!force && key === this.key && seg.t !== 'loop') return;
      this.key = key;

      let ground = CLIPS[seg.clip || (seg.b && seg.b[0]) || 'c1'].ground;
      let drawn = null;
      let dark = ground === '#3A2249';

      if (seg.t === 'hold') {
        this.paintGround(ground);
        drawn = this.drawScrub(seg.clip, seg.f);
      } else if (seg.t === 'scrub') {
        this.paintGround(ground);
        drawn = this.drawScrub(seg.clip, lerp(seg.from, seg.to, t));
      } else if (seg.t === 'xfade') {
        // both clips already sit on the stream axis, so the crossfade is a pure dissolve
        const [ca, ia] = seg.a; const [cb, ib] = seg.b;
        this.paintGround(ground);
        this.drawScrub(ca, ia);
        drawn = this.drawScrub(cb, ib, smooth(t));
      } else if (seg.t === 'drop') {
        ({ drawn, ground, dark } = this.renderDrop(seg, t));
        this.inkOn = true;
      } else if (seg.t === 'loop') {
        this.paintGround(ground);
        drawn = this.drawScrub(seg.clip, this.loopIndex());
        this.startLoop();
      }
      if (seg.t !== 'loop') this.stopLoop();
      if (seg.t !== 'drop') this.clearInk();
      if (drawn && drawn.f) this.feather(drawn.f, ground);
      if (drawn && drawn.ok && !this.ready) { this.ready = true; this.stage.classList.add('is-ready'); }

      this.stage.style.setProperty('--stage-ground', ground);
      if (dark !== this.dark) { this.dark = dark; this.stage.classList.toggle('is-dark', dark); }
      this.stage.classList.toggle('is-late', u > this.total - 0.35);
      this.u = u;
      this.overlayState(u);
      if (this.opts.onProgress) this.opts.onProgress(u, seg, t);
    }

    renderDrop(seg, t) {
      const [ca, ia] = seg.a; const [cb, ib] = seg.b;
      const light = CLIPS[ca].ground;
      const plum = CLIPS[cb].ground;
      const W = this.canvas.width; const H = this.canvas.height;
      this.paintGround(light);
      const fa = this.fit(ca, ia);
      this.drawImg(getFrame(ca, ia), fa);
      this.feather(fa, light);

      const fb = this.fit(cb, ib);
      const tw = DROP.w * fb.w; const th = DROP.h * fb.h;
      const tx = fb.x + DROP.x * fb.w; const ty = fb.y + DROP.y * fb.h;
      const fall = clamp(t / 0.5, 0, 1);
      const bloom = clamp((t - 0.5) / 0.5, 0, 1);
      const y = lerp(-th - 30, ty, fall * fall);
      const hb = (header ? header.getBoundingClientRect().bottom : 80) * this.dpr;

      let r = 0; let cx = 0; let cy = 0;
      if (bloom > 0) {
        cx = tx + tw / 2; cy = ty + th * 0.6;
        const R = Math.hypot(Math.max(cx, W - cx), Math.max(cy, H - cy)) * 1.08;
        r = easeOut(bloom) * R;
        const o = this.offCtx;
        o.globalCompositeOperation = 'source-over';
        o.fillStyle = plum; o.fillRect(0, 0, W, H);
        this.drawImg(getFrame(cb, ib), fb, 1, o);
        o.globalCompositeOperation = 'destination-in';
        const gr = o.createRadialGradient(cx, cy, Math.max(0, r * 0.82), cx, cy, Math.max(1, r));
        gr.addColorStop(0, '#000'); gr.addColorStop(1, 'rgba(0,0,0,0)');
        o.fillStyle = gr; o.fillRect(0, 0, W, H);
        o.globalCompositeOperation = 'source-over';
        this.ctx.drawImage(this.off, 0, 0);
      }
      const spriteAlpha = bloom < 0.8 ? 1 : 1 - (bloom - 0.8) / 0.2;
      if (dropSprite.complete && dropSprite.naturalWidth && spriteAlpha > 0) {
        // the drop fades in below the header line, never across the navigation
        const ctx = this.ctx;
        const fade = 56 * this.dpr;
        ctx.globalAlpha = spriteAlpha;
        if (y < hb + fade) {
          const s = this.spriteCanvas || (this.spriteCanvas = document.createElement('canvas'));
          const sw = Math.max(1, Math.ceil(tw)); const sh = Math.max(1, Math.ceil(th));
          if (s.width !== sw || s.height !== sh) { s.width = sw; s.height = sh; }
          const sc = s.getContext('2d');
          sc.globalCompositeOperation = 'source-over';
          sc.clearRect(0, 0, sw, sh);
          sc.drawImage(dropSprite, 0, 0, sw, sh);
          sc.globalCompositeOperation = 'destination-in';
          const g = sc.createLinearGradient(0, hb - y, 0, hb - y + fade);
          g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, '#000');
          sc.fillStyle = g; sc.fillRect(0, 0, sw, sh);
          ctx.drawImage(s, tx, y, tw, th);
        } else {
          ctx.drawImage(dropSprite, tx, y, tw, th);
        }
        ctx.globalAlpha = 1;
      }
      // each header item and the skip link turn light the moment the plum disc reaches it;
      // the whole page theme follows once all of them sit on plum
      let all = true;
      const navEl = header && header.querySelector('.nav');
      const navHidden = navEl && getComputedStyle(navEl).visibility === 'hidden';
      for (const el of this.inkTargets()) {
        const b = el.getBoundingClientRect();
        if (!b.width || b.right < 0 || b.left > window.innerWidth) continue;
        if (navHidden && navEl.contains(el)) continue;
        const px = (b.left + b.width / 2) * this.dpr; const py = (b.top + b.height / 2) * this.dpr;
        const on = r > 0 && Math.hypot(px - cx, py - cy) < r * 0.88;
        el.classList.toggle('ink-light', on);
        if (!on) all = false;
      }
      const dark = all && r > 0;
      return { drawn: { ok: true, f: null }, ground: dark ? plum : light, dark };
    }

    inkTargets() {
      if (!this.ink) {
        this.ink = [...(header ? header.querySelectorAll('.brand, .nav a, .icon-link') : []),
          ...this.stage.querySelectorAll('.story-skip')];
      }
      return this.ink;
    }

    clearInk() {
      if (this.inkOn === false) return;
      this.inkTargets().forEach((el) => el.classList.remove('ink-light'));
      this.inkOn = false;
    }

    loopIndex() {
      const n = CLIPS.c4loop.n; const fps = CLIPS.c4loop.fps;
      const period = (2 * (n - 1)) / fps;
      const ph = ((performance.now() / 1000) % period) * fps;
      return ph > n - 1 ? 2 * (n - 1) - ph : ph;
    }

    startLoop() {
      if (this.loopRaf) return;
      const tick = () => {
        this.loopRaf = 0;
        if (!this.inView()) return;
        this.render(true);
      };
      this.loopRaf = requestAnimationFrame(tick);
    }

    stopLoop() { if (this.loopRaf) { cancelAnimationFrame(this.loopRaf); this.loopRaf = 0; } }

    overlayState(u) {
      for (const o of this.overlays) {
        const on = u >= o.a && u < o.b;
        if (o.on !== on) { o.on = on; o.el.classList.toggle('is-on', on); }
      }
    }
  }

  const dropSprite = new Image();
  dropSprite.src = 'assets/img/drop.webp';

  /* ---------- Build stages ---------- */
  const stages = [];
  const factsEl = document.querySelector('[data-facts]');
  const factItems = factsEl ? [...factsEl.children] : [];
  const productEls = [...document.querySelectorAll('.product')];

  if (MOTION) {
    const storyEl = document.querySelector('[data-stage="story"]');
    if (storyEl) {
      stages.push(new Stage(storyEl, [
        { t: 'hold', clip: 'c1', f: 0, d: 0.5 },
        { t: 'scrub', clip: 'c1', from: 0, to: 120, d: 1.2 },
        { t: 'xfade', a: ['c1', 120], b: ['c2', 12], d: 0.25 },
        { t: 'scrub', clip: 'c2', from: 12, to: 180, d: 1.8 },
        { t: 'drop', a: ['c2', 180], b: ['c3a', DROP.frame], d: 0.6 },
        { t: 'scrub', clip: 'c3a', from: DROP.frame, to: 132, d: 0.9 },
        { t: 'xfade', a: ['c3a', 132], b: ['c3b', 12], d: 0.2 },
        { t: 'scrub', clip: 'c3b', from: 12, to: 120, d: 1.4 },
        { t: 'hold', clip: 'c3b', f: 120, d: 0.5 },
      ], {
        onProgress(u, seg, t) {
          // light the fact that matches the spoon being filled
          let idx = 0;
          if (seg.clip === 'c2' && seg.t === 'scrub') {
            const fi = lerp(seg.from, seg.to, t);
            idx = fi < 60 ? 0 : fi < 100 ? 1 : 2;
          } else if (u > 3.6) idx = 2;
          factItems.forEach((li, i) => li.classList.toggle('is-active', i === idx));
        },
      }));
    }
    const skinEl = document.querySelector('[data-stage="skin"]');
    if (skinEl) {
      stages.push(new Stage(skinEl, [
        { t: 'hold', clip: 'c4', f: 0, d: 0.2 },
        { t: 'scrub', clip: 'c4', from: 0, to: 96, d: 1.2 },
        { t: 'loop', clip: 'c4loop', d: 1.6 },
      ], {
        onProgress(u) {
          productEls.forEach((el, i) => {
            const p = easeOut(range(u, 1.05 + i * 0.2, 1.85 + i * 0.2));
            el.style.setProperty('--p', p.toFixed(4));
            el.style.setProperty('--vis', p > 0.001 ? 'visible' : 'hidden');
          });
        },
      }));
    }

    // loading order: what the visitor sees first, coarse passes before fine ones
    enqueue('c1', 0);
    enqueueClip('c1', 6); enqueueClip('c1', 1);
    enqueueClip('c2', 6); enqueueClip('c3a', 6); enqueueClip('c3b', 6);
    enqueueClip('c2', 1); enqueueClip('c3a', 1); enqueueClip('c3b', 1);
    enqueueClip('c4', 6); enqueueClip('c4', 1); enqueueClip('c4loop', 1);
    pump();

    let pending = false;
    listeners.add(() => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => { pending = false; stages.forEach((s) => s.inView() && s.render(true)); });
    });
    dropSprite.addEventListener('load', () => stages.forEach((s) => s.inView() && s.render(true)));
  } else {
    factItems.forEach((li) => li.classList.add('is-active'));
  }

  /* ---------- Header theme, compact state, shop pill ---------- */
  const themed = [...document.querySelectorAll('[data-theme], [data-stage]')];
  const bgCache = new WeakMap();
  const closeEl = document.getElementById('bestellen');
  const storyStage = stages[0];

  const chrome = () => {
    const y = window.scrollY;
    header.classList.toggle('is-compact', y > 40);
    const probe = header.getBoundingClientRect().bottom - 8;
    let theme = 'light'; let solid = false; let bg = 'transparent';
    for (const el of themed) {
      const r = el.getBoundingClientRect();
      if (r.top <= probe && r.bottom > probe) {
        if (el.dataset.stage) {
          const st = stages.find((s) => s.section === el);
          theme = st && st.dark ? 'dark' : 'light';
          solid = !MOTION;
        } else {
          theme = el.dataset.theme; solid = true;
        }
        if (solid) {
          if (!bgCache.has(el)) bgCache.set(el, getComputedStyle(el).backgroundColor);
          bg = bgCache.get(el);
        }
        break;
      }
    }
    if (!MOTION && !solid) { solid = true; bg = getComputedStyle(document.body).backgroundColor; }
    if (root.dataset.theme !== theme) root.dataset.theme = theme;
    header.classList.toggle('is-solid', solid);
    header.style.setProperty('--header-bg', solid ? bg : 'transparent');

    if (pill) {
      const pastHero = storyStage ? storyStage.progress() > 0.6 : y > window.innerHeight * 0.8;
      const closeTop = closeEl ? closeEl.getBoundingClientRect().top : Infinity;
      pill.classList.toggle('is-on', pastHero && closeTop > window.innerHeight * 0.85);
    }
  };

  /* ---------- Scroll / resize loop ---------- */
  let ticking = false;
  const frame = () => {
    ticking = false;
    stages.forEach((s) => { if (s.inView()) s.render(false); else s.stopLoop(); });
    chrome();
  };
  const request = () => { if (!ticking) { ticking = true; requestAnimationFrame(frame); } };
  window.addEventListener('scroll', request, { passive: true });
  let resizeTimer = 0;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(() => { stages.forEach((s) => s.measure()); request(); }, 120);
  });
  window.addEventListener('load', () => { stages.forEach((s) => s.measure()); request(); });
  request();
})();
