/* مركز التدريب: يحلل نموذج أو أكثر العينة نفسها، يدمج التطبيق أفضل ما فيها، ثم يُحكَم على الجميع دون معرفة صاحب كل تحليل.
   النسب مقيسة من نتائج الجولات المحفوظة فقط. */
(function () {
  const WINDOW = 10; // الجولات التي تُحسب منها النسب
  const state = { running: false, logs: [], error: null, onChange: null };

  const rounds = () => Bridge.load('training', { rounds: [] }).rounds;
  const lessonKind = (kind) => 'a' + kind;

  function stats(list) {
    const last = (list || rounds()).slice(-WINDOW);
    const sum = (k) => last.reduce((t, r) => t + r[k], 0);
    const best = sum('best');
    return {
      rounds: (list || rounds()).length,
      // نسبة التدريب: كم جولة من آخر 10 تعادل فيها أو تفوّق على أفضل نموذج
      training: Math.round(last.filter(r => r.ours >= r.best).length * 100 / WINDOW),
      // المستوى: متوسط درجته ÷ متوسط درجة أفضل نموذج في كل جولة
      level: best ? Math.round(sum('ours') * 100 / best) : 0,
      last: last.length ? last[last.length - 1].at : 0
    };
  }

  function dailySettings() { return Bridge.load('daily', { on: true, hour: 20 }); }
  /** يحدّث أرقام الرسالة اليومية ويعيد جدولتها */
  function publish(change, askPermission) {
    Bridge.save('daily', Object.assign(dailySettings(), change || {}, stats()));
    Bridge.scheduleDaily(!!askPermission);
  }

  const canTrain = (s) => s.kind !== 'game' && (s.kind === 'page' ? !!(s.source.shots || s.source.text) : !!(s.source.path || s.source.type === 'youtube'));

  /** العينة الأقل تدريباً أولاً */
  function nextSample() {
    const count = (s) => rounds().filter(r => r.styleId === s.id).length;
    return Pipe.Lib.styles().filter(canTrain).sort((a, b) => count(a) - count(b))[0] || null;
  }

  async function contestants(kind, log) {
    const s = AI.settings();
    const gem = AI.list(s.analysisModels);
    const viaGemini = (m) => ({ name: m, run: (ev, prompt) => AI.geminiJSON([...ev.gemini, { text: prompt }], { models: [m], temperature: 0.2, timeoutMs: 1200000, log }) });
    // مشاهدة الفيديو بصوته متاحة عبر Gemini فقط، أما الصفحات فتقرؤها كل النماذج
    if (kind === 'video') return gem.slice(0, 2).map(viaGemini);
    const out = gem.slice(0, 1).map(viaGemini);
    out.push({ name: s.writerModel, run: async (ev, prompt) => AI.claudeJSON('أنت محلل محتوى خبير.', [...ev.claude, { type: 'text', text: prompt }], { models: [s.writerModel], maxTokens: 16000, log }) });
    if (s.openrouterKey) {
      try { (await AI.rivalModels()).forEach(m => out.push({ name: m, run: (ev, prompt) => AI.openrouterJSON(m, ev.images, prompt) })); }
      catch (e) { log('تعذر الوصول إلى OpenRouter: ' + e.message); }
    }
    return out;
  }

  async function evidence(style, log) {
    if (style.kind === 'video') return { gemini: [await Pipe.sourcePart(style.source, log)], claude: [], images: [] };
    return Pipe.pageEvidence(style.source);
  }

  function shuffle(a) {
    for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; }
    return a;
  }

  async function judge(kind, ev, entries, log) {
    const order = shuffle(entries.slice());
    const label = (i) => String.fromCharCode(65 + i);
    const prompt = P.judge + '\n\n' + order.map((e, i) => `### التحليل ${label(i)}\n${JSON.stringify(e.analysis)}`).join('\n\n');
    const calls = [AI.geminiJSON([...ev.gemini, { text: prompt }], { temperature: 0, timeoutMs: 1200000, log })];
    if (kind === 'page') calls.push(AI.claudeJSON('أنت حكم محايد وصارم.', [...ev.claude, { type: 'text', text: prompt }], { maxTokens: 6000, log }));
    const got = (await Promise.allSettled(calls)).filter(r => r.status === 'fulfilled').map(r => r.value);
    const lessons = [];
    const totals = order.map(() => []);
    got.forEach(g => {
      const nums = order.map((e, i) => Number(g.scores && g.scores[label(i)]));
      if (nums.some(n => !Number.isFinite(n) || n < 0 || n > 100)) return; // حكم ناقص لا يُحتسب
      nums.forEach((n, i) => totals[i].push(n));
      (g.lessons || []).forEach(l => lessons.push(l));
    });
    if (!totals[0].length) throw new Error('لم يصدر حكم صالح، فلم تُحتسب الجولة');
    order.forEach((e, i) => { e.score = Math.round(totals[i].reduce((a, b) => a + b, 0) / totals[i].length); });
    return lessons.filter(l => typeof l === 'string').slice(0, 4);
  }

  /** جولة تدريب واحدة على عينة محفوظة */
  async function round(style, log) {
    const kind = style.kind;
    const ev = await evidence(style, log);
    const base = Pipe.analysisPrompt(kind, style.source);
    const rivals = await contestants(kind, log);
    log(`يحلل العينة الآن: ${rivals.map(r => r.name).join('، ')}`);
    const res = await Promise.allSettled(rivals.map(r => r.run(ev, base)));
    const entries = [];
    res.forEach((r, i) => {
      if (r.status === 'fulfilled' && r.value && typeof r.value === 'object') entries.push({ name: rivals[i].name, analysis: r.value });
      else log(`تعذر تحليل ${rivals[i].name}: ${r.reason ? r.reason.message : 'نتيجة فارغة'}`);
    });
    if (!entries.length) throw new Error('لم ينجح أي نموذج في تحليل العينة');
    log('المحلل المشابه يدمج النتائج ويطبّق ما تعلّمه...');
    const merged = await AI.claudeJSON(P.merge + Pipe.lessonsText(lessonKind(kind)), [...ev.claude, { type: 'text', text: `المطلوب الأصلي:\n${base}\n\n` + entries.map((e, i) => `### مسودة ${i + 1}\n${JSON.stringify(e.analysis)}`).join('\n\n') }], { maxTokens: 32000, log });
    const ours = { name: 'المحلل المشابه', analysis: merged };
    log('الحكم يقارن التحليلات دون أن يعرف أصحابها...');
    const lessons = await judge(kind, ev, entries.concat(ours), log);
    const best = entries.reduce((a, b) => (b.score > a.score ? b : a));
    const r = { at: Date.now(), kind, styleId: style.id, styleName: style.name, ours: ours.score, best: best.score, bestName: best.name, scores: entries.map(e => ({ name: e.name, score: e.score })) };
    Bridge.save('training', { rounds: rounds().concat(r).slice(-200) });
    Pipe.Lib.addLessons(lessonKind(kind), lessons, 'تدريب');
    const cur = Pipe.Lib.getStyle(style.id);
    if (cur && ours.score >= best.score) {
      if ((cur.removed || []).length) merged.characters = cur.analysis.characters; // لا تفقد اختيارات الحذف
      cur.analysis = merged;
      Pipe.Lib.saveStyle(cur);
      log('اعتُمد التحليل الأدق لهذه العينة ✓');
    }
    publish();
    log(`درجته ${r.ours}، وأفضل نموذج ${best.name}: ${best.score} ✓`);
    return r;
  }

  /** يعمل في الخلفية داخل التطبيق ولا يمنع بقية الأعمال */
  async function run(style) {
    if (state.running) return;
    const changed = () => state.onChange && state.onChange();
    style = style || nextSample();
    state.logs = []; state.error = null;
    if (!style) { state.error = 'حلّل فيديو أو صفحة أولاً، ثم يتدرب عليها.'; changed(); return; }
    state.running = true;
    const log = (m, replace) => { if (replace && state.lastReplace) state.logs.pop(); state.lastReplace = !!replace; state.logs.push(m); changed(); };
    log('العينة: ' + style.name);
    try { await round(style, log); }
    catch (e) { state.error = e.message || String(e); }
    state.running = false;
    changed();
  }

  /** جولة واحدة كحد أقصى كل يوم عند فتح التطبيق */
  function autoStart() {
    const s = AI.settings(), today = new Date().toDateString();
    if (!s.autoTrain || !s.geminiKey || !s.claudeKey || Bridge.load('trainDay', '') === today) return;
    if (new Date(stats().last).toDateString() === today || !nextSample()) return;
    Bridge.save('trainDay', today); // حتى لو فشلت الجولة، لا تتكرر الكلفة
    run();
  }

  window.Train = { state, rounds, stats, run, round, autoStart, publish, dailySettings, nextSample, canTrain, lessonKind, WINDOW };
})();
