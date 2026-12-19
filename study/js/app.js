/* ==========================================================================
   app.js — 路由、视图、交互
   路由（hash）：
     #/                       首页：四科入口 + 进度概览
     #/ds #/co #/os #/cn      科目页：章节目录
     #/notes/:subject/:chapter     章节页 · 笔记
     #/exercises/:subject/:chapter 章节页 · 习题
   ========================================================================== */
(function () {
  'use strict';

  var md = window.WB.md;
  var inline = window.WB.inline;
  var E = window.WB.esc;
  var Store = window.WB.Store;
  var Cloud = window.WB.Cloud;
  var Bank = window.WB.Bank;

  var TYPE_LABEL = { knowledge: '知识点', code: '代码示例', pitfall: '易错点', formula: '公式' };
  var QTYPE_LABEL = { single: '单选', blank: '填空', judge: '判断', short: '简答' };
  var LETTERS = 'ABCDEFGH';

  var app = document.getElementById('app');
  var toastEl = document.getElementById('toast');

  /* ------------------------------------------------------------------ 数据规范化 */
  function normQ(q, id, group, idx) {
    return {
      id: id,
      label: (group === 'example' ? '例 ' : group === 'exam' ? '真 ' : '练 ') + idx,
      group: group,
      type: q.type,
      stem: q.stem || '',
      options: q.options || [],
      answer: q.answer,
      alt: q.alt || [],
      analysis: q.analysis || '',
      source: q.source || ''
    };
  }

  function normalizeCourse(raw) {
    var c = {
      id: raw.id, name: raw.name, abbr: raw.abbr, book: raw.book,
      track: raw.track, desc: raw.desc, chapters: [], chapterMap: {}
    };
    (raw.chapters || []).forEach(function (ch, idx) {
      var n = {
        id: String(ch.id), num: idx + 1, key: c.id + String(ch.id),
        title: ch.title, bookRef: ch.bookRef || '', videoRef: ch.videoRef || ''
      };
      n.blocks = (ch.notes || []).map(function (b, i) {
        return { id: n.key + '-b' + (i + 1), type: b.type || 'knowledge', title: b.title || '', content: b.content || '' };
      });
      n.examples = (ch.examples || []).map(function (q, i) { return normQ(q, n.key + '-ex' + (i + 1), 'example', i + 1); });
      n.homework = (ch.homework || []).map(function (q, i) { return normQ(q, n.key + '-hw' + (i + 1), 'homework', i + 1); });
      n.exam = [];
      n.all = n.examples.concat(n.homework);
      c.chapters.push(n);
      c.chapterMap[n.id] = n;
    });
    return c;
  }

  var COURSES = (window.WB_RAW || []).map(normalizeCourse);
  var courseMap = {};
  var CHAPTER_META = {};
  COURSES.forEach(function (c) {
    courseMap[c.id] = c;
    c.chapters.forEach(function (ch) {
      CHAPTER_META[ch.key] = { key: ch.key, course: c.id, courseName: c.name, num: ch.num, title: ch.title };
    });
  });

  /** 把仓库题库文档（exercises/<course>/<NN>.json）套到章节上：例题 / 课后习题 / 历年真题 */
  function applyBank(docs) {
    if (!docs) return;
    COURSES.forEach(function (c) {
      c.chapters.forEach(function (ch) {
        var doc = docs[ch.key];
        if (!doc) return;
        var ex = doc.examples && doc.examples.length
          ? doc.examples.map(function (q, i) { return normQ(q, q.id || (ch.key + '-ex' + (i + 1)), 'example', i + 1); })
          : ch.examples;
        var hw = doc.homework && doc.homework.length
          ? doc.homework.map(function (q, i) { return normQ(q, q.id || (ch.key + '-hw' + (i + 1)), 'homework', i + 1); })
          : ch.homework;
        var z = (doc.exam || []).map(function (q, i) { return normQ(q, q.id || (ch.key + '-z' + (i + 1)), 'exam', i + 1); });
        ch.examples = ex;
        ch.homework = hw;
        ch.exam = z;
        ch.all = ex.concat(hw, z);
      });
    });
  }

  /* ------------------------------------------------------------------ 工具函数 */
  function pad2(n) { return n < 10 ? '0' + n : String(n); }

  function normAns(s) {
    return String(s == null ? '' : s).trim().toLowerCase()
      .replace(/\s+/g, '')
      .replace(/＝/g, '=').replace(/＋/g, '+').replace(/－/g, '-').replace(/−/g, '-')
      .replace(/（/g, '(').replace(/）/g, ')')
      .replace(/，/g, ',').replace(/。/g, '.');
  }

  function grade(q, value) {
    if (q.type === 'single' || q.type === 'judge') return value === q.answer;
    if (q.type === 'blank') {
      var alts = q.alt && q.alt.length ? q.alt : [String(q.answer)];
      var n = normAns(value);
      return alts.some(function (a) { return normAns(a) === n; });
    }
    return null;
  }

  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2000);
  }

  function findQuestion(ch, qid) {
    for (var i = 0; i < ch.all.length; i++) {
      if (ch.all[i].id === qid) return ch.all[i];
    }
    return null;
  }

  /* ------------------------------------------------------------------ 统计 */
  function chapterStats(ch) {
    var blocks = Store.getBlocks(ch).length;
    var answered = 0, graded = 0, correct = 0;
    ch.all.forEach(function (q) {
      var a = Store.getAnswer(q.id);
      if (!a) return;
      answered++;
      if (q.type !== 'short') {
        graded++;
        if (a.correct) correct++;
      }
    });
    return { blocks: blocks, total: ch.all.length, answered: answered, graded: graded, correct: correct };
  }

  function courseStats(c) {
    var s = { blocks: 0, total: 0, answered: 0, graded: 0, correct: 0, started: 0 };
    c.chapters.forEach(function (ch) {
      var cs = chapterStats(ch);
      s.blocks += cs.blocks;
      s.total += cs.total;
      s.answered += cs.answered;
      s.graded += cs.graded;
      s.correct += cs.correct;
      if (cs.answered > 0) s.started++;
    });
    s.pct = s.total ? Math.round(s.answered / s.total * 100) : 0;
    s.acc = s.graded ? Math.round(s.correct / s.graded * 100) : 0;
    return s;
  }

  function overallStats() {
    var s = { blocks: 0, total: 0, answered: 0, graded: 0, correct: 0, chapters: 0, startedChapters: 0 };
    COURSES.forEach(function (c) {
      var cs = courseStats(c);
      s.blocks += cs.blocks;
      s.total += cs.total;
      s.answered += cs.answered;
      s.graded += cs.graded;
      s.correct += cs.correct;
      s.chapters += c.chapters.length;
      s.startedChapters += cs.started;
    });
    s.pct = s.total ? Math.round(s.answered / s.total * 100) : 0;
    s.acc = s.graded ? Math.round(s.correct / s.graded * 100) : 0;
    return s;
  }

  function continueInfo() {
    var l = Store.getLast();
    if (l && courseMap[l.course]) {
      var c = courseMap[l.course];
      var ch = c.chapterMap[l.chapter];
      if (ch) {
        var tab = l.tab === 'exercises' ? 'exercises' : 'notes';
        return { href: '#/' + tab + '/' + c.id + '/' + ch.id, label: '继续：' + c.name + ' · 第' + ch.num + '章 ' + ch.title };
      }
    }
    return { href: '#/ds', label: '开始学习' };
  }

  /* ------------------------------------------------------------------ 首页 */
  function stat(num, label) {
    return '<div class="stat"><span class="stat-num">' + E(num) + '</span><span class="stat-label">' + E(label) + '</span></div>';
  }

  function tip(title, text) {
    return '<div class="tip"><strong>' + E(title) + '</strong><p>' + E(text) + '</p></div>';
  }

  function viewHome() {
    var o = overallStats();
    var cont = continueInfo();

    var cards = COURSES.map(function (c) {
      var s = courseStats(c);
      return '<a class="subj-card" href="#/' + c.id + '" data-subject="' + c.id + '">' +
        '<div class="subj-top">' +
          '<span class="mono-tile">' + E(c.abbr) + '</span>' +
          '<div><h3>' + E(c.name) + '</h3><p class="subj-sub">' + E(c.track) + '</p></div>' +
          '<span class="arrow" aria-hidden="true">→</span>' +
        '</div>' +
        '<p class="subj-desc">' + E(c.desc) + '</p>' +
        '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + s.pct + '"><i style="width:' + s.pct + '%"></i></div>' +
        '<div class="subj-meta">' +
          '<span><b>习题</b> ' + s.answered + ' / ' + s.total + '</span>' +
          '<span><b>笔记</b> ' + s.blocks + ' 块</span>' +
          '<span><b>章节</b> ' + c.chapters.length + ' 章</span>' +
          '<span style="margin-left:auto"><b>' + s.pct + '%</b></span>' +
        '</div>' +
      '</a>';
    }).join('');

    return '<section class="hero">' +
      '<div class="hero-copy">' +
        '<p class="eyebrow">408 · 个人复习工作台</p>' +
        '<h1>笔记写进 Git 仓库，<br>题目随刷随记。</h1>' +
        '<p class="lede">按王卓 / 王道章节组织四门课。每章一个页面：左边记笔记，右边刷题。笔记连接 GitHub 后写进仓库 notes/，题目从仓库 exercises/ 读取（每章一个文档，含教材例题、课后习题和 2009—2026 统考真题，每周自动同步）。</p>' +
        '<div class="hero-actions">' +
          '<a class="btn btn-primary" href="' + cont.href + '">' + E(cont.label) + '</a>' +
          '<a class="btn" href="#/ds">从数据结构开始</a>' +
        '</div>' +
      '</div>' +
      '<div class="hero-stats" aria-label="总体进度">' +
        stat(o.answered + ' / ' + o.total, '已作答题目') +
        stat(o.graded ? o.acc + '%' : '—', '客观题正确率') +
        stat(String(o.blocks), '笔记块（四科）') +
        stat(o.startedChapters + ' / ' + o.chapters, '已开始章节') +
      '</div>' +
    '</section>' +

    '<section class="sec">' +
      '<div class="sec-head"><h2>四门科目</h2><span class="sec-note">建议顺序：数据结构 → 计组 → 操作系统 → 计网</span></div>' +
      '<div class="subject-grid">' + cards + '</div>' +
    '</section>' +

    '<section class="sec">' +
      '<div class="sec-head"><h2>怎么用</h2></div>' +
      '<div class="home-tips">' +
        tip('自动保存到仓库', '新增、编辑、排序、删除笔记块后立即保存；点右上角「☁ 云端」连上 GitHub 仓库（Token 只存在本机），每次修改都会提交为仓库里的章节文档 notes/<科目>/<章号>.json，换设备或清缓存后打开页面也会自动读回。') +
        tip('导出与重置', '每章笔记可导出为 Markdown 文件；单题可以“重做本题”，整章作答可以一键重置；笔记“恢复默认”会恢复种子内容并从仓库移除本章自定义。') +
        tip('题库每周自动更新', '习题页的例题、课后习题、历年真题都从仓库 exercises/ 读取：每章一个 JSON 文档，仓库里的 GitHub Actions 每周一自动抓取 408-review 公开真题并同步，页面只拉取有变化的章节；作答记录仍只保存在本机浏览器。') +
      '</div>' +
    '</section>' +

    '<section class="sec">' +
      '<div class="sec-head"><h2>配套外部题库</h2><span class="sec-note">仓库题库已收录 408-review 历年真题；更多章节题可从这些站找</span></div>' +
      '<div class="home-tips">' +
        extTip('CodeBrick 教材题库', '严蔚敏、汤小丹、谢希仁、袁春风教材课后题，逐题带原书截图，适合基础阶段。', 'https://www.codebrick.tech/practice/textbooks') +
        extTip('408-review 复习网页', '26 章、127 个知识点、846 道真题，可在线按章练习与组卷，免登录。', 'https://xundaoke.github.io/408-review/') +
        extTip('CC408 章节题库', '四科章节题 PDF（数据结构 926 题、计组 714 题、操作系统 707 题、计网 671 题）。', 'https://cc408.cn/resources') +
      '</div>' +
    '</section>';
  }

  function extTip(title, text, href) {
    return '<a class="tip tip-link" href="' + href + '" target="_blank" rel="noopener"><strong>' + E(title) + ' ↗</strong><p>' + E(text) + '</p></a>';
  }

  /* ------------------------------------------------------------------ 科目页 */
  function chapterRow(c, ch) {
    var s = chapterStats(ch);
    var pct = s.total ? Math.round(s.answered / s.total * 100) : 0;
    var ref = [ch.bookRef, ch.videoRef].filter(Boolean).join(' · ');
    return '<div class="chap-row">' +
      '<a class="chap-main" href="#/notes/' + c.id + '/' + ch.id + '">' +
        '<span class="chap-num">' + pad2(ch.num) + '</span>' +
        '<span class="chap-txt"><strong>' + E(ch.title) + '</strong><em>' + E(ref) + '</em></span>' +
      '</a>' +
      '<div class="chap-side">' +
        '<span class="chip">笔记 ' + s.blocks + '</span>' +
        '<span class="chip">习题 ' + s.answered + '/' + s.total + '</span>' +
        '<span class="mini-bar" aria-hidden="true"><i style="width:' + pct + '%"></i></span>' +
        '<a class="btn btn-sm" href="#/exercises/' + c.id + '/' + ch.id + '">做题</a>' +
        '<a class="btn btn-sm btn-soft" href="#/notes/' + c.id + '/' + ch.id + '">笔记 →</a>' +
      '</div>' +
    '</div>';
  }

  function viewSubject(c) {
    var s = courseStats(c);
    return '<a class="crumb" href="#/">← 全部科目</a>' +
      '<section class="subj-head" data-subject="' + c.id + '">' +
        '<span class="mono-tile lg">' + E(c.abbr) + '</span>' +
        '<div class="subj-head-main">' +
          '<h1>' + E(c.name) + '</h1>' +
          '<p class="subj-sub">' + E(c.track) + ' · ' + E(c.book) + '</p>' +
          '<p class="subj-desc">' + E(c.desc) + '</p>' +
        '</div>' +
        '<div class="subj-head-side">' +
          '<span class="pct">' + s.pct + '%</span>' +
          '<div class="bar"><i style="width:' + s.pct + '%"></i></div>' +
          '<div class="subj-meta"><span>习题 ' + s.answered + ' / ' + s.total + '</span><span>笔记 ' + s.blocks + ' 块</span></div>' +
        '</div>' +
      '</section>' +
      '<section class="sec">' +
        '<div class="sec-head"><h2>章节目录</h2><span class="sec-note">点章节进笔记，点“做题”直接刷题</span></div>' +
        '<div class="chap-list">' + c.chapters.map(function (ch) { return chapterRow(c, ch); }).join('') + '</div>' +
      '</section>';
  }

  /* ------------------------------------------------------------------ 章节页框架 */
  function viewChapter(c, ch, tab) {
    Store.setLast(c.id, ch.id, tab);
    var s = chapterStats(ch);
    var ref = [ch.bookRef, ch.videoRef].filter(Boolean).join(' · ');

    var side = c.chapters.map(function (x) {
      var on = x.id === ch.id;
      return '<li><a class="' + (on ? 'on' : '') + '" href="#/' + tab + '/' + c.id + '/' + x.id + '"' + (on ? ' aria-current="page"' : '') + '>' +
        '<span>' + pad2(x.num) + '</span>' + E(x.title) + '</a></li>';
    }).join('');

    return '<div class="chapter-layout" data-subject="' + c.id + '">' +
      '<aside class="side" aria-label="章节目录">' +
        '<a class="crumb" href="#/' + c.id + '">← ' + E(c.name) + '</a>' +
        '<div class="side-title">章节目录</div>' +
        '<ol class="side-list">' + side + '</ol>' +
      '</aside>' +
      '<section class="main">' +
        '<header class="chap-head">' +
          '<p class="eyebrow">' + E(c.name) + ' · 第 ' + ch.num + ' 章</p>' +
          '<h1>' + E(ch.title) + '</h1>' +
          (ref ? '<p class="chap-ref">' + E(ref) + '</p>' : '') +
          '<div class="tabs" role="tablist">' +
            '<a class="tab' + (tab === 'notes' ? ' on' : '') + '" href="#/notes/' + c.id + '/' + ch.id + '">笔记 <span class="tab-count">' + s.blocks + '</span></a>' +
            '<a class="tab' + (tab === 'exercises' ? ' on' : '') + '" href="#/exercises/' + c.id + '/' + ch.id + '">习题 <span class="tab-count">' + s.answered + '/' + s.total + '</span></a>' +
          '</div>' +
        '</header>' +
        (tab === 'notes' ? notesPane(c, ch) : exPane(c, ch)) +
      '</section>' +
    '</div>';
  }

  /* ------------------------------------------------------------------ 笔记面板 */
  function blockForm(isAdd, b) {
    var p = isAdd ? 'add' : 'edit';
    var opts = Object.keys(TYPE_LABEL).map(function (k) {
      return '<option value="' + k + '"' + (b && b.type === k ? ' selected' : '') + '>' + TYPE_LABEL[k] + '</option>';
    }).join('');
    return '<form class="block-form" id="' + p + '-form" autocomplete="off"' + (isAdd ? '' : ' data-id="' + E(b.id) + '"') + '>' +
      '<div class="form-row">' +
        '<label>块类型<select id="' + p + '-type">' + opts + '</select></label>' +
        '<label class="grow">标题<input type="text" id="' + p + '-title" placeholder="例如：KMP 的 next 数组求法" value="' + E(b ? b.title : '') + '" maxlength="80"></label>' +
      '</div>' +
      '<label>内容（Markdown）' +
        '<textarea id="' + p + '-content" rows="8" placeholder="支持 # 标题、- 列表、**粗体**、`行内代码`、```代码块```、| 表格 | 等">' + E(b ? b.content : '') + '</textarea>' +
      '</label>' +
      '<div class="form-actions">' +
        '<button type="submit" class="btn btn-primary btn-sm">' + (isAdd ? '添加块' : '保存修改') + '</button>' +
        '<button type="button" class="btn btn-sm" data-act="' + (isAdd ? 'add-cancel' : 'edit-cancel') + '">取消</button>' +
        '<span class="form-hint" style="align-self:center;margin-left:4px">保存后立即写入本机</span>' +
      '</div>' +
    '</form>';
  }

  function blockCard(b, i, total) {
    return '<article class="block" data-type="' + E(b.type) + '">' +
      '<header class="block-head">' +
        '<span class="badge">' + E(TYPE_LABEL[b.type] || b.type) + '</span>' +
        '<h3 class="block-title">' + E(b.title || '（未命名）') + '</h3>' +
        '<div class="block-acts">' +
          '<button type="button" class="icon-btn" data-act="move-up" data-id="' + E(b.id) + '" title="上移" aria-label="上移"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
          '<button type="button" class="icon-btn" data-act="move-down" data-id="' + E(b.id) + '" title="下移" aria-label="下移"' + (i === total - 1 ? ' disabled' : '') + '>↓</button>' +
          '<button type="button" class="btn btn-sm" data-act="edit-block" data-id="' + E(b.id) + '">编辑</button>' +
          '<button type="button" class="btn btn-sm btn-ghost-danger" data-act="del-block" data-id="' + E(b.id) + '">删除</button>' +
        '</div>' +
      '</header>' +
      '<div class="md">' + md(b.content) + '</div>' +
    '</article>';
  }

  function notesPane(c, ch) {
    var blocks = Store.getBlocks(ch);
    var custom = Store.isCustom(ch);
    var connected = Cloud && Cloud.isConnected();
    var syncTxt = Cloud && Cloud.statusText ? Cloud.statusText() : '仅存本机';
    var html = '<div class="toolbar">' +
      '<div class="toolbar-info">共 ' + blocks.length + ' 个笔记块 · ' + (custom ? '已自定义' : '种子内容') +
        ' · <span class="sync-state' + (connected ? ' on' : '') + '">' + E(syncTxt) + '</span></div>' +
      '<div class="toolbar-actions">' +
        '<button type="button" class="btn btn-sm btn-primary" data-act="add-open">＋ 新增块</button>' +
        '<button type="button" class="btn btn-sm" data-act="push-notes" title="把本章笔记写入 GitHub 仓库；未连接时会打开连接窗口">☁ 存入仓库</button>' +
        '<button type="button" class="btn btn-sm" data-act="export-md">导出 Markdown</button>' +
        '<button type="button" class="btn btn-sm btn-plain" data-act="reset-notes"' + (custom ? '' : ' disabled') + ' title="丢弃自定义，恢复种子笔记">恢复默认</button>' +
      '</div>' +
    '</div>';

    if (!blocks.length && !ui.adding) {
      html += '<div class="empty">本章还没有笔记块。点“新增块”记下第一个知识点，或点“恢复默认”载入种子笔记。</div>';
    }
    blocks.forEach(function (b, i) {
      html += ui.editing === b.id ? blockForm(false, b) : blockCard(b, i, blocks.length);
    });
    if (ui.adding) html += blockForm(true, null);
    return html;
  }

  /* ------------------------------------------------------------------ 习题面板 */
  var EX_PAGES = [
    { key: 'example', label: '例题' },
    { key: 'homework', label: '课后习题' },
    { key: 'exam', label: '历年真题' }
  ];

  function exGroupInfo(ch, page) {
    if (page === 'homework') {
      return { list: ch.homework, empty: '本章暂无课后习题。', note: ch.homework.length + ' 题 · 提交后才能看解析' };
    }
    if (page === 'exam') {
      var exam = ch.exam || [];
      return {
        list: exam,
        empty: '本章暂无仓库真题文档，题库每周同步一次后自动出现。',
        note: exam.length ? exam.length + ' 题 · 2009—2026 统考真题 · 提交后显示解析 · 每周自动同步' : '本章暂无仓库真题'
      };
    }
    return { list: ch.examples, empty: '本章暂无例题。', note: ch.examples.length + ' 题 · 带解析，先自己推一遍再展开' };
  }

  var EX_PAGE_SIZE = 10;

  /** 页码序列：1 … 当前±2 … 末页 */
  function exPageNums(cur, total) {
    var arr = [];
    for (var i = 1; i <= total; i++) {
      if (i === 1 || i === total || Math.abs(i - cur) <= 2) arr.push(i);
      else if (arr[arr.length - 1] !== 'gap') arr.push('gap');
    }
    return arr;
  }

  function exPaneBody(ch) {
    var page = ui.exPage || 'example';
    if (!EX_PAGES.some(function (p) { return p.key === page; })) page = 'example';
    var info = exGroupInfo(ch, page);
    var total = info.list.length;
    var pages = Math.max(1, Math.ceil(total / EX_PAGE_SIZE));
    var cur = ui.exPageIdx && ui.exPageIdx[page] ? ui.exPageIdx[page] : 1;
    if (cur > pages) cur = pages;
    if (cur < 1) cur = 1;
    if (!ui.exPageIdx) ui.exPageIdx = {};
    ui.exPageIdx[page] = cur;
    var start = (cur - 1) * EX_PAGE_SIZE;
    var slice = info.list.slice(start, start + EX_PAGE_SIZE);

    var tabs = EX_PAGES.map(function (p) {
      var n = exGroupInfo(ch, p.key).list.length;
      var on = p.key === page;
      return '<button type="button" class="ex-page' + (on ? ' on' : '') + '" role="tab" aria-selected="' + on + '" data-act="ex-page" data-page="' + p.key + '">' +
        p.label + '<span class="ex-page-n">' + n + '</span></button>';
    }).join('');

    var note = info.note + (pages > 1 ? ' · 第 ' + cur + ' / ' + pages + ' 页' : '');

    var pager = '';
    if (pages > 1) {
      var nums = exPageNums(cur, pages).map(function (n) {
        if (n === 'gap') return '<span class="ex-pg-gap">…</span>';
        return '<button type="button" class="ex-pg-num' + (n === cur ? ' on' : '') + '" data-act="ex-gopage" data-page="' + n + '"' +
          (n === cur ? ' aria-current="page"' : '') + ' aria-label="第 ' + n + ' 页">' + n + '</button>';
      }).join('');
      pager = '<nav class="ex-pages" aria-label="题目翻页">' +
        '<button type="button" class="ex-pg-btn" data-act="ex-gopage" data-page="' + (cur - 1) + '"' + (cur <= 1 ? ' disabled' : '') + '>← 上一页</button>' +
        '<span class="ex-pg-nums">' + nums + '</span>' +
        '<button type="button" class="ex-pg-btn" data-act="ex-gopage" data-page="' + (cur + 1) + '"' + (cur >= pages ? ' disabled' : '') + '>下一页 →</button>' +
      '</nav>';
    }

    return '<div class="ex-pager">' +
        '<div class="ex-pager-tabs" role="tablist" aria-label="习题分类">' + tabs + '</div>' +
        '<span class="ex-pager-note">' + E(note) + '</span>' +
      '</div>' +
      '<div class="ex-page-list" role="tabpanel">' +
        (total ? slice.map(qCard).join('') : '<div class="empty">' + E(info.empty) + '</div>') +
      '</div>' +
      pager;
  }

  function exPane(c, ch) {
    var s = chapterStats(ch);
    var pct = s.total ? Math.round(s.answered / s.total * 100) : 0;
    var accTxt = s.graded ? s.correct + ' / ' + s.graded + '（' + Math.round(s.correct / s.graded * 100) + '%）' : '—';

    var html = '<div class="ex-summary">' +
      '<div class="ex-sum-wrap">' +
        '<div class="ex-sum-txt"><span>已作答 <b>' + s.answered + ' / ' + s.total + '</b></span><span>客观题正确率 <b>' + accTxt + '</b></span></div>' +
        '<div class="bar" role="progressbar" aria-valuemin="0" aria-valuemax="100" aria-valuenow="' + pct + '"><i style="width:' + pct + '%"></i></div>' +
      '</div>' +
      '<button type="button" class="btn btn-sm btn-plain" data-act="reset-answers"' + (s.answered ? '' : ' disabled') + '>重置本章作答</button>' +
    '</div>';

    var bankTxt = Bank && Bank.statusText ? Bank.statusText() : '';
    html += '<p class="ex-bank" id="bank-state">' + E(bankTxt) + '</p>';

    html += '<div id="ex-pane">' + exPaneBody(ch) + '</div>';
    return html;
  }

  function qBody(q, a) {
    var html = '';
    if (q.type === 'single') {
      html += '<div class="opts' + (a ? ' locked' : '') + '">';
      q.options.forEach(function (opt, i) {
        var checked = a && a.value === i;
        var cls = '', tag = '';
        if (a) {
          if (i === q.answer) { cls = ' correct'; tag = '<span class="opt-tag">正确答案</span>'; }
          else if (checked) { cls = ' wrong'; tag = '<span class="opt-tag">你的选择</span>'; }
        }
        html += '<label class="opt' + cls + '">' +
          '<input type="radio" name="' + E(q.id) + '" value="' + i + '"' + (checked ? ' checked' : '') + (a ? ' disabled' : '') + '>' +
          '<span class="opt-key">' + LETTERS.charAt(i) + '</span>' +
          '<span class="opt-txt">' + inline(opt) + '</span>' + tag +
        '</label>';
      });
      html += '</div>';
      return html;
    }
    if (q.type === 'judge') {
      var vals = [true, false];
      var txts = ['正确', '错误'];
      var keys = ['对', '错'];
      html += '<div class="opts' + (a ? ' locked' : '') + '">';
      for (var i = 0; i < 2; i++) {
        var isAns = q.answer === vals[i];
        var checked = a && a.value === vals[i];
        var cls = '', tag = '';
        if (a) {
          if (isAns) { cls = ' correct'; tag = '<span class="opt-tag">正确答案</span>'; }
          else if (checked) { cls = ' wrong'; tag = '<span class="opt-tag">你的选择</span>'; }
        }
        html += '<label class="opt' + cls + '">' +
          '<input type="radio" name="' + E(q.id) + '" value="' + vals[i] + '"' + (checked ? ' checked' : '') + (a ? ' disabled' : '') + '>' +
          '<span class="opt-key">' + keys[i] + '</span>' +
          '<span class="opt-txt">' + txts[i] + '</span>' + tag +
        '</label>';
      }
      html += '</div>';
      return html;
    }
    if (q.type === 'blank') {
      return '<input class="inp" id="in-' + E(q.id) + '" type="text" placeholder="填写答案（不区分大小写与空格）" value="' + E(a ? a.value : '') + '"' + (a ? ' disabled' : '') + ' autocomplete="off">';
    }
    // short
    return '<textarea class="inp" id="in-' + E(q.id) + '" rows="4" placeholder="写出要点或关键步骤…"' + (a ? ' disabled' : '') + '>' + E(a ? a.value : '') + '</textarea>' +
      (a ? '' : '<div class="inp-hint">提交后显示参考答案，可对照自评。</div>');
  }

  function resultHtml(q, a) {
    if (q.type === 'short') {
      return '<div class="banner info">已提交作答 · 请对照下方参考答案自评，找出漏掉的得分点。</div>' +
        '<div class="cmp">' +
          '<div class="cmp-col mine"><h4>我的答案</h4><div class="txt">' + E(a.value) + '</div></div>' +
          '<div class="cmp-col"><h4>参考答案</h4><div class="txt">' + E(q.answer) + '</div></div>' +
        '</div>';
    }
    if (a.correct) {
      return '<div class="banner ok"><b>回答正确。</b></div>';
    }
    var right = '';
    if (q.type === 'single') right = LETTERS.charAt(q.answer) + '. ' + q.options[q.answer];
    else if (q.type === 'judge') right = q.answer ? '正确' : '错误';
    else right = q.answer;
    return '<div class="banner bad"><b>回答错误。</b> 参考答案：' + E(right) + '</div>';
  }

  function qCard(q) {
    var a = Store.getAnswer(q.id);
    var cls = '';
    if (a) cls = q.type === 'short' ? ' done' : (a.correct ? ' ok' : ' bad');
    var showAnalysis = q.analysis && (q.group === 'example' || a);

    var html = '<article class="q' + cls + '" id="q-' + E(q.id) + '">' +
      '<header class="q-head">' +
        '<span class="q-no">' + E(q.label) + '</span>' +
        '<span class="q-type">' + (QTYPE_LABEL[q.type] || q.type) + '</span>' +
        (q.source ? '<span class="q-src">' + E(q.source) + '</span>' : '') +
      '</header>' +
      '<div class="q-stem md">' + md(q.stem) + '</div>' +
      '<div class="q-body">' + qBody(q, a) + '</div>' +
      (a ? resultHtml(q, a) : '');

    html += '<div class="q-foot">';
    if (a) {
      html += '<button type="button" class="btn btn-sm" data-act="redo-q" data-id="' + E(q.id) + '">重做本题</button>' +
        (q.group !== 'example' ? '<span class="ans-hint">已作答，可重做</span>' : '');
    } else {
      html += '<button type="button" class="btn btn-primary btn-sm" data-act="submit-q" data-id="' + E(q.id) + '">提交答案</button>';
      if (q.type === 'short') html += '<span class="ans-hint">提交后显示参考答案</span>';
      else if (q.group !== 'example') html += '<span class="ans-hint">提交后显示解析</span>';
    }
    html += '</div>';

    if (showAnalysis) {
      html += '<details class="analysis"><summary>查看解析</summary><div class="md">' + md(q.analysis) + '</div></details>';
    }
    html += '</article>';
    return html;
  }

  /* ------------------------------------------------------------------ 作答读取 */
  function readAnswer(q) {
    if (q.type === 'single' || q.type === 'judge') {
      var sel = app.querySelector('input[name="' + q.id + '"]:checked');
      if (!sel) return { empty: true };
      if (q.type === 'single') return { value: Number(sel.value) };
      return { value: sel.value === 'true' };
    }
    var el = document.getElementById('in-' + q.id);
    var v = el ? el.value.trim() : '';
    if (!v) return { empty: true };
    return { value: v };
  }

  /* ------------------------------------------------------------------ 笔记操作 */
  function afterNoteSave(ch, ok, okMsg) {
    if (ok && Cloud && Cloud.isConnected()) {
      Cloud.pushChapter(ch.key);
      toast(okMsg + '，正在写入 GitHub…');
    } else if (ok) {
      toast(okMsg + '（仅存在本机，点右上角「云端」可写入仓库）');
    } else {
      toast(okMsg + '（浏览器禁用了本地存储，刷新后会丢失）');
    }
  }

  function handleAdd(form) {
    var ch = currentRoute.chapter;
    var content = form.querySelector('#add-content').value;
    var title = form.querySelector('#add-title').value.trim();
    var type = form.querySelector('#add-type').value;
    if (!content.trim()) { toast('请填写笔记内容'); return; }
    if (!title) title = content.trim().split('\n')[0].replace(/^[#>\-*\s]+/, '').slice(0, 24) || '未命名块';
    var blocks = Store.getBlocks(ch);
    blocks.push({ id: ch.key + '-b' + Date.now().toString(36), type: type, title: title, content: content.replace(/\s+$/, '') });
    var ok = Store.saveBlocks(ch, blocks);
    ui.adding = false;
    refresh();
    afterNoteSave(ch, ok, '已新增并保存');
  }

  function handleEdit(form) {
    var ch = currentRoute.chapter;
    var id = form.getAttribute('data-id');
    var blocks = Store.getBlocks(ch);
    var idx = blocks.findIndex(function (b) { return b.id === id; });
    if (idx < 0) { ui.editing = null; refresh(); return; }
    var content = form.querySelector('#edit-content').value;
    var title = form.querySelector('#edit-title').value.trim();
    var type = form.querySelector('#edit-type').value;
    if (!title) { toast('请填写标题'); return; }
    if (!content.trim()) { toast('内容不能为空'); return; }
    blocks[idx] = { id: id, type: type, title: title, content: content.replace(/\s+$/, '') };
    var ok = Store.saveBlocks(ch, blocks);
    ui.editing = null;
    refresh();
    afterNoteSave(ch, ok, '已保存修改');
  }

  function moveBlock(id, dir) {
    var ch = currentRoute.chapter;
    var blocks = Store.getBlocks(ch);
    var idx = blocks.findIndex(function (b) { return b.id === id; });
    var j = idx + dir;
    if (idx < 0 || j < 0 || j >= blocks.length) return;
    var tmp = blocks[idx]; blocks[idx] = blocks[j]; blocks[j] = tmp;
    var ok = Store.saveBlocks(ch, blocks);
    refresh();
    afterNoteSave(ch, ok, '已调整顺序');
  }

  function deleteBlock(id) {
    var ch = currentRoute.chapter;
    var blocks = Store.getBlocks(ch);
    var b = blocks.filter(function (x) { return x.id === id; })[0];
    if (!b) return;
    if (!window.confirm('删除笔记块「' + b.title + '」？删除后不可恢复。')) return;
    blocks = blocks.filter(function (x) { return x.id !== id; });
    var ok = Store.saveBlocks(ch, blocks);
    if (ui.editing === id) ui.editing = null;
    refresh();
    afterNoteSave(ch, ok, '已删除');
  }

  function exportChapter(c, ch) {
    var blocks = Store.getBlocks(ch);
    var lines = [
      '# ' + c.name + ' · 第' + ch.num + '章 ' + ch.title,
      '',
      '> ' + [c.book, ch.bookRef, ch.videoRef].filter(Boolean).join(' ｜ '),
      ''
    ];
    if (!blocks.length) {
      lines.push('（本章暂无笔记块）', '');
    }
    blocks.forEach(function (b) {
      lines.push('## [' + (TYPE_LABEL[b.type] || b.type) + '] ' + b.title);
      lines.push('');
      lines.push((b.content || '').replace(/\s+$/, ''));
      lines.push('');
    });
    var name = c.id + '-ch' + pad2(ch.num) + '-' + String(ch.title).replace(/[\\/:*?"<>|\s]+/g, '') + '.md';
    var blob = new Blob([lines.join('\n')], { type: 'text/markdown;charset=utf-8' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 1500);
    toast('已导出 ' + name);
  }

  /* ------------------------------------------------------------------ 路由与渲染 */
  var currentRoute = null;
  var ui = { adding: false, editing: null, exPage: 'example', exPageIdx: {} };

  function parseRoute() {
    var h = String(location.hash || '').replace(/^#\/?/, '').split('?')[0];
    var parts = h.split('/').filter(Boolean).map(function (s) {
      try { return decodeURIComponent(s); } catch (e) { return s; }
    });
    if (parts.length === 0) return { name: 'home' };
    if (parts.length === 1 && courseMap[parts[0]]) return { name: 'subject', course: parts[0] };
    if (parts.length === 3 && (parts[0] === 'notes' || parts[0] === 'exercises') && courseMap[parts[1]]) {
      var c = courseMap[parts[1]];
      var ch = c.chapterMap[parts[2]];
      if (ch) return { name: 'chapter', course: parts[1], chapter: ch, tab: parts[0] === 'notes' ? 'notes' : 'exercises' };
    }
    return { name: 'home' };
  }

  function updateChrome() {
    var o = overallStats();
    var el = document.getElementById('hdr-progress');
    if (el) el.textContent = '已刷 ' + o.answered + ' / ' + o.total;

    var active = currentRoute ? (currentRoute.course || (currentRoute.name === 'home' ? 'home' : '')) : '';
    document.body.setAttribute('data-view', currentRoute ? currentRoute.name : '');
    var links = document.querySelectorAll('.topnav a[data-nav]');
    for (var i = 0; i < links.length; i++) {
      var on = links[i].getAttribute('data-nav') === active;
      links[i].classList.toggle('on', on);
    }

    var title = '408 复习站 · Rooooory🚀blog';
    if (currentRoute && currentRoute.name === 'subject') {
      title = courseMap[currentRoute.course].name + ' · 408 复习站';
    } else if (currentRoute && currentRoute.name === 'chapter') {
      var r = currentRoute;
      title = '第' + r.chapter.num + '章 ' + r.chapter.title + ' · ' + (r.tab === 'notes' ? '笔记' : '习题') + ' · ' + courseMap[r.course].name;
    }
    document.title = title;
  }

  function paint() {
    if (!currentRoute) return;
    if (currentRoute.name === 'home') {
      app.innerHTML = viewHome();
    } else if (currentRoute.name === 'subject') {
      app.innerHTML = viewSubject(courseMap[currentRoute.course]);
    } else {
      app.innerHTML = viewChapter(courseMap[currentRoute.course], currentRoute.chapter, currentRoute.tab);
      if (currentRoute.tab === 'notes' && ui.adding) {
        var t = document.getElementById('add-title');
        if (t) t.focus();
      }
    }
    updateChrome();
  }

  function renderRoute() {
    currentRoute = parseRoute();
    ui.adding = false;
    ui.editing = null;
    ui.exPage = 'example';
    ui.exPageIdx = {};
    document.body.setAttribute('data-subject', currentRoute.course || '');
    paint();
    window.scrollTo(0, 0);
  }

  function refresh() {
    paint();
  }

  function keepCardInView(qid) {
    var el = document.getElementById('q-' + qid);
    if (el && el.scrollIntoView) el.scrollIntoView({ block: 'nearest' });
  }

  /* ------------------------------------------------------------------ 事件 */
  app.addEventListener('click', function (e) {
    var t = e.target.closest ? e.target.closest('[data-act]') : null;
    if (!t || !app.contains(t)) return;
    var act = t.getAttribute('data-act');
    var id = t.getAttribute('data-id');
    var ch = currentRoute && currentRoute.name === 'chapter' ? currentRoute.chapter : null;

    if (act === 'ex-page') {
      var pg = t.getAttribute('data-page');
      if (!ch || !pg || pg === ui.exPage) return;
      ui.exPage = pg;
      var pane = document.getElementById('ex-pane');
      if (pane) pane.innerHTML = exPaneBody(ch);
      else refresh();
      return;
    }
    if (act === 'ex-gopage') {
      var target = parseInt(t.getAttribute('data-page'), 10);
      if (!ch || !target) return;
      var pane2 = document.getElementById('ex-pane');
      if (!pane2) return;
      ui.exPageIdx[ui.exPage || 'example'] = target;
      pane2.innerHTML = exPaneBody(ch);
      // 翻页后回到题目区顶部（若已滚过页签）
      var bar = pane2.querySelector('.ex-pager');
      if (bar) {
        var top = bar.getBoundingClientRect().top + (window.pageYOffset || 0) - 72;
        if ((window.pageYOffset || 0) > top) window.scrollTo(0, top);
      }
      return;
    }
    if (act === 'add-open') {
      ui.adding = true;
      ui.editing = null;
      refresh();
      var at = document.getElementById('add-title');
      if (at) at.focus();
      return;
    }
    if (act === 'add-cancel') { ui.adding = false; refresh(); return; }
    if (act === 'edit-block') {
      var blocks0 = Store.getBlocks(ch);
      var exists = blocks0.some(function (b) { return b.id === id; });
      if (!exists) return;
      ui.adding = false;
      ui.editing = id;
      refresh();
      var ec = document.getElementById('edit-content');
      if (ec) { ec.focus(); try { ec.setSelectionRange(ec.value.length, ec.value.length); } catch (err) {} }
      return;
    }
    if (act === 'edit-cancel') { ui.editing = null; refresh(); return; }
    if (act === 'del-block') { deleteBlock(id); return; }
    if (act === 'move-up') { moveBlock(id, -1); return; }
    if (act === 'move-down') { moveBlock(id, 1); return; }
    if (act === 'reset-notes') {
      if (!window.confirm('恢复默认将丢弃你对本章笔记的所有修改' + (Cloud && Cloud.isConnected() ? '（GitHub 仓库里的本章笔记也会一并移除）' : '') + '，确定恢复？')) return;
      Store.resetBlocks(ch);
      ui.editing = null;
      ui.adding = false;
      refresh();
      if (Cloud && Cloud.isConnected()) {
        Cloud.resetChapter(ch.key);
        toast('已恢复为种子笔记，正在同步 GitHub…');
      } else {
        toast('已恢复为种子笔记');
      }
      return;
    }
    if (act === 'push-notes') {
      if (!Cloud) return;
      if (!Cloud.isConnected()) { Cloud.open(); return; }
      Store.saveBlocks(ch, Store.getBlocks(ch));
      refresh();
      Cloud.pushChapter(ch.key).then(function (ok) {
        toast(ok ? '本章笔记已写入 GitHub 仓库' : '写入 GitHub 失败，点右上角「云端」查看原因');
        refresh();
      });
      return;
    }
    if (act === 'export-md') {
      exportChapter(courseMap[currentRoute.course], ch);
      return;
    }
    if (act === 'submit-q') {
      var q = findQuestion(ch, id);
      if (!q) return;
      var r = readAnswer(q);
      if (r.empty) { toast(q.type === 'single' || q.type === 'judge' ? '请先选择一个选项' : '请先填写答案'); return; }
      Store.setAnswer(q.id, r.value, grade(q, r.value));
      refresh();
      keepCardInView(q.id);
      return;
    }
    if (act === 'redo-q') {
      Store.clearAnswer(id);
      refresh();
      keepCardInView(id);
      return;
    }
    if (act === 'reset-answers') {
      if (!window.confirm('重置后本章所有题目将回到未作答状态，确定？')) return;
      Store.clearAnswers(ch.all.map(function (q) { return q.id; }));
      refresh();
      toast('已重置本章作答');
      return;
    }
  });

  app.addEventListener('submit', function (e) {
    var form = e.target;
    if (!form || !form.id) return;
    if (form.id === 'add-form') { e.preventDefault(); handleAdd(form); }
    else if (form.id === 'edit-form') { e.preventDefault(); handleEdit(form); }
  });

  window.addEventListener('hashchange', renderRoute);
  window.addEventListener('storage', function (e) {
    // 其他标签页修改了数据时尽力同步
    if (e.key && e.key.indexOf('wb408.') === 0) {
      window.location.reload();
    }
  });

  /* ------------------------------------------------------------------ 启动 */
  if (!window.WB_RAW || !window.WB_RAW.length) {
    app.innerHTML = '<div class="empty">没有找到题库数据，请检查 js/data-*.js 是否已正确加载。</div>';
    return;
  }
  if (!location.hash) location.replace('#/');
  renderRoute();

  // 云端笔记：从 GitHub 仓库读回 data/notes.json，读完后重绘当前页
  if (Cloud && Cloud.load) {
    Cloud.init(function () {
      // 正在编辑表单时不要重绘，避免把未保存的草稿冲掉
      if (ui.adding || ui.editing) { updateChrome(); return; }
      paint();
    }, CHAPTER_META);
    Cloud.load();
  }

  // 仓库题库：按 exercises/manifest.json 拉取每章题库文档，读到后重绘当前页
  if (Bank && Bank.load) {
    Bank.init(applyBank);
    Bank.onChange(function () {
      if (ui.adding || ui.editing) { updateChrome(); return; }
      paint();
    });
    Bank.load();
  }
})();
