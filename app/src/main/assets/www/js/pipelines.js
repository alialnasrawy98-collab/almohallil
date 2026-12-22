/* خطوط العمل: التحليل، الإنتاج، المقارنة الذاتية، والتعلم */
(function () {
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 6);

  // ---------------- المكتبة ----------------
  const Lib = {
    styles(kind) {
      return Bridge.list('style_').map(k => Bridge.load(k)).filter(s => s && (!kind || s.kind === kind)).sort((a, b) => b.created - a.created);
    },
    saveStyle(s) { Bridge.save('style_' + s.id, s); return s; },
    getStyle(id) { return Bridge.load('style_' + id); },
    deleteStyle(id) {
      const s = this.getStyle(id);
      Bridge.remove('style_' + id);
      if (!s || !s.source || s.source.type === 'file') return;
      // احذف ما التقطه التطبيق من الهاتف، ما لم يستخدمه أسلوب آخر
      const files = (x) => [x.source.path, ...(x.source.shots || [])].filter(Boolean);
      const used = this.styles().flatMap(files);
      files(s).filter(f => !used.includes(f)).forEach(f => Bridge.deleteFile(f));
    },
    games() { return Bridge.list('game_').map(k => Bridge.load(k)).filter(Boolean).sort((a, b) => b.created - a.created); },
    saveGame(g) { Bridge.save('game_' + g.id, g); return g; },
    getGame(id) { return Bridge.load('game_' + id); },
    deleteGame(id) { Bridge.remove('game_' + id); },
    videos() { return Bridge.list('video_').map(k => Bridge.load(k)).filter(Boolean).sort((a, b) => b.created - a.created); },
    saveVideo(v) { Bridge.save('video_' + v.id, v); return v; },
    getVideo(id) { return Bridge.load('video_' + id); },
    deleteVideo(id) { const v = this.getVideo(id); if (v && v.file) Bridge.deleteFile(v.file.path || v.file.token); Bridge.remove('video_' + id); },
    lessons(kind) { return (Bridge.load('lessons', { video: [], game: [] })[kind] || []); },
    addLessons(kind, arr, from) {
      const all = Bridge.load('lessons', { video: [], game: [] });
      all[kind] = all[kind] || [];
      (arr || []).forEach(l => { if (l && !all[kind].some(x => x.text === l)) all[kind].unshift({ text: l, from: from || 'تقييمك', at: Date.now() }); });
      all[kind] = all[kind].slice(0, 30);
      Bridge.save('lessons', all);
    },
    removeLesson(kind, i) { const all = Bridge.load('lessons', { video: [], game: [] }); (all[kind] || []).splice(i, 1); Bridge.save('lessons', all); }
  };

  // ---------------- المصادر ----------------
  function parseLink(text) {
    text = String(text || '').trim();
    if (/^(?:[\w-]+\.)+[a-z]{2,}(?:\/\S*)?$/i.test(text)) text = 'https://' + text; // رابط بلا https
    const m = text.match(/https?:\/\/[^\s]+/);
    if (!m) return null;
    const url = m[0].replace(/[)\]}>،,]+$/, '');
    let host;
    try { host = new URL(url).hostname.toLowerCase(); } catch (e) { return null; }
    const on = (...d) => d.some(x => host === x || host.endsWith('.' + x));
    if (on('youtube.com', 'youtu.be')) {
      const mm = url.match(/youtu\.be\/([A-Za-z0-9_-]{6,})/) || url.match(/[?&]v=([A-Za-z0-9_-]{6,})/) || url.match(/youtube\.com\/(?:shorts|live|embed)\/([A-Za-z0-9_-]{6,})/);
      if (mm) return { type: 'youtube', url: 'https://www.youtube.com/watch?v=' + mm[1], original: url, isShort: /shorts/.test(url) };
      return { type: 'youtube_page', url };
    }
    const found = PLATFORMS.find(p => on(...p.hosts));
    return { type: found ? found.type : 'link', url };
  }

  const PLATFORMS = [
    { type: 'facebook', name: 'فيسبوك', hosts: ['facebook.com', 'fb.watch', 'fb.com', 'fb.me'] },
    { type: 'instagram', name: 'إنستغرام', hosts: ['instagram.com'] },
    { type: 'tiktok', name: 'تيك توك', hosts: ['tiktok.com'] },
    { type: 'x', name: 'إكس (تويتر)', hosts: ['x.com', 'twitter.com', 't.co'] },
    { type: 'threads', name: 'ثريدز', hosts: ['threads.net', 'threads.com'] },
    { type: 'snapchat', name: 'سناب شات', hosts: ['snapchat.com'] },
    { type: 'telegram', name: 'تيليغرام', hosts: ['t.me', 'telegram.me'] },
    { type: 'linkedin', name: 'لينكدإن', hosts: ['linkedin.com', 'lnkd.in'] },
    { type: 'pinterest', name: 'بنترست', hosts: ['pinterest.com', 'pin.it'] },
    { type: 'reddit', name: 'ريديت', hosts: ['reddit.com', 'redd.it'] }
  ];
  function platformName(type) {
    const p = PLATFORMS.find(x => x.type === type);
    return p ? p.name : /^youtube/.test(type) ? 'يوتيوب' : type === 'file' ? 'ملف' : 'موقع';
  }

  /** روابط التواصل: يفتحها المتصفح الداخلي ويجلب الفيديو إلى الهاتف قبل التحليل */
  async function captureVideo(src, log) {
    if (src.type === 'youtube' || src.path || src.token) return src;
    log(`فتح ${platformName(src.type)} لالتقاط الفيديو...`);
    const r = await Bridge.openSocial(src.url, false);
    if (r.cancelled) throw new Error('أُلغي التقاط الفيديو');
    if (r.youtube) {
      const y = parseLink(r.youtube);
      if (!y || y.type !== 'youtube') throw new Error('افتح فيديو محدداً من يوتيوب أولاً');
      return y;
    }
    log(`جُلب الفيديو (${(r.size / 1048576).toFixed(1)} م.ب) ✓`);
    if (!r.audio) log('⚠️ المنصة أعطت الصورة دون الصوت، فلن يشمل التحليل الصوت');
    return { type: src.type, url: r.page || src.url, path: r.path, token: r.token, name: r.name, mime: r.mime, silent: !r.audio };
  }

  async function capturePage(src, log) {
    log(`فتح الصفحة على ${platformName(src.type)}...`);
    const r = await Bridge.openSocial(src.url, true);
    if (r.cancelled) throw new Error('أُلغي تحليل الصفحة');
    if (!r.text && !(r.shots || []).length) throw new Error('لم أستطع قراءة محتوى الصفحة');
    log(`جمعت ${(r.shots || []).length} لقطات و${(r.text || '').length} حرفاً من الصفحة ✓`);
    return { type: src.type, url: src.url, name: r.title || src.url, shots: r.shots || [], text: r.text || '', description: r.description || '', links: r.links || [], capturedAt: Date.now() };
  }

  async function pageEvidence(src) {
    const images = [];
    for (const p of src.shots || []) { try { images.push((await Bridge.readBase64(p)).data); } catch (e) {} }
    return {
      images,
      gemini: images.map(d => ({ inline_data: { mime_type: 'image/jpeg', data: d } })),
      claude: images.map(d => ({ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: d } }))
    };
  }

  function analysisPrompt(kind, src) {
    if (kind === 'game') return P.gameAnalysis;
    if (kind === 'video') return P.videoAnalysis + (src.silent ? '\nThis file has NO audio track although the original has sound. Do not guess anything about audio: use null for audio fields.' : '');
    return `${P.pageAnalysis}\n\nالمنصة: ${platformName(src.type)}\nالرابط: ${src.url}\nتاريخ الالتقاط: ${new Date(src.capturedAt).toISOString().slice(0, 10)}\nوصف الصفحة: ${src.description || ''}\n\n<page_text>\n${src.text}\n</page_text>\n\nروابط المنشورات:\n${(src.links || []).join('\n')}`;
  }

  async function sourcePart(src, log) {
    if (src.type === 'youtube') return { file_data: { file_uri: src.url } };
    if (src.path || src.token) {
      if (src.geminiUri && src.uploadedAt && Date.now() - src.uploadedAt < 40 * 3600 * 1000) return { file_data: { file_uri: src.geminiUri, mime_type: src.mime } };
      log && log('رفع الملف إلى المحلل...');
      const key = AI.cleanKey(AI.settings().geminiKey);
      if (!key) throw new Error('أضف مفتاح Gemini من الإعدادات أولاً.');
      const f = await Bridge.geminiUpload(key, src.path || src.token, src.mime || 'video/mp4', (p) => log && log(`رفع الملف ${p}%`, true));
      src.geminiUri = f.uri; src.uploadedAt = Date.now();
      return { file_data: { file_uri: f.uri, mime_type: f.mimeType || src.mime } };
    }
    throw new Error('لم يُجلب فيديو هذا الرابط بعد');
  }

  function lessonsText(kind) {
    const l = Lib.lessons(kind);
    return l.length ? '\n\nدروس تعلمتها من الإنتاجات السابقة (طبّقها):\n- ' + l.slice(0, 15).map(x => x.text).join('\n- ') : '';
  }

  // ---------------- التحليل ----------------
  async function analyze(kind, src, log) {
    if (kind === 'page') return analyzePage(src, log);
    src = await captureVideo(src, log);
    const part = await sourcePart(src, log);
    log(kind === 'video' ? 'المحلل يشاهد الفيديو ويستمع إليه ثانية بثانية...' : 'المحلل يشاهد اللعب ويستخرج القواعد والتحكم...');
    const prompt = { text: analysisPrompt(kind, src) + lessonsText('a' + kind) };
    let analysis;
    try {
      analysis = await AI.geminiJSON([part, prompt], { temperature: 0.2, timeoutMs: 1200000, log });
    } catch (e) {
      if (!/token|too long|exceed|context|size/i.test(e.message)) throw e;
      log('الفيديو طويل جداً، أعيد التحليل بدقة صورة أقل...');
      analysis = await AI.geminiJSON([part, prompt], { temperature: 0.2, timeoutMs: 1200000, log, generationConfig: { mediaResolution: 'MEDIA_RESOLUTION_LOW' } });
    }
    const style = Lib.saveStyle({
      id: uid(), kind, created: Date.now(),
      name: analysis.title_guess || analysis.name_guess || (kind === 'video' ? 'أسلوب فيديو' : 'أسلوب لعبة'),
      source: { type: src.type, url: src.url || null, name: src.name || null, path: src.path || null, mime: src.mime || null, geminiUri: src.geminiUri || null, uploadedAt: src.uploadedAt || null, silent: !!src.silent },
      analysis, removed: []
    });
    log('اكتمل التحليل وحُفظ الأسلوب في المكتبة ✓');
    return style;
  }

  async function analyzePage(link, log) {
    const src = await capturePage(link, log);
    log('المحلل يقرأ الصفحة ومنشوراتها...');
    const ev = await pageEvidence(src);
    const analysis = await AI.geminiJSON([...ev.gemini, { text: analysisPrompt('page', src) + lessonsText('apage') }], { temperature: 0.2, timeoutMs: 1200000, log });
    const style = Lib.saveStyle({ id: uid(), kind: 'page', created: Date.now(), name: analysis.name || src.name, source: src, analysis, removed: [] });
    log('اكتمل تحليل الصفحة وحُفظ في المكتبة ✓');
    return style;
  }

  // ---------------- إنتاج الفيديو ----------------
  function voicesList() {
    return 'ذكور: ' + AI.VOICES.male.join('، ') + '\nإناث: ' + AI.VOICES.female.join('، ');
  }

  function loadImage(src) {
    return new Promise((res) => { if (!src) return res(null); const im = new Image(); im.onload = () => res(im); im.onerror = () => res(null); im.src = src; });
  }

  async function planVideo(style, topic, scenario, removed, extraFeedback, log) {
    const removedChars = (style.analysis.characters || []).filter(c => removed.includes(c.id));
    const user = `تحليل الفيديو الأصلي:\n${JSON.stringify(style.analysis)}\n\nموضوع المستخدم:\n${topic || '(لم يحدد، استنتجه من السيناريو)'}\n\nسيناريو المستخدم (إن وجد):\n${scenario || '(لا يوجد، اكتبه أنت بنفس أسلوب الأصل)'}\n\nالشخصيات المحذوفة (لا تظهر نهائياً):\n${removedChars.length ? JSON.stringify(removedChars) : 'لا يوجد'}${extraFeedback ? '\n\nملاحظة المستخدم على المحاولة السابقة (التزم بها):\n' + extraFeedback : ''}${lessonsText('video')}`;
    log('كتابة السيناريو وتقطيع المشاهد على طريقة الأصل...');
    let plan = await AI.claudeJSON(P.videoPlan(voicesList()), user, { maxTokens: 16000, log });
    log('مراجعة الخطة ومقارنتها بالأصل نقطة بنقطة...');
    try {
      const crit = await AI.claudeJSON(P.videoCritic, `تحليل الأصل:\n${JSON.stringify(style.analysis)}\n\nالشخصيات المحذوفة: ${JSON.stringify(removedChars)}\n\nالخطة:\n${JSON.stringify(plan)}`, { maxTokens: 16000, log });
      if (crit && crit.plan && Array.isArray(crit.plan.scenes) && crit.plan.scenes.length) {
        log(`تطابق الخطة مع الأصل: ${crit.match_score}% — صُححت ${(crit.differences || []).length} فروق`);
        plan = crit.plan;
      }
    } catch (e) { log('تخطيت المراجعة: ' + e.message); }
    plan.scenes = (plan.scenes || []).filter(s => s && (s.narration || s.on_screen_text || s.image_prompt));
    if (!plan.scenes.length) throw new Error('الخطة خرجت بلا مشاهد، أعد المحاولة');
    plan.aspect = plan.aspect || (style.analysis.format && style.analysis.format.aspect) || '9:16';
    return plan;
  }

  async function buildAssets(plan, log, onPct) {
    const images = [], voice = [];
    const n = plan.scenes.length;
    const aspect = plan.aspect;
    for (let i = 0; i < n; i++) {
      const s = plan.scenes[i];
      log(`رسم المشهد ${i + 1} من ${n}...`, true);
      const src = s.image_prompt ? await AI.image(s.image_prompt + `. Aspect ratio ${aspect}. No text, no letters, no watermark.`, aspect, log) : null;
      images.push(await loadImage(src));
      onPct && onPct(Math.round((i + 0.5) / n * 100));
      if (s.narration && plan.voice && plan.voice.name !== 'none') {
        log(`تسجيل صوت المشهد ${i + 1} من ${n}...`, true);
        try {
          const vname = String(plan.voice.name || 'Charon').split(':')[0].trim();
          const a = await AI.tts(s.narration, vname, plan.voice.direction, log);
          const buf = new AudioBuffer({ length: a.samples.length, numberOfChannels: 1, sampleRate: a.rate });
          buf.copyToChannel(a.samples, 0);
          voice.push({ buffer: buf, dur: a.samples.length / a.rate });
        } catch (e) { log('تعذر صوت المشهد ' + (i + 1) + ': ' + e.message); voice.push(null); }
      } else voice.push(null);
      onPct && onPct(Math.round((i + 1) / n * 100));
    }
    return { images, voice };
  }

  async function produceVideo(opts) {
    const { style, topic, scenario, removed = [], feedback, log, stage, previewCanvas } = opts;
    stage(1, 'السيناريو والخطة');
    const plan = await planVideo(style, topic, scenario, removed, feedback, log);
    stage(2, 'الصور والأصوات');
    const assets = await buildAssets(plan, log, (p) => stage(2, `الصور والأصوات ${p}%`));
    stage(3, 'المونتاج والتسجيل');
    const r = new Renderer(plan, assets);
    if (previewCanvas) { const [W, H] = Renderer.SIZES[plan.aspect] || [720, 1280]; previewCanvas.width = W / 2; previewCanvas.height = H / 2; }
    log(`مونتاج الفيديو (${Math.round(r.total)} ثانية) — يتم التسجيل بالوقت الحقيقي، أبقِ الشاشة مفتوحة`);
    Bridge.keepScreenOn(true);
    let out;
    try { out = await r.record((p) => stage(3, `المونتاج والتسجيل ${p}%`), previewCanvas); }
    finally { Bridge.keepScreenOn(false); }
    log('حفظ الفيديو...');
    const name = (plan.title || 'فيديو').replace(/[^\p{L}\p{N} _-]/gu, '').slice(0, 40) + '.' + out.ext;
    const file = await Bridge.writeFileFromBlob(name, out.blob);
    const video = Lib.saveVideo({ id: uid(), created: Date.now(), title: plan.title || topic || 'فيديو', styleId: style.id, styleName: style.name, topic, scenario, removed, plan, file: { token: file.token, path: file.path, url: file.url, mime: out.mime, name }, duration: r.total, report: null, rating: null });
    video._blobUrl = URL.createObjectURL(out.blob);
    if (AI.settings().autoCompare) {
      stage(4, 'مقارنة الناتج بالأصل');
      try { await compareVideo(video, style, log); } catch (e) { log('تخطيت المقارنة التلقائية: ' + e.message); }
    }
    stage(5, 'اكتمل');
    return video;
  }

  async function compareVideo(video, style, log) {
    if (!Bridge.isNative) throw new Error('المقارنة تعمل على الهاتف');
    log('المحلل يشاهد الفيديو الناتج ويقارنه بالأصل...');
    const part = await sourcePart({ type: 'file', path: video.file.path, token: video.file.path, mime: video.file.mime }, log);
    const produced = await AI.geminiJSON([part, { text: P.videoAnalysis }], { temperature: 0.2, log });
    const cmp = await AI.claudeJSON(P.outputCompare, `تحليل الأصل:\n${JSON.stringify(style.analysis)}\n\nتحليل الناتج:\n${JSON.stringify(produced)}`, { maxTokens: 6000, log });
    video.report = cmp;
    Lib.saveVideo(Object.assign({}, video, { _blobUrl: undefined }));
    if (cmp.lessons && cmp.lessons.length) Lib.addLessons('video', cmp.lessons, 'مقارنة تلقائية');
    log(`نسبة التطابق مع الأصل: ${cmp.match_score}%`);
    return cmp;
  }

  // ---------------- إنتاج اللعبة ----------------
  function extractHTML(t) {
    const m = String(t).match(/```html\s*([\s\S]*?)```/i);
    let h = m ? m[1] : null;
    if (!h) { const a = t.search(/<!doctype html|<html/i); const b = t.lastIndexOf('</html>'); if (a >= 0) h = t.slice(a, b > a ? b + 7 : undefined); }
    if (!h || h.length < 500) throw new Error('لم يخرج كود لعبة صالح');
    return h.trim();
  }

  const ERR_HOOK = `<script>(function(){var send=function(m){try{parent.postMessage({__gameErr:String(m).slice(0,400)},'*')}catch(e){}};window.addEventListener('error',function(e){send((e.message||'error')+' @'+(e.lineno||'?'))});window.addEventListener('unhandledrejection',function(e){send('Promise: '+(e.reason&&e.reason.message||e.reason))});})();<\/script>`;
  function withHook(html) {
    return /<head[^>]*>/i.test(html) ? html.replace(/<head[^>]*>/i, m => m + ERR_HOOK) : ERR_HOOK + html;
  }

  /** يشغّل اللعبة في إطار مخفي ويجمع الأخطاء، ويضغط وسط الشاشة لبدء اللعب */
  function testGame(html, ms = 5000) {
    return new Promise((resolve) => {
      const errs = [];
      const f = document.createElement('iframe');
      f.setAttribute('sandbox', 'allow-scripts allow-same-origin');
      f.style.cssText = 'position:fixed;left:-2000px;top:0;width:390px;height:780px;border:0;opacity:0;pointer-events:none';
      const onMsg = (e) => { if (e.data && e.data.__gameErr && e.source === f.contentWindow) errs.push(e.data.__gameErr); };
      window.addEventListener('message', onMsg);
      f.srcdoc = withHook(html);
      document.body.appendChild(f);
      setTimeout(() => {
        try {
          const d = f.contentDocument, w = f.contentWindow;
          const el = d.elementFromPoint(195, 390) || d.body;
          ['pointerdown', 'mousedown', 'touchstart', 'pointerup', 'mouseup', 'click'].forEach(t => {
            try { el.dispatchEvent(new (t.startsWith('touch') ? w.Event : w.MouseEvent)(t, { bubbles: true, clientX: 195, clientY: 390 })); } catch (e) {}
          });
          const btn = [...d.querySelectorAll('button')].find(b => /ابدأ|العب|play|start/i.test(b.textContent));
          if (btn) btn.click();
        } catch (e) {}
      }, ms / 2);
      setTimeout(() => { window.removeEventListener('message', onMsg); f.remove(); resolve([...new Set(errs)]); }, ms);
    });
  }

  async function bookKnowledge(src, log) {
    const cacheKey = 'book_' + (src.name || '').replace(/\W/g, '').slice(0, 30) + '_' + (src.size || 0);
    const cached = Bridge.load(cacheKey);
    if (cached) { log('معرفة الكتاب محفوظة من قبل ✓'); return cached; }
    const part = await sourcePart(Object.assign({ mime: 'application/pdf' }, src), log);
    log('قراءة الكتاب كاملاً واستخراج معرفته...');
    const k = await AI.geminiJSON([part, { text: P.bookExtraction }], { temperature: 0.2, timeoutMs: 1200000, log });
    Bridge.save(cacheKey, k);
    return k;
  }

  async function fixLoop(html, label, log) {
    const rounds = AI.settings().maxFixRounds || 2;
    for (let i = 0; i < rounds; i++) {
      log(`اختبار ${label} على هاتف افتراضي...`);
      const errs = await testGame(html);
      if (!errs.length) { log('الاختبار نجح بلا أخطاء ✓'); return { html, ok: true }; }
      log(`وُجدت ${errs.length} أخطاء، جارٍ إصلاحها...`);
      const t = await AI.claude(P.gameFix, `الأخطاء:\n${errs.join('\n')}\n\nالكود:\n${html}`, { coder: true, maxTokens: 32000, log });
      html = extractHTML(t);
    }
    const errs = await testGame(html);
    return { html, ok: !errs.length };
  }

  async function produceGame(opts) {
    const { style, book, instructions, removed = [], feedback, log, stage } = opts;
    stage(1, 'قراءة الكتاب');
    const knowledge = await bookKnowledge(book, log);
    stage(2, 'بناء اللعبة');
    const removedChars = (style.analysis.characters || []).filter(c => removed.includes(c.id));
    const user = `1) تحليل اللعبة الأصلية:\n${JSON.stringify(style.analysis)}\n\n2) معرفة الكتاب «${knowledge.title || book.name}»:\n${JSON.stringify(knowledge)}\n\n3) تعليمات المستخدم: ${instructions || 'لا يوجد'}\nالشخصيات المحذوفة (لا تظهر نهائياً): ${removedChars.length ? JSON.stringify(removedChars) : 'لا يوجد'}${feedback ? '\nملاحظة المستخدم على المحاولة السابقة (التزم بها): ' + feedback : ''}${lessonsText('game')}`;
    log('كتابة كود اللعبة على طريقة الأصل (قد يأخذ عدة دقائق)...');
    let html = extractHTML(await AI.claude(P.gameBuild, user, { coder: true, maxTokens: 32000, log }));
    let r = await fixLoop(html, 'اللعبة', log);
    let good = r.ok ? r.html : null;
    html = r.html;
    stage(3, 'مقارنة اللعبة بالأصل وتحسينها');
    let score = null, diffs = '';
    try {
      log('مقارنة اللعبة بالأصل وتحسين الفروق...');
      const t = await AI.claude(P.gameReview, `تحليل اللعبة الأصلية:\n${JSON.stringify(style.analysis)}\n\nالشخصيات المحذوفة: ${JSON.stringify(removedChars)}\n\nكود اللعبة:\n${html}`, { coder: true, maxTokens: 32000, log });
      const sm = t.match(/SCORE:\s*(\d+)\s*\|?\s*([^\n]*)/i);
      if (sm) { score = +sm[1]; diffs = sm[2]; log(`التطابق قبل التحسين: ${score}% — ${diffs}`); }
      const improved = extractHTML(t);
      const r2 = await fixLoop(improved, 'النسخة المحسّنة', log);
      if (r2.ok || !good) { html = r2.html; good = r2.ok ? r2.html : good; }
    } catch (e) { log('تخطيت التحسين: ' + e.message); }
    if (good) html = good;
    if (diffs) Lib.addLessons('game', diffs.split(/[،,]/).map(s => s.trim()).filter(s => s.length > 4).slice(0, 3).map(s => 'انتبه إلى: ' + s), 'مقارنة تلقائية');
    const title = ((html.match(/<title>([^<]*)<\/title>/i) || [])[1] || knowledge.title || 'لعبة').trim();
    const game = Lib.saveGame({ id: uid(), created: Date.now(), title, html, styleId: style.id, styleName: style.name, bookTitle: knowledge.title || book.name, book: { name: book.name, size: book.size, path: book.path, mime: book.mime }, instructions, removed, score, diffs, rating: null });
    stage(4, 'اكتمل');
    return game;
  }

  // ---------------- التعلم من التقييم ----------------
  async function learnFromRating(kind, liked, note, context) {
    if (!note && liked) return [];
    try {
      const r = await AI.claudeJSON(P.lessons, `النوع: ${kind === 'video' ? 'فيديو' : 'لعبة'}\nأعجب المستخدم؟ ${liked ? 'نعم' : 'لا'}\nملاحظته: ${note || 'لم يكتب ملاحظة'}\nالسياق: ${context || ''}`, { maxTokens: 800 });
      Lib.addLessons(kind, r.lessons || [], 'تقييمك');
      return r.lessons || [];
    } catch (e) {
      if (note) Lib.addLessons(kind, [note], 'تقييمك');
      return note ? [note] : [];
    }
  }

  window.Pipe = { platformName, analysisPrompt, pageEvidence, lessonsText, sourcePart, Lib, parseLink, analyze, produceVideo, compareVideo, produceGame, testGame, withHook, learnFromRating, uid };
})();
