/* الجسر مع أندرويد: كل دالة تعيد Promise */
(function () {
  const pending = {};
  let seq = 0;
  window.__nativeCb = function (id, payload) {
    const p = pending[id];
    if (!p) return;
    delete pending[id];
    let data;
    try { data = JSON.parse(payload); } catch (e) { data = { raw: payload }; }
    if (data && data.error) p.reject(new Error(data.error));
    else p.resolve(data);
  };
  window.__nativeProgress = function (id, pct) {
    const p = pending[id];
    if (p && p.onProgress) p.onProgress(pct);
  };
  function call(fn, args, onProgress) {
    return new Promise((resolve, reject) => {
      const id = 'cb' + (++seq) + '_' + Date.now();
      pending[id] = { resolve, reject, onProgress };
      try { fn(id, ...args); } catch (e) { delete pending[id]; reject(e); }
    });
  }

  const hasNative = typeof window.Native !== 'undefined';
  const N = window.Native;

  // ذاكرة بديلة عند الاختبار خارج الهاتف
  const mem = {};

  window.Bridge = {
    isNative: hasNative,
    http(req) {
      if (hasNative) return call((id) => N.http(id, JSON.stringify(req)), []);
      return fetch(req.url, { method: req.method || 'GET', headers: req.headers, body: req.body })
        .then(async r => ({ status: r.status, body: await r.text(), headers: Object.fromEntries(r.headers.entries()) }));
    },
    pickFile(mime) {
      if (hasNative) return call((id) => N.pickFile(id, mime || '*/*'), []);
      return new Promise((resolve) => {
        const inp = document.createElement('input');
        inp.type = 'file'; inp.accept = mime || '*/*';
        inp.onchange = () => {
          const f = inp.files[0];
          if (!f) return resolve({ cancelled: true });
          const url = URL.createObjectURL(f);
          mem['file:' + url] = f;
          resolve({ token: url, url, name: f.name, size: f.size, mime: f.type });
        };
        inp.click();
      });
    },
    /** يفتح المتصفح الداخلي ويلتقط الفيديو (page=false) أو محتوى الصفحة (page=true) */
    openSocial(url, page) {
      if (hasNative) return call((id) => N.openSocial(id, url, !!page), []);
      return Promise.reject(new Error('فتح روابط التواصل يعمل داخل تطبيق الهاتف فقط'));
    },
    checkUpdate() { return hasNative ? call((id) => N.checkUpdate(id), []) : Promise.resolve({ ready: false }); },
    installUpdate() { return call((id) => N.installUpdate(id), []); },
    scheduleDaily(ask) { if (hasNative) N.scheduleDaily(!!ask); },
    geminiUpload(apiKey, token, mime, onProgress) {
      if (hasNative) return call((id) => N.geminiUpload(id, apiKey, token, mime), [], onProgress);
      return Promise.reject(new Error('رفع الملفات يعمل داخل تطبيق الهاتف فقط'));
    },
    async writeFileFromBlob(name, blob, onProgress) {
      if (!hasNative) {
        const url = URL.createObjectURL(blob);
        mem['file:' + url] = blob;
        return { token: url, url, size: blob.size };
      }
      const id = N.writeBegin(name);
      if (!id) throw new Error('تعذر إنشاء الملف');
      const CH = 768 * 1024;
      for (let off = 0; off < blob.size; off += CH) {
        const part = blob.slice(off, off + CH);
        const b64 = await new Promise((res, rej) => {
          const fr = new FileReader();
          fr.onload = () => res(String(fr.result).split(',')[1] || '');
          fr.onerror = rej;
          fr.readAsDataURL(part);
        });
        if (!N.writeChunk(id, b64)) throw new Error('فشلت كتابة الملف');
        onProgress && onProgress(Math.min(100, Math.round((off + CH) * 100 / blob.size)));
      }
      const r = JSON.parse(N.writeEnd(id));
      if (r.error) throw new Error(r.error);
      return r;
    },
    exportToDownloads(token, name, mime) {
      if (hasNative) return call((id) => N.exportToDownloads(id, token, name, mime), []);
      const a = document.createElement('a'); a.href = token; a.download = name; a.click();
      return Promise.resolve({ ok: true, where: name });
    },
    readBase64(token) {
      if (hasNative) return call((id) => N.readBase64(id, token), []);
      const f = mem['file:' + token];
      return new Promise((res) => { const fr = new FileReader(); fr.onload = () => res({ data: String(fr.result).split(',')[1] }); fr.readAsDataURL(f); });
    },
    deleteFile(token) { if (hasNative) return N.deleteFile(token); return true; },
    save(key, obj) {
      const s = JSON.stringify(obj);
      if (hasNative) return N.saveData(key, s);
      try { localStorage.setItem('d_' + key, s); } catch (e) { mem[key] = s; }
      return true;
    },
    load(key, def) {
      let s = null;
      if (hasNative) s = N.loadData(key);
      else { try { s = localStorage.getItem('d_' + key); } catch (e) { s = mem[key] || null; } }
      if (s == null) return def;
      try { return JSON.parse(s); } catch (e) { return def; }
    },
    list(prefix) {
      if (hasNative) { try { return JSON.parse(N.listData(prefix)); } catch (e) { return []; } }
      const out = [];
      try { for (let i = 0; i < localStorage.length; i++) { const k = localStorage.key(i); if (k.startsWith('d_' + prefix)) out.push(k.slice(2)); } } catch (e) {}
      return out;
    },
    remove(key) {
      if (hasNative) return N.deleteData(key);
      try { localStorage.removeItem('d_' + key); } catch (e) {}
      return true;
    },
    toast(m) { if (hasNative) N.toast(m); else console.log('TOAST', m); },
    keepScreenOn(on) { if (hasNative) N.keepScreenOn(!!on); },
    vibrate(ms) { if (hasNative) N.vibrate(ms || 30); else if (navigator.vibrate) navigator.vibrate(ms || 30); },
    version() { return hasNative ? N.appVersion() : 'web'; }
  };
})();
