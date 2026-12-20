/* واجهة التطبيق */
(function () {
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const app = $('#app');
  const L = Pipe.Lib;
  const stack = [];
  let job = null; // العمل الجاري

  // ---------- التنقل ----------
  function go(name, params, replace) {
    if (!replace && stack.length) stack[stack.length - 1].scroll = window.scrollY;
    if (replace) stack.pop();
    stack.push({ name, params: params || {} });
    render(); window.scrollTo(0, 0);
  }
  function back() {
    if (!$('#player').classList.contains('hidden')) { closePlayer(); return true; }
    if (!$('#modal').classList.contains('hidden')) { closeModal(); return true; }
    if (stack.length <= 1) return false;
    stack.pop(); render();
    const s = stack[stack.length - 1].scroll; if (s) window.scrollTo(0, s);
    return true;
  }
  function render() {
    const cur = stack[stack.length - 1];
    app.innerHTML = '';
    (Screens[cur.name] || Screens.home)(cur.params);
  }
  function top(title, noBack) {
    return `<div class="top">${noBack ? '' : '<button class="back" data-back>→</button>'}<h1>${esc(title)}</h1></div>`;
  }
  function mount(html) {
    app.innerHTML = html;
    $$('[data-back]').forEach(b => b.onclick = () => back());
    $$('[data-go]').forEach(b => b.onclick = () => go(b.dataset.go, b.dataset.p ? JSON.parse(b.dataset.p) : {}));
  }
  function modal(html) {
    const m = $('#modal'); m.innerHTML = `<div class="sheet">${html}</div>`; m.classList.remove('hidden');
    m.onclick = (e) => { if (e.target === m) closeModal(); };
    return m;
  }
  function closeModal() { $('#modal').classList.add('hidden'); $('#modal').innerHTML = ''; }
  const fmtDate = (t) => new Date(t).toLocaleDateString('ar-IQ', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  const keysOk = () => { const s = AI.settings(); return s.geminiKey && s.claudeKey; };

  // ---------- عرض التحليل ----------
  function swatches(arr) { return (arr || []).map(c => `<span class="sw" style="background:${esc(c)}"></span>`).join(''); }
  function charsEditor(style, removed, onChange) {
    const chars = style.analysis.characters || [];
    if (!chars.length) return '<div class="muted">لم يجد المحلل شخصيات.</div>';
    const html = chars.map(c => `<div class="char"><div><b>${esc(c.name || c.id)}</b><small>${esc(c.description || '')} ${c.role ? '— ' + esc(c.role) : ''}</small></div><button class="toggle ${removed.includes(c.id) ? 'off' : ''}" data-char="${esc(c.id)}"></button></div>`).join('');
    setTimeout(() => $$('[data-char]').forEach(b => b.onclick = () => {
      const id = b.dataset.char, i = removed.indexOf(id);
      if (i >= 0) removed.splice(i, 1); else removed.push(id);
      b.classList.toggle('off', removed.includes(id));
      onChange && onChange(removed);
    }), 0);
    return `<div class="muted" style="margin-bottom:8px">اضغط المفتاح لحذف الشخصية، فتختفي تماماً من الناتج.</div>` + html;
  }

  function videoAnalysisHTML(a) {
    const f = a.format || {}, ts = a.text_style || {}, au = a.audio || {}, v = au.voice || {}, mu = au.music || {}, vs = a.visual_style || {}, pc = a.pacing || {}, st = a.structure || {};
    return `
    <div class="card"><h3>الملخص</h3><div class="muted">${esc(a.summary)}</div></div>
    <div class="card"><h3>الشكل والإيقاع</h3><div class="kv">
      <span>الأبعاد</span><span>${esc(f.aspect)}</span><span>المدة</span><span>${esc(f.duration_sec)} ثانية</span>
      <span>متوسط اللقطة</span><span>${esc(pc.avg_shot_sec)} ث</span><span>قطع/دقيقة</span><span>${esc(pc.cuts_per_minute)}</span>
      <span>الإيقاع</span><span>${esc(pc.rhythm)}</span><span>اللغة</span><span>${esc(a.language)} ${esc(a.dialect || '')}</span></div></div>
    <div class="card"><h3>البنية</h3><div class="muted"><b>الافتتاحية (${esc(st.hook && st.hook.start)}–${esc(st.hook && st.hook.end)} ث):</b> ${esc(st.hook && st.hook.technique)}<br>
      ${(st.sections || []).map(s => `• <b>${esc(s.name)}</b> (${esc(s.start)}–${esc(s.end)}): ${esc(s.purpose)}`).join('<br>')}<br><b>الخاتمة:</b> ${esc(st.ending && st.ending.technique)}</div></div>
    <div class="card"><h3>النصوص والترجمة</h3><div class="kv">
      <span>الخط</span><span>${esc(ts.font_feel)} / ${esc(ts.weight)} / ${esc(ts.size)}</span><span>اللون</span><span>${swatches([ts.color, ts.stroke_color, ts.box_color].filter(Boolean))}</span>
      <span>المكان</span><span>${esc(ts.position)}</span><span>الحركة</span><span>${esc(ts.animation)}</span>
      <span>الترجمة</span><span>${a.captions && a.captions.enabled ? 'نعم، ' + esc(a.captions.words_per_chunk) + ' كلمات' : 'لا'}</span></div></div>
    <div class="card"><h3>الصورة والألوان</h3><div class="kv"><span>الألوان</span><span>${swatches(vs.palette)}</span><span>نوع الصور</span><span>${esc(vs.imagery)}</span><span>المعالجة</span><span>${esc(vs.grading)}</span>
      <span>الانتقالات</span><span>${esc(a.transitions && a.transitions.main)}</span></div></div>
    <div class="card"><h3>الصوت</h3><div class="kv"><span>المتحدث</span><span>${esc(v.gender)}، ${esc(v.age)}، ${esc(v.tone)}</span><span>السرعة</span><span>${esc(v.pace)} (${esc(v.words_per_minute)} كلمة/د)</span>
      <span>الموسيقى</span><span>${mu.present ? esc(mu.mood) + '، ' + esc(mu.genre) + '، ' + esc(mu.bpm) + ' BPM' : 'بلا موسيقى'}</span><span>المؤثرات</span><span>${esc((au.sfx || []).map(x => x.type).join('، '))}</span></div></div>
    <div class="card"><h3>اللقطات (${(a.shots || []).length})</h3><div class="muted">${(a.shots || []).slice(0, 60).map(s => `<b>${esc(s.start)}–${esc(s.end)}ث</b> ${esc(s.kind)} · ${esc(s.camera)} · ${esc(s.transition_in)}<br>${esc(s.description)}${s.on_screen_text ? ' — «' + esc(s.on_screen_text) + '»' : ''}`).join('<hr style="border-color:#2e3466">')}</div></div>
    <div class="card"><h3>وصفة إعادة الإنتاج</h3><div class="muted" style="white-space:pre-wrap">${esc(a.reproduction_recipe)}</div></div>`;
  }

  function gameAnalysisHTML(a) {
    const vs = a.visual_style || {}, ld = a.level_design || {};
    return `
    <div class="card"><h3>الملخص</h3><div class="muted">${esc(a.summary)}</div><div class="kv" style="margin-top:10px"><span>النوع</span><span>${esc(a.genre)}</span><span>الاتجاه</span><span>${esc(a.orientation)} · ${esc(a.perspective)} · ${esc(a.dimension)}</span><span>حلقة اللعب</span><span>${esc(a.core_loop)}</span><span>الهدف</span><span>${esc(a.objective)}</span></div></div>
    <div class="card"><h3>التحكم</h3><div class="muted">${(a.controls || []).map(c => `• <b>${esc(c.input)}</b> ${esc(c.area || '')}: ${esc(c.action)}`).join('<br>')}</div></div>
    <div class="card"><h3>الآليات</h3><div class="muted">${(a.mechanics || []).map(m => `• <b>${esc(m.name)}</b>: ${esc(m.rules)} ${m.numbers ? '(' + esc(m.numbers) + ')' : ''}`).join('<br>')}</div></div>
    <div class="card"><h3>العناصر</h3><div class="muted">${(a.entities || []).map(e => `• <b>${esc(e.name)}</b> [${esc(e.type)}]: ${esc(e.behavior)}`).join('<br>')}</div></div>
    <div class="card"><h3>المراحل والنقاط</h3><div class="kv"><span>البنية</span><span>${esc(ld.structure)}</span><span>التدرج</span><span>${esc(ld.difficulty_curve)}</span><span>النقاط</span><span>${esc(a.scoring && a.scoring.rules)}</span><span>الخسارة</span><span>${esc(a.fail_and_lives && a.fail_and_lives.fail_conditions)}</span></div></div>
    <div class="card"><h3>الواجهة والمظهر</h3><div class="muted">${(a.hud || []).map(h => `• ${esc(h.element)} (${esc(h.position)})`).join('<br>')}</div><div class="kv" style="margin-top:10px"><span>الألوان</span><span>${swatches(vs.palette)}</span><span>الرسم</span><span>${esc(vs.art)}</span><span>المؤثرات</span><span>${esc((a.juice || []).join('، '))}</span></div></div>
    <div class="card"><h3>دليل إعادة البناء</h3><div class="muted" style="white-space:pre-wrap">${esc(a.blueprint)}</div>${a.to_2d_notes ? `<div class="muted" style="margin-top:8px"><b>التحويل إلى 2D:</b> ${esc(a.to_2d_notes)}</div>` : ''}</div>`;
  }

  // ---------- تشغيل عمل طويل ----------
  function startJob(kind, title, stages, runner) {
    if (job && job.running) { Bridge.toast('هناك عمل جارٍ، انتظر حتى ينتهي'); go('job'); return; }
    job = { kind, title, stages, current: 0, label: '', logs: [], running: true, result: null, error: null, started: Date.now() };
    const log = (m, replaceLast) => {
      if (replaceLast && job.logs.length && job.logs[job.logs.length - 1].r) job.logs[job.logs.length - 1] = { m, r: true };
      else job.logs.push({ m, r: !!replaceLast });
      updateJob();
    };
    const stage = (i, label) => { job.current = i; job.label = label; updateJob(); };
    go('job');
    runner(log, stage).then(r => { job.result = r; job.running = false; Bridge.vibrate(200); Bridge.toast('اكتمل: ' + title); updateJob(true); })
      .catch(e => { job.error = e.message || String(e); job.running = false; log('⚠️ ' + job.error); Bridge.vibrate(400); updateJob(true); });
  }
  function updateJob(finished) {
    const cur = stack[stack.length - 1];
    if (!cur || cur.name !== 'job') return;
    const st = $('#steps'), lg = $('#log');
    if (!st) return;
    st.innerHTML = job.stages.map((s, i) => {
      const n = i + 1, cls = job.error && n === job.current ? '' : n < job.current || (!job.running && !job.error) ? 'done' : n === job.current ? 'on' : '';
      return `<div class="step ${cls}"><i>${cls === 'done' ? '✓' : n}</i><span>${n === job.current && job.label ? esc(job.label) : esc(s)}</span></div>`;
    }).join('');
    lg.innerHTML = job.logs.map(l => `<div class="${/^⚠️/.test(l.m) ? 'err' : /✓/.test(l.m) ? 'ok' : ''}">${esc(l.m)}</div>`).join('');
    lg.scrollTop = lg.scrollHeight;
    if (finished) render();
  }

  // ---------- الشاشات ----------
  const Screens = {};

  Screens.home = () => {
    const s = AI.settings();
    const counts = { styles: L.styles().length, games: L.games().length, videos: L.videos().length };
    mount(`
      <div class="hero"><div class="logo">🎞️</div><h2>المحلل المشابه</h2><p>يحلل الفيديوهات والألعاب بدقة، ثم يصنع لك فيديو أو لعبة بنفس الطريقة تماماً وبموضوعك أنت.</p></div>
      ${!keysOk() ? `<div class="banner">قبل البدء أضف مفتاحي Gemini و Claude من <b data-go="settings" style="text-decoration:underline">الإعدادات</b>.</div>` : ''}
      ${job ? `<div class="banner job" data-go="job">${job.running ? '⏳ يعمل الآن: ' : job.error ? '⚠️ توقف: ' : '✅ اكتمل: '}<b>${esc(job.title)}</b> — اضغط للمتابعة</div>` : ''}
      <div class="branches">
        <button class="branch" data-go="analyze" data-p='{"kind":"video"}'><div class="ic v">🎬</div><div><b>شعبة تحليل الفيديوهات</b><small>شارك فيديو من يوتيوب أو اختر ملفاً، فيحلل كل شيء: البنية، الإيقاع، النصوص، الألوان، الصوت، والشخصيات.</small></div></button>
        <button class="branch" data-go="analyze" data-p='{"kind":"game"}'><div class="ic g">🎮</div><div><b>شعبة تحليل الألعاب</b><small>شارك فيديو لعب من يوتيوب، فيستخرج القواعد والتحكم والمراحل والواجهة والمظهر.</small></div></button>
        <button class="branch" data-go="perform"><div class="ic p">⚡</div><div><b>شعبة الأداء</b><small>أنتج فيديو كاملاً أو لعبة من كتاب PDF بنفس طريقة الأصل.</small></div></button>
      </div>
      <div class="grid4">
        <button class="tile" data-go="styles"><span>📚</span>الأساليب ${counts.styles ? '(' + counts.styles + ')' : ''}</button>
        <button class="tile" data-go="videos"><span>🎥</span>فيديوهاتي ${counts.videos ? '(' + counts.videos + ')' : ''}</button>
        <button class="tile" data-go="games"><span>🕹️</span>ألعابي ${counts.games ? '(' + counts.games + ')' : ''}</button>
        <button class="tile" data-go="settings"><span>⚙️</span>الإعدادات</button>
      </div>`);
  };

  Screens.analyze = (p) => {
    const kind = p.kind || 'video';
    let src = p.src || null;
    const isV = kind === 'video';
    mount(`${top(isV ? 'تحليل فيديو' : 'تحليل لعبة')}<div class="wrap">
      <div class="card"><h3>${isV ? 'الفيديو المراد تحليله' : 'فيديو اللعب المراد تحليله'}</h3>
        <div class="muted">${isV ? 'الصق رابط يوتيوب، أو شارك الفيديو من تطبيق يوتيوب مباشرة إلى «المحلل المشابه»، أو اختر ملف فيديو من هاتفك. لتيك توك وإنستغرام وفيسبوك: احفظ الفيديو في هاتفك ثم اختره هنا.' : 'الصق رابط فيديو اللعب من يوتيوب أو شاركه من تطبيق يوتيوب مباشرة، أو اختر تسجيل شاشة من هاتفك.'}</div>
        <label>الرابط</label><input type="text" class="ltr" id="url" placeholder="https://youtube.com/..." value="${esc(src && src.url || '')}">
        <button class="btn alt" id="pick">📁 اختيار ملف فيديو من الهاتف</button>
        <div id="chosen" class="muted" style="margin-top:8px">${src && src.type === 'file' ? '✓ ' + esc(src.name) : ''}</div>
      </div>
      <button class="btn" id="go">${isV ? '🔍 حلّل الفيديو' : '🔍 حلّل اللعبة'}</button>
      <div class="muted" style="margin-top:12px">التحليل يأخذ من دقيقة إلى بضع دقائق بحسب طول الفيديو. يُحفظ الأسلوب في «الأساليب» لتستخدمه في أي وقت.</div></div>`);
    $('#pick').onclick = async () => {
      const f = await Bridge.pickFile('video/*');
      if (f.cancelled) return;
      src = { type: 'file', token: f.token, path: f.path, name: f.name, mime: f.mime || 'video/mp4', size: f.size };
      $('#chosen').textContent = '✓ ' + f.name; $('#url').value = '';
    };
    $('#go').onclick = () => {
      const u = $('#url').value.trim();
      if (u) {
        const l = Pipe.parseLink(u);
        if (!l) return Bridge.toast('الرابط غير صحيح');
        if (l.type !== 'youtube') return modal(`<h3>هذا الرابط لا يُحلَّل مباشرة</h3><div class="muted">روابط ${esc(l.type)} محمية ولا يستطيع المحلل فتحها. احفظ الفيديو في هاتفك من داخل التطبيق (زر الحفظ أو التنزيل)، ثم اختره هنا بزر «اختيار ملف فيديو».</div><button class="btn" onclick="App.closeModal()">حسناً</button>`);
        src = l;
      }
      if (!src) return Bridge.toast('ضع رابطاً أو اختر ملفاً');
      if (!keysOk()) return go('settings');
      const s0 = src;
      startJob('analyze', isV ? 'تحليل فيديو' : 'تحليل لعبة', ['تجهيز المصدر', 'التحليل الدقيق', 'الحفظ'], async (log, stage) => {
        stage(1); log(s0.type === 'youtube' ? 'المصدر: يوتيوب ' + s0.url : 'المصدر: ملف ' + s0.name);
        stage(2);
        const style = await Pipe.analyze(kind, s0, log);
        stage(3);
        return { type: 'style', id: style.id };
      });
    };
    if (p.autostart) setTimeout(() => $('#go').click(), 300);
  };

  Screens.job = () => {
    if (!job) return go('home', {}, true);
    const r = job.result;
    let after = '';
    if (!job.running && r) {
      if (r.type === 'style') after = `<button class="btn" data-go="style" data-p='{"id":"${r.id}"}'>عرض نتيجة التحليل</button>`;
      if (r.type === 'video') after = `<button class="btn" data-go="video" data-p='{"id":"${r.id}"}'>مشاهدة الفيديو</button>`;
      if (r.type === 'game') after = `<button class="btn" data-go="game" data-p='{"id":"${r.id}"}'>العب الآن</button>`;
    }
    if (!job.running && job.error) after = `<button class="btn alt" data-back>رجوع</button>`;
    mount(`${top(job.title)}<div class="wrap">
      ${job.kind === 'video' ? '<canvas id="pv" class="preview" width="360" height="640"></canvas>' : ''}
      <div class="steps" id="steps"></div>
      <div class="log" id="log"></div>
      ${job.running ? '<div class="muted" style="margin-top:10px">يمكنك الرجوع للرئيسية، والعمل يستمر. لا تغلق التطبيق.</div>' : ''}
      ${after}</div>`);
    if (job.kind === 'video' && job.previewCanvas && $('#pv')) {
      const pv = $('#pv'); pv.width = job.previewCanvas.width; pv.height = job.previewCanvas.height;
      const draw = () => { if (!$('#pv')) return; try { pv.getContext('2d').drawImage(job.previewCanvas, 0, 0); } catch (e) {} if (job.running) requestAnimationFrame(draw); };
      draw();
    }
    updateJob();
  };

  Screens.styles = () => {
    const list = L.styles();
    mount(`${top('مكتبة الأساليب')}<div class="wrap">${list.length ? list.map(s => `<button class="item" data-go="style" data-p='{"id":"${s.id}"}'><span class="em">${s.kind === 'video' ? '🎬' : '🎮'}</span><div><b>${esc(s.name)}</b><small>${s.kind === 'video' ? 'أسلوب فيديو' : 'أسلوب لعبة'} · ${fmtDate(s.created)}</small></div></button>`).join('') : '<div class="empty">لا توجد أساليب بعد. ابدأ بتحليل فيديو أو لعبة.</div>'}</div>`);
  };

  Screens.style = (p) => {
    const s = L.getStyle(p.id);
    if (!s) return back();
    const isV = s.kind === 'video';
    mount(`${top(s.name)}<div class="wrap">
      <div class="card"><label style="margin-top:0">اسم الأسلوب</label><input type="text" id="nm" value="${esc(s.name)}">
        <div class="muted" style="margin-top:8px">المصدر: ${s.source.type === 'youtube' ? `<span style="direction:ltr">${esc(s.source.url)}</span>` : esc(s.source.name)}</div></div>
      <div class="card"><h3>الشخصيات</h3><div id="chars"></div></div>
      <button class="btn" id="use">${isV ? '⚡ أنتج فيديو بهذه الطريقة' : '⚡ أنتج لعبة بهذه الطريقة'}</button>
      <div style="height:12px"></div>
      ${isV ? videoAnalysisHTML(s.analysis) : gameAnalysisHTML(s.analysis)}
      <details><summary>كل التفاصيل الخام</summary><pre>${esc(JSON.stringify(s.analysis, null, 2))}</pre></details>
      <button class="btn alt" id="re">🔁 أعد التحليل</button>
      <button class="btn red" id="del">حذف الأسلوب</button></div>`);
    $('#chars').innerHTML = charsEditor(s, s.removed = s.removed || [], () => L.saveStyle(s));
    $('#nm').onchange = () => { s.name = $('#nm').value.trim() || s.name; L.saveStyle(s); };
    $('#use').onclick = () => go('perform', { tab: s.kind, styleId: s.id });
    $('#re').onclick = () => go('analyze', { kind: s.kind, src: s.source, autostart: true });
    $('#del').onclick = () => modal(`<h3>حذف «${esc(s.name)}»؟</h3><div class="muted">سيُحذف الأسلوب من المكتبة ولا يمكن استرجاعه.</div><div class="row"><button class="btn red" id="y">حذف</button><button class="btn alt" onclick="App.closeModal()">إلغاء</button></div>`) && ($('#y').onclick = () => { L.deleteStyle(s.id); closeModal(); back(); });
  };

  Screens.perform = (p) => {
    const tab = p.tab || 'video';
    const styles = L.styles(tab);
    let style = styles.find(x => x.id === p.styleId) || styles[0] || null;
    let removed = style ? [...(style.removed || [])] : [];
    let book = p.book || null;
    const isV = tab === 'video';
    mount(`${top('شعبة الأداء')}<div class="wrap">
      <div class="tabs"><button class="${isV ? 'on' : ''}" id="tv">🎬 إنتاج فيديو</button><button class="${!isV ? 'on' : ''}" id="tg">🎮 إنتاج لعبة</button></div>
      ${!styles.length ? `<div class="card"><div class="empty">لا يوجد أسلوب ${isV ? 'فيديو' : 'لعبة'} بعد.<br>حلّل ${isV ? 'فيديو' : 'لعبة'} أولاً.</div><button class="btn" data-go="analyze" data-p='{"kind":"${tab}"}'>🔍 تحليل ${isV ? 'فيديو' : 'لعبة'}</button></div>` : `
      <div class="card"><label style="margin-top:0">${isV ? 'اجعله بنفس طريقة' : 'اجعلها مثل اللعبة'}</label>
        <select id="st">${styles.map(s => `<option value="${s.id}" ${style && s.id === style.id ? 'selected' : ''}>${esc(s.name)}</option>`).join('')}</select>
        <details style="margin-top:10px"><summary>الشخصيات (احذف ما لا تريده)</summary><div id="chars" style="margin-top:10px"></div></details></div>
      ${isV ? `
      <div class="card"><label style="margin-top:0">موضوع الفيديو</label><textarea id="topic" placeholder="مثال: فوائد القراءة اليومية للطلاب"></textarea>
        <label>السيناريو (اختياري، اكتبه كاملاً إن أردت)</label><textarea id="scn" style="min-height:140px" placeholder="إذا كتبت السيناريو سيلتزم المحلل بكلماتك ويوزعها على المشاهد بنفس إيقاع الأصل"></textarea></div>
      <button class="btn" id="make">⚡ أنتج الفيديو</button>
      <div class="muted" style="margin-top:10px">الإنتاج يمر بأربع مراحل: السيناريو، الصور والأصوات، المونتاج، ثم مقارنة الناتج بالأصل. أبقِ الشاشة مفتوحة أثناء المونتاج.</div>` : `
      <div class="card"><label style="margin-top:0">الكتاب (PDF)</label>
        <button class="btn alt" id="pickb" style="margin-top:0">📕 اختيار كتاب PDF من الهاتف</button><div id="bk" class="muted" style="margin-top:8px">${book ? '✓ ' + esc(book.name) : ''}</div>
        <label>تعليمات إضافية (اختياري)</label><textarea id="ins" placeholder="مثال: ركّز على الفصل الثالث، اجعل الصعوبة متوسطة"></textarea></div>
      <button class="btn teal" id="make">⚡ أنتج اللعبة</button>
      <div class="muted" style="margin-top:10px">يقرأ الكتاب كاملاً، ثم يبني اللعبة، ويختبرها ويصلح أخطاءها، ثم يقارنها بالأصل ويحسّنها.</div>`}`}
      </div>`);
    $('#tv').onclick = () => go('perform', { tab: 'video' }, true);
    $('#tg').onclick = () => go('perform', { tab: 'game', book }, true);
    if (!styles.length) return;
    const drawChars = () => { $('#chars').innerHTML = charsEditor(style, removed); };
    drawChars();
    $('#st').onchange = () => { style = styles.find(x => x.id === $('#st').value); removed = [...(style.removed || [])]; drawChars(); };
    if (!isV) $('#pickb').onclick = async () => {
      const f = await Bridge.pickFile('application/pdf');
      if (f.cancelled) return;
      book = { type: 'file', token: f.token, path: f.path, name: f.name, mime: 'application/pdf', size: f.size };
      $('#bk').textContent = '✓ ' + f.name;
    };
    $('#make').onclick = () => {
      if (!keysOk()) return go('settings');
      if (isV) {
        const topic = $('#topic').value.trim(), scenario = $('#scn').value.trim();
        if (!topic && !scenario) return Bridge.toast('اكتب الموضوع أو السيناريو');
        runVideo({ style, topic, scenario, removed: [...removed] });
      } else {
        if (!book) return Bridge.toast('اختر كتاب PDF');
        runGame({ style, book, instructions: $('#ins').value.trim(), removed: [...removed] });
      }
    };
  };

  function runVideo(o) {
    const pc = document.createElement('canvas');
    startJob('video', 'إنتاج فيديو: ' + (o.topic || 'سيناريو'), ['السيناريو والخطة', 'الصور والأصوات', 'المونتاج والتسجيل', 'مقارنة الناتج بالأصل', 'الحفظ'], async (log, stage) => {
      job.previewCanvas = pc; render();
      const v = await Pipe.produceVideo(Object.assign({}, o, { log, stage, previewCanvas: pc }));
      return { type: 'video', id: v.id };
    });
  }
  function runGame(o) {
    startJob('game', 'إنتاج لعبة: ' + o.book.name, ['قراءة الكتاب', 'بناء اللعبة واختبارها', 'المقارنة بالأصل والتحسين', 'الحفظ'], async (log, stage) => {
      const g = await Pipe.produceGame(Object.assign({}, o, { log, stage }));
      return { type: 'game', id: g.id };
    });
  }

  function ratingBlock(kind, item, save, regen) {
    const r = item.rating || {};
    setTimeout(() => {
      $$('[data-rate]').forEach(b => b.onclick = () => { $$('[data-rate]').forEach(x => x.classList.remove('on')); b.classList.add('on'); });
      $('#sendrate').onclick = async () => {
        const on = $('[data-rate].on');
        if (!on) return Bridge.toast('اختر 👍 أو 👎');
        const liked = on.dataset.rate === '1', note = $('#note').value.trim();
        item.rating = { liked, note, at: Date.now() }; save(item);
        $('#sendrate').disabled = true; $('#sendrate').textContent = 'يتعلم من تقييمك...';
        const ls = await Pipe.learnFromRating(kind, liked, note, item.title);
        $('#sendrate').textContent = 'شكراً، تعلّم ' + ls.length + ' دروس ✓';
        if (!liked) $('#regen').classList.remove('hidden');
      };
      $('#regen').onclick = () => regen($('#note').value.trim());
    }, 0);
    return `<div class="card"><h3>هل أعجبك؟</h3>
      <div class="rate"><button data-rate="1" class="${r.liked === true ? 'on' : ''}">👍</button><button data-rate="0" class="${r.liked === false ? 'on' : ''}">👎</button></div>
      <label>ما الذي يختلف عن الأصل أو تريد تغييره؟</label><textarea id="note" placeholder="مثال: النصوص أصغر من الأصل، الصوت أبطأ...">${esc(r.note || '')}</textarea>
      <button class="btn" id="sendrate">إرسال التقييم</button>
      <button class="btn alt ${r.liked === false ? '' : 'hidden'}" id="regen">🔁 أعد الإنتاج بطريقة أخرى مع ملاحظتي</button></div>`;
  }

  Screens.videos = () => {
    const list = L.videos();
    mount(`${top('فيديوهاتي')}<div class="wrap">${list.length ? list.map(v => `<button class="item" data-go="video" data-p='{"id":"${v.id}"}'><span class="em">🎥</span><div><b>${esc(v.title)}</b><small>${esc(v.styleName)} · ${Math.round(v.duration)} ث · ${fmtDate(v.created)}${v.report ? ' · تطابق ' + v.report.match_score + '%' : ''}</small></div></button>`).join('') : '<div class="empty">لم تنتج فيديوهات بعد.</div>'}</div>`);
  };

  Screens.video = (p) => {
    const v = L.getVideo(p.id);
    if (!v) return back();
    const rep = v.report;
    mount(`${top(v.title)}<div class="wrap">
      <video id="vd" src="${esc(v.file.url)}" controls playsinline></video>
      <div class="row"><button class="btn" id="dl">💾 احفظ في الهاتف</button></div>
      ${rep ? `<div class="card" style="margin-top:12px"><h3>مقارنة الناتج بالأصل</h3><div class="score">${esc(rep.match_score)}%</div><div class="bar"><i style="width:${+rep.match_score || 0}%"></i></div>
        ${(rep.differences || []).length ? '<div class="muted" style="margin-top:10px"><b>الفروق:</b><br>' + rep.differences.map(d => `• ${esc(d.aspect)}: الأصل «${esc(d.original)}» / الناتج «${esc(d.produced)}»`).join('<br>') + '</div>' : ''}</div>`
        : `<button class="btn alt" id="cmp">🔬 قارن الناتج بالأصل</button>`}
      ${ratingBlock('video', v, (x) => L.saveVideo(x), (note) => { const st = L.getStyle(v.styleId); if (!st) return Bridge.toast('الأسلوب الأصلي محذوف'); runVideo({ style: st, topic: v.topic, scenario: v.scenario, removed: v.removed || [], feedback: note }); })}
      <details><summary>خطة الإنتاج</summary><pre>${esc(JSON.stringify(v.plan, null, 2))}</pre></details>
      <button class="btn red" id="del">حذف الفيديو</button></div>`);
    $('#dl').onclick = async () => { try { const r = await Bridge.exportToDownloads(v.file.path || v.file.token, v.file.name, v.file.mime); Bridge.toast('حُفظ في ' + r.where); } catch (e) { Bridge.toast(e.message); } };
    if ($('#cmp')) $('#cmp').onclick = () => {
      const st = L.getStyle(v.styleId); if (!st) return Bridge.toast('الأسلوب الأصلي محذوف');
      startJob('compare', 'مقارنة: ' + v.title, ['رفع الناتج', 'التحليل والمقارنة'], async (log, stage) => { stage(1); stage(2); await Pipe.compareVideo(v, st, log); return { type: 'video', id: v.id }; });
    };
    $('#del').onclick = () => { modal(`<h3>حذف الفيديو؟</h3><div class="row"><button class="btn red" id="y">حذف</button><button class="btn alt" onclick="App.closeModal()">إلغاء</button></div>`); $('#y').onclick = () => { L.deleteVideo(v.id); closeModal(); back(); }; };
  };

  Screens.games = () => {
    const list = L.games();
    mount(`${top('ألعابي')}<div class="wrap">${list.length ? list.map(g => `<button class="item" data-go="game" data-p='{"id":"${g.id}"}'><span class="em">🕹️</span><div><b>${esc(g.title)}</b><small>مثل ${esc(g.styleName)} · من «${esc(g.bookTitle)}» · ${fmtDate(g.created)}</small></div></button>`).join('') : '<div class="empty">لم تنتج ألعاباً بعد.</div>'}</div>`);
  };

  function play(g) {
    const pl = $('#player');
    pl.innerHTML = `<button class="x" onclick="App.closePlayer()">✕</button><iframe sandbox="allow-scripts allow-same-origin allow-pointer-lock"></iframe>`;
    $('iframe', pl).srcdoc = g.html;
    pl.classList.remove('hidden');
  }
  function closePlayer() { const pl = $('#player'); pl.classList.add('hidden'); pl.innerHTML = ''; }

  Screens.game = (p) => {
    const g = L.getGame(p.id);
    if (!g) return back();
    mount(`${top(g.title)}<div class="wrap">
      <button class="btn teal" id="play" style="font-size:20px;padding:20px">▶️ العب</button>
      <div class="card" style="margin-top:12px"><div class="kv"><span>على طريقة</span><span>${esc(g.styleName)}</span><span>من كتاب</span><span>${esc(g.bookTitle)}</span>${g.score != null ? `<span>التطابق قبل التحسين</span><span>${g.score}%</span>` : ''}</div>
        ${g.diffs ? `<div class="muted" style="margin-top:8px"><b>فروق صُححت:</b> ${esc(g.diffs)}</div>` : ''}</div>
      ${ratingBlock('game', g, (x) => L.saveGame(x), (note) => { const st = L.getStyle(g.styleId); if (!st) return Bridge.toast('الأسلوب الأصلي محذوف'); runGame({ style: st, book: Object.assign({ type: 'file', token: g.book.path }, g.book), instructions: g.instructions, removed: g.removed || [], feedback: note }); })}
      <button class="btn alt" id="exp">💾 احفظ ملف اللعبة HTML في الهاتف</button>
      <button class="btn red" id="del">حذف اللعبة</button></div>`);
    $('#play').onclick = () => play(g);
    $('#exp').onclick = async () => {
      try {
        const f = await Bridge.writeFileFromBlob(g.title + '.html', new Blob([g.html], { type: 'text/html' }));
        const r = await Bridge.exportToDownloads(f.path || f.token, g.title + '.html', 'text/html');
        Bridge.toast('حُفظت في ' + r.where);
      } catch (e) { Bridge.toast(e.message); }
    };
    $('#del').onclick = () => { modal(`<h3>حذف اللعبة؟</h3><div class="row"><button class="btn red" id="y">حذف</button><button class="btn alt" onclick="App.closeModal()">إلغاء</button></div>`); $('#y').onclick = () => { L.deleteGame(g.id); closeModal(); back(); }; };
  };

  Screens.settings = () => {
    const s = AI.settings();
    const lv = L.lessons('video'), lg = L.lessons('game');
    const lessonList = (kind, arr) => arr.length ? arr.map((l, i) => `<div class="lesson"><div>${esc(l.text)}<small>${esc(l.from)} · ${fmtDate(l.at)}</small></div><button data-dl="${kind}:${i}">✕</button></div>`).join('') : '<div class="muted">لا دروس بعد.</div>';
    mount(`${top('الإعدادات')}<div class="wrap">
      <div class="card"><h3>🔑 المفاتيح</h3>
        <div class="muted">المفاتيح تبقى في هاتفك فقط، ولا تُرسل إلا إلى Google و Anthropic عند التحليل والإنتاج.</div>
        <label>مفتاح Gemini (للتحليل والصور والأصوات)</label><div class="row" style="gap:8px"><input type="password" class="ltr" id="gk" value="${esc(s.geminiKey)}" placeholder="AIza..." style="flex:5"><button class="btn alt" data-eye="gk" style="margin:0;flex:1">👁</button></div><div id="gkc" class="muted"></div>
        <div class="muted">احصل عليه مجاناً من: <span style="direction:ltr">aistudio.google.com/apikey</span></div>
        <label>مفتاح Claude (لكتابة السيناريو وبناء الألعاب)</label><div class="row" style="gap:8px"><input type="password" class="ltr" id="ck" value="${esc(s.claudeKey)}" placeholder="sk-ant-..." style="flex:5"><button class="btn alt" data-eye="ck" style="margin:0;flex:1">👁</button></div><div id="ckc" class="muted"></div>
        <div class="muted">من: <span style="direction:ltr">console.anthropic.com</span> (مدفوع حسب الاستخدام)</div>
        <button class="btn" id="savek">حفظ المفاتيح</button><button class="btn alt" id="test">🧪 اختبار المفتاحين</button><div id="tres" class="muted" style="margin-top:8px"></div></div>
      <div class="card"><h3>⚙️ الإنتاج</h3>
        <div class="char"><div><b>توليد صور المشاهد بالذكاء الاصطناعي</b><small>إن أطفأته تُرسم خلفيات متحركة بألوان الأصل</small></div><button class="toggle ${s.aiImages ? '' : 'off'}" id="ti"></button></div>
        <div class="char"><div><b>مقارنة الناتج بالأصل تلقائياً</b><small>يشاهد الفيديو الناتج ويقارنه ويتعلم من الفروق</small></div><button class="toggle ${s.autoCompare ? '' : 'off'}" id="tc"></button></div></div>
      <div class="card"><h3>🧠 ما تعلّمه التطبيق</h3><b style="font-size:14px">الفيديو</b><div style="margin:8px 0 12px">${lessonList('video', lv)}</div><b style="font-size:14px">الألعاب</b><div style="margin-top:8px">${lessonList('game', lg)}</div></div>
      <details><summary>النماذج (متقدم)</summary>
        <label>نماذج التحليل (بالترتيب)</label><input type="text" class="ltr" id="m1" value="${esc(s.analysisModels)}">
        <label>نماذج الصور</label><input type="text" class="ltr" id="m2" value="${esc(s.imageModels)}">
        <label>نماذج الصوت</label><input type="text" class="ltr" id="m3" value="${esc(s.ttsModels)}">
        <label>نموذج السيناريو</label><input type="text" class="ltr" id="m4" value="${esc(s.writerModel)}">
        <label>نموذج بناء الألعاب</label><input type="text" class="ltr" id="m5" value="${esc(s.coderModel)}">
        <button class="btn alt" id="savem">حفظ النماذج</button><button class="btn alt" id="resetm">إرجاع الافتراضي</button></details>
      <div class="muted" style="text-align:center;margin-top:16px">المحلل المشابه · الإصدار ${esc(Bridge.version())}</div></div>`);
    const checkKeys = () => {
      const g = AI.cleanKey($('#gk').value), c = AI.cleanKey($('#ck').value);
      const gi = AI.checkKey('gemini', g), ci = AI.checkKey('claude', c);
      $('#gkc').innerHTML = gi; $('#ckc').innerHTML = ci;
      return { g, c };
    };
    ['gk', 'ck'].forEach(id => $('#' + id).addEventListener('input', checkKeys));
    $$('[data-eye]').forEach(b => b.onclick = () => { const i = $('#' + b.dataset.eye); i.type = i.type === 'password' ? 'text' : 'password'; });
    checkKeys();
    $('#savek').onclick = () => { const k = checkKeys(); $('#gk').value = k.g; $('#ck').value = k.c; AI.saveSettings({ geminiKey: k.g, claudeKey: k.c }); Bridge.toast('حُفظت المفاتيح ✓'); };
    $('#test').onclick = async () => {
      const k = checkKeys(); $('#gk').value = k.g; $('#ck').value = k.c;
      AI.saveSettings({ geminiKey: k.g, claudeKey: k.c });
      const out = $('#tres'); out.textContent = 'جارٍ الاختبار...';
      let a = '', b = '';
      try { const r = await AI.gemini([{ text: 'قل: تم' }], { temperature: 0 }); a = '✓ Gemini يعمل (' + r.model + ')'; } catch (e) { a = '✗ Gemini: ' + e.message; }
      try { await AI.claude('أجب بكلمة واحدة', 'قل: تم', { maxTokens: 20 }); b = '✓ Claude يعمل'; } catch (e) { b = '✗ Claude: ' + e.message; }
      out.innerHTML = esc(a) + '<br>' + esc(b);
    };
    $('#ti').onclick = (e) => { const v = !AI.settings().aiImages; AI.saveSettings({ aiImages: v }); e.target.classList.toggle('off', !v); };
    $('#tc').onclick = (e) => { const v = !AI.settings().autoCompare; AI.saveSettings({ autoCompare: v }); e.target.classList.toggle('off', !v); };
    $$('[data-dl]').forEach(b => b.onclick = () => { const [k, i] = b.dataset.dl.split(':'); L.removeLesson(k, +i); render(); });
    $('#savem').onclick = () => { AI.saveSettings({ analysisModels: $('#m1').value, imageModels: $('#m2').value, ttsModels: $('#m3').value, writerModel: $('#m4').value.trim(), coderModel: $('#m5').value.trim() }); Bridge.toast('حُفظت ✓'); };
    $('#resetm').onclick = () => { const d = AI.DEFAULTS; AI.saveSettings({ analysisModels: d.analysisModels, imageModels: d.imageModels, ttsModels: d.ttsModels, writerModel: d.writerModel, coderModel: d.coderModel }); render(); };
  };

  // ---------- استقبال المشاركة ----------
  function onShared(d) {
    if (d.type === 'text') {
      const l = Pipe.parseLink(d.text);
      if (!l) return Bridge.toast('لم أجد رابطاً في ما شاركته');
      if (l.type !== 'youtube') {
        return modal(`<h3>وصل رابط ${esc(l.type)}</h3><div class="muted">هذه المنصة لا تسمح بتحليل روابطها مباشرة. من داخل ${esc(l.type)} احفظ الفيديو في هاتفك، ثم شارك الفيديو المحفوظ نفسه إلى «المحلل المشابه»، أو اختره من شعبة التحليل.</div><button class="btn" onclick="App.closeModal()">حسناً</button>`);
      }
      return chooseKind(l);
    }
    if (d.type === 'file') {
      const f = d.file;
      if (/pdf/.test(f.mime)) { stack.length = 1; go('perform', { tab: 'game', book: { type: 'file', token: f.token, path: f.path, name: f.name, mime: 'application/pdf', size: f.size } }); return; }
      if (/video/.test(f.mime)) return chooseKind({ type: 'file', token: f.token, path: f.path, name: f.name, mime: f.mime, size: f.size });
      Bridge.toast('نوع الملف غير مدعوم، شارك فيديو أو PDF');
    }
  }
  function chooseKind(src) {
    modal(`<h3>ماذا أحلل؟</h3><div class="muted" style="margin-bottom:6px">${src.type === 'youtube' ? esc(src.url) : esc(src.name)}</div>
      <button class="btn" id="kv">🎬 تحليل الفيديو (أسلوبه وطريقته)</button><button class="btn teal" id="kg">🎮 تحليل اللعبة التي في الفيديو</button><button class="btn alt" onclick="App.closeModal()">إلغاء</button>`);
    $('#kv').onclick = () => { closeModal(); stack.length = 1; go('analyze', { kind: 'video', src, autostart: true }); };
    $('#kg').onclick = () => { closeModal(); stack.length = 1; go('analyze', { kind: 'game', src, autostart: true }); };
  }

  window.App = { back, closeModal, closePlayer, onShared, go };
  go('home');
})();
