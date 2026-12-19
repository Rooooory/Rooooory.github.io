#!/usr/bin/env node
/* ==========================================================================
   sync-exercises.mjs — 题库同步脚本（爬虫）
   做什么：
     1. 读取站点种子题库 study/js/data-{ds,co,os,cn}.js 里的教材例题 / 课后习题；
     2. 拉取公开开源题库 xundaoke/408-review 的历年真题（2009—2026）与解析；
     3. 按「每章一个文档」写入 exercises/<course>/<NN>.json，并更新
        exercises/manifest.json（页面按清单只拉变更的章节）。
   怎么跑：
     node scripts/sync-exercises.mjs                 # 正常联网抓取
     node scripts/sync-exercises.mjs --dry-run       # 只打印会发生哪些变化
     node scripts/sync-exercises.mjs --source-dir D  # 用本地镜像目录（离线 / 代理环境）
     node scripts/sync-exercises.mjs --no-upstream   # 只同步种子，不抓真题
   环境变量：
     GITHUB_TOKEN 可选，有则优先走 GitHub API 下载，避免匿名限流
   ========================================================================== */
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const EX_DIR = path.join(ROOT, 'exercises');
const argv = process.argv.slice(2);
const DRY_RUN = argv.includes('--dry-run');
const NO_UPSTREAM = argv.includes('--no-upstream');
const SOURCE_DIR = (() => {
  const i = argv.indexOf('--source-dir');
  return i > -1 && argv[i + 1] ? path.resolve(argv[i + 1]) : '';
})();

const COURSES = [
  { id: 'ds', name: '数据结构', count: 8, seedFile: 'study/js/data-ds.js' },
  { id: 'co', name: '计算机组成原理', count: 7, seedFile: 'study/js/data-co.js' },
  { id: 'os', name: '操作系统', count: 5, seedFile: 'study/js/data-os.js' },
  { id: 'cn', name: '计算机网络', count: 6, seedFile: 'study/js/data-cn.js' }
];

const UPSTREAM = {
  id: '408review',
  name: '408 统考历年真题（2009—2026）',
  repo: 'xundaoke/408-review',
  ref: 'main',
  url: 'https://github.com/xundaoke/408-review',
  site: 'https://xundaoke.github.io/408-review/',
  license: '原创解析 CC BY-NC-SA 4.0；真题题干版权归原命题方，仅供学习交流',
  files: [
    'data/bank.js',
    ...COURSES.flatMap((c) => Array.from({ length: c.count }, (_, i) => `data/${c.id}${i + 1}.js`)),
    'data/co3-vm.js'
  ]
};

const pad2 = (n) => (n < 10 ? '0' + n : String(n));
const nowIso = () => new Date().toISOString().replace(/\.\d{3}Z$/, 'Z');
const log = (...a) => console.log('[sync]', ...a);

/* ------------------------------------------------------------------ LaTeX → 纯文本 */
const SUP = { 0: '⁰', 1: '¹', 2: '²', 3: '³', 4: '⁴', 5: '⁵', 6: '⁶', 7: '⁷', 8: '⁸', 9: '⁹', '+': '⁺', '-': '⁻', '=': '⁼', '(': '⁽', ')': '⁾', n: 'ⁿ', i: 'ⁱ' };
const SUB = { 0: '₀', 1: '₁', 2: '₂', 3: '₃', 4: '₄', 5: '₅', 6: '₆', 7: '₇', 8: '₈', 9: '₉', '+': '₊', '-': '₋', '=': '₌', '(': '₍', ')': '₎', n: 'ₙ', i: 'ᵢ', j: 'ⱼ', k: 'ₖ', m: 'ₘ', x: 'ₓ' };

const MACROS = {
  times: '×', cdot: '·', div: '÷', pm: '±', mp: '∓', le: '≤', leq: '≤', ge: '≥', geq: '≥', ne: '≠', neq: '≠',
  approx: '≈', equiv: '≡', sim: '∼', simeq: '≃', ll: '≪', gg: '≫', propto: '∝', infty: '∞',
  to: '→', rightarrow: '→', leftarrow: '←', leftrightarrow: '↔', Rightarrow: '⇒', Leftarrow: '⇐', Leftrightarrow: '⇔',
  in: '∈', notin: '∉', subset: '⊂', subseteq: '⊆', supset: '⊃', cup: '∪', cap: '∩', emptyset: '∅', forall: '∀', exists: '∃',
  ldots: '…', dots: '…', cdots: '…', vdots: '⋮', ddots: '⋱',
  sum: 'Σ', prod: '∏', int: '∫', partial: '∂', nabla: '∇', angle: '∠', perp: '⊥', parallel: '∥', triangle: '△',
  lfloor: '⌊', rfloor: '⌋', lceil: '⌈', rceil: '⌉', langle: '⟨', rangle: '⟩', prime: '′', circ: '∘', degree: '°',
  alpha: 'α', beta: 'β', gamma: 'γ', Gamma: 'Γ', delta: 'δ', Delta: 'Δ', epsilon: 'ε', varepsilon: 'ε', zeta: 'ζ',
  eta: 'η', theta: 'θ', Theta: 'Θ', iota: 'ι', kappa: 'κ', lambda: 'λ', Lambda: 'Λ', mu: 'μ', nu: 'ν', xi: 'ξ',
  pi: 'π', Pi: 'Π', rho: 'ρ', sigma: 'σ', Sigma: 'Σ', tau: 'τ', upsilon: 'υ', phi: 'φ', varphi: 'φ', Phi: 'Φ',
  chi: 'χ', psi: 'ψ', Psi: 'Ψ', omega: 'ω', Omega: 'Ω', quad: ' ', qquad: ' ', ',': ' ', ';': ' ', ':': ' ', '!': '', ' ': ' '
};

function mapScript(str, table, marker) {
  let out = '';
  for (const ch of String(str)) {
    if (!Object.prototype.hasOwnProperty.call(table, ch)) return marker + '(' + str + ')';
    out += table[ch];
  }
  return out;
}

export function texToText(input) {
  if (input == null) return '';
  let t = String(input);
  t = t.replace(/\\\\/g, '\n');                 // markdown 里转义的换行
  t = t.trim();
  if (/^```/.test(t)) return t;                 // 已是代码块，不动
  t = t.replace(/\$\$?/g, '');
  t = t.replace(/\\(?:text|mathrm|mathbf|mathit|mathsf|mathtt|operatorname|textbf)\{([^{}]*)\}/g, '$1');
  // 反复处理 \frac / \sqrt / 上下标，支持一层嵌套
  for (let pass = 0; pass < 2; pass++) {
    t = t.replace(/\\(?:d|t)?frac\s*\{([^{}]*)\}\s*\{([^{}]*)\}/g, (m, a, b) => {
      const na = /^[0-9a-zA-Z.]+$/.test(a) ? a : '(' + a + ')';
      const nb = /^[0-9a-zA-Z.]+$/.test(b) ? b : '(' + b + ')';
      return na + '/' + nb;
    });
    t = t.replace(/\\sqrt\s*\{([^{}]*)\}/g, (m, a) => '√(' + a + ')');
    t = t.replace(/\\sqrt\s+([0-9a-zA-Z])/g, '√$1');
    t = t.replace(/\^\{([^{}]*)\}/g, (m, a) => mapScript(a, SUP, '^'));
    t = t.replace(/\^([0-9a-zA-Z+\-])/g, (m, a) => mapScript(a, SUP, '^'));
    t = t.replace(/_\{([^{}]*)\}/g, (m, a) => mapScript(a, SUB, '_'));
    t = t.replace(/_([0-9a-zA-Z])/g, (m, a) => (/[0-9a-zA-Z]/.test(a) && SUB[a] ? SUB[a] : '_' + a));
  }
  t = t.replace(/\\overline\s*\{([^{}]*)\}/g, '$1').replace(/\\bar\s*\{([^{}]*)\}/g, '$1').replace(/\\vec\s*\{([^{}]*)\}/g, '$1');
  t = t.replace(/\\mod\b|\\bmod\b/g, ' mod ');
  t = t.replace(/\\(?:left|right|big|Big|bigg|Bigg)\b/g, '');
  t = t.replace(/\\([a-zA-Z]+)/g, (m, name) => (Object.prototype.hasOwnProperty.call(MACROS, name) ? MACROS[name] : name));
  t = t.replace(/\\([{}%_&$#])/g, '$1');
  t = t.replace(/[{}]/g, '');
  // 清理排版：行内多余空格、中文之间的多余空格
  t = t
    .split('\n')
    .map((line) => line.replace(/[ \t]+/g, ' ').replace(/([\u4e00-\u9fa5，。；：、（）《》])\s+(?=[\u4e00-\u9fa5，。；：、（）《》])/g, '$1').trim())
    .join('\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return t;
}

/* ------------------------------------------------------------------ 读种子题库 */
function loadSeeds() {
  const ctx = { console };
  ctx.window = ctx;
  vm.createContext(ctx);
  for (const c of COURSES) {
    const file = path.join(ROOT, c.seedFile);
    vm.runInContext(fs.readFileSync(file, 'utf8'), ctx, { filename: c.seedFile });
  }
  const raw = ctx.WB_RAW || [];
  const byCourse = {};
  for (const course of raw) {
    byCourse[course.id] = {
      name: course.name,
      chapters: (course.chapters || []).map((ch, idx) => ({
        num: idx + 1,
        title: ch.title,
        key: course.id + String(ch.id),
        examples: ch.examples || [],
        homework: ch.homework || []
      }))
    };
  }
  return byCourse;
}

function cleanQuestion(q, id) {
  const out = { id, type: q.type, stem: String(q.stem || '').trim() };
  if (q.type === 'single') out.options = (q.options || []).map((o) => String(o));
  if (q.type === 'single' || q.type === 'judge' || q.type === 'blank') out.answer = q.answer;
  else out.answer = String(q.answer == null ? '' : q.answer);
  if (Array.isArray(q.alt) && q.alt.length) out.alt = q.alt.slice();
  out.analysis = String(q.analysis || '');
  if (q.source) out.source = String(q.source);
  return out;
}

/* ------------------------------------------------------------------ 下载并解析 408-review */
function makeProxy() {
  const fn = function () { return p; };
  const p = new Proxy(fn, {
    get(t, k) {
      if (k === Symbol.toPrimitive) return () => '';
      if (k === 'then') return undefined;
      return p;
    },
    apply() { return p; }
  });
  return p;
}

async function fetchText(url, headers) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 45000);
  try {
    const res = await fetch(url, { headers: headers || { 'User-Agent': 'wb408-sync' }, signal: ctrl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.text();
  } finally {
    clearTimeout(timer);
  }
}

function readLocalMirror(rel) {
  if (!SOURCE_DIR) return null;
  const candidates = [path.join(SOURCE_DIR, rel), path.join(SOURCE_DIR, rel.replace(/\//g, '_'))];
  for (const p of candidates) {
    if (fs.existsSync(p)) return fs.readFileSync(p, 'utf8');
  }
  return null;
}

async function fetchUpstreamFile(rel) {
  if (SOURCE_DIR) {
    const local = readLocalMirror(rel);
    if (local == null) throw new Error('本地镜像缺少 ' + rel);
    return local;
  }
  const token = process.env.GITHUB_TOKEN || '';
  const strategies = [];
  if (token) {
    strategies.push({
      url: `https://api.github.com/repos/${UPSTREAM.repo}/contents/${rel}?ref=${UPSTREAM.ref}`,
      headers: { 'User-Agent': 'wb408-sync', Authorization: 'Bearer ' + token, Accept: 'application/vnd.github.raw' }
    });
  }
  strategies.push(
    { url: `https://raw.githubusercontent.com/${UPSTREAM.repo}/${UPSTREAM.ref}/${rel}`, headers: { 'User-Agent': 'wb408-sync' } },
    { url: `https://cdn.jsdelivr.net/gh/${UPSTREAM.repo}@${UPSTREAM.ref}/${rel}`, headers: { 'User-Agent': 'wb408-sync' } },
    { url: `https://fastly.jsdelivr.net/gh/${UPSTREAM.repo}@${UPSTREAM.ref}/${rel}`, headers: { 'User-Agent': 'wb408-sync' } }
  );
  let lastErr = null;
  for (const s of strategies) {
    try {
      return await fetchText(s.url, s.headers);
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`下载 ${rel} 失败：${lastErr && lastErr.message}`);
}

async function crawlUpstream() {
  const files = {};
  for (const rel of UPSTREAM.files) {
    try {
      files[rel] = await fetchUpstreamFile(rel);
      log('已获取', rel, (files[rel].length / 1024).toFixed(1) + ' KB');
    } catch (e) {
      log('跳过', rel, '—', e.message);
      if (rel === 'data/bank.js') throw e;   // 核心文件拿不到就整体失败
    }
  }

  // 1) 真题索引：window.BANK = { "2009-1": { c, ch, k, s, o?, a? } }
  const bctx = { window: {}, console };
  vm.createContext(bctx);
  vm.runInContext(files['data/bank.js'], bctx, { timeout: 10000 });
  const BANK = bctx.window.BANK || {};

  // 2) 逐章解析：register({ chapters, kps, qs })，qs 里带解析
  const qmap = {};
  for (const rel of Object.keys(files)) {
    if (!/^data\/(ds|co|os|cn)\d+(?:-vm)?\.js$/.test(rel)) continue;
    const regs = [];
    const ctx = { window: {}, console, register: (o) => { if (o) regs.push(o); } };
    for (const g of ['DSFIG', 'CNFIG', 'COFIG', 'OSFIG', 'VIZ']) ctx[g] = makeProxy();
    vm.createContext(ctx);
    try {
      vm.runInContext(files[rel], ctx, { timeout: 10000 });
    } catch (e) {
      log('解析告警', rel, e.message.slice(0, 100));
    }
    for (const r of regs) {
      for (const q of r.qs || []) {
        if (q && q.id) qmap[q.id] = q;
      }
    }
  }
  log('真题索引', Object.keys(BANK).length, '条，带解析', Object.keys(qmap).length, '条');
  return { BANK, qmap };
}

/* ------------------------------------------------------------------ 组装真题题目 */
const LETTERS = 'ABCDEFGH';

function lines(arr, prefix) {
  return (arr || []).filter((x) => x != null && String(x).trim() !== '').map((x) => prefix + texToText(x)).join('\n');
}

function choiceAnalysis(exp) {
  if (!exp) return '';
  const seg = [];
  if (exp.gist) seg.push('**考点**：' + texToText(exp.gist));
  if (exp.why) seg.push('**解析**：' + texToText(exp.why));
  if (exp.calc && exp.calc.length) {
    seg.push('**推导**：\n' + exp.calc.map((l, i) => (i + 1) + '. ' + texToText(l)).join('\n'));
  }
  if (exp.judge && exp.judge.length) seg.push('**判断**：\n' + lines(exp.judge, '- '));
  if (exp.tips && exp.tips.length) seg.push('**提示**：\n' + lines(exp.tips, '- '));
  if (exp.wrong && exp.wrong.length) seg.push('**易错**：\n' + lines(exp.wrong, '- '));
  return seg.join('\n\n');
}

function essayAnswer(exp) {
  const blocks = [];
  for (const item of exp.paper || []) {
    if (!item || typeof item !== 'object') continue;
    if (item.pre && String(item.pre).trim()) {
      blocks.push('```c\n' + String(item.pre).replace(/\s+$/, '') + '\n```');
    } else if (item.p && String(item.p).trim()) {
      blocks.push(texToText(item.p));
    }
  }
  if (!blocks.length) {
    const alt = [];
    if (exp.why) alt.push(texToText(exp.why));
    if (exp.calc && exp.calc.length) alt.push(exp.calc.map((l, i) => (i + 1) + '. ' + texToText(l)).join('\n'));
    if (exp.judge && exp.judge.length) alt.push(lines(exp.judge, '- '));
    if (alt.length) blocks.push(alt.join('\n\n'));
  }
  return blocks.join('\n\n');
}

function essayAnalysis(exp) {
  const seg = [];
  if (exp.gist) seg.push('**考点**：' + texToText(exp.gist));
  if (exp.tips && exp.tips.length) seg.push('**提示**：\n' + lines(exp.tips, '- '));
  return seg.join('\n\n');
}

function buildExam(upstream) {
  const byChapter = {};
  let skipped = 0;
  for (const [qid, b] of Object.entries(upstream.BANK)) {
    const m = /^(\d{4})-(\d+)$/.exec(qid);
    if (!m || !b || !b.c || !b.ch) continue;
    const year = Number(m[1]);
    const no = Number(m[2]);
    const key = b.c + Number(b.ch);
    const exp = upstream.qmap[qid] || null;
    const title = `${year} 年 408 真题 · 第 ${no} 题`;
    let q = null;
    if (b.k === '选择') {
      const opts = (b.o || []).map((o) => texToText(o));
      const ans = LETTERS.indexOf(String(b.a || '').trim().toUpperCase());
      if (opts.length < 2 || ans < 0 || ans >= opts.length) { skipped++; continue; }
      q = {
        id: `${key}-z${year}-${no}`,
        type: 'single',
        year, no,
        stem: texToText(b.s),
        options: opts,
        answer: ans,
        analysis: choiceAnalysis(exp),
        source: title
      };
    } else if (b.k === '综合') {
      if (!exp) { skipped++; continue; }
      const ans = essayAnswer(exp);
      if (!ans) { skipped++; continue; }
      q = {
        id: `${key}-z${year}-${no}`,
        type: 'short',
        year, no,
        stem: texToText(b.s),
        answer: ans,
        analysis: essayAnalysis(exp),
        source: title
      };
    } else {
      continue;
    }
    if (!byChapter[key]) byChapter[key] = [];
    byChapter[key].push(q);
  }
  for (const key of Object.keys(byChapter)) {
    byChapter[key].sort((a, b) => a.year - b.year || a.no - b.no);
  }
  log('生成真题', Object.values(byChapter).reduce((n, a) => n + a.length, 0), '道，跳过', skipped, '道（缺选项/缺解析）');
  return byChapter;
}

/* ------------------------------------------------------------------ 主流程 */
function readJsonIfExists(file) {
  try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { return null; }
}

function sameContent(a, b) {
  return JSON.stringify(a) === JSON.stringify(b);
}

async function main() {
  const seeds = loadSeeds();
  if (Object.keys(seeds).length !== COURSES.length) {
    throw new Error('种子题库读取不完整：' + Object.keys(seeds).join(','));
  }

  let upstream = { BANK: {}, qmap: {} };
  if (!NO_UPSTREAM) {
    try {
      upstream = await crawlUpstream();
    } catch (e) {
      log('上游题库抓取失败，本次只同步种子：', e.message);
    }
  }
  const examMap = buildExam(upstream);

  const oldManifest = readJsonIfExists(path.join(EX_DIR, 'manifest.json'));
  const oldChapterMeta = (oldManifest && oldManifest.chapters) || {};
  const manifestChapters = {};
  const stamp = nowIso();
  let changedFiles = 0;
  const totals = { examples: 0, homework: 0, exam: 0 };

  for (const c of COURSES) {
    const course = seeds[c.id];
    const dir = path.join(EX_DIR, c.id);
    if (!DRY_RUN && !fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
    for (const ch of course.chapters) {
      const rel = `exercises/${c.id}/${pad2(ch.num)}.json`;
      const file = path.join(ROOT, rel);
      const old = readJsonIfExists(file);
      // 种子的例题 / 课后习题：已有文档则保留文档里的（允许在仓库里手工改题），没有才用站点种子
      const examples = old && Array.isArray(old.examples) && old.examples.length
        ? old.examples
        : ch.examples.map((q, i) => cleanQuestion(q, `${ch.key}-ex${i + 1}`));
      const homework = old && Array.isArray(old.homework) && old.homework.length
        ? old.homework
        : ch.homework.map((q, i) => cleanQuestion(q, `${ch.key}-hw${i + 1}`));
      const exam = examMap[ch.key] || [];
      const body = {
        course: c.id,
        courseName: course.name,
        chapter: ch.num,
        chapterTitle: ch.title,
        updatedAt: (old && old.updatedAt) || stamp,
        sources: ['教材例题与课后习题', ...(exam.length ? ['408 统考历年真题（2009—2026）'] : [])],
        examples,
        homework,
        exam
      };
      const oldBody = old ? { ...old, updatedAt: '' } : null;
      const newBody = { ...body, updatedAt: '' };
      if (!old || !sameContent(oldBody, newBody)) {
        body.updatedAt = stamp;
        changedFiles++;
        log((DRY_RUN ? '[dry-run] 写入 ' : '更新 ') + rel, `例题 ${examples.length} · 课后 ${homework.length} · 真题 ${exam.length}`);
        if (!DRY_RUN) fs.writeFileSync(file, JSON.stringify(body, null, 2) + '\n', 'utf8');
      }
      const prev = oldChapterMeta[ch.key];
      manifestChapters[ch.key] = {
        course: c.id,
        num: ch.num,
        title: ch.title,
        path: rel,
        updatedAt: body.updatedAt,
        examples: examples.length,
        homework: homework.length,
        exam: exam.length
      };
      if (prev && prev.updatedAt && prev.updatedAt !== body.updatedAt) manifestChapters[ch.key].updatedAt = body.updatedAt;
      totals.examples += examples.length;
      totals.homework += homework.length;
      totals.exam += exam.length;
    }
  }

  const upstreamSummary = {
    id: UPSTREAM.id,
    name: UPSTREAM.name,
    repo: UPSTREAM.repo,
    url: UPSTREAM.url,
    site: UPSTREAM.site,
    license: UPSTREAM.license,
    count: totals.exam
  };
  const manifest = {
    version: 1,
    updatedAt: oldManifest && oldManifest.updatedAt && changedFiles === 0 ? oldManifest.updatedAt : stamp,
    generator: 'scripts/sync-exercises.mjs',
    note: '每章一个文档：exercises/<course>/<NN>.json；页面按本清单的 updatedAt 只拉取变更章节。',
    sources: [
      { id: 'seeds', name: '教材例题与课后习题（站点种子题库）', count: totals.examples + totals.homework },
      ...(totals.exam ? [upstreamSummary] : [])
    ],
    totals,
    chapters: manifestChapters
  };
  const manifestText = JSON.stringify(manifest, null, 2) + '\n';
  const oldManifestText = fs.existsSync(path.join(EX_DIR, 'manifest.json')) ? fs.readFileSync(path.join(EX_DIR, 'manifest.json'), 'utf8') : '';
  if (manifestText !== oldManifestText) {
    log((DRY_RUN ? '[dry-run] 写入 ' : '更新 ') + 'exercises/manifest.json');
    if (!DRY_RUN) fs.writeFileSync(path.join(EX_DIR, 'manifest.json'), manifestText, 'utf8');
  }
  log(`完成：${changedFiles} 个章节文档有变化 · 例题 ${totals.examples} · 课后 ${totals.homework} · 真题 ${totals.exam}`);
}

main().catch((e) => {
  console.error('[sync] 失败：', e && e.stack ? e.stack : e);
  process.exit(1);
});
