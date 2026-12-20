/* موسيقى ومؤثرات صوتية مُولّدة بالكامل داخل التطبيق (بدون حقوق) */
(function () {
  const MOODS = {
    calm:        { prog: 'major', drums: 0, arp: 0.3, pad: 1, bright: 900 },
    happy:       { prog: 'major', drums: 1, arp: 1, pad: 0.7, bright: 2400 },
    energetic:   { prog: 'minor', drums: 2, arp: 0.8, pad: 0.6, bright: 2800 },
    epic:        { prog: 'minor', drums: 1.5, arp: 0.5, pad: 1.2, bright: 1600 },
    tense:       { prog: 'minor', drums: 1, arp: 0.6, pad: 0.9, bright: 1200 },
    sad:         { prog: 'minor', drums: 0, arp: 0.4, pad: 1, bright: 800 },
    mysterious:  { prog: 'minor', drums: 0.5, arp: 0.7, pad: 1, bright: 1000 },
    inspiring:   { prog: 'major', drums: 1, arp: 0.9, pad: 1, bright: 2000 }
  };
  const PROG = { major: [[0, 4, 7], [7, 11, 14], [9, 12, 16], [5, 9, 12]], minor: [[0, 3, 7], [8, 12, 15], [3, 7, 10], [10, 14, 17]] };
  const mtof = (m) => 440 * Math.pow(2, (m - 69) / 12);

  function noiseBuffer(ctx, sec) {
    const b = ctx.createBuffer(1, Math.floor(ctx.sampleRate * sec), ctx.sampleRate);
    const d = b.getChannelData(0);
    for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
    return b;
  }

  function startMusic(ctx, dest, spec, t0, total) {
    if (!spec || spec.present === false) return { stop() {} };
    const mood = MOODS[spec.mood] || MOODS.calm;
    const bpm = Math.min(170, Math.max(60, spec.bpm || 96));
    const beat = 60 / bpm;
    const bar = beat * 4;
    const root = 45 + Math.floor(Math.random() * 5); // A2..C#3
    const prog = PROG[spec.key === 'major' ? 'major' : spec.key === 'minor' ? 'minor' : mood.prog];
    const master = ctx.createGain();
    master.gain.value = Math.max(0.05, Math.min(0.6, spec.volume || 0.22));
    master.connect(dest);
    const lp = ctx.createBiquadFilter();
    lp.type = 'lowpass'; lp.frequency.value = mood.bright; lp.Q.value = 0.5;
    lp.connect(master);
    const noise = noiseBuffer(ctx, 1);
    let next = t0, barIndex = 0, stopped = false;

    function tone(freq, start, dur, type, vol, dst) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.type = type; o.frequency.value = freq;
      g.gain.setValueAtTime(0.0001, start);
      g.gain.exponentialRampToValueAtTime(vol, start + Math.min(0.4, dur * 0.3));
      g.gain.exponentialRampToValueAtTime(0.0001, start + dur);
      o.connect(g); g.connect(dst || lp);
      o.start(start); o.stop(start + dur + 0.05);
    }
    function kick(t) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(140, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.18);
      g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.3);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.32);
    }
    function hat(t, v) {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noise; f.type = 'highpass'; f.frequency.value = 7000;
      g.gain.setValueAtTime(v, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.05);
      s.connect(f); f.connect(g); g.connect(master); s.start(t, Math.random() * 0.5, 0.06);
    }
    function scheduleBar(t) {
      const ch = prog[barIndex % prog.length];
      const fade = Math.min(1, (t - t0) / 3) * Math.min(1, Math.max(0, (t0 + total - t) / 3));
      if (fade <= 0.01) return;
      // وسادة الأوتار
      if (mood.pad) ch.forEach(n => {
        tone(mtof(root + 12 + n), t, bar * 1.02, 'sawtooth', 0.035 * mood.pad * fade);
        tone(mtof(root + 12 + n) * 1.006, t, bar * 1.02, 'sawtooth', 0.025 * mood.pad * fade);
      });
      // الباص
      for (let b = 0; b < 4; b++) if (b % 2 === 0 || mood.drums > 1) tone(mtof(root + ch[0]), t + b * beat, beat * 0.9, 'triangle', 0.16 * fade);
      // الأربيجيو
      if (mood.arp > 0) for (let s = 0; s < 8; s++) {
        if (Math.random() > mood.arp) continue;
        const n = ch[s % 3] + (s >= 4 ? 12 : 0);
        tone(mtof(root + 24 + n), t + s * beat / 2, beat * 0.45, 'square', 0.025 * fade);
      }
      // الإيقاع
      if (mood.drums > 0) for (let b = 0; b < 4; b++) {
        if (b % 2 === 0 || mood.drums >= 1.5) kick(t + b * beat);
        hat(t + b * beat + beat / 2, 0.08 * fade * Math.min(1, mood.drums));
        if (mood.drums >= 2) hat(t + b * beat, 0.05 * fade);
      }
    }
    const timer = setInterval(() => {
      if (stopped) return;
      while (next < ctx.currentTime + 1.5 && next < t0 + total) {
        scheduleBar(next);
        next += bar; barIndex++;
      }
    }, 200);
    return { stop() { stopped = true; clearInterval(timer); try { master.disconnect(); } catch (e) {} } };
  }

  function sfx(ctx, dest, type, t) {
    const g = ctx.createGain(); g.connect(dest);
    const noise = () => { const s = ctx.createBufferSource(); s.buffer = noiseBuffer(ctx, 1); return s; };
    if (type === 'whoosh' || type === 'riser') {
      const s = noise(), f = ctx.createBiquadFilter();
      f.type = 'bandpass'; f.Q.value = 1.2;
      const d = type === 'riser' ? 1.2 : 0.45;
      f.frequency.setValueAtTime(type === 'riser' ? 300 : 2500, t);
      f.frequency.exponentialRampToValueAtTime(type === 'riser' ? 5000 : 400, t + d);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + d * 0.6); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
      s.connect(f); f.connect(g); s.start(t); s.stop(t + d + 0.05);
    } else if (type === 'pop' || type === 'click') {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(type === 'pop' ? 900 : 2000, t); o.frequency.exponentialRampToValueAtTime(200, t + 0.08);
      g.gain.setValueAtTime(0.5, t); g.gain.exponentialRampToValueAtTime(0.001, t + 0.1);
      o.connect(g); o.start(t); o.stop(t + 0.12);
    } else if (type === 'ding') {
      [1, 2.76, 5.4].forEach((m, i) => { const o = ctx.createOscillator(), gg = ctx.createGain(); o.frequency.value = 880 * m; gg.gain.setValueAtTime(0.25 / (i + 1), t); gg.gain.exponentialRampToValueAtTime(0.001, t + 1.2); o.connect(gg); gg.connect(dest); o.start(t); o.stop(t + 1.25); });
    } else if (type === 'boom') {
      const o = ctx.createOscillator();
      o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(30, t + 0.8);
      g.gain.setValueAtTime(0.9, t); g.gain.exponentialRampToValueAtTime(0.001, t + 1);
      o.connect(g); o.start(t); o.stop(t + 1.05);
    }
  }

  window.Music = { startMusic, sfx };
})();
