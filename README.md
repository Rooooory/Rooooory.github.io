# Rooooory · 408 复习站

个人 408 复习单页应用：四科章节笔记可增删改，例题、课后习题与历年真题可作答。
- 笔记：每章是仓库里的一个独立文档（`notes/<科目>/<章号>.json`），页面直接读写仓库文件。
- 题库：每章是仓库里的一个独立文档（`exercises/<科目>/<章号>.json`），页面从仓库读取；GitHub Actions **每周一自动抓取**公开真题并同步。
- 作答进度保存在浏览器 `localStorage`。

线上地址：https://rooooory.github.io/

## 目录

| 路径 | 说明 |
|---|---|
| `index.html` | 页面外壳：背景图、导航栏、首页 Banner |
| `study/style.css` | 全站样式（浅色 / 深色主题） |
| `study/js/theme.js` | 深浅色切换、导航栏滚动状态 |
| `study/js/md.js` | Markdown 渲染 |
| `study/js/store.js` | 本机存储（笔记缓存、作答、进度） |
| `study/js/cloud.js` | 云端笔记：从 GitHub 仓库读回章节笔记、把修改提交回仓库 |
| `study/js/bank.js` | 题库加载：按 `exercises/manifest.json` 拉取各章题库文档并缓存 |
| `study/js/data-ds.js` 等 | 四科种子数据（笔记 + 备用题目）：数据结构 8 章、计组 7 章、操作系统 5 章、计网 6 章 |
| `study/js/app.js` | 路由、视图渲染、笔记 CRUD、习题作答与判分 |
| `scripts/sync-exercises.mjs` | 题库同步脚本（爬虫）：种子题 + 408-review 公开真题 → `exercises/` |
| `.github/workflows/update-exercises.yml` | 每周一自动跑同步脚本并提交 |
| `exercises/manifest.json` | 题库清单：各章路径、更新时间、题量 |
| `exercises/<科目>/<章号>.json` | 每章题库文档：`examples` 例题、`homework` 课后习题、`exam` 历年真题 |
| `notes/<科目>/<章号>.json` | **你的章节笔记文档**（在页面里写笔记后自动生成） |

## 笔记怎么存进 Git 仓库

1. 打开站点，点右上角 **「☁ 云端」**。
2. 按弹窗提示创建一个 **Fine-grained token**：
   - Repository access → Only select repositories → 只勾 `Rooooory/Rooooory.github.io`
   - Permissions → Repository permissions → **Contents: Read and write**
   - 生成后复制 `github_pat_…`
3. 把 Token 粘贴到弹窗里，点 **保存并连接**。
   - Token 只存在当前浏览器的 `localStorage`（键 `wb408.gh.v1`），不会写进仓库；随时可在 GitHub 撤销。
4. 之后在任意章节的「笔记」里新增、编辑、排序、删除笔记块，都会自动提交该章对应的文档：
   - 例：数据结构第 1 章 → `notes/ds/01.json`；计组第 7 章 → `notes/co/07.json`
   - 每章一个文件，互不影响；Git 提交记录里可以直接看到每次改动。
5. 换设备 / 清浏览器缓存后打开站点（无需 Token，仓库是公开的）：页面会列出 `notes/` 下已有文档并读回显示。
6. 某章点「恢复默认」会删除该章对应的仓库文档（种子内容仍然保留在前端数据里）；「☁ 存入仓库」可手动把当前章节再写一次。

章节文档格式（JSON，可直接在 GitHub 上查看或手改）：

```json
{
  "course": "ds",
  "courseName": "数据结构",
  "chapter": 1,
  "chapterTitle": "绪论",
  "updatedAt": "2026-12-18T09:00:00.000Z",
  "blocks": [
    { "id": "ds1-b1", "type": "knowledge", "title": "块标题", "content": "Markdown 内容" }
  ]
}
```

> 直接在 GitHub 网页改 `notes/` 里的文档也能生效：刷新站点后，页面按文件 sha 发现变化会重新拉取。若同时在页面里改了同一章，以最后提交的为准（冲突时页面会自动取最新 sha 再重试一次）。

## 题库怎么从仓库读取（每周自动更新）

习题页的题目不再是写死在页面里的：打开页面时，`study/js/bank.js` 先取同源的 `exercises/manifest.json`，再按 `updatedAt` 只拉取有变化的章节文档 `exercises/<科目>/<NN>.json`，其余用 `localStorage` 缓存；仓库题库拉不到时自动退回 `study/js/data-*.js` 里的内置种子题。

章节文档格式：

```json
{
  "course": "ds",
  "courseName": "数据结构",
  "chapter": 1,
  "chapterTitle": "绪论",
  "updatedAt": "2026-12-19T02:30:00Z",
  "sources": ["教材例题与课后习题", "408 统考历年真题（2009—2026）"],
  "examples":  [{ "id": "ds1-ex1", "type": "single", "stem": "…", "options": ["…"], "answer": 1, "analysis": "…", "source": "…" }],
  "homework":  [{ "id": "ds1-hw1", "type": "short", "stem": "…", "answer": "参考答案", "analysis": "…", "source": "严蔚敏 习题1.x" }],
  "exam":      [{ "id": "ds1-z2011-1", "type": "single", "year": 2011, "no": 1, "stem": "…", "options": ["…"], "answer": 0, "analysis": "…", "source": "2011 年 408 真题 · 第 1 题" }]
}
```

- `examples` / `homework`：来自站点种子题库（严蔚敏 / 唐朔飞 / 汤小丹 / 谢希仁教材例题与课后题）。文档已存在时**不会被覆盖**，可以直接在 GitHub 网页改题、加题。
- `exam`：由脚本从 [xundaoke/408-review](https://github.com/xundaoke/408-review) 抓取的 408 统考真题（2009—2026，选择 + 综合，带解析）；每次同步整体刷新这一项。
- 题目 `id` 稳定不变，作答记录按 `id` 存在浏览器里，题库更新后已答记录不会错位。

### 手动跑一次同步

```bash
node scripts/sync-exercises.mjs                 # 联网抓取并写回 exercises/
node scripts/sync-exercises.mjs --dry-run       # 只看会改哪些文件
node scripts/sync-exercises.mjs --source-dir D  # 用本地镜像目录（离线 / 走代理）
node scripts/sync-exercises.mjs --no-upstream   # 只同步种子，不抓真题
```

有 `GITHUB_TOKEN` 时会优先走 GitHub API 下载；没有则依次尝试 raw.githubusercontent、jsDelivr。

### 每周自动更新

`.github/workflows/update-exercises.yml` 已配置：**每周一 10:17（北京时间）** 自动运行同步脚本，有变化就以 `github-actions[bot]` 身份提交 `exercises/` 并推送，GitHub Pages 随后自动重建；也可以在仓库的 **Actions → Update exercises (weekly) → Run workflow** 手动触发。

## 本地查看

纯静态站点，无构建步骤。用浏览器直接打开 `index.html`，或在目录里起一个静态服务：

```bash
python -m http.server 8765
# http://127.0.0.1:8765/
```

## 修改与发布

修改前端文件后提交并推送到 `main` 分支即可，GitHub Pages 会在 1–3 分钟内更新：

```bash
git add -A
git commit -m "update"
git push
```

> 页面刷新看不到变化时：先等 1–2 分钟，再按 `Ctrl+F5` 强刷（GitHub Pages 有缓存）。

## 数据说明

- 笔记：连接 GitHub 后以仓库 `notes/` 文档为准，本机保留缓存；未连接时只存在本机浏览器。
- 题库：以仓库 `exercises/` 文档为准，本机缓存按 `updatedAt` 增量更新。
- 作答记录与进度：只存在本机浏览器，换设备不同步。
- 版权与署名：教材例题与课后题取自严蔚敏 / 唐朔飞 / 汤小丹 / 谢希仁教材，历年真题与解析来自开源项目 [xundaoke/408-review](https://github.com/xundaoke/408-review)（原创解析 CC BY-NC-SA 4.0；真题题干版权归原命题方）。本站仅作个人学习交流，非商业用途。
