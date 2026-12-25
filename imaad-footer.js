/*!
 * ImaadFooter: a black & white "imaad" wordmark footer.
 * Inspired by the living, pointer-reactive flower wordmark on abhiyyh.com,
 * restyled after the grainy "100x AMBITION" poster: a diagonal glowing rift,
 * 4-point stars, drifting dust, and halftone lettering with upward streak trails.
 *
 * Vanilla JS, zero dependencies, one Canvas 2D surface.
 * Auto-mounts every <footer data-imaad-footer> on DOMContentLoaded.
 */
(function (global) {
  "use strict";

  /* ------------------------------------------------------------------ */
  /* Tuning                                                              */
  /* ------------------------------------------------------------------ */

  class FooterConfig {
    static WORD = "imaad";
    // Heavy italic sans in the spirit of the poster lettering. Falls back gracefully.
    static FONT_STACK = '"Archivo Black", "Arial Black", Impact, "Helvetica Neue", Arial, sans-serif';
    static FONT_STYLE = "italic 400";

    static TILT = (-32 * Math.PI) / 180; // wordmark climbs to the right, like the poster
    static MAX_DPR = 1.75;

    static DOT_SPACING = 6.2; // CSS px between halftone dots inside the letters (desktop)
    static DOT_SPACING_SMALL = 4.6; // phones
    static MAX_DOTS = 9000;

    static POINTER_RADIUS = 0.16; // fraction of footer width
    static GUST_DECAY = 1.9; // 1/s
    static SPRING = 42; // dot return stiffness
    static DAMPING = 9.5;

    static DUST_COUNT = 150;
    static STAR_COUNT = 26;
    static GRAIN_FPS = 14;
  }

  /* ------------------------------------------------------------------ */
  /* Small math helpers, grouped as static functions                     */
  /* ------------------------------------------------------------------ */

  class MathKit {
    static clamp(v, lo, hi) {
      return v < lo ? lo : v > hi ? hi : v;
    }

    static lerp(a, b, t) {
      return a + (b - a) * t;
    }

    static smoothstep(e0, e1, x) {
      const t = MathKit.clamp((x - e0) / (e1 - e0), 0, 1);
      return t * t * (3 - 2 * t);
    }

    // Deterministic 0..1 hash, same family as the reference footer's bud seeds.
    static hash(x, y) {
      const s = 43758.5453 * Math.sin(12.9898 * x + 78.233 * y);
      return s - Math.floor(s);
    }

    // Cheap smooth value noise for wind.
    static noise(x, y) {
      const xi = Math.floor(x);
      const yi = Math.floor(y);
      const xf = x - xi;
      const yf = y - yi;
      const u = xf * xf * (3 - 2 * xf);
      const v = yf * yf * (3 - 2 * yf);
      const a = MathKit.hash(xi, yi);
      const b = MathKit.hash(xi + 1, yi);
      const c = MathKit.hash(xi, yi + 1);
      const d = MathKit.hash(xi + 1, yi + 1);
      return MathKit.lerp(MathKit.lerp(a, b, u), MathKit.lerp(c, d, u), v);
    }

    static fbm(x, y) {
      return (
        0.55 * MathKit.noise(x, y) +
        0.3 * MathKit.noise(x * 2.1 + 5.2, y * 2.1 + 1.3) +
        0.15 * MathKit.noise(x * 4.3 + 9.7, y * 4.3 + 2.8)
      );
    }
  }

  /* ------------------------------------------------------------------ */
  /* Wordmark sampling: rasterize the word, then place dots on a          */
  /* staggered grid inside the glyph alpha (same idea as the bud grid).   */
  /* ------------------------------------------------------------------ */

  class WordmarkSampler {
    // Returns { dots: [{u, v, seed, edge}], box: {w, h} } in mask pixels.
    static sample(word, maskHeight, spacing) {
      const canvas = document.createElement("canvas");
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      const probe = 200;
      ctx.font = FooterConfig.FONT_STYLE + " " + probe + "px " + FooterConfig.FONT_STACK;
      const m = ctx.measureText(word);
      const textW = m.actualBoundingBoxLeft + m.actualBoundingBoxRight;
      const textH = m.actualBoundingBoxAscent + m.actualBoundingBoxDescent;
      const size = probe * Math.min((maskHeight * 3.2) / Math.max(1, textW), maskHeight / Math.max(1, textH));

      ctx.font = FooterConfig.FONT_STYLE + " " + size + "px " + FooterConfig.FONT_STACK;
      const mm = ctx.measureText(word);
      const w = Math.ceil(mm.actualBoundingBoxLeft + mm.actualBoundingBoxRight);
      const h = Math.ceil(mm.actualBoundingBoxAscent + mm.actualBoundingBoxDescent);
      const pad = Math.ceil(spacing * 2);
      canvas.width = w + pad * 2;
      canvas.height = h + pad * 2;
      // Resizing resets state, so set the font again.
      ctx.font = FooterConfig.FONT_STYLE + " " + size + "px " + FooterConfig.FONT_STACK;
      ctx.fillStyle = "#fff";
      ctx.textBaseline = "alphabetic";
      ctx.fillText(word, pad + mm.actualBoundingBoxLeft, pad + mm.actualBoundingBoxAscent);

      const W = canvas.width;
      const H = canvas.height;
      const data = ctx.getImageData(0, 0, W, H).data;
      const alphaAt = (x, y) => {
        x = Math.round(x);
        y = Math.round(y);
        if (x < 0 || y < 0 || x >= W || y >= H) return 0;
        return data[(y * W + x) * 4 + 3];
      };

      const dots = [];
      let row = 0;
      outer: for (let y = spacing / 2; y < H; y += spacing * 0.866, row++) {
        const offset = (row % 2) * spacing * 0.5;
        for (let x = spacing / 2 + offset; x < W; x += spacing) {
          if (alphaAt(x, y) < 128) continue;
          // Edge factor: how close this dot is to the outside of the glyph.
          let edge = 0;
          const r = spacing * 0.9;
          for (let k = 0; k < 8; k++) {
            const a = (k / 8) * Math.PI * 2;
            if (alphaAt(x + Math.cos(a) * r, y + Math.sin(a) * r) < 128) edge += 0.125;
          }
          // Upper edge: does the glyph end within ~1.2 spacings above this dot?
          let edgeTop = 0;
          for (let k = 1; k <= 3; k++) {
            if (alphaAt(x, y - k * spacing * 0.45) < 128) {
              edgeTop = 1;
              break;
            }
          }
          dots.push({ u: x - W / 2, v: y - H / 2, seed: MathKit.hash(x, y), edge, edgeTop });
          if (dots.length >= FooterConfig.MAX_DOTS) break outer;
        }
      }
      return { dots, box: { w, h } };
    }
  }

  /* ------------------------------------------------------------------ */
  /* Pre-rendered sprites (dots, stars, grain, backdrop) so the frame     */
  /* loop mostly blits.                                                  */
  /* ------------------------------------------------------------------ */

  class SpriteFactory {
    static makeCanvas(w, h) {
      const c = document.createElement("canvas");
      c.width = Math.max(1, Math.ceil(w));
      c.height = Math.max(1, Math.ceil(h));
      return c;
    }

    // Soft round halftone dot with a hot core.
    static dot(px, brightness) {
      const s = Math.ceil(px * 2 + 2);
      const c = SpriteFactory.makeCanvas(s, s);
      const g = c.getContext("2d");
      const r = s / 2;
      const grad = g.createRadialGradient(r, r, 0, r, r, r);
      const core = Math.round(255 * brightness);
      const rgb = core + "," + core + "," + core;
      grad.addColorStop(0, "rgba(" + rgb + ",1)");
      grad.addColorStop(0.7, "rgba(" + rgb + ",0.98)");
      grad.addColorStop(0.88, "rgba(" + rgb + ",0.55)");
      grad.addColorStop(1, "rgba(" + rgb + ",0)");
      g.fillStyle = grad;
      g.fillRect(0, 0, s, s);
      return c;
    }

    // 4-point star: thin crossed spikes with a bright centre.
    static star(px) {
      const s = Math.ceil(px);
      const c = SpriteFactory.makeCanvas(s, s);
      const g = c.getContext("2d");
      const r = s / 2;
      g.translate(r, r);
      g.globalCompositeOperation = "lighter";
      const spike = (len, wide) => {
        g.beginPath();
        g.moveTo(0, -len);
        g.quadraticCurveTo(wide, -wide, len, 0);
        g.quadraticCurveTo(wide, wide, 0, len);
        g.quadraticCurveTo(-wide, wide, -len, 0);
        g.quadraticCurveTo(-wide, -wide, 0, -len);
        g.fill();
      };
      g.fillStyle = "rgba(235,235,235,0.85)";
      spike(r * 0.95, r * 0.07);
      g.rotate(Math.PI / 4);
      g.fillStyle = "rgba(200,200,200,0.35)";
      spike(r * 0.38, r * 0.04);
      const glow = g.createRadialGradient(0, 0, 0, 0, 0, r * 0.35);
      glow.addColorStop(0, "rgba(255,255,255,1)");
      glow.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = glow;
      g.beginPath();
      g.arc(0, 0, r * 0.35, 0, Math.PI * 2);
      g.fill();
      return c;
    }

    // Film grain tile: monochrome noise pushed toward the extremes for grit.
    static grain(size, rnd) {
      const c = SpriteFactory.makeCanvas(size, size);
      const g = c.getContext("2d");
      const img = g.createImageData(size, size);
      const d = img.data;
      for (let i = 0; i < d.length; i += 4) {
        const n = rnd();
        const v = n < 0.5 ? Math.pow(n * 2, 1.6) * 110 : 150 + Math.pow((n - 0.5) * 2, 0.7) * 105;
        d[i] = d[i + 1] = d[i + 2] = v;
        d[i + 3] = 255;
      }
      g.putImageData(img, 0, 0);
      return c;
    }

    // Static background plate: charcoal sky, smoke, halftone screen, diagonal
    // rift beam with bloom, dark foreground, vignette. Drawn once per resize.
    static backdrop(w, h, dpr) {
      const c = SpriteFactory.makeCanvas(w * dpr, h * dpr);
      const g = c.getContext("2d");
      g.scale(dpr, dpr);
      const diag = Math.hypot(w, h);

      const base = g.createLinearGradient(0, h, w, 0);
      base.addColorStop(0, "#030303");
      base.addColorStop(0.55, "#0b0b0c");
      base.addColorStop(1, "#141416");
      g.fillStyle = base;
      g.fillRect(0, 0, w, h);

      // Smoky clouds.
      for (let i = 0; i < 9; i++) {
        const cx = MathKit.hash(i, 3.1) * w;
        const cy = MathKit.hash(i, 7.7) * h * 0.8;
        const rr = diag * (0.12 + MathKit.hash(i, 1.9) * 0.22);
        const cloud = g.createRadialGradient(cx, cy, 0, cx, cy, rr);
        const a = 0.035 + MathKit.hash(i, 5.5) * 0.05;
        cloud.addColorStop(0, "rgba(150,150,150," + a.toFixed(3) + ")");
        cloud.addColorStop(1, "rgba(150,150,150,0)");
        g.fillStyle = cloud;
        g.fillRect(cx - rr, cy - rr, rr * 2, rr * 2);
      }

      // Halftone dot screen, denser toward the lower left (poster shadow side).
      const step = Math.max(5, Math.round(Math.min(w, h) / 110));
      g.fillStyle = "rgba(210,210,210,0.10)";
      for (let y = step / 2; y < h; y += step) {
        for (let x = step / 2; x < w; x += step) {
          const shade = 1 - MathKit.smoothstep(0.1, 1.1, (x / w) * 0.6 + (1 - y / h) * 0.6);
          const n = MathKit.noise(x * 0.012, y * 0.012);
          const r = step * 0.22 * shade * (0.5 + n);
          if (r < 0.25) continue;
          g.beginPath();
          g.arc(x, y, r, 0, Math.PI * 2);
          g.fill();
        }
      }

      // Diagonal rift, lower-left to upper-right, passing behind the wordmark.
      const angle = FooterConfig.TILT;
      g.save();
      g.translate(w * 0.5, h * 0.56);
      g.rotate(angle);
      g.globalCompositeOperation = "lighter";
      const L = diag * 1.2;
      const thick = Math.min(w, h);
      const band = (halfWidth, alpha, tone) => {
        const grad = g.createLinearGradient(0, -halfWidth, 0, halfWidth);
        grad.addColorStop(0, "rgba(" + tone + ",0)");
        grad.addColorStop(0.5, "rgba(" + tone + "," + alpha + ")");
        grad.addColorStop(1, "rgba(" + tone + ",0)");
        g.fillStyle = grad;
        g.fillRect(-L, -halfWidth, L * 2, halfWidth * 2);
      };
      band(thick * 0.42, 0.07, "190,190,190");
      band(thick * 0.2, 0.12, "220,220,220");
      band(thick * 0.07, 0.22, "245,245,245");

      // Jagged streaks along the beam, like the poster's torn light slash.
      for (let i = 0; i < 46; i++) {
        const t = MathKit.hash(i, 11.3);
        const x0 = -L + t * L * 2;
        const len = L * (0.04 + MathKit.hash(i, 2.2) * 0.22);
        const off = (MathKit.hash(i, 4.4) - 0.5) * thick * 0.34;
        const skew = (MathKit.hash(i, 6.6) - 0.5) * thick * 0.05;
        const lw = 0.6 + MathKit.hash(i, 8.8) * 3.2;
        const a = 0.08 + MathKit.hash(i, 9.9) * 0.32;
        const sg = g.createLinearGradient(x0, 0, x0 + len, 0);
        sg.addColorStop(0, "rgba(255,255,255,0)");
        sg.addColorStop(0.5, "rgba(255,255,255," + a.toFixed(3) + ")");
        sg.addColorStop(1, "rgba(255,255,255,0)");
        g.strokeStyle = sg;
        g.lineWidth = lw;
        g.beginPath();
        g.moveTo(x0, off);
        g.lineTo(x0 + len, off + skew);
        g.stroke();
      }

      // Hot core where the poster burns brightest.
      const hx = -w * 0.08;
      const hy = thick * 0.05;
      const hot = g.createRadialGradient(hx, hy, 0, hx, hy, thick * 0.26);
      hot.addColorStop(0, "rgba(255,255,255,0.55)");
      hot.addColorStop(0.25, "rgba(235,235,235,0.22)");
      hot.addColorStop(1, "rgba(200,200,200,0)");
      g.fillStyle = hot;
      g.fillRect(hx - thick * 0.3, hy - thick * 0.3, thick * 0.6, thick * 0.6);
      g.restore();

      // Dark foreground at the bottom, echoing the poster silhouettes.
      const hill = g.createLinearGradient(0, h * 0.72, 0, h);
      hill.addColorStop(0, "rgba(0,0,0,0)");
      hill.addColorStop(1, "rgba(0,0,0,0.85)");
      g.fillStyle = hill;
      g.fillRect(0, h * 0.72, w, h * 0.28);

      const vig = g.createRadialGradient(
        w * 0.5, h * 0.5, Math.min(w, h) * 0.35,
        w * 0.5, h * 0.5, diag * 0.62,
      );
      vig.addColorStop(0, "rgba(0,0,0,0)");
      vig.addColorStop(1, "rgba(0,0,0,0.75)");
      g.fillStyle = vig;
      g.fillRect(0, 0, w, h);
      return c;
    }
  }

  /* ------------------------------------------------------------------ */
  /* The footer itself                                                   */
  /* ------------------------------------------------------------------ */

  class ImaadFooter {
    constructor(root, options = {}) {
      this.root = root;
      this.word = options.word || root.dataset.word || FooterConfig.WORD;
      this.canvas = document.createElement("canvas");
      this.canvas.className = "imaad-footer__canvas";
      this.canvas.setAttribute("aria-hidden", "true");
      this.ctx = this.canvas.getContext("2d", { alpha: false });

      this.reducedMotion = global.matchMedia("(prefers-reduced-motion: reduce)");
      this.w = 0;
      this.h = 0;
      this.dpr = 1;
      this.time = 0;
      this.lastFrame = 0;
      this.raf = 0;
      this.visible = true;

      this.dots = [];
      this.dust = [];
      this.stars = [];
      this.pointer = { x: 0, y: 0, active: false, vx: 1, vy: 0, speed: 0, lastT: 0, lastX: 0, lastY: 0 };
      this.gust = 0;
      this.keyIndex = -1;
      this.arrival = 0;
      this.grainPatterns = [];
      this.grainIndex = 0;
      this.lastGrain = 0;
      this.cx = 0;
      this.cy = 0;
      this.wordSpan = 1;
      this.dotSpacing = FooterConfig.DOT_SPACING;

      this.listeners = [];
      this.mount();
    }

    static mountAll(selector = "[data-imaad-footer]") {
      return Array.from(document.querySelectorAll(selector)).map((el) => new ImaadFooter(el));
    }

    /* ---------- lifecycle ---------- */

    mount() {
      const fallback = this.root.querySelector("[data-imaad-fallback]");
      this.root.insertBefore(this.canvas, this.root.firstChild);
      if (!this.ctx) {
        this.root.dataset.renderer = "fallback";
        return;
      }

      this.bind();
      const start = () => {
        this.resize();
        this.root.dataset.renderer = "canvas";
        if (fallback) fallback.hidden = true;
        this.kick();
      };
      if (document.fonts && document.fonts.load) {
        // Don't let a slow font request hold the footer hostage.
        const fontReady = document.fonts
          .load(FooterConfig.FONT_STYLE + ' 200px "Archivo Black"', this.word)
          .catch(() => {});
        const timeout = new Promise((resolve) => setTimeout(resolve, 1500));
        Promise.race([fontReady, timeout]).then(start);
        // If the font arrives late, resample so the lettering uses it.
        fontReady.then(() => {
          if (this.w) {
            this.w = 0;
            this.resize();
            this.kick();
          }
        });
      } else {
        start();
      }
    }

    destroy() {
      cancelAnimationFrame(this.raf);
      this.raf = 0;
      this.listeners.forEach(([target, type, fn, opts]) => target.removeEventListener(type, fn, opts));
      this.listeners = [];
      if (this.resizeObserver) this.resizeObserver.disconnect();
      if (this.intersectionObserver) this.intersectionObserver.disconnect();
      this.canvas.remove();
    }

    on(target, type, fn, opts) {
      target.addEventListener(type, fn, opts);
      this.listeners.push([target, type, fn, opts]);
    }

    bind() {
      this.resizeObserver = new ResizeObserver(() => {
        this.resize();
        this.kick();
      });
      this.resizeObserver.observe(this.root);

      this.intersectionObserver = new IntersectionObserver(([entry]) => {
        this.visible = entry.isIntersecting;
        if (this.visible) this.kick();
      });
      this.intersectionObserver.observe(this.root);

      const move = (e) => {
        if (e.target.closest && e.target.closest("a,button,input")) return;
        const rect = this.canvas.getBoundingClientRect();
        const x = e.clientX - rect.left;
        const y = e.clientY - rect.top;
        const now = e.timeStamp || performance.now();
        const dt = Math.max(8, now - this.pointer.lastT);
        const vx = ((x - this.pointer.lastX) * 16) / dt;
        const vy = ((y - this.pointer.lastY) * 16) / dt;
        const sp = Math.hypot(vx, vy);
        if (sp > 0.2) {
          this.pointer.vx = vx / sp;
          this.pointer.vy = vy / sp;
        }
        this.pointer.speed = MathKit.clamp(sp / 30, 0.25, 1.6);
        this.gust = Math.max(this.gust, this.pointer.speed);
        this.pointer.lastX = x;
        this.pointer.lastY = y;
        this.pointer.lastT = now;
        this.pointer.x = x;
        this.pointer.y = y;
        this.pointer.active = true;
        this.keyIndex = -1;
        this.kick();
      };
      const leave = () => {
        this.pointer.active = false;
        this.kick();
      };

      this.on(this.root, "pointermove", move, { passive: true });
      this.on(this.root, "pointerdown", move, { passive: true });
      this.on(this.root, "pointerleave", leave);
      this.on(this.root, "pointercancel", leave);
      this.on(this.root, "pointerup", (e) => {
        if (e.pointerType !== "mouse") setTimeout(leave, 750);
      });

      // Keyboard: arrows sweep a virtual pointer across the letters.
      const mark = this.root.querySelector("[data-imaad-mark]") || this.root;
      this.on(mark, "keydown", (e) => {
        if (!["ArrowLeft", "ArrowRight", "Home", "End", "Escape"].includes(e.key)) return;
        e.preventDefault();
        if (e.key === "Escape") {
          this.pointer.active = false;
          this.keyIndex = -1;
          this.kick();
          return;
        }
        const steps = Math.max(1, this.word.length);
        if (e.key === "Home") this.keyIndex = 0;
        else if (e.key === "End") this.keyIndex = steps - 1;
        else this.keyIndex = MathKit.clamp(this.keyIndex + (e.key === "ArrowRight" ? 1 : -1), 0, steps - 1);
        const f = (this.keyIndex + 0.5) / steps - 0.5;
        this.pointer.x = this.cx + f * this.wordSpan * Math.cos(FooterConfig.TILT);
        this.pointer.y = this.cy + f * this.wordSpan * Math.sin(FooterConfig.TILT);
        this.pointer.vx = e.key === "ArrowLeft" ? -1 : 1;
        this.pointer.vy = 0;
        this.gust = 1;
        this.pointer.active = true;
        this.kick();
      });
      this.on(mark, "focus", () => {
        if (mark.matches(":focus-visible")) {
          this.keyIndex = -1;
          mark.dispatchEvent(new KeyboardEvent("keydown", { key: "Home" }));
        }
      });
      this.on(mark, "blur", leave);

      this.on(document, "visibilitychange", () => {
        if (document.hidden) {
          cancelAnimationFrame(this.raf);
          this.raf = 0;
        } else {
          this.kick();
        }
      });
      this.on(this.reducedMotion, "change", () => this.kick());
    }

    /* ---------- sizing & scene build ---------- */

    resize() {
      const rect = this.root.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width));
      const h = Math.max(1, Math.round(rect.height));
      const dpr = Math.min(global.devicePixelRatio || 1, FooterConfig.MAX_DPR);
      if (w === this.w && h === this.h && dpr === this.dpr) return;
      this.w = w;
      this.h = h;
      this.dpr = dpr;
      this.canvas.width = Math.round(w * dpr);
      this.canvas.height = Math.round(h * dpr);

      this.backdrop = SpriteFactory.backdrop(w, h, dpr);
      this.buildWord();
      this.buildAmbient();
      this.buildSprites();
    }

    buildWord() {
      const w = this.w;
      const h = this.h;
      const small = w < 700;
      const spacing = small ? FooterConfig.DOT_SPACING_SMALL : FooterConfig.DOT_SPACING;
      const tilt = FooterConfig.TILT;

      // Measure the word's aspect once, then fit its rotated bounds in the footer.
      const probe = WordmarkSampler.sample(this.word, 300, 8);
      const aspect = probe.box.w / Math.max(1, probe.box.h);
      const c = Math.abs(Math.cos(tilt));
      const s = Math.abs(Math.sin(tilt));
      const maxW = w * (small ? 0.94 : 0.86);
      const maxH = h * (small ? 0.7 : 0.74);
      const H = Math.max(40, Math.min(maxW / (aspect * c + s), maxH / (aspect * s + c)));

      const sampled = WordmarkSampler.sample(this.word, H, spacing);
      const scale = H / Math.max(1, sampled.box.h);
      this.cx = w * 0.5;
      this.cy = h * (small ? 0.46 : 0.47);
      this.wordSpan = sampled.box.w * scale;
      this.dotSpacing = spacing;

      const cos = Math.cos(tilt);
      const sin = Math.sin(tilt);
      const prev = this.dots;
      this.dots = sampled.dots.map((d, i) => {
        const u = d.u * scale;
        const v = d.v * scale;
        const x = this.cx + u * cos - v * sin;
        const y = this.cy + u * sin + v * cos;
        const old = prev[i];
        return {
          hx: x,
          hy: y,
          x: old ? old.x : x,
          y: old ? old.y : y,
          vx: 0,
          vy: 0,
          seed: d.seed,
          edge: d.edge,
          glow: old ? old.glow : 0,
          along: u / Math.max(1, this.wordSpan),
          lift: -v / Math.max(1, H),
          edgeTop: d.edgeTop,
        };
      });
    }

    buildAmbient() {
      const w = this.w;
      const h = this.h;
      const count = Math.round(FooterConfig.DUST_COUNT * MathKit.clamp((w * h) / (1440 * 800), 0.4, 1.4));
      this.dust = Array.from({ length: count }, (_, i) => ({
        x: MathKit.hash(i, 21.1) * w,
        y: MathKit.hash(i, 22.2) * h,
        z: 0.3 + MathKit.hash(i, 23.3) * 0.7,
        seed: MathKit.hash(i, 24.4),
        spark: MathKit.hash(i, 25.5) > 0.82,
      }));
      const stars = Math.round(FooterConfig.STAR_COUNT * MathKit.clamp(w / 1200, 0.5, 1.3));
      this.stars = Array.from({ length: stars }, (_, i) => ({
        x: MathKit.hash(i, 31.1) * w,
        y: MathKit.hash(i, 32.2) * h * 0.9,
        size: (MathKit.hash(i, 33.3) > 0.8 ? 16 : 9) * (0.7 + MathKit.hash(i, 34.4) * 0.6),
        phase: MathKit.hash(i, 35.5) * Math.PI * 2,
        rate: 0.6 + MathKit.hash(i, 36.6) * 1.4,
      }));
    }

    buildSprites() {
      const dpr = this.dpr;
      const base = this.dotSpacing * 0.5 * dpr;
      this.dotSprites = [];
      for (let i = 0; i < 6; i++) {
        this.dotSprites.push(SpriteFactory.dot(base * (0.8 + i * 0.08), 0.55 + (i / 5) * 0.45));
      }
      this.starSprite = SpriteFactory.star(32 * dpr);
      let s = 12345;
      const rnd = () => {
        s = (s * 1664525 + 1013904223) >>> 0;
        return s / 4294967296;
      };
      this.grainPatterns = Array.from({ length: 6 }, () => this.ctx.createPattern(SpriteFactory.grain(160, rnd), "repeat"));
    }

    /* ---------- loop ---------- */

    kick() {
      if (this.raf || !this.ctx || document.hidden) return;
      this.lastFrame = performance.now();
      this.raf = requestAnimationFrame((t) => this.frame(t));
    }

    frame(now) {
      this.raf = 0;
      if (!this.w || !this.backdrop) return;
      const dt = Math.min(0.05, Math.max(0.001, (now - this.lastFrame) / 1000));
      this.lastFrame = now;
      const still = this.reducedMotion.matches;
      if (still) {
        this.arrival = 1;
      } else {
        this.time += dt;
        this.arrival = Math.min(1, this.arrival + dt / 1.6);
      }

      this.updateDots(dt, still);
      if (!still) this.updateDust(dt);
      this.gust *= Math.exp(-dt * FooterConfig.GUST_DECAY);
      this.draw(now, still);

      if (!still && this.visible) this.raf = requestAnimationFrame((t) => this.frame(t));
    }

    updateDots(dt, still) {
      const t = this.time;
      const tilt = FooterConfig.TILT;
      const dirX = Math.cos(tilt);
      const dirY = Math.sin(tilt);
      const p = this.pointer;
      const radius = Math.max(48, this.w * FooterConfig.POINTER_RADIUS);
      const k = FooterConfig.SPRING;
      const damp = Math.exp(-FooterConfig.DAMPING * dt);
      const arrive = 1 - Math.pow(1 - this.arrival, 3);

      for (let i = 0; i < this.dots.length; i++) {
        const d = this.dots[i];

        // Continuous wind: slow noise field plus a travelling wave.
        const n = MathKit.fbm(d.hx * 0.004 + t * 0.12, d.hy * 0.004 - t * 0.05);
        const wave = Math.sin(t * 1.3 + d.hx * 0.006 - d.hy * 0.004 + d.seed * 1.5);
        const sway = (n - 0.5) * 7 + wave * 1.6;
        let tx = d.hx + sway * -dirY * 0.6 + Math.sin(t * 0.7 + d.seed * 6.28) * 0.8;
        let ty = d.hy + sway * dirX * 0.6 - Math.abs(sway) * 0.25;

        // Assemble-in: dots fly in from scattered positions.
        if (arrive < 1) {
          const a = d.seed * Math.PI * 2;
          const dist = (1 - arrive) * (80 + d.seed * 220);
          tx += Math.cos(a) * dist + (1 - arrive) * 60 * dirX;
          ty += Math.sin(a) * dist - (1 - arrive) * 60 * dirY + (1 - arrive) * 120;
        }

        // Pointer: local bloom plus a gust that pushes dots along pointer velocity.
        let target = 0;
        if (p.active) {
          const dx = d.hx - p.x;
          const dy = d.hy - p.y;
          const dist = Math.hypot(dx, dy);
          const f = Math.max(0, 1 - dist / radius);
          target = f * f * (3 - 2 * f);
          if (target > 0 && !still) {
            const push = target * (10 + 26 * this.gust) * dt * 12;
            const nx = dist > 0.001 ? dx / dist : 0;
            const ny = dist > 0.001 ? dy / dist : 0;
            d.vx += (nx * 0.55 + p.vx * 0.9) * push;
            d.vy += (ny * 0.55 + p.vy * 0.9) * push - target * 6 * dt * 12;
          }
        }
        // Lights up quickly, fades slowly.
        const tau = target > d.glow ? 0.11 : 0.42;
        d.glow += (target - d.glow) * (1 - Math.exp(-dt / tau));

        if (still) {
          d.x = d.hx;
          d.y = d.hy;
          d.glow = target;
          continue;
        }
        d.vx += (tx - d.x) * k * dt;
        d.vy += (ty - d.y) * k * dt;
        d.vx *= damp;
        d.vy *= damp;
        d.x += d.vx * dt;
        d.y += d.vy * dt;
      }
    }

    updateDust(dt) {
      const t = this.time;
      const tilt = FooterConfig.TILT;
      const dirX = Math.cos(tilt);
      const dirY = Math.sin(tilt);
      for (const m of this.dust) {
        const drift = 10 + m.z * 26;
        const n = MathKit.noise(m.x * 0.003 + t * 0.1, m.y * 0.003 + m.seed * 10) - 0.5;
        m.x += (dirX * drift - dirY * n * 30) * dt;
        m.y += (dirY * drift + dirX * n * 30 - m.z * 6) * dt;
        if (this.pointer.active) {
          const dx = m.x - this.pointer.x;
          const dy = m.y - this.pointer.y;
          const dist = Math.hypot(dx, dy);
          if (dist < 140 && dist > 0.1) {
            const f = (1 - dist / 140) * 60 * dt;
            m.x += (dx / dist) * f;
            m.y += (dy / dist) * f;
          }
        }
        if (m.x > this.w + 10) m.x -= this.w + 20;
        if (m.x < -10) m.x += this.w + 20;
        if (m.y < -10) m.y += this.h + 20;
        if (m.y > this.h + 10) m.y -= this.h + 20;
      }
    }

    /* ---------- drawing ---------- */

    draw(now, still) {
      const g = this.ctx;
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = 1;
      g.drawImage(this.backdrop, 0, 0);
      g.scale(this.dpr, this.dpr);

      this.drawStars(g, still);
      this.drawDust(g);
      this.drawWordGlow(g);
      this.drawStreaks(g, still);
      this.drawDots(g);
      this.drawPointerLight(g);
      this.drawGrain(g, now, still);
    }

    drawStars(g, still) {
      const t = this.time;
      g.globalCompositeOperation = "lighter";
      for (const s of this.stars) {
        const tw = still ? 0.8 : 0.55 + 0.45 * Math.sin(t * s.rate + s.phase);
        const size = s.size * (0.85 + 0.15 * tw);
        g.globalAlpha = 0.35 + 0.6 * tw;
        g.drawImage(this.starSprite, s.x - size / 2, s.y - size / 2, size, size);
      }
      g.globalAlpha = 1;
    }

    drawDust(g) {
      const tilt = FooterConfig.TILT;
      g.globalCompositeOperation = "lighter";
      for (const m of this.dust) {
        const a = 0.18 + m.z * 0.5;
        if (m.spark) {
          const len = 3 + m.z * 9;
          g.strokeStyle = "rgba(240,240,240," + (a * 0.8).toFixed(3) + ")";
          g.lineWidth = 0.6 + m.z * 0.6;
          g.beginPath();
          g.moveTo(m.x, m.y);
          g.lineTo(m.x - Math.cos(tilt) * len, m.y - Math.sin(tilt) * len);
          g.stroke();
        } else {
          g.fillStyle = "rgba(225,225,225," + a.toFixed(3) + ")";
          g.beginPath();
          g.arc(m.x, m.y, 0.5 + m.z * 1.1, 0, Math.PI * 2);
          g.fill();
        }
      }
    }

    // Soft silver bloom behind the lettering.
    drawWordGlow(g) {
      g.save();
      g.translate(this.cx, this.cy);
      g.rotate(FooterConfig.TILT);
      g.globalCompositeOperation = "lighter";
      const rw = this.wordSpan * 0.62;
      const rh = this.wordSpan * 0.22;
      g.scale(1, rh / rw);
      const glow = g.createRadialGradient(0, 0, 0, 0, 0, rw);
      glow.addColorStop(0, "rgba(210,210,210,0.16)");
      glow.addColorStop(1, "rgba(210,210,210,0)");
      g.fillStyle = glow;
      g.beginPath();
      g.arc(0, 0, rw, 0, Math.PI * 2);
      g.fill();
      g.restore();
    }

    // Upward motion-blur trails along the diagonal climb, longer toward the
    // top of the letters and the right end of the word.
    drawStreaks(g, still) {
      const tilt = FooterConfig.TILT;
      const upX = Math.cos(tilt);
      const upY = Math.sin(tilt);
      const t = this.time;
      const unit = this.dotSpacing;
      g.globalCompositeOperation = "lighter";
      g.lineCap = "round";
      for (let i = 0; i < this.dots.length; i++) {
        const d = this.dots[i];
        const topness = MathKit.clamp(d.lift + 0.5, 0, 1);
        const rightness = MathKit.clamp(d.along + 0.5, 0, 1);
        const flick = still ? 0.5 : 0.5 + 0.5 * Math.sin(t * 2.1 + d.seed * 12.0 + d.hx * 0.01);
        if (d.edgeTop < 0.5 && d.seed < 0.55) continue; // mostly from the upper edges, like motion blur
        const len =
          unit * (2.5 + topness * 3.5 + rightness * 9 * d.seed) * (0.75 + 0.45 * flick) + d.glow * unit * 3;
        const a = (0.1 + 0.22 * topness + 0.25 * rightness * d.seed + d.glow * 0.4) * (0.6 + 0.4 * flick);
        const sx = d.x;
        const sy = d.y;
        const ex = sx + upX * len;
        const ey = sy + upY * len;
        const grad = g.createLinearGradient(sx, sy, ex, ey);
        grad.addColorStop(0, "rgba(245,245,245," + Math.min(0.7, a).toFixed(3) + ")");
        grad.addColorStop(1, "rgba(245,245,245,0)");
        g.strokeStyle = grad;
        g.lineWidth = unit * (0.22 + d.seed * 0.18);
        g.beginPath();
        g.moveTo(sx, sy);
        g.lineTo(ex, ey);
        g.stroke();
      }
    }

    drawDots(g) {
      const unit = this.dotSpacing;
      const sprites = this.dotSprites;
      for (let i = 0; i < this.dots.length; i++) {
        const d = this.dots[i];
        // Halftone: smaller dots toward the lower-left shadow side, bigger when lit.
        const tone = MathKit.clamp(0.55 + (d.along + 0.5) * 0.25 + (d.lift + 0.5) * 0.2, 0, 1);
        const lit = MathKit.clamp(tone + d.glow * 0.8, 0, 1);
        const idx = Math.min(sprites.length - 1, Math.floor(lit * sprites.length));
        const r = unit * (0.46 + lit * 0.2) * (d.edge > 0.5 ? 0.9 : 1);
        g.globalCompositeOperation = d.glow > 0.05 ? "lighter" : "source-over";
        g.globalAlpha = 0.86 + lit * 0.14;
        g.drawImage(sprites[idx], d.x - r, d.y - r, r * 2, r * 2);
      }
      g.globalCompositeOperation = "source-over";
      g.globalAlpha = 1;
    }

    drawPointerLight(g) {
      if (!this.pointer.active) return;
      const r = Math.max(48, this.w * FooterConfig.POINTER_RADIUS) * 1.1;
      g.globalCompositeOperation = "lighter";
      const lg = g.createRadialGradient(this.pointer.x, this.pointer.y, 0, this.pointer.x, this.pointer.y, r);
      lg.addColorStop(0, "rgba(255,255,255,0.10)");
      lg.addColorStop(1, "rgba(255,255,255,0)");
      g.fillStyle = lg;
      g.fillRect(this.pointer.x - r, this.pointer.y - r, r * 2, r * 2);
    }

    drawGrain(g, now, still) {
      if (!this.grainPatterns.length) return;
      if (!still && now - this.lastGrain > 1000 / FooterConfig.GRAIN_FPS) {
        this.grainIndex = (this.grainIndex + 1) % this.grainPatterns.length;
        this.lastGrain = now;
      }
      const jx = still ? 0 : Math.floor(MathKit.hash(this.grainIndex, now % 97) * 160);
      const jy = still ? 0 : Math.floor(MathKit.hash(now % 89, this.grainIndex) * 160);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalCompositeOperation = "overlay";
      g.globalAlpha = 0.32;
      g.fillStyle = this.grainPatterns[this.grainIndex];
      g.translate(-jx, -jy);
      g.fillRect(0, 0, this.canvas.width + 160, this.canvas.height + 160);
      g.setTransform(1, 0, 0, 1, 0, 0);
      g.globalAlpha = 1;
      g.globalCompositeOperation = "source-over";
    }
  }

  global.ImaadFooter = ImaadFooter;

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", () => ImaadFooter.mountAll());
  } else {
    ImaadFooter.mountAll();
  }
})(window);
