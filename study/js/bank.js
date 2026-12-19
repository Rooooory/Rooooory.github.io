/* ==========================================================================
   bank.js — 题库加载：每章题库 = 仓库里的一个独立文档
     清单：exercises/manifest.json（记录各章路径、updatedAt、题量）
     章节：exercises/<科目>/<两位章号>.json
           { course, courseName, chapter, chapterTitle, updatedAt, sources,
             examples: [...], homework: [...], exam: [...] }
   读：站点与题库同源，直接 fetch 相对路径（不占 GitHub API 额度、不依赖 raw 域名）。
       打开时先取清单，再只拉 updatedAt 变了的章节；其余用 localStorage 缓存。
       题库由 scripts/sync-exercises.mjs 每周自动生成；拉取失败时退回站点内置种子题。
   ========================================================================== */
(function (global) {
  'use strict';

  var CACHE_KEY = 'wb408.bank.cache.v1';
  var MANIFEST_URL = 'exercises/manifest.json';

  function readJson(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }
  function writeJson(key, val) {
    try { global.localStorage.setItem(key, JSON.stringify(val)); return true; } catch (e) { return false; }
  }

  var cache = (function () {
    var c = readJson(CACHE_KEY, {});
    return { docs: c && c.docs && typeof c.docs === 'object' ? c.docs : {} };
  })();

  var state = { status: 'idle', error: '', updatedAt: '' };
  var manifest = null;
  var docs = {};                 // 章节 key -> { examples, homework, exam, updatedAt }
  var applyFn = null;
  var listeners = [];

  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  function emit() {
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](); } catch (e) {}
    }
  }
  function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }

  function cleanList(arr) {
    if (!Array.isArray(arr)) return [];
    return arr.filter(function (q) {
      return q && typeof q === 'object' && q.type && q.stem != null && q.stem !== '';
    });
  }

  function parseDoc(txt) {
    var j;
    try { j = JSON.parse(txt); } catch (e) { return null; }
    if (!j || typeof j !== 'object' || Array.isArray(j)) return null;
    return {
      examples: cleanList(j.examples),
      homework: cleanList(j.homework),
      exam: cleanList(j.exam),
      updatedAt: j.updatedAt || ''
    };
  }

  function totalsOf(m, docMap) {
    var t = { chapters: 0, examples: 0, homework: 0, exam: 0 };
    var chapters = (m && m.chapters) || {};
    Object.keys(chapters).forEach(function (k) {
      var d = docMap[k];
      if (!d) return;
      t.chapters++;
      t.examples += d.examples.length;
      t.homework += d.homework.length;
      t.exam += d.exam.length;
    });
    return t;
  }

  function fmtDate(iso) {
    var s = String(iso || '');
    return s.length >= 10 ? s.slice(0, 10) : s;
  }

  function statusText() {
    if (state.status === 'loading') return '题库：正在从仓库加载…';
    if (state.status === 'ready') {
      var t = totalsOf(manifest, docs);
      var txt = '题库：仓库 ' + t.chapters + ' 章 · 例题 ' + t.examples + ' · 课后 ' + t.homework + ' · 真题 ' + t.exam;
      if (state.updatedAt) txt += ' · 更新于 ' + fmtDate(state.updatedAt);
      return txt;
    }
    if (state.status === 'error') return '题库：仓库题库暂未加载（' + (state.error || '网络错误') + '），当前显示内置种子题与本机缓存';
    return '题库：内置种子题';
  }

  function toChapterKey(path) {
    var m = /^exercises\/(ds|co|os|cn)\/(\d{1,2})\.json$/i.exec(path || '');
    if (!m) return null;
    return m[1].toLowerCase() + String(parseInt(m[2], 10));
  }

  function fetchManifest() {
    return fetch(MANIFEST_URL + '?t=' + Date.now(), { cache: 'no-store' }).then(function (res) {
      if (!res.ok) throw new Error('清单 HTTP ' + res.status);
      return res.json();
    });
  }

  function load() {
    state.status = 'loading';
    state.error = '';
    emit();
    if (typeof global.fetch !== 'function') {
      state.status = 'error';
      state.error = '浏览器不支持 fetch';
      emit();
      return Promise.resolve(false);
    }

    return fetchManifest().then(function (m) {
      if (!m || !m.chapters || typeof m.chapters !== 'object') throw new Error('清单格式错误');
      manifest = m;
      state.updatedAt = m.updatedAt || '';
      var keys = Object.keys(m.chapters);
      var nextDocs = {};
      var jobs = keys.map(function (key) {
        var info = m.chapters[key] || {};
        var p = info.path || '';
        var ck = toChapterKey(p) || key;
        var hit = cache.docs[p];
        if (hit && hit.v === (info.updatedAt || '') && hit.doc) {
          nextDocs[ck] = hit.doc;
          return null;
        }
        return fetch(p.split('/').map(encodeURIComponent).join('/') + '?v=' + encodeURIComponent(info.updatedAt || ''),
          { cache: 'no-store' })
          .then(function (res) {
            if (!res.ok) throw new Error(p + ' HTTP ' + res.status);
            return res.text();
          })
          .then(function (txt) {
            var doc = parseDoc(txt);
            if (!doc) throw new Error(p + ' 解析失败');
            nextDocs[ck] = doc;
            cache.docs[p] = { v: info.updatedAt || '', doc: doc };
          });
      });
      return Promise.all(jobs).then(function () {
        docs = nextDocs;
        writeJson(CACHE_KEY, cache);
        state.status = 'ready';
        if (applyFn) applyFn(clone(docs), manifest);
        emit();
        return true;
      });
    }).catch(function (err) {
      state.status = 'error';
      state.error = (err && err.message) || '网络错误';
      // 用缓存里的仓库题库兜底
      if (applyFn && Object.keys(docs).length) applyFn(clone(docs), manifest);
      emit();
      return false;
    });
  }

  global.WB = global.WB || {};
  global.WB.Bank = {
    init: function (fn) { applyFn = fn; },
    onChange: onChange,
    load: load,
    statusText: statusText,
    state: function () { return { status: state.status, error: state.error, updatedAt: state.updatedAt }; },
    chapterDoc: function (key) { return docs[key] || null; }
  };
})(window);
