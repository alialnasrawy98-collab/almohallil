/* يُحقن في المتصفح الداخلي فقط: يعثر على الفيديو المعروض ويجمع محتوى الصفحة */
(function () {
  if (window.__amh) return;
  const KEYS = 'browser_native_hd_url|browser_native_sd_url|playable_url_quality_hd|playable_url|hd_src|sd_src|video_url|playAddr|contentUrl|fallback_url';
  const HAS = new RegExp(KEYS + '|video_versions|\\.mp4');
  const chunks = [];

  // يوحّد النص المهرّب داخل JSON (\/ و \u0026 و \")
  const norm = (t) => t.replace(/\\+u0026/gi, '&').replace(/\\+u0025/gi, '%').replace(/\\+u002f/gi, '/').replace(/\\+\//g, '/').replace(/\\+"/g, '"').replace(/&amp;/g, '&');
  function keep(t) {
    if (typeof t !== 'string' || t.length > 6e6 || !HAS.test(t)) return;
    chunks.push(norm(t));
    if (chunks.length > 30) chunks.shift();
  }

  // استمع لردود الصفحة نفسها، لأن المنصات تحمّل الفيديوهات لاحقاً
  try {
    const f = window.fetch;
    window.fetch = function () {
      const p = f.apply(this, arguments);
      p.then(r => { if (/json|text|javascript/.test(r.headers.get('content-type') || '')) r.clone().text().then(keep, () => {}); }, () => {});
      return p;
    };
    const send = XMLHttpRequest.prototype.send;
    XMLHttpRequest.prototype.send = function () {
      this.addEventListener('load', () => { try { if (!this.responseType || this.responseType === 'text') keep(this.responseText); } catch (e) {} });
      return send.apply(this, arguments);
    };
  } catch (e) {}

  function postId(u) {
    const m = u.match(/\/(?:videos|reel|video|status)\/(?:[^/?]+\/)?(\d{6,})/) || u.match(/[?&](?:v|story_fbid)=(\d{6,})/) || u.match(/\/(?:p|reel|reels|tv|post)\/([\w-]{8,})/);
    return m && m[1];
  }

  function candidates(text) {
    const out = [];
    let m;
    const add = (url, at, bonus) => { if (/^https?:\/\//.test(url) && !/\.(m3u8|mpd|jpg|jpeg|png|webp)(\?|$)/.test(url)) out.push({ url, at, bonus }); };
    const a = new RegExp('"(' + KEYS + ')"\\s*:\\s*"(https?:[^"\\s]+)"', 'g');
    while ((m = a.exec(text))) add(m[2], m.index, /hd|HD/.test(m[1]) ? 1500 : 0);
    const b = /"video_versions"\s*:\s*\[[^\]]*?"url"\s*:\s*"(https?:[^"\s]+)"/g;
    while ((m = b.exec(text))) add(m[1], m.index, 0);
    const c = /"(https?:[^"\s<>]+\.mp4[^"\s<>]*)"/g;
    while ((m = c.exec(text))) {
      const size = m[1].match(/\/(\d{3,4})x(\d{3,4})\//); // إكس: فضّل الدقة الأعلى
      add(m[1], m.index, size ? Math.min(+size[1], +size[2]) * 2 : 0);
    }
    return out;
  }

  // أقرب رابط فيديو إلى رقم المنشور هو فيديو المنشور
  function nearId(texts, id) {
    let best = null;
    texts.forEach(t => {
      const at = [];
      for (let i = t.indexOf(id); i >= 0 && at.length < 200; i = t.indexOf(id, i + 1)) at.push(i);
      if (!at.length) return;
      candidates(t).forEach(c => at.forEach(p => {
        const d = (c.at >= p ? c.at - p : (p - c.at) * 2) - c.bonus;
        if (d < 60000 && (!best || d < best.d)) best = { d, url: c.url };
      }));
    });
    return best && best.url;
  }

  function visibleVideo() {
    let best = null, area = 0;
    document.querySelectorAll('video').forEach(v => {
      const r = v.getBoundingClientRect();
      const w = Math.min(r.right, innerWidth) - Math.max(r.left, 0), h = Math.min(r.bottom, innerHeight) - Math.max(r.top, 0);
      const s = w > 0 && h > 0 ? w * h * (v.paused ? 1 : 2) : 0;
      if (s > area) { area = s; best = v; }
    });
    return best;
  }

  const meta = (n) => { const e = document.querySelector(`meta[property="${n}"],meta[name="${n}"]`); return e ? e.content : ''; };

  function findVideo() {
    const page = location.href, host = location.hostname;
    const title = (meta('og:title') || document.title || '').slice(0, 120);
    if (/(^|\.)youtube\.com$/.test(host)) return { page, title, youtube: /[?&]v=|\/(shorts|live)\//.test(page) };
    const texts = [...document.scripts].map(s => s.textContent || '').filter(t => HAS.test(t)).map(norm).concat(chunks);
    const id = postId(page);
    let url = id && nearId(texts, id);
    if (url) return { page, title, url, sure: true };
    const v = visibleVideo();
    const src = v && [v.currentSrc, v.src, ...[...v.querySelectorAll('source')].map(s => s.src)].find(s => /^https?:/.test(s) && !/\.m3u8/.test(s));
    if (src) return { page, title, url: src, sure: document.querySelectorAll('video').length === 1 };
    return { page, title, url: '', sure: false };
  }

  // ---------- الصفحة ----------
  let lines, links, stuck, lastTop;
  function collect() {
    const push = (s) => { s = s.replace(/\s+/g, ' ').trim(); if (s.length > 1 && s.length < 1500) lines.add(s); };
    (document.body.innerText || '').split('\n').forEach(push);
    document.querySelectorAll('img[alt]').forEach(i => { if (i.alt.length > 15) push('[صورة] ' + i.alt); });
    document.querySelectorAll('[aria-label]').forEach(e => { const a = e.getAttribute('aria-label'); if (/\d/.test(a)) push('[وصف] ' + a); });
    document.querySelectorAll('a[href]').forEach(a => { if (links.size < 80 && /\/(posts|videos|reel|reels|p|status|video|watch|shorts|post)\b/.test(a.href)) links.add(a.href.split('&__')[0]); });
  }
  // بعض المنصات تمرّر عنصراً داخلياً لا الصفحة نفسها
  function scroller() {
    const d = document.scrollingElement || document.documentElement;
    if (d.scrollHeight > innerHeight + 50) return d;
    let best = d;
    document.querySelectorAll('div,main,section').forEach(e => {
      if (e.scrollHeight > e.clientHeight + 200 && e.clientHeight > innerHeight * 0.5 && /auto|scroll/.test(getComputedStyle(e).overflowY) && (best === d || e.clientHeight > best.clientHeight)) best = e;
    });
    return best;
  }
  function pageStart() {
    lines = new Set(); links = new Set(); stuck = 0; lastTop = -1;
    scroller().scrollTop = 0;
    return { ok: true };
  }
  function pageStep() {
    collect();
    const s = scroller();
    stuck = s.scrollTop === lastTop ? stuck + 1 : 0; // مهلة لتحميل المزيد قبل اعتبارها نهاية
    lastTop = s.scrollTop;
    s.scrollTop += Math.round(innerHeight * 0.85);
    return { end: stuck >= 2 };
  }
  function pageEnd() {
    return {
      page: location.href, title: meta('og:title') || document.title || '', description: meta('og:description') || meta('description'),
      text: [...lines].join('\n').slice(0, 60000), links: [...links].slice(0, 40)
    };
  }

  window.__amh = { findVideo, pageStart, pageStep, pageEnd };
})();
