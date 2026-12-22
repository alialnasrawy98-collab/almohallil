/* الاتصال بنماذج الذكاء الاصطناعي: Gemini للتحليل والصور والصوت، و Claude للإنتاج */
(function () {
  const DEFAULTS = {
    geminiKey: '',
    claudeKey: '',
    openrouterKey: '',
    rivalProviders: 'openai, x-ai, qwen',
    autoTrain: true,
    analysisModels: 'gemini-3.7-flash, gemini-3.5-flash, gemini-2.5-flash',
    imageModels: 'gemini-3.1-flash-image, gemini-2.5-flash-image',
    ttsModels: 'gemini-3.1-flash-tts-preview, gemini-2.5-flash-preview-tts',
    writerModel: 'claude-sonnet-5-5',
    coderModel: 'claude-opus-5-5',
    aiImages: true,
    autoCompare: true,
    maxFixRounds: 2
  };

  function settings() {
    return Object.assign({}, DEFAULTS, Bridge.load('settings', {}));
  }
  function saveSettings(s) { Bridge.save('settings', Object.assign(settings(), s)); }
  const list = (s) => String(s || '').split(',').map(x => x.trim()).filter(Boolean);
  const sleep = (ms) => new Promise(r => setTimeout(r, ms));

  class AIError extends Error {
    constructor(msg, status) { super(msg); this.status = status; }
  }

  function explain(status, body, who) {
    let m = '';
    try { const j = JSON.parse(body); m = (j.error && (j.error.message || j.error.type)) || ''; } catch (e) { m = String(body).slice(0, 200); }
    if (status === 401 || status === 403 || /API key not valid|API_KEY_INVALID/.test(body)) return `مفتاح ${who} غير صحيح أو لا يملك صلاحية. راجع الإعدادات. (${m})`;
    if (status === 429) return `تجاوزت حد الاستخدام في ${who}، انتظر قليلاً ثم أعد المحاولة. (${m})`;
    if (status === 400 && /credit|balance|billing/i.test(m)) return `رصيد ${who} غير كافٍ. (${m})`;
    return `${who}: خطأ ${status} — ${m}`;
  }

  async function postJSON(url, headers, bodyObj, who, timeoutMs) {
    const r = await Bridge.http({ method: 'POST', url, headers: Object.assign({ 'content-type': 'application/json' }, headers), body: JSON.stringify(bodyObj), timeoutMs });
    if (r.status >= 200 && r.status < 300) return JSON.parse(r.body);
    throw new AIError(explain(r.status, r.body, who), r.status);
  }

  /** يحاول النماذج بالترتيب، ويعيد المحاولة عند الازدحام */
  async function withModels(models, fn, log) {
    let last;
    for (const m of models) {
      for (let attempt = 0; attempt < 4; attempt++) {
        try { return await fn(m); }
        catch (e) {
          last = e;
          if (e.status === 404 || (e.status === 400 && /model|not found|not supported/i.test(e.message))) break; // جرّب النموذج التالي
          if (e.status === 429 || e.status === 500 || e.status === 503 || e.status === 529 || !e.status) {
            const wait = [4000, 12000, 30000, 60000][attempt];
            log && log(`انتظار ${Math.round(wait / 1000)} ثانية بسبب ازدحام الخادم...`);
            await sleep(wait);
            continue;
          }
          throw e;
        }
      }
    }
    throw last || new Error('لا يوجد نموذج متاح');
  }

  /** يزيل المسافات والرموز الخفية التي تلتصق بالمفتاح عند النسخ من الهاتف */
  function cleanKey(k) {
    return String(k || '').replace(/[\s\u00A0\u200B-\u200F\u202A-\u202E\u2060-\u2069\uFEFF"'«»“”‘’`<>]/g, '');
  }
  /** فحص شكل المفتاح قبل إرساله، ويعيد ملاحظة بالعربية */
  function checkKey(which, k) {
    if (!k) return '';
    const tail = '<span style="direction:ltr;display:inline-block">' + k.slice(0, 6) + '…' + k.slice(-4) + '</span> · الطول ' + k.length;
    if (which === 'gemini') {
      if (/^sk-ant-/.test(k)) return '⚠️ هذا مفتاح Claude وليس Gemini، ضعه في الخانة الثانية. ' + tail;
      if (!/^AIza/.test(k)) return '⚠️ مفتاح Gemini يبدأ عادةً بـ AIza. ' + tail;
      if (k.length !== 39) return '⚠️ مفتاح Gemini طوله عادةً 39 حرفاً، والمنسوخ ' + k.length + '. يبدو أنه نُسخ ناقصاً أو زائداً. ' + tail;
      return '✓ شكل المفتاح صحيح. ' + tail;
    }
    if (/^AIza/.test(k)) return '⚠️ هذا مفتاح Gemini وليس Claude، ضعه في الخانة الأولى. ' + tail;
    if (!/^sk-ant-/.test(k)) return '⚠️ مفتاح Claude يبدأ بـ sk-ant-api. ' + tail;
    if (k.length < 90) return '⚠️ مفتاح Claude أطول من 100 حرف عادةً، والمنسوخ ' + k.length + '. يبدو أنه نُسخ ناقصاً. ' + tail;
    return '✓ شكل المفتاح صحيح. ' + tail;
  }

  function needKey(which) {
    const s = settings();
    const k = cleanKey(which === 'gemini' ? s.geminiKey : s.claudeKey);
    if (!k) throw new AIError(which === 'gemini' ? 'أضف مفتاح Gemini من الإعدادات أولاً.' : 'أضف مفتاح Claude من الإعدادات أولاً.', 0);
    return k;
  }

  /** طلب Gemini عام. parts: [{text}|{file_data}|{inline_data}] */
  async function gemini(parts, opts = {}) {
    const key = needKey('gemini');
    const models = opts.models || list(settings().analysisModels);
    return withModels(models, async (model) => {
      const body = {
        contents: [{ role: 'user', parts }],
        generationConfig: Object.assign({ temperature: opts.temperature ?? 0.3 }, opts.json ? { responseMimeType: 'application/json', maxOutputTokens: 32768 } : {}, opts.generationConfig || {})
      };
      if (opts.system) body.systemInstruction = { parts: [{ text: opts.system }] };
      const j = await postJSON(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, { 'x-goog-api-key': key }, body, 'Gemini', opts.timeoutMs);
      const cand = j.candidates && j.candidates[0];
      if (!cand || !cand.content) throw new AIError('Gemini لم يُرجع نتيجة: ' + JSON.stringify(j.promptFeedback || j).slice(0, 200), 0);
      return { model, parts: cand.content.parts || [], text: (cand.content.parts || []).map(p => p.text || '').join('') };
    }, opts.log);
  }

  async function geminiJSON(parts, opts = {}) {
    const r = await gemini(parts, Object.assign({ json: true }, opts));
    return parseJSON(r.text);
  }

  /** يقرأ ردّ Claude المتدفق (SSE) بعد اكتماله */
  function parseSSE(body) {
    let text = '', stop = null, err = null;
    String(body).split('\n').forEach(line => {
      if (!line.startsWith('data:')) return;
      let ev; try { ev = JSON.parse(line.slice(5).trim()); } catch (e) { return; }
      if (ev.type === 'content_block_delta' && ev.delta && ev.delta.type === 'text_delta') text += ev.delta.text;
      else if (ev.type === 'message_delta' && ev.delta) stop = ev.delta.stop_reason || stop;
      else if (ev.type === 'error') err = ev.error;
    });
    if (err && !text) throw new AIError('Claude: ' + (err.message || err.type), err.type === 'overloaded_error' ? 529 : 500);
    return { text, stop };
  }

  async function claudeCall(key, model, system, messages, maxTokens) {
    const r = await Bridge.http({
      method: 'POST', url: 'https://api.anthropic.com/v1/messages', timeoutMs: 1800000,
      headers: { 'content-type': 'application/json', 'x-api-key': key, 'anthropic-version': '2023-06-01' },
      body: JSON.stringify({ model, max_tokens: maxTokens, system, messages, stream: true })
    });
    if (r.status < 200 || r.status >= 300) throw new AIError(explain(r.status, r.body, 'Claude'), r.status);
    return parseSSE(r.body);
  }

  /** Claude: messages API (متدفق لتحمّل الردود الطويلة) */
  async function claude(system, userContent, opts = {}) {
    const key = needKey('claude');
    const s = settings();
    const models = opts.models || [opts.coder ? s.coderModel : s.writerModel, 'claude-sonnet-5-5', 'claude-opus-5-5'].filter((v, i, a) => v && a.indexOf(v) === i);
    const maxT = opts.maxTokens || 8000;
    return withModels(models, async (model) => {
      let { text, stop } = await claudeCall(key, model, system, [{ role: 'user', content: userContent }], maxT);
      // أكمل إن انقطع الرد بسبب الطول (مرتين كحد أقصى)
      for (let k = 0; k < 2 && stop === 'max_tokens'; k++) {
        const more = await claudeCall(key, model, system, [{ role: 'user', content: userContent }, { role: 'assistant', content: text }], maxT);
        text += more.text; stop = more.stop;
      }
      if (!text) throw new AIError('Claude أعاد رداً فارغاً', 500);
      return text;
    }, opts.log);
  }

  async function claudeJSON(system, userContent, opts = {}) {
    const t = await claude(system + '\n\nأجب بكائن JSON صالح فقط، دون أي نص قبله أو بعده.', userContent, opts);
    return parseJSON(t);
  }

  function parseJSON(t) {
    t = String(t || '').trim();
    t = t.replace(/^```(?:json)?\s*/i, '').replace(/```\s*$/, '');
    try { return JSON.parse(t); } catch (e) {}
    const a = t.indexOf('{'), b = t.lastIndexOf('}');
    if (a >= 0 && b > a) {
      const s = t.slice(a, b + 1);
      try { return JSON.parse(s); } catch (e) {
        // إصلاح فواصل زائدة
        try { return JSON.parse(s.replace(/,\s*([}\]])/g, '$1')); } catch (e2) {}
      }
    }
    throw new Error('تعذرت قراءة نتيجة الذكاء الاصطناعي (JSON غير صالح)');
  }

  /** OpenRouter: مفتاح واحد يصل إلى نماذج شركات كثيرة (GPT و Grok و Qwen وغيرها) */
  function openrouterKey() {
    const k = cleanKey(settings().openrouterKey);
    if (!k) throw new AIError('أضف مفتاح OpenRouter من الإعدادات أولاً.', 0);
    return k;
  }

  /** أحدث نموذج يرى الصور من كل شركة، دون النماذج باهظة الثمن */
  function pickRivals(models, providers) {
    return providers.map(p => models
      .filter(m => m.id.startsWith(p + '/') && !m.id.includes(':') && ((m.architecture || {}).input_modalities || []).includes('image') && ((m.architecture || {}).output_modalities || ['text']).join() === 'text'
        && m.pricing && +m.pricing.prompt >= 0 && +m.pricing.prompt <= 6e-6 && +m.pricing.completion <= 3e-5)
      .sort((a, b) => b.created - a.created)[0]).filter(Boolean).map(m => m.id);
  }
  async function rivalModels() {
    const r = await Bridge.http({ url: 'https://openrouter.ai/api/v1/models', timeoutMs: 60000 });
    if (r.status !== 200) throw new AIError(explain(r.status, r.body, 'OpenRouter'), r.status);
    return pickRivals(JSON.parse(r.body).data || [], list(settings().rivalProviders));
  }
  async function openrouterJSON(model, images, prompt) {
    const content = images.map(d => ({ type: 'image_url', image_url: { url: 'data:image/jpeg;base64,' + d } })).concat({ type: 'text', text: prompt });
    const j = await postJSON('https://openrouter.ai/api/v1/chat/completions', { authorization: 'Bearer ' + openrouterKey() }, { model, max_tokens: 16000, messages: [{ role: 'user', content }] }, 'OpenRouter', 900000);
    const c = j.choices && j.choices[0];
    if (!c) throw new AIError('OpenRouter: ' + ((j.error && j.error.message) || 'رد فارغ'), 0);
    return parseJSON(c.message.content);
  }

  /** توليد صورة مشهد. تعيد dataURL أو null */
  async function image(prompt, aspect, log) {
    const s = settings();
    if (!s.aiImages) return null;
    try {
      const r = await gemini([{ text: prompt }], {
        models: list(s.imageModels),
        generationConfig: { responseModalities: ['TEXT', 'IMAGE'], imageConfig: { aspectRatio: aspect } },
        log
      });
      const p = r.parts.find(p => p.inlineData || p.inline_data);
      if (!p) return null;
      const d = p.inlineData || p.inline_data;
      return `data:${d.mimeType || d.mime_type || 'image/png'};base64,${d.data}`;
    } catch (e) {
      log && log('تعذر توليد صورة، سأستخدم خلفية مرسومة: ' + e.message);
      return null;
    }
  }

  /** تحويل نص إلى كلام. تعيد Float32Array عند 24000Hz */
  async function tts(text, voiceName, styleHint, log) {
    const s = settings();
    const prompt = styleHint ? `${styleHint}:\n${text}` : text;
    const r = await gemini([{ text: prompt }], {
      models: list(s.ttsModels),
      generationConfig: { responseModalities: ['AUDIO'], speechConfig: { voiceConfig: { prebuiltVoiceConfig: { voiceName: voiceName || 'Charon' } } } },
      temperature: 1,
      log
    });
    const p = r.parts.find(p => p.inlineData || p.inline_data);
    if (!p) throw new Error('لم يُرجع نموذج الصوت أي صوت');
    const d = p.inlineData || p.inline_data;
    const bin = atob(d.data);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
    const mime = d.mimeType || d.mime_type || '';
    const rate = parseInt((mime.match(/rate=(\d+)/) || [])[1] || '24000', 10);
    const view = new DataView(bytes.buffer);
    const n = Math.floor(bytes.length / 2);
    const out = new Float32Array(n);
    for (let i = 0; i < n; i++) out[i] = view.getInt16(i * 2, true) / 32768;
    return { samples: out, rate };
  }

  const VOICES = {
    male: ['Charon:إخباري واضح', 'Orus:حازم', 'Fenrir:متحمس', 'Puck:مرح', 'Iapetus:صافٍ', 'Algieba:ناعم', 'Sadaltager:عارف هادئ', 'Achird:ودود', 'Schedar:متزن', 'Alnilam:حازم قوي', 'Rasalgethi:إخباري', 'Algenib:أجش', 'Enceladus:هامس', 'Umbriel:مسترخٍ', 'Sadachbia:حيوي', 'Zubenelgenubi:عفوي'],
    female: ['Kore:حازمة', 'Aoede:منسابة', 'Leda:شابة', 'Zephyr:مشرقة', 'Despina:ناعمة', 'Gacrux:ناضجة', 'Sulafat:دافئة', 'Vindemiatrix:لطيفة', 'Laomedeia:مرحة', 'Achernar:رقيقة', 'Autonoe:مشرقة', 'Callirrhoe:هادئة', 'Erinome:صافية', 'Pulcherrima:جريئة']
  };

  window.AI = { cleanKey, checkKey, settings, saveSettings, gemini, geminiJSON, claude, claudeJSON, parseJSON, rivalModels, pickRivals, openrouterJSON, image, tts, VOICES, sleep, list, DEFAULTS };
})();
