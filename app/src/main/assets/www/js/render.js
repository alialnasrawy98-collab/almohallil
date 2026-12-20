/* محرك إخراج الفيديو: يرسم المشاهد والنصوص والانتقالات ويسجلها مع الصوت */
(function () {
  const SIZES = { '9:16': [720, 1280], '16:9': [1280, 720], '1:1': [960, 960], '4:5': [864, 1080] };
  const FONTS = { cairo: 'Cairo', tajawal: 'Tajawal', amiri: 'Amiri' };
  const SIZE_K = { small: 0.045, medium: 0.06, large: 0.078, huge: 0.1 };
  const ease = (x) => 1 - Math.pow(1 - Math.min(1, Math.max(0, x)), 3);
  const back = (x) => { x = Math.min(1, Math.max(0, x)); const c = 1.70158; return 1 + (c + 1) * Math.pow(x - 1, 3) + c * Math.pow(x - 1, 2); };

  function hexA(hex, a) {
    if (!hex || hex[0] !== '#') return `rgba(0,0,0,${a})`;
    let h = hex.slice(1); if (h.length === 3) h = h.split('').map(c => c + c).join('');
    const n = parseInt(h.slice(0, 6), 16);
    return `rgba(${n >> 16 & 255},${n >> 8 & 255},${n & 255},${a})`;
  }

  class Renderer {
    constructor(plan, assets) {
      this.plan = plan;
      this.assets = assets; // {images:[Image|null], voice:[{buffer, dur}|null]}
      const [W, H] = SIZES[plan.aspect] || SIZES['9:16'];
      this.W = W; this.H = H;
      this.canvas = document.createElement('canvas');
      this.canvas.width = W; this.canvas.height = H;
      this.ctx = this.canvas.getContext('2d');
      this.bufA = Object.assign(document.createElement('canvas'), { width: W, height: H });
      this.bufB = Object.assign(document.createElement('canvas'), { width: W, height: H });
      this.ts = Object.assign({ font: 'cairo', weight: 'bold', color: '#ffffff', stroke_color: '#000000', stroke_px: 6, shadow: true, box_color: null, position: 'center', size: 'large', animation: 'pop', emphasis_color: '#FFD400' }, plan.text_style || {});
      this.cap = Object.assign({ enabled: true, words_per_chunk: 3, position: 'bottom', color: '#ffffff', highlight_color: '#FFD400', box_color: null }, plan.captions || {});
      this.palette = (plan.palette && plan.palette.length) ? plan.palette : ['#1b1f3b', '#6c5ce7', '#00cec9'];
      // حساب التوقيت: المشهد لا يقصر عن مدة التعليق الصوتي
      let t = 0;
      this.scenes = plan.scenes.map((s, i) => {
        const v = assets.voice[i];
        const dur = Math.max(Number(s.dur_sec) || 2, v ? v.dur + 0.35 : 0, 0.8);
        const sc = Object.assign({}, s, { start: t, dur, idx: i, words: String(s.narration || '').split(/\s+/).filter(Boolean) });
        t += dur;
        return sc;
      });
      this.total = t;
      this.seed = 7;
    }

    sceneAt(t) {
      for (let i = this.scenes.length - 1; i >= 0; i--) if (t >= this.scenes[i].start) return this.scenes[i];
      return this.scenes[0];
    }

    // ---------- رسم الخلفية ----------
    drawBackground(c, sc, lt) {
      const { W, H } = this;
      const p = lt / sc.dur;
      const img = this.assets.images[sc.idx];
      c.save();
      if (img) {
        let s = 1.0, dx = 0, dy = 0;
        const m = sc.motion || 'zoom-in';
        if (m === 'zoom-in') s = 1 + 0.14 * ease(p);
        else if (m === 'zoom-out') s = 1.14 - 0.14 * ease(p);
        else if (m === 'pan-left') { s = 1.15; dx = (0.5 - p) * W * 0.12; }
        else if (m === 'pan-right') { s = 1.15; dx = (p - 0.5) * W * 0.12; }
        else if (m === 'pan-up') { s = 1.15; dy = (0.5 - p) * H * 0.1; }
        else if (m === 'pan-down') { s = 1.15; dy = (p - 0.5) * H * 0.1; }
        else if (m === 'shake') { s = 1.08; dx = Math.sin(lt * 47) * 6; dy = Math.cos(lt * 39) * 6; }
        const r = Math.max(W / img.width, H / img.height) * s;
        const w = img.width * r, h = img.height * r;
        c.drawImage(img, (W - w) / 2 + dx, (H - h) / 2 + dy, w, h);
      } else {
        // خلفية مرسومة متحركة بألوان الأسلوب
        const a = sc.bg_color || this.palette[sc.idx % this.palette.length];
        const b = this.palette[(sc.idx + 1) % this.palette.length];
        const g = c.createLinearGradient(0, 0, W * Math.cos(lt * 0.2), H);
        g.addColorStop(0, a); g.addColorStop(1, b);
        c.fillStyle = g; c.fillRect(0, 0, W, H);
        for (let k = 0; k < 6; k++) {
          const x = W * (0.5 + 0.45 * Math.sin(lt * (0.3 + k * 0.07) + k * 2));
          const y = H * (0.5 + 0.45 * Math.cos(lt * (0.25 + k * 0.05) + k));
          const rad = Math.min(W, H) * (0.15 + 0.08 * Math.sin(k + lt));
          const rg = c.createRadialGradient(x, y, 0, x, y, rad);
          rg.addColorStop(0, hexA(this.palette[k % this.palette.length], 0.35)); rg.addColorStop(1, hexA('#000000', 0));
          c.fillStyle = rg; c.fillRect(0, 0, W, H);
        }
      }
      // تظليل لقراءة النص
      const v = c.createLinearGradient(0, 0, 0, H);
      v.addColorStop(0, 'rgba(0,0,0,0.25)'); v.addColorStop(0.35, 'rgba(0,0,0,0)'); v.addColorStop(0.65, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.45)');
      c.fillStyle = v; c.fillRect(0, 0, W, H);
      c.restore();
    }

    // ---------- النصوص ----------
    font(px, family, weight) {
      const w = weight === 'black' ? 900 : weight === 'normal' ? 400 : 700;
      return `${w} ${px}px "${FONTS[family] || 'Cairo'}", "Cairo", sans-serif`;
    }

    layoutWords(c, words, maxW, px) {
      const space = px * 0.28, lines = [];
      let line = [], lw = 0;
      words.forEach(w => {
        const ww = c.measureText(w).width;
        if (line.length && lw + space + ww > maxW) { lines.push({ words: line, w: lw }); line = []; lw = 0; }
        line.push({ t: w, w: ww }); lw += (line.length > 1 ? space : 0) + ww;
      });
      if (line.length) lines.push({ words: line, w: lw });
      return { lines, space };
    }

    /** يرسم كتلة نص عربية من اليمين لليسار مع ألوان التأكيد والحركة */
    drawText(c, text, opt, lt, dur) {
      if (!text) return;
      const { W, H } = this;
      const px = Math.round(Math.min(W, H) * (SIZE_K[opt.size] || 0.07) * (W > H ? 0.8 : 1));
      c.font = this.font(px, opt.font, opt.weight);
      c.direction = 'rtl';
      c.textBaseline = 'middle';
      const words = String(text).split(/\s+/).filter(Boolean);
      const { lines, space } = this.layoutWords(c, words, W * 0.86, px);
      const lh = px * 1.35, blockH = lines.length * lh;
      const posY = { top: 0.12, upper: 0.28, center: 0.5, lower: 0.7, bottom: 0.84 }[opt.position] || 0.5;
      let y0 = H * posY - blockH / 2 + lh / 2;
      y0 = Math.max(lh, Math.min(H - blockH - lh * 0.2, y0));
      const anim = opt.animation || 'none';
      const emph = new Set((opt.emphasis || []).map(s => String(s).trim()));
      let alpha = 1, scale = 1, oy = 0;
      if (anim === 'pop') { scale = back(lt / 0.35); alpha = Math.min(1, lt / 0.12); }
      else if (anim === 'fade') alpha = ease(lt / 0.45);
      else if (anim === 'slide-up') { oy = (1 - ease(lt / 0.4)) * px * 1.5; alpha = ease(lt / 0.3); }
      else if (anim === 'bounce') { scale = 1 + Math.sin(Math.min(1, lt / 0.5) * Math.PI * 3) * 0.08 * (1 - Math.min(1, lt / 0.5)); alpha = Math.min(1, lt / 0.1); }
      else if (anim === 'zoom') { scale = 1.6 - 0.6 * ease(lt / 0.4); alpha = ease(lt / 0.3); }
      // خروج ناعم في آخر المشهد
      if (dur && lt > dur - 0.15) alpha *= Math.max(0, (dur - lt) / 0.15);
      const totalWords = words.length;
      const revealDur = Math.max(0.6, (dur || 3) * 0.6);
      let wi = 0;
      c.save();
      c.globalAlpha = alpha;
      c.translate(W / 2, y0 + blockH / 2 - lh / 2 + oy);
      c.scale(scale, scale);
      c.translate(-W / 2, -(y0 + blockH / 2 - lh / 2));
      lines.forEach((ln, li) => {
        const y = y0 + li * lh;
        let x = W / 2 + ln.w / 2;
        if (opt.box_color) {
          c.fillStyle = opt.box_color;
          const pad = px * 0.25;
          c.beginPath();
          c.roundRect ? c.roundRect(W / 2 - ln.w / 2 - pad, y - lh / 2 + pad * 0.2, ln.w + pad * 2, lh - pad * 0.4, pad * 0.8) : c.rect(W / 2 - ln.w / 2 - pad, y - lh / 2, ln.w + pad * 2, lh);
          c.fill();
        }
        ln.words.forEach(w => {
          let wa = 1;
          if (anim === 'typewriter' || anim === 'word-by-word') {
            const appear = (wi / Math.max(1, totalWords)) * revealDur;
            wa = anim === 'typewriter' ? (lt >= appear ? 1 : 0) : ease((lt - appear) / 0.15);
          }
          if (wa > 0) {
            c.globalAlpha = alpha * wa;
            c.textAlign = 'right';
            const isEmph = emph.has(w.t) || emph.has(w.t.replace(/[،,.!؟?]/g, ''));
            if (opt.shadow) { c.shadowColor = 'rgba(0,0,0,0.55)'; c.shadowBlur = px * 0.18; c.shadowOffsetY = px * 0.05; }
            if (opt.stroke_color && opt.stroke_px) {
              c.lineJoin = 'round'; c.lineWidth = opt.stroke_px * (px / 60) * 2; c.strokeStyle = opt.stroke_color;
              c.strokeText(w.t, x, y);
            }
            c.shadowColor = 'transparent';
            c.fillStyle = isEmph ? (opt.emphasis_color || '#FFD400') : (opt.color || '#fff');
            c.fillText(w.t, x, y);
          }
          x -= w.w + space; wi++;
        });
      });
      c.restore();
    }

    drawCaptions(c, sc, lt) {
      if (!this.cap.enabled || !sc.words.length) return;
      const v = this.assets.voice[sc.idx];
      const speakDur = v ? v.dur : sc.dur * 0.9;
      const off = 0.1;
      const t = lt - off;
      if (t < 0 || t > speakDur + 0.2) return;
      const n = Math.max(1, this.cap.words_per_chunk || 3);
      // توزيع زمني حسب طول الكلمات
      const lens = sc.words.map(w => w.length + 2), sum = lens.reduce((a, b) => a + b, 0);
      let acc = 0, cur = 0;
      for (let i = 0; i < sc.words.length; i++) { acc += lens[i] / sum * speakDur; if (t < acc) { cur = i; break; } cur = i; }
      const chunkStart = Math.floor(cur / n) * n;
      const chunk = sc.words.slice(chunkStart, chunkStart + n);
      const hl = this.cap.highlight_color ? [sc.words[cur]] : [];
      this.drawText(c, chunk.join(' '), {
        font: this.ts.font, weight: 'black', size: 'medium', color: this.cap.color, stroke_color: '#000000', stroke_px: 5,
        shadow: true, box_color: this.cap.box_color, position: this.cap.position === 'top' ? 'top' : this.cap.position === 'center' ? 'center' : 'bottom',
        animation: 'none', emphasis: hl, emphasis_color: this.cap.highlight_color
      }, 1, 0);
    }

    drawScene(c, sc, lt) {
      this.drawBackground(c, sc, lt);
      const textPos = this.ts.position;
      const capPos = this.cap.position;
      const ts = Object.assign({}, this.ts, { emphasis: sc.emphasis_words || [] });
      if (this.cap.enabled && capPos === textPos) ts.position = textPos === 'bottom' ? 'upper' : 'top';
      this.drawText(c, sc.on_screen_text, ts, lt, sc.dur);
      this.drawCaptions(c, sc, lt);
    }

    // ---------- الإطار الكامل مع الانتقالات ----------
    drawFrame(t) {
      const c = this.ctx, { W, H } = this;
      const sc = this.sceneAt(t);
      const lt = t - sc.start;
      const prev = this.scenes[sc.idx - 1];
      const tr = sc.transition || 'cut';
      const trDur = tr === 'cut' ? 0 : Math.min(0.45, sc.dur / 3);
      if (!prev || lt >= trDur || trDur === 0) {
        this.drawScene(c, sc, lt);
      } else {
        const p = ease(lt / trDur);
        const a = this.bufA.getContext('2d'), b = this.bufB.getContext('2d');
        this.drawScene(a, prev, prev.dur - 0.001 + lt * 0.3);
        this.drawScene(b, sc, lt);
        c.save();
        c.clearRect(0, 0, W, H);
        if (tr === 'fade' || tr === 'dissolve') { c.drawImage(this.bufA, 0, 0); c.globalAlpha = p; c.drawImage(this.bufB, 0, 0); }
        else if (tr === 'slide') { c.drawImage(this.bufA, W * p, 0); c.drawImage(this.bufB, -W * (1 - p), 0); }
        else if (tr === 'zoom') { c.drawImage(this.bufA, 0, 0); c.globalAlpha = p; const s = 1.4 - 0.4 * p; c.translate(W / 2, H / 2); c.scale(s, s); c.drawImage(this.bufB, -W / 2, -H / 2); }
        else if (tr === 'flash') { c.drawImage(p < 0.5 ? this.bufA : this.bufB, 0, 0); c.globalAlpha = 1 - Math.abs(p - 0.5) * 2; c.fillStyle = '#fff'; c.fillRect(0, 0, W, H); }
        else if (tr === 'whip') { const src = p < 0.5 ? this.bufA : this.bufB; c.drawImage(p < 0.5 ? this.bufB : this.bufA, 0, 0); const base = p < 0.5 ? W * p * 2 : -W * (1 - p) * 2; for (let k = 0; k < 6; k++) { c.globalAlpha = 0.22; c.drawImage(src, base + k * W * 0.03, 0); } }
        else if (tr === 'glitch') { c.drawImage(p < 0.5 ? this.bufA : this.bufB, 0, 0); for (let k = 0; k < 8; k++) { const y = Math.random() * H, h = H * 0.04; c.drawImage(this.bufB, 0, y, W, h, (Math.random() - 0.5) * 60, y, W, h); } }
        else c.drawImage(this.bufB, 0, 0);
        c.restore();
      }
      if (this.plan.progress_bar) {
        c.fillStyle = 'rgba(255,255,255,0.25)'; c.fillRect(0, H - 10, W, 10);
        c.fillStyle = this.ts.emphasis_color || '#FFD400'; c.fillRect(W - W * (t / this.total), H - 10, W * (t / this.total), 10);
      }
    }

    /** يسجل الفيديو كاملاً مع الصوت ويعيد Blob */
    async record(onProgress, previewCanvas) {
      await Promise.all(['Cairo', 'Tajawal', 'Amiri'].map(f => document.fonts.load(`700 40px "${f}"`).catch(() => {})));
      const AC = window.AudioContext || window.webkitAudioContext;
      const actx = new AC({ sampleRate: 48000 });
      if (actx.state === 'suspended') await actx.resume();
      const dest = actx.createMediaStreamDestination();
      const voiceBus = actx.createGain(); voiceBus.gain.value = 1; voiceBus.connect(dest);
      const fxBus = actx.createGain(); fxBus.gain.value = 0.5; fxBus.connect(dest);
      const stream = this.canvas.captureStream(30);
      dest.stream.getAudioTracks().forEach(tr => stream.addTrack(tr));
      const types = ['video/mp4;codecs=avc1.42E01E,mp4a.40.2', 'video/mp4;codecs=avc1,mp4a', 'video/mp4', 'video/webm;codecs=vp9,opus', 'video/webm;codecs=vp8,opus', 'video/webm'];
      const mime = types.find(t => window.MediaRecorder && MediaRecorder.isTypeSupported(t)) || '';
      const rec = new MediaRecorder(stream, { mimeType: mime || undefined, videoBitsPerSecond: 6000000, audioBitsPerSecond: 160000 });
      const chunks = [];
      rec.ondataavailable = (e) => { if (e.data && e.data.size) chunks.push(e.data); };
      const done = new Promise(r => rec.onstop = r);
      this.drawFrame(0);
      const t0 = actx.currentTime + 0.3;
      // جدولة الصوت
      this.scenes.forEach((sc, i) => {
        const v = this.assets.voice[i];
        if (v && v.buffer) { const s = actx.createBufferSource(); s.buffer = v.buffer; s.connect(voiceBus); s.start(t0 + sc.start + 0.1); }
        if (sc.sfx && sc.sfx !== 'none') Music.sfx(actx, fxBus, sc.sfx, t0 + sc.start);
      });
      const music = Music.startMusic(actx, dest, this.plan.music, t0, this.total);
      rec.start(1000);
      const pctx = previewCanvas ? previewCanvas.getContext('2d') : null;
      await new Promise((resolve) => {
        const loop = () => {
          const t = actx.currentTime - t0;
          if (t >= this.total + 0.25) return resolve();
          this.drawFrame(Math.max(0, Math.min(this.total - 0.001, t)));
          if (pctx) pctx.drawImage(this.canvas, 0, 0, previewCanvas.width, previewCanvas.height);
          onProgress && onProgress(Math.max(0, Math.min(100, Math.round(t / this.total * 100))));
          requestAnimationFrame(loop);
        };
        requestAnimationFrame(loop);
      });
      rec.stop();
      await done;
      music.stop();
      actx.close();
      const type = (mime || 'video/webm').split(';')[0];
      return { blob: new Blob(chunks, { type }), mime: type, ext: type.includes('mp4') ? 'mp4' : 'webm' };
    }
  }

  window.Renderer = Renderer;
  window.Renderer.SIZES = SIZES;
})();
