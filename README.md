# Rooooory · 408 复习站

个人 408 复习单页应用：四科章节笔记可增删改，例题与课后习题可作答，数据保存在浏览器 `localStorage`。

线上地址：https://rooooory.github.io/

## 目录

| 路径 | 说明 |
|---|---|
| `index.html` | 页面外壳：背景图、导航栏、首页 Banner |
| `study/style.css` | 全站样式（浅色 / 深色主题） |
| `study/js/theme.js` | 深浅色切换、导航栏滚动状态 |
| `study/js/md.js` | Markdown 渲染 |
| `study/js/store.js` | localStorage 读写（笔记、作答、进度） |
| `study/js/data-ds.js` 等 | 四科种子数据：数据结构 8 章、计组 7 章、操作系统 5 章、计网 6 章 |
| `study/js/app.js` | 路由、视图渲染、笔记 CRUD、习题作答与判分 |
| `images/bg-street.jpg` | 全站背景图 |
| `images/favicon.svg` | 站点图标 |

## 本地查看

纯静态站点，无构建步骤。用浏览器直接打开 `index.html`，或在目录里起一个静态服务：

```bash
python -m http.server 8765
# http://127.0.0.1:8765/
```

## 修改与发布

修改文件后提交并推送到 `main` 分支即可，GitHub Pages 会在 1–3 分钟内更新：

```bash
git add -A
git commit -m "update"
git push
```

> 页面刷新看不到变化时：先等 1–2 分钟，再按 `Ctrl+F5` 强刷（GitHub Pages 有缓存）。不要在网页上直接改 `index.html` 和本地副本两边同时改，否则容易互相覆盖。

## 数据说明

- 笔记、作答、进度存在各浏览器本地，换设备或清除站点数据会丢失。
- 种子题目来自严蔚敏 / 唐朔飞 / 汤小丹 / 谢希仁教材例题与课后题、408 真题及 408-review，仅供个人学习使用。
