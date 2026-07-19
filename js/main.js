/* SCROLL-CINEMATIC ENGINE — reusable across builds.
   Pre-rendered video frames scrubbed on a sticky <canvas> per section.
   Structural contract this engine expects in the HTML/CSS:
     - Boot overlay:  #boot, #bootBar (width driven), #bootStatus (text)
     - body.locked    while frames preload (CSS: overflow:hidden)
     - Scrub sections: <section class="pin" data-seq="NAME">
                         <div class="pin-stage">        (position:sticky; top:0; height:100vh)
                           <canvas class="pin-canvas"></canvas>
     - Frame manifest: assets/frames/manifest.json -> { sequences: { NAME: {path, count} } }
     - Optional hooks: .hero-copy (fades on hero scroll), .step (steps light up in
                       the section whose id === "orchestration"), .reveal (IO fade-in),
                       .stat-n[data-count][data-prefix?][data-suffix?] (count-up).
   Frame files are named f_0001.jpg, f_0002.jpg, ... inside each sequence path. */

(() => {
  const REDUCED = window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  const boot = document.getElementById('boot');
  const bootBar = document.getElementById('bootBar');
  const bootStatus = document.getElementById('bootStatus');
  document.body.classList.add('locked');

  const sequences = {}; // name -> Image[]

  function frameSrc(seq, i) {
    return `${seq.path}f_${String(i + 1).padStart(4, '0')}.jpg`;
  }

  function loadSequence(name, seq, onProgress) {
    return new Promise((resolve) => {
      const frames = new Array(seq.count);
      let done = 0;
      for (let i = 0; i < seq.count; i++) {
        const img = new Image();
        img.onload = img.onerror = () => {
          done++;
          if (onProgress) onProgress(done / seq.count);
          if (done === seq.count) resolve(frames);
        };
        img.src = frameSrc(seq, i);
        frames[i] = img;
      }
      if (seq.count === 0) resolve(frames);
    });
  }

  function coverDraw(ctx, img, w, h) {
    const iw = img.naturalWidth, ih = img.naturalHeight;
    if (!iw || !ih) return;
    const s = Math.max(w / iw, h / ih);
    const dw = iw * s, dh = ih * s;
    ctx.drawImage(img, (w - dw) / 2, (h - dh) / 2, dw, dh);
  }

  class ScrubSection {
    constructor(el, frames) {
      this.el = el;
      this.canvas = el.querySelector('.pin-canvas');
      this.ctx = this.canvas.getContext('2d');
      this.frames = frames;
      this.cur = -1;   // last drawn frame index
      this.pos = 0;    // smoothed position
      this.target = 0;
      this.resize();
    }
    resize() {
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const r = this.canvas.getBoundingClientRect();
      this.canvas.width = Math.round(r.width * dpr);
      this.canvas.height = Math.round(r.height * dpr);
      this.cur = -1; // force redraw
    }
    progress() {
      const r = this.el.getBoundingClientRect();
      const vh = window.innerHeight;
      const total = r.height - vh;
      if (total <= 0) return 0;
      return Math.min(1, Math.max(0, -r.top / total));
    }
    update() {
      const n = this.frames.length;
      if (!n) return 0;
      const p = this.progress();
      this.target = p * (n - 1);
      this.pos = REDUCED ? this.target : this.pos + (this.target - this.pos) * 0.22;
      if (Math.abs(this.target - this.pos) < 0.05) this.pos = this.target;
      const idx = Math.round(this.pos);
      if (idx !== this.cur) {
        const img = this.frames[idx];
        if (img && img.complete && img.naturalWidth) {
          this.ctx.clearRect(0, 0, this.canvas.width, this.canvas.height);
          coverDraw(this.ctx, img, this.canvas.width, this.canvas.height);
          this.cur = idx;
        }
      }
      return p;
    }
  }

  const scrubs = [];
  let heroCopy = null;
  let steps = [];

  function tick() {
    for (const s of scrubs) {
      const p = s.update();
      if (s.el.id === 'hero' && heroCopy) {
        heroCopy.style.opacity = String(Math.max(0, 1 - p * 2.4));
        heroCopy.style.pointerEvents = p > 0.35 ? 'none' : '';
      }
      if (s.el.id === 'orchestration' && steps.length) {
        const active = Math.min(steps.length - 1, Math.floor(p * steps.length * 0.999));
        steps.forEach((el, i) => el.classList.toggle('active', i === active && p > 0.02));
      }
    }
    requestAnimationFrame(tick);
  }

  function initReveals() {
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) if (e.isIntersecting) { e.target.classList.add('in'); io.unobserve(e.target); }
    }, { threshold: 0.18 });
    document.querySelectorAll('.reveal').forEach((el) => io.observe(el));
  }

  function initCounters() {
    const els = document.querySelectorAll('.stat-n');
    const io = new IntersectionObserver((entries) => {
      for (const e of entries) {
        if (!e.isIntersecting) continue;
        io.unobserve(e.target);
        const el = e.target;
        const end = parseFloat(el.dataset.count);
        const dec = (el.dataset.count.split('.')[1] || '').length;
        const pre = el.dataset.prefix ? '<' : '';
        const suf = el.dataset.suffix || '';
        const t0 = performance.now(), dur = REDUCED ? 0 : 1400;
        (function step(t) {
          const k = dur ? Math.min(1, (t - t0) / dur) : 1;
          const eased = 1 - Math.pow(1 - k, 3);
          el.textContent = pre + (end * eased).toFixed(dec) + suf;
          if (k < 1) requestAnimationFrame(step);
        })(t0);
      }
    }, { threshold: 0.6 });
    els.forEach((el) => io.observe(el));
  }

  async function main() {
    heroCopy = document.querySelector('.hero-copy');
    steps = Array.from(document.querySelectorAll('.step'));

    let manifest;
    try {
      manifest = await (await fetch('assets/frames/manifest.json')).json();
    } catch {
      manifest = { sequences: {} };
    }

    const pins = Array.from(document.querySelectorAll('.pin[data-seq]'));
    const names = pins.map((p) => p.dataset.seq).filter((n) => manifest.sequences[n]);
    const totals = names.map((n) => manifest.sequences[n].count);
    const grand = totals.reduce((a, b) => a + b, 0) || 1;
    const loadedCounts = Object.fromEntries(names.map((n) => [n, 0]));

    function report() {
      const done = Object.values(loadedCounts).reduce((a, b) => a + b, 0);
      const pct = Math.round((done / grand) * 100);
      if (bootBar) bootBar.style.width = pct + '%';
      if (bootStatus) bootStatus.textContent = `LOADING — ${pct}%`;
    }

    await Promise.all(names.map(async (n) => {
      const seq = manifest.sequences[n];
      sequences[n] = await loadSequence(n, seq, (frac) => {
        loadedCounts[n] = Math.round(frac * seq.count);
        report();
      });
    }));

    for (const pin of pins) {
      scrubs.push(new ScrubSection(pin, sequences[pin.dataset.seq] || []));
    }

    window.addEventListener('resize', () => scrubs.forEach((s) => s.resize()));

    if (bootStatus) bootStatus.textContent = 'READY';
    setTimeout(() => {
      if (boot) boot.classList.add('done');
      document.body.classList.remove('locked');
    }, 400);

    initReveals();
    initCounters();
    requestAnimationFrame(tick);
  }

  main();
})();
