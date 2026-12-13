# Glog

Glog 是一个中文个人博客。前端静态资源和 JSON API 由同一个 Cloudflare Worker 提供，文章、站点配置、会话和评论存储在 D1。项目包含可在后台删除的示例文章与原创 WebP 插画。

第一次部署请阅读 [Cloudflare 完整部署教程](./CLOUDFLARE_DEPLOY_GUIDE.md)。

## 本地运行

需要 Node.js 22.12 或更新的兼容版本。

```powershell
npm ci
Copy-Item .dev.vars.example .dev.vars
# 编辑 .dev.vars，设置至少 12 个字符的管理员密码
npm run dev
```

Wrangler 会打印本地访问地址，默认是 `http://127.0.0.1:8787`。打开 `/admin` 登录。开发命令会构建前端并初始化本地 D1。前端改动后重新运行构建，再刷新页面。

## 部署到 Cloudflare Workers

先用 Cloudflare 账户登录 Wrangler，创建免费计划下的一份 D1 数据库。

```powershell
npx wrangler login
npx wrangler d1 create glog
```

把返回的 `database_id` 填入 `wrangler.jsonc` 的 `d1_databases`，然后执行以下命令。

```powershell
npx wrangler d1 migrations apply glog --remote
npm run deploy
npx wrangler secret put ADMIN_PASSWORD
# 如需更改默认账户 admin，可设置以下 Secret
npx wrangler secret put ADMIN_USERNAME
```

部署完成后，用 Wrangler 输出的 `workers.dev` 地址访问站点，通过 `/admin` 登录。真实管理员密码应使用高强度随机值，只写入本地 `.dev.vars` 或 Worker Secret。更换管理员密码后，可用以下命令撤销旧会话。

```powershell
npx wrangler d1 execute glog --remote --command "DELETE FROM sessions"
```

应用默认仅使用 Workers、静态资源和 D1，适合按免费计划运行。平台的请求量、数据库行读写量和 CPU 都受账户计划限制，公开站点上线后可在 Cloudflare 控制台查看用量。站点日期字段按 UTC 生效。

## 写作与管理

- 「站点设置」可编辑主理人资料、首页标题、背景插画、格言、关于页、导航链接和可排序的首页区块。每个区块可组合标题、图片、Markdown 正文和链接。
- 文章编辑内容会在修改后自动保存到独立的 D1 草稿箱，也可以点击「手动保存草稿」或使用 Ctrl/⌘+S。草稿不公开发布，可从后台草稿箱继续编辑或删除。确认发布时需将发布状态设为「已发布」并保存文章。
- 文章编辑使用 CodeMirror 在线 Markdown 编辑器，支持语法高亮、行号、自动缩进、分栏实时预览、源码或预览单栏模式、快捷工具栏、`.md` / `.markdown` 导入和 `Ctrl/⌘+S` 保存。
- 支持 CommonMark、GFM 表格、多行和合并单元格表格、自动链接、任务清单、脚注、定义列表、缩写、emoji、Markdown 属性、原生 HTML、安全剧透、提示区块、折叠区块和 Mermaid 流程图。代码围栏支持常见语言高亮、`math` / `mermaid` / `audio` / `video` 围栏。
- 数学公式支持 `$...$`、`\\(...\\)`、`$$...$$`、`\\[...\\]` 和 `math` 围栏。还支持删除线、上标、下标、插入和标记高亮。常用语法可通过工具栏插入，帮助面板提供示例。
- 在文章上设置音乐或视频地址，可显示原生播放器。正文可用 `audio` 和 `video` 围栏，把直链放在围栏内指定媒体位置。可勾选打开文章时尝试播放音乐，浏览器要求用户手势时会显示播放按钮。
- 媒体设置使用站内路径或 HTTP(S) 直链；部署到 HTTPS 时建议使用 HTTPS。自有静态文件可放进 `public/` 再部署，大文件可使用外部媒体托管。静态文件和外链按其自身的公开权限访问。私密媒体需要独立的访问控制。
- 私密文章的正文、摘要、封面、音乐、视频和评论由 Worker 验证密码后提供。标题、日期、分类和标签作为目录信息公开，私密文章不会进入 RSS 和站点地图。Markdown 原生 HTML 经 DOMPurify 清理，扩展属性采用允许列表。
- 留言提交后待审核。可在后台公开、取消公开或删除。支持分类筛选、标签、时间归档、搜索、深色模式、点赞、RSS 和站点地图。

运行 `npm test` 可检查 Markdown 扩展渲染、公式、Mermaid 代码围栏和 HTML 消毒逻辑。

`npm run build` 输出前端到 `dist/`。`npm run art` 可重新生成仓库中的默认 WebP 插画。
