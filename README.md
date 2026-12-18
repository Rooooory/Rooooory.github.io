# Rooooory · 408 复习站

个人 408 复习单页应用：四科章节笔记可增删改，例题与课后习题可作答。
每一章的笔记是仓库里的一个独立文档（`notes/<科目>/<章号>.json`），页面直接读写仓库文件；习题作答进度保存在浏览器 `localStorage`。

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
| `study/js/data-ds.js` 等 | 四科种子数据：数据结构 8 章、计组 7 章、操作系统 5 章、计网 6 章 |
| `study/js/app.js` | 路由、视图渲染、笔记 CRUD、习题作答与判分 |
| `images/bg-street.jpg` | 全站背景图 |
| `images/favicon.svg` | 站点图标 |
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
- 作答记录与进度：只存在本机浏览器，换设备不同步。
- 种子题目来自严蔚敏 / 唐朔飞 / 汤小丹 / 谢希仁教材例题与课后题、408 真题及 408-review，仅供个人学习使用。
