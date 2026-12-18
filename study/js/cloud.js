/* ==========================================================================
   cloud.js — 云端笔记：每一章笔记 = 仓库里的一个独立文档
     路径：notes/<科目>/<两位章号>.json   例：notes/ds/01.json、notes/co/07.json
     内容：{ course, courseName, chapter, chapterTitle, updatedAt, blocks: [...] }
   读：打开页面时用 Git Tree API 列出 notes/ 下已有文档（带 sha），
       只拉取新增/变更的文档并回显到笔记页（公开仓库，无需 Token）
   写：在页面里改笔记后，用 Contents API 把该章文档提交回仓库（需要 Token）
   Token：只存在浏览器 localStorage（wb408.gh.v1），不会提交到仓库
   ========================================================================== */
(function (global) {
  'use strict';

  var Store = global.WB && global.WB.Store;
  var CFG_KEY = 'wb408.gh.v1';
  var CACHE_KEY = 'wb408.notes.cache.v1';
  var DEFAULTS = { owner: 'Rooooory', repo: 'Rooooory.github.io', branch: 'main', dir: 'notes' };
  var NOTE_PATH_RE = /^notes\/(ds|co|os|cn)\/(\d{1,2})\.json$/i;

  function readJson(key, fallback) {
    try {
      var raw = global.localStorage.getItem(key);
      if (!raw) return fallback;
      var v = JSON.parse(raw);
      return v == null ? fallback : v;
    } catch (e) { return fallback; }
  }
  function writeJson(key, val) {
    try { global.localStorage.setItem(key, JSON.stringify(val)); } catch (e) {}
  }

  var cfg = (function () {
    var c = {}, saved = readJson(CFG_KEY, {});
    for (var k in DEFAULTS) c[k] = DEFAULTS[k];
    c.token = '';
    if (saved && typeof saved === 'object') {
      for (var k2 in c) if (typeof saved[k2] === 'string') c[k2] = saved[k2];
    }
    return c;
  })();

  // 仓库笔记缓存：paths = { 文件路径: blob sha }，chapters = { 章节key: Block[] }（最近一次从仓库读到的内容）
  var cache = (function () {
    var c = readJson(CACHE_KEY, {});
    return {
      paths: c && c.paths && typeof c.paths === 'object' ? c.paths : {},
      chapters: c && c.chapters && typeof c.chapters === 'object' ? c.chapters : {}
    };
  })();

  var state = { status: 'idle', error: '', errorCode: 0, lastSyncAt: 0 };
  var metaMap = {};          // 章节 key -> { key, course, courseName, num, title }，由 app.js 注入
  var listeners = [];
  var queue = Promise.resolve();
  var modalEl = null;
  var modalOpen = false;
  var waiting = false;

  function saveCfg() { writeJson(CFG_KEY, cfg); }
  function saveCache() { writeJson(CACHE_KEY, cache); }
  function isConnected() { return !!cfg.token; }
  function clone(o) { return JSON.parse(JSON.stringify(o)); }

  /* -------------------------------------------------- 路径与仓库 API */
  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function pathFor(key) {
    var m = metaMap[key] || {};
    var course = m.course || key.slice(0, 2);
    var num = m.num || parseInt(key.slice(2), 10) || 1;
    return cfg.dir + '/' + course + '/' + pad2(num) + '.json';
  }
  function keyForPath(path) {
    var m = NOTE_PATH_RE.exec(path);
    if (!m) return null;
    return m[1].toLowerCase() + String(parseInt(m[2], 10));
  }
  function apiBase() { return 'https://api.github.com/repos/' + cfg.owner + '/' + cfg.repo; }
  function treeUrl() {
    return apiBase() + '/git/trees/' + encodeURIComponent(cfg.branch) + '?recursive=1&t=' + Date.now();
  }
  function fileApiUrl(path) {
    return apiBase() + '/contents/' + path.split('/').map(encodeURIComponent).join('/');
  }
  function rawUrl(path) {
    return 'https://raw.githubusercontent.com/' + cfg.owner + '/' + cfg.repo + '/' +
      encodeURIComponent(cfg.branch) + '/' + path.split('/').map(encodeURIComponent).join('/') + '?t=' + Date.now();
  }
  function authHeaders(extra) {
    var h = { 'Accept': 'application/vnd.github+json', 'Authorization': 'Bearer ' + cfg.token };
    if (extra) for (var k in extra) h[k] = extra[k];
    return h;
  }
  function readHeaders() {
    return cfg.token ? authHeaders() : { 'Accept': 'application/vnd.github+json' };
  }

  /* -------------------------------------------------- base64 <-> UTF-8 */
  function textToB64(str) {
    var bytes;
    if (global.TextEncoder) bytes = new global.TextEncoder().encode(str);
    else {
      var utf8 = unescape(encodeURIComponent(str));
      bytes = new Uint8Array(utf8.length);
      for (var i = 0; i < utf8.length; i++) bytes[i] = utf8.charCodeAt(i);
    }
    var bin = '', chunk = 0x8000;
    for (var j = 0; j < bytes.length; j += chunk) {
      bin += String.fromCharCode.apply(null, bytes.subarray(j, j + chunk));
    }
    return btoa(bin);
  }

  function httpErr(status, body) {
    if (status === 401) return 'Token 无效或已过期（401）';
    if (status === 403) return 'Token 没有写入权限（403），请确认 Contents 为 Read and write';
    if (status === 404) return '找不到仓库、分支或文件（404）';
    if (status === 409) return '仓库文件刚被别处修改（409）';
    if (status === 422) return '仓库文件状态不一致（422）';
    var extra = '';
    try { extra = body ? ' · ' + String(body).slice(0, 120) : ''; } catch (e) {}
    return 'GitHub 请求失败（HTTP ' + status + '）' + extra;
  }

  function fmtTime(ts) {
    if (!ts) return '';
    var d = new Date(ts);
    return pad2(d.getHours()) + ':' + pad2(d.getMinutes());
  }

  /* -------------------------------------------------- 解析仓库文档 */
  function parseNoteFile(txt) {
    var data;
    try { data = JSON.parse(txt); } catch (e) { return null; }
    var blocks = null;
    if (Array.isArray(data)) blocks = data;
    else if (data && Array.isArray(data.blocks)) blocks = data.blocks;
    if (!blocks) return null;
    return blocks.filter(function (b) {
      return b && typeof b === 'object' && (b.content != null || b.title != null);
    }).map(function (b, i) {
      return {
        id: String(b.id || ('b' + (i + 1))),
        type: b.type || 'knowledge',
        title: String(b.title || ''),
        content: String(b.content || '')
      };
    });
  }

  function buildDoc(key, blocks) {
    var m = metaMap[key] || {};
    return {
      course: m.course || key.slice(0, 2),
      courseName: m.courseName || '',
      chapter: m.num || parseInt(key.slice(2), 10) || 1,
      chapterTitle: m.title || '',
      updatedAt: new Date().toISOString(),
      blocks: blocks
    };
  }

  /* -------------------------------------------------- 事件 */
  function emit() {
    paintCloudBtn();
    renderModal();
    for (var i = 0; i < listeners.length; i++) {
      try { listeners[i](); } catch (e) {}
    }
  }
  function onChange(fn) { if (typeof fn === 'function') listeners.push(fn); }

  function remoteCount() { return Object.keys(cache.chapters).length; }

  function pendingKeys() {
    var out = [];
    var keys = Store ? Store.noteKeys() : [];
    keys.forEach(function (k) {
      if (!Object.prototype.hasOwnProperty.call(cache.chapters, k)) out.push(k);
    });
    return out;
  }

  function statusText() {
    if (!cfg.token) {
      if (state.status === 'loading') return '正在读取 GitHub 仓库…';
      if (state.status === 'error') return (state.error ? state.error + ' · ' : '') + '当前显示本机记录';
      if (remoteCount()) return '已从仓库读取 ' + remoteCount() + ' 章 · 仅可读取，写入需连接 GitHub';
      return '仅存本机 · 点右上角「云端」连接 GitHub';
    }
    if (state.status === 'loading') return '正在读取 GitHub 仓库…';
    if (state.status === 'saving') return '正在写入 GitHub…';
    if (state.status === 'error') return 'GitHub 异常：' + (state.error || '未知错误');
    if (state.status === 'saved') return '已写入 GitHub · ' + fmtTime(state.lastSyncAt);
    if (state.lastSyncAt) return '已连接 GitHub · 上次同步 ' + fmtTime(state.lastSyncAt);
    return '已连接 GitHub';
  }

  /* -------------------------------------------------- 读：列出 notes/ 下所有章节文档并拉取变更 */
  function fetchTreePaths() {
    return fetch(treeUrl(), { headers: readHeaders(), cache: 'no-store' }).then(function (res) {
      if (res.status === 404) {
        var e404 = new Error('找不到仓库或分支 ' + cfg.branch + '（404）');
        e404.status = 404;
        throw e404;
      }
      if (!res.ok) {
        return res.text().then(function (t) {
          var e = new Error(httpErr(res.status, t));
          e.status = res.status;
          throw e;
        });
      }
      return res.json().then(function (json) {
        var paths = {};
        var list = (json && json.tree) || [];
        list.forEach(function (item) {
          if (item && item.type === 'blob' && NOTE_PATH_RE.test(item.path)) {
            paths[item.path] = item.sha;
          }
        });
        return paths;
      });
    });
  }

  function load() {
    state.status = 'loading';
    state.error = '';
    state.errorCode = 0;
    emit();

    return fetchTreePaths().then(function (paths) {
      var toFetch = Object.keys(paths).filter(function (p) { return cache.paths[p] !== paths[p]; });
      var removedKeys = [];
      // 远程已删除的章节文档：本机缓存过的相应章节一并移除（其他设备“恢复默认”）
      Object.keys(cache.paths).forEach(function (p) {
        if (Object.prototype.hasOwnProperty.call(paths, p)) return;
        var k = keyForPath(p);
        if (k && Object.prototype.hasOwnProperty.call(cache.chapters, k)) {
          delete cache.chapters[k];
          removedKeys.push(k);
        }
      });

      return Promise.all(toFetch.map(function (p) {
        return fetch(rawUrl(p), { cache: 'no-store' }).then(function (res) {
          if (res.status === 404) return null; // 刚被删，忽略
          if (!res.ok) {
            var e = new Error('读取 ' + p + ' 失败（HTTP ' + res.status + '）');
            e.status = res.status;
            throw e;
          }
          return res.text().then(function (txt) {
            var blocks = parseNoteFile(txt);
            var k = keyForPath(p);
            if (!k) return;
            if (blocks) {
              cache.chapters[k] = blocks;
            } else {
              delete cache.chapters[k];
              removedKeys.push(k);
            }
            cache.paths[p] = paths[p];
          });
        });
      })).then(function () {
        cache.paths = paths; // 与仓库保持一致
        saveCache();
        Store.applyRemote(cache.chapters, removedKeys);
        state.status = 'ready';
        state.lastSyncAt = Date.now();
        emit();
        return true;
      });
    }).catch(function (err) {
      state.status = 'error';
      state.error = (err && err.message) || '网络错误';
      state.errorCode = (err && err.status) || 0;
      // 读取失败时退回上次缓存的仓库笔记，至少能看
      if (remoteCount() && Store) Store.applyRemote(cache.chapters, []);
      emit();
      return false;
    });
  }

  /* -------------------------------------------------- 写：提交 / 删除单章文档 */
  function refreshPathSha(path) {
    return fetch(fileApiUrl(path) + '?ref=' + encodeURIComponent(cfg.branch) + '&t=' + Date.now(), {
      headers: authHeaders(),
      cache: 'no-store'
    }).then(function (res) {
      if (res.status === 404) { delete cache.paths[path]; saveCache(); return null; }
      if (!res.ok) return res.text().then(function (t) {
        var e = new Error(httpErr(res.status, t)); e.status = res.status; throw e;
      });
      return res.json().then(function (json) {
        if (json && json.sha) { cache.paths[path] = json.sha; saveCache(); }
        return cache.paths[path] || null;
      });
    });
  }

  function doPushFile(path, key, blocks, attempt, message) {
    state.status = 'saving';
    state.error = '';
    state.errorCode = 0;
    emit();

    var doc = buildDoc(key, blocks);
    var body = {
      message: message,
      content: textToB64(JSON.stringify(doc, null, 2) + '\n'),
      branch: cfg.branch
    };
    if (cache.paths[path]) body.sha = cache.paths[path];

    return fetch(fileApiUrl(path), {
      method: 'PUT',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify(body)
    }).then(function (res) {
      if (res.ok) return res.json();
      return res.text().then(function (t) {
        var e = new Error(httpErr(res.status, t));
        e.status = res.status;
        throw e;
      });
    }).then(function (json) {
      if (json && json.content && json.content.sha) cache.paths[path] = json.content.sha;
      cache.chapters[key] = blocks;
      saveCache();
      state.status = 'saved';
      state.lastSyncAt = Date.now();
      emit();
      return true;
    }).catch(function (err) {
      // 文档在别处被改过（sha 不一致）：取最新 sha 后重试一次
      if ((err.status === 409 || err.status === 422) && attempt < 1 && cfg.token) {
        return refreshPathSha(path).then(function () {
          return doPushFile(path, key, blocks, attempt + 1, message);
        });
      }
      state.status = 'error';
      state.error = (err && err.message) || '写入失败';
      state.errorCode = (err && err.status) || 0;
      emit();
      return false;
    });
  }

  function pushDoc(key) {
    if (!cfg.token) return Promise.resolve(false);
    var blocks = Store.getChapter(key);
    if (!blocks) return Promise.resolve(false);
    var path = pathFor(key);
    var label = (metaMap[key] && metaMap[key].title ? ' · ' + metaMap[key].title : '');
    var message = 'notes: update ' + key + label;
    queue = queue.then(function () { return doPushFile(path, key, blocks, 0, message); },
                       function () { return doPushFile(path, key, blocks, 0, message); });
    return queue;
  }

  /** 某章笔记保存后调用：把这一章的文档写入仓库 */
  function pushChapter(key) { return pushDoc(key); }

  function doDeleteFile(path, key, attempt) {
    state.status = 'saving';
    state.error = '';
    state.errorCode = 0;
    emit();
    var sha = cache.paths[path];
    if (!sha) {
      delete cache.chapters[key];
      saveCache();
      state.status = 'saved';
      state.lastSyncAt = Date.now();
      emit();
      return Promise.resolve(true);
    }
    return fetch(fileApiUrl(path), {
      method: 'DELETE',
      headers: authHeaders({ 'Content-Type': 'application/json' }),
      body: JSON.stringify({ message: 'notes: reset ' + key, sha: sha, branch: cfg.branch })
    }).then(function (res) {
      if (res.ok || res.status === 404) return true;
      return res.text().then(function (t) {
        var e = new Error(httpErr(res.status, t));
        e.status = res.status;
        throw e;
      });
    }).then(function () {
      delete cache.paths[path];
      delete cache.chapters[key];
      saveCache();
      state.status = 'saved';
      state.lastSyncAt = Date.now();
      emit();
      return true;
    }).catch(function (err) {
      if ((err.status === 409 || err.status === 422) && attempt < 1 && cfg.token) {
        return refreshPathSha(path).then(function () {
          return doDeleteFile(path, key, attempt + 1);
        });
      }
      state.status = 'error';
      state.error = (err && err.message) || '删除失败';
      state.errorCode = (err && err.status) || 0;
      emit();
      return false;
    });
  }

  /** 某章“恢复默认”后调用：从仓库删除该章文档 */
  function resetChapter(key) {
    if (!cfg.token) return Promise.resolve(false);
    var path = pathFor(key);
    queue = queue.then(function () { return doDeleteFile(path, key, 0); },
                       function () { return doDeleteFile(path, key, 0); });
    return queue;
  }

  /** 把仅在本机、仓库里还没有的章节逐章推上去 */
  function pushAll() {
    if (!cfg.token) return Promise.resolve(false);
    var keys = pendingKeys();
    if (!keys.length) return Promise.resolve(true);
    var p = Promise.resolve(true);
    keys.forEach(function (k) {
      p = p.then(function (ok) { if (ok === false) return false; return pushChapter(k); });
    });
    return p;
  }

  function disconnect() {
    cfg.token = '';
    saveCfg();
    state.status = 'idle';
    state.error = '';
    state.errorCode = 0;
    emit();
  }

  function connect(token) {
    cfg.token = token;
    saveCfg();
    return load().then(function (ok) {
      if (ok) {
        if (pendingKeys().length) return pushAll();
        return true;
      }
      if (state.errorCode === 401 || state.errorCode === 403) {
        cfg.token = '';
        saveCfg();
        emit();
        return false;
      }
      return false;
    });
  }

  /* -------------------------------------------------- UI：导航按钮 + 弹窗 */
  function paintCloudBtn() {
    var btn = document.getElementById('cloud-btn');
    if (!btn) return;
    btn.classList.toggle('on', isConnected());
    btn.classList.toggle('err', isConnected() && state.status === 'error');
    btn.setAttribute('title', isConnected()
      ? '云端笔记：已连接 ' + cfg.owner + '/' + cfg.repo + '（' + statusText() + '）'
      : '云端笔记：连接 GitHub 仓库，把每章笔记保存为仓库文档');
  }

  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c];
    });
  }

  function ensureModal() {
    if (modalEl) return;
    modalEl = document.createElement('div');
    modalEl.className = 'cloud-mask';
    modalEl.hidden = true;
    modalEl.innerHTML = '<div class="cloud-dialog" role="dialog" aria-modal="true" aria-labelledby="cloud-title">' +
      '<header class="cloud-head"><h2 id="cloud-title">☁ 云端笔记 · GitHub 同步</h2>' +
      '<button type="button" class="icon-btn" data-cloud="close" aria-label="关闭">✕</button></header>' +
      '<div class="cloud-body" id="cloud-body"></div></div>';
    document.body.appendChild(modalEl);
    modalEl.addEventListener('click', function (e) {
      if (e.target === modalEl) { closeModal(); return; }
      var t = e.target.closest ? e.target.closest('[data-cloud]') : null;
      if (!t) return;
      handleAction(t.getAttribute('data-cloud'));
    });
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && modalOpen) closeModal();
    });
  }

  function bindBtn() {
    var btn = document.getElementById('cloud-btn');
    if (btn && !btn.getAttribute('data-cloud-bound')) {
      btn.setAttribute('data-cloud-bound', '1');
      btn.addEventListener('click', openModal);
    }
    paintCloudBtn();
  }

  function openModal() {
    ensureModal();
    modalOpen = true;
    modalEl.hidden = false;
    document.body.classList.add('cloud-open');
    renderModal();
  }

  function closeModal() {
    modalOpen = false;
    if (modalEl) modalEl.hidden = true;
    document.body.classList.remove('cloud-open');
    bindBtn();
  }

  function handleAction(act) {
    if (act === 'close') { closeModal(); return; }
    if (act === 'connect') {
      var inp = document.getElementById('cloud-token');
      var token = inp ? inp.value.trim() : '';
      if (!token) { state.error = '请先粘贴 GitHub Token'; renderModal(); return; }
      if (!/^(github_pat_|ghp_|gho_|ghu_|ghs_)/.test(token)) {
        state.error = 'Token 格式不对：Fine-grained 以 github_pat_ 开头，Classic 以 ghp_ 开头';
        renderModal();
        return;
      }
      waiting = true;
      state.error = '';
      connect(token).then(function () {
        waiting = false;
        renderModal();
      });
      return;
    }
    if (act === 'reload') { load().then(function () { renderModal(); }); return; }
    if (act === 'push-all') { pushAll().then(function () { renderModal(); }); return; }
    if (act === 'disconnect') {
      if (!global.confirm('断开后笔记只保存在本机浏览器，不再写入 GitHub。确定断开？')) return;
      disconnect();
      renderModal();
      return;
    }
  }

  function remoteFileList() {
    var keys = Object.keys(cache.chapters);
    if (!keys.length) return '<p class="cloud-files-none">仓库里还没有章节笔记文档。</p>';
    return '<ul class="cloud-files">' + keys.sort().map(function (k) {
      var m = metaMap[k] || {};
      var label = m.courseName ? m.courseName + ' · 第' + m.num + '章 ' + (m.title || '') : k;
      return '<li><code>' + esc(pathFor(k)) + '</code><span>' + esc(label) + '</span></li>';
    }).join('') + '</ul>';
  }

  function renderModal() {
    if (!modalEl || !modalOpen) return;
    var body = document.getElementById('cloud-body');
    if (!body) return;
    var html = '';

    if (!cfg.token) {
      html += '<p class="cloud-lede">连上你的 GitHub 仓库后：<b>每一章笔记是仓库里的一个独立文档</b>，放在 <code>' + esc(cfg.dir) + '/<i>科目</i>/<i>章号</i>.json</code>（例如 <code>notes/ds/01.json</code>、<code>notes/co/07.json</code>）。' +
        '在页面里新增、编辑、排序、删除笔记块，都会自动提交该章文档；任何设备打开页面都会先从仓库读回再显示。</p>' +
        '<div class="cloud-repo">目标仓库：<b>' + esc(cfg.owner + '/' + cfg.repo) + '</b> · 分支 <code>' + esc(cfg.branch) + '</code></div>' +
        remoteFileList() +
        '<ol class="cloud-steps">' +
          '<li>打开 GitHub 的 <b>Fine-grained tokens</b> 页面，点 <b>Generate new token</b>。</li>' +
          '<li><b>Repository access</b> 选 <b>Only select repositories</b>，只勾 <code>' + esc(cfg.repo) + '</code>。</li>' +
          '<li><b>Permissions → Repository permissions → Contents</b> 选 <b>Read and write</b>。</li>' +
          '<li>生成后复制 <code>github_pat_…</code>，粘贴到下面，点“保存并连接”。</li>' +
        '</ol>' +
        '<div class="cloud-links">' +
          '<a href="https://github.com/settings/personal-access-tokens/new" target="_blank" rel="noopener">创建 Fine-grained token ↗</a>' +
          '<span>·</span>' +
          '<a href="https://github.com/settings/tokens/new?scopes=repo&description=408-notes-web" target="_blank" rel="noopener">或创建 Classic token（勾 repo）↗</a>' +
        '</div>' +
        '<label class="cloud-field">GitHub Token' +
          '<input type="password" id="cloud-token" placeholder="github_pat_… 或 ghp_…" autocomplete="off" spellcheck="false">' +
        '</label>' +
        '<p class="cloud-warn">Token 只保存在本浏览器 localStorage，不会写进仓库；只授权这一个仓库的 Contents 权限，随时可在 GitHub 撤销。</p>';
      if (state.error) html += '<p class="cloud-err">' + esc(state.error) + '</p>';
      html += '<div class="cloud-actions">' +
        '<button type="button" class="btn btn-primary btn-sm" data-cloud="connect"' + (waiting ? ' disabled' : '') + '>' + (waiting ? '连接中…' : '保存并连接') + '</button>' +
        '<button type="button" class="btn btn-sm" data-cloud="close">取消</button>' +
      '</div>';
    } else {
      var pending = pendingKeys();
      html += '<div class="cloud-conn"><span class="cloud-dot"></span>已连接 <b>' + esc(cfg.owner + '/' + cfg.repo) + '</b> · 分支 <code>' + esc(cfg.branch) + '</code></div>' +
        '<dl class="cloud-meta">' +
          '<div><dt>文档目录</dt><dd><code>' + esc(cfg.dir) + '/&lt;科目&gt;/&lt;章号&gt;.json</code></dd></div>' +
          '<div><dt>仓库里已存</dt><dd>' + remoteCount() + ' 章文档</dd></div>' +
          '<div><dt>本机待推送</dt><dd>' + pending.length + ' 章</dd></div>' +
          '<div><dt>状态</dt><dd>' + esc(statusText()) + '</dd></div>' +
        '</dl>' +
        remoteFileList() +
        '<p class="cloud-note">在章节页“笔记”里新增、编辑、排序、删除笔记块后，会自动提交该章对应的文档；刷新或换设备打开，会从仓库读回同一份内容。习题作答进度仍只保存在本机。</p>';
      if (state.error) html += '<p class="cloud-err">' + esc(state.error) + '</p>';
      html += '<div class="cloud-actions">' +
        '<button type="button" class="btn btn-sm btn-primary" data-cloud="reload">从仓库重新读取</button>' +
        '<button type="button" class="btn btn-sm" data-cloud="push-all"' + (pending.length ? '' : ' disabled') + '>推送本机待同步（' + pending.length + '）</button>' +
        '<button type="button" class="btn btn-sm btn-ghost-danger" data-cloud="disconnect">断开连接</button>' +
      '</div>' +
      '<p class="cloud-foot">想换 Token 或撤销：<a href="https://github.com/settings/personal-access-tokens" target="_blank" rel="noopener">Fine-grained tokens ↗</a>' +
      ' · <a href="https://github.com/settings/tokens" target="_blank" rel="noopener">Tokens (classic) ↗</a></p>';
    }
    body.innerHTML = html;
    var inp = document.getElementById('cloud-token');
    if (inp) inp.focus();
  }

  /* -------------------------------------------------- 暴露接口 */
  global.WB = global.WB || {};
  global.WB.Cloud = {
    /** chaptersMeta: { key: { key, course, courseName, num, title } }，用于拼文档路径与文件头 */
    init: function (cb, chaptersMeta) {
      if (chaptersMeta) { metaMap = chaptersMeta; }
      onChange(cb);
      bindBtn();
    },
    load: load,
    onChange: onChange,
    pushChapter: pushChapter,
    resetChapter: resetChapter,
    pushAll: pushAll,
    connect: connect,
    disconnect: disconnect,
    isConnected: isConnected,
    statusText: statusText,
    open: openModal,
    pathFor: pathFor
  };

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', bindBtn);
  } else {
    bindBtn();
  }
})(window);
