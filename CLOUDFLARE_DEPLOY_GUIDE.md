
# Glog 部署到 Cloudflare Workers：纯小白教程

这份教程专门对应当前仓库里的 Glog 项目。跟着顺序执行即可，不需要先学会 Cloudflare、数据库或服务器。

部署完成后，Glog 的前端页面、后端 API 和 D1 数据库都会使用 Cloudflare。你不需要购买虚拟主机，也不需要自己维护 Linux 服务器。

## 你最后会得到什么

- 一个 workers.dev 访问地址，例如 https://glog.你的账户子域名.workers.dev
- 一个 Cloudflare D1 数据库，用来保存文章、站点设置、登录会话、评论和点赞
- /admin 管理后台
- 使用 Cloudflare Secret 保存的管理员账号和密码
- 可选的自定义域名，例如 blog.example.com

## 完整流程

1. 安装 Node.js
2. 登录 Cloudflare
3. 安装项目依赖
4. 创建 D1 数据库
5. 把 D1 的 ID 写入 wrangler.jsonc
6. 把数据库表结构迁移到远程 D1
7. 构建并部署 Worker
8. 设置管理员密码
9. 打开网站并登录后台
10. 可选绑定自己的域名

本文命令按照 Windows PowerShell 编写。

---

## 第 1 步：准备 Cloudflare 账号

打开 Cloudflare 官网并注册或登录账号。

如果你还没有账号，先完成邮箱验证。登录后不需要先手动创建 Worker，后面的 wrangler deploy 会创建它。

建议准备：

- 一个 Cloudflare 账号
- 一个可以接收验证码的邮箱
- 一个强密码
- 如果要使用自定义域名，准备一个已经添加到 Cloudflare 的域名

自定义域名不是第一步必须项。第一次部署可以先使用 Cloudflare 自动提供的 workers.dev 地址。

---

## 第 2 步：安装 Node.js

Glog 当前使用 Mermaid 和 CodeMirror，建议使用 Node.js 22.12 或更新版本。

安装完成后，关闭原来的 PowerShell 窗口，重新打开一个 PowerShell，输入：

~~~powershell
node --version
npm --version
~~~

如果能看到版本号，说明 Node.js 已经安装成功。

如果提示无法识别 node，关闭 PowerShell 后重新打开再试。仍然无法识别时，重新安装 Node.js，并确认安装程序允许它加入 PATH。

---

## 第 3 步：进入 Glog 项目目录

如果项目在 D:\project\blog2，执行：

~~~powershell
cd D:\project\blog2
~~~

确认自己进入了正确目录：

~~~powershell
Get-ChildItem
~~~

你应该能看到这些文件或文件夹：

~~~text
src
public
migrations
package.json
package-lock.json
wrangler.jsonc
~~~

如果看不到 package.json，不要继续执行部署命令。先进入正确的项目目录。

---

## 第 4 步：安装项目依赖

在项目目录执行：

~~~powershell
npm ci
~~~

这一步会根据 package-lock.json 安装项目依赖，包括 Vite、Wrangler、Markdown 插件、KaTeX、Mermaid、CodeMirror 和图片处理工具。

第一次安装可能需要几分钟。看到 added packages 和 found 0 vulnerabilities，就代表安装完成。

如果 Windows 提示 npm.ps1 无法执行，可以改用：

~~~powershell
npm.cmd ci
~~~

后面的 npm run deploy 也可以改成 npm.cmd run deploy。

---

## 第 5 步：登录 Cloudflare

在项目目录执行：

~~~powershell
npx wrangler login
~~~

浏览器会打开 Cloudflare 授权页面。

在浏览器里允许 Wrangler 访问你的 Cloudflare 账号。授权完成后回到 PowerShell。

检查登录状态：

~~~powershell
npx wrangler whoami
~~~

如果能显示你的 Cloudflare 账号信息，说明登录成功。

如果浏览器没有自动打开，PowerShell 通常会打印一个登录地址。复制它到浏览器打开即可。

如果 whoami 仍然显示未登录，再执行一次 npx wrangler login。

> 以后所有 npx wrangler 命令都会作用于当前登录的 Cloudflare 账号。部署前确认登录的是你想使用的账号。

---

## 第 6 步：创建远程 D1 数据库

在项目目录执行：

~~~powershell
npx wrangler d1 create glog
~~~

成功后会显示一段配置，其中有一个类似这样的值：

~~~text
database_id = "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
~~~

复制这个 database_id。

如果提示名为 glog 的数据库已经存在，可以先查看数据库列表：

~~~powershell
npx wrangler d1 list
~~~

如果列表里已经有 glog，记下它对应的 database ID，不需要重复创建。

如果列表里没有你以为存在的数据库，通常是因为 Wrangler 登录了另一个 Cloudflare 账号。先运行：

~~~powershell
npx wrangler whoami
~~~

---

## 第 7 步：把 database_id 写入配置

打开 Wrangler 配置：

~~~powershell
notepad .\wrangler.jsonc
~~~

找到：

~~~json
"database_id": "00000000-0000-0000-0000-000000000000"
~~~

把它改成刚才复制的真实 ID，例如：

~~~json
"database_id": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx"
~~~

不要修改这些字段：

~~~json
"binding": "DB",
"database_name": "glog",
"migrations_dir": "migrations"
~~~

保存并关闭记事本。

最终的 d1_databases 部分应当类似：

~~~json
"d1_databases": [
  {
    "binding": "DB",
    "database_name": "glog",
    "database_id": "xxxxxxxx-xxxx-xxxx-xxxx-xxxxxxxxxxxx",
    "migrations_dir": "migrations"
  }
]
~~~

### 非常重要

如果仍然保留全是 0 的占位 ID，部署或迁移数据库时会失败。

---

## 第 8 步：决定是否保留示例文章

当前项目包含：

~~~text
migrations/0001_init.sql
migrations/0002_examples.sql
~~~

其中：

- 0001_init.sql 创建数据库表
- 0002_examples.sql 插入 4 篇示例文章
- 0003_drafts.sql 创建云端草稿箱。你发布的草稿内容会保存在 D1，不会公开显示

第一次执行远程迁移时，示例文章会写入你的远程 D1。

如果你希望第一次打开网站时就有内容，保留它即可。

如果你想从空博客开始，在第一次执行远程迁移之前删除示例迁移文件：

~~~powershell
Remove-Item .\migrations\0002_examples.sql
~~~

如果你已经执行过远程迁移，不要再删除已经应用过的迁移文件。此时可以登录后台，逐篇删除示例文章。

---

## 第 9 步：把表结构迁移到远程 D1

确认 wrangler.jsonc 已经填好真实 database_id 后，执行：

~~~powershell
npx wrangler d1 migrations apply glog --remote
~~~

Wrangler 可能会询问是否继续。输入 y。

成功后会看到尚未应用的迁移文件已经应用。当前项目会依次创建文章、站点设置、评论、点赞和云端草稿箱所需的数据表。

这一步会创建 settings、posts、sessions、rate_limits、comments、reactions 和 drafts 表。

### 远程和本地的区别

下面这个命令只操作本地测试数据库：

~~~powershell
npm run db:local
~~~

下面这个命令才会操作 Cloudflare 上的远程数据库：

~~~powershell
npx wrangler d1 migrations apply glog --remote
~~~

部署到线上时一定要使用 --remote。

---

## 第 10 步：第一次部署 Worker

执行：

~~~powershell
npm run deploy
~~~

这个脚本实际会依次执行 npm run build 和 wrangler deploy。

构建过程会把前端打包到 dist，然后由 Worker 同时提供页面、JavaScript、CSS、图片资源、API、RSS、站点地图和 robots.txt。

第一次部署时 Wrangler 可能会询问是否创建或启用 workers.dev 子域名。

如果你还没有自定义域名，建议选择启用。这样可以先用 Cloudflare 提供的测试地址访问网站。

部署完成后，终端通常会显示类似：

~~~text
Published glog
https://glog.你的账户子域名.workers.dev
~~~

复制这个地址。

如果终端没有明显显示地址，也可以在 Cloudflare Dashboard 打开 Workers & Pages → glog → Settings / Domains & Routes 查看。

---

## 第 11 步：设置管理员账号和密码

### 设置管理员密码

执行：

~~~powershell
npx wrangler secret put ADMIN_PASSWORD
~~~

PowerShell 会提示你输入密码。

输入一个至少 12 个字符的强密码。建议使用大写字母、小写字母、数字和特殊符号，不要使用博客名字，也不要使用本地测试密码。

输入密码时，终端不会显示字符，这是正常的。输入完成后按 Enter。

建议使用密码管理器生成随机密码，不要直接照抄教程里的示例密码。

### 设置管理员用户名

管理员用户名默认是 admin。

如果你想继续使用默认用户名，不需要执行任何命令。

如果你想换成自己的用户名，执行：

~~~powershell
npx wrangler secret put ADMIN_USERNAME
~~~

然后输入新的用户名。

### Secret 设置后仍然提示未配置

如果设置 Secret 后仍然看到“请先配置至少 12 个字符的 ADMIN_PASSWORD”，再次执行：

~~~powershell
npm run deploy
~~~

然后刷新浏览器。

---

## 第 12 步：打开网站并登录后台

假设你的地址是：

~~~text
https://glog.你的账户子域名.workers.dev
~~~

打开首页：

~~~text
https://glog.你的账户子域名.workers.dev/
~~~

打开管理后台：

~~~text
https://glog.你的账户子域名.workers.dev/admin
~~~

登录信息：

- 用户名：没有设置 ADMIN_USERNAME 时就是 admin
- 密码：你刚才通过 wrangler secret put ADMIN_PASSWORD 输入的密码

进入后台后，建议先做这些事：

1. 打开站点设置
2. 修改站点名称和副标题
3. 填写自己的头像地址
4. 选择猫咪或白鸽插画主题
5. 修改首页问候语
6. 修改关于页面
7. 删除示例文章
8. 新建自己的文章
9. 发布一篇测试文章
10. 用无痕窗口打开，确认公开页面正常

---

## 第 13 步：检查部署是否成功

依次检查以下地址：

首页：

~~~text
https://你的域名/
~~~

文章列表：

~~~text
https://你的域名/posts
~~~

管理后台：

~~~text
https://你的域名/admin
~~~

API：

~~~text
https://你的域名/api/site
~~~

API 应该返回 JSON，并且能看到 config 和 posts 字段。

RSS：

~~~text
https://你的域名/rss.xml
~~~

站点地图：

~~~text
https://你的域名/sitemap.xml
~~~

---

## 第 14 步：绑定自己的域名

这一步是可选的。建议先确认 workers.dev 地址正常，再绑定自定义域名。

### 前提

你的域名需要在 Cloudflare 中处于可管理状态。

如果域名还没有添加到 Cloudflare：

1. 打开 Cloudflare Dashboard
2. 选择 Add a site
3. 输入域名
4. 选择计划
5. 按 Cloudflare 提供的 nameserver 修改域名注册商设置
6. 等待 Cloudflare 显示域名已激活

### 添加自定义域名

在 Cloudflare Dashboard 中打开：

~~~text
Workers & Pages → glog → Settings / Domains & Routes
~~~

点击添加 Custom Domain，输入你想使用的域名，例如：

~~~text
blog.example.com
~~~

绑定完成后，用下面的地址访问：

~~~text
https://blog.example.com
https://blog.example.com/admin
~~~

如果 HTTPS 还没有立即可用，等待几分钟后刷新。不要绕过浏览器的证书安全提示。

---

## 第 15 步：以后如何更新博客程序

以后修改代码后，进入项目目录执行：

~~~powershell
cd D:\project\blog2
npm ci
npx wrangler d1 migrations apply glog --remote
npm run deploy
~~~

如果没有新的数据库迁移，Wrangler 会提示没有迁移需要应用，这是正常的。

Glog 新增数据库功能时，会新增一个编号递增的迁移文件，例如 0003_drafts.sql。先用上面的 --remote 命令应用所有尚未运行的迁移，再部署 Worker。这样线上草稿箱等新功能才会有对应的数据表。

只修改前端或后端代码时，直接执行：

~~~powershell
npm run deploy
~~~

新增数据库迁移文件时，推荐顺序是：

~~~powershell
npx wrangler d1 migrations apply glog --remote
npm run deploy
~~~

---

## 第 16 步：修改管理员密码或撤销登录

修改管理员密码：

~~~powershell
npx wrangler secret put ADMIN_PASSWORD
~~~

如果想让所有旧登录会话立刻失效，执行：

~~~powershell
npx wrangler d1 execute glog --remote --command "DELETE FROM sessions"
~~~

执行后，所有已经登录的管理员都会被要求重新登录。

---

## 第 17 步：不要上传这些文件

以下内容不应该提交到 Git 或上传到公开仓库：

~~~text
.dev.vars
.wrangler/
.npm-cache/
node_modules/
dist/
~~~

当前项目的 .gitignore 已经忽略它们。

特别注意：

- .dev.vars 里可能有本地管理员密码
- Cloudflare 线上管理员密码不写入 .dev.vars
- 线上密码使用 wrangler secret put ADMIN_PASSWORD
- 不要把密码写进 src/worker.js
- 不要把密码写进 README.md
- 不要把密码提交到 GitHub

如果误提交了密码，立刻更换 Secret：

~~~powershell
npx wrangler secret put ADMIN_PASSWORD
npx wrangler d1 execute glog --remote --command "DELETE FROM sessions"
~~~

---

## 第 18 步：免费额度说明

Cloudflare 免费计划适合个人博客和低到中等访问量。

当前项目主要使用 Workers、Workers Static Assets、D1 和 Workers Secret。

免费额度和限制可能随着 Cloudflare 政策调整。部署前请查看官方限制页面。

个人博客需要特别关注：

- Worker 请求量
- D1 每日读取量
- D1 每日写入量
- D1 数据库容量
- 图片和视频的外部托管流量
- Mermaid 和 Markdown 资源的前端包体积

文章中的音乐、视频和远程 GIF 使用它们自己的地址和流量，不会自动变成 Cloudflare R2 文件。大视频建议使用专门的视频托管服务，博客正文只填写播放器地址。

---

## 第 19 步：常见错误

### npm ci 提示 lock file 不匹配

确认你在项目根目录：

~~~powershell
cd D:\project\blog2
npm ci
~~~

不要删除 package-lock.json 后再随意运行不同版本的 npm。

### wrangler login 后仍然显示未登录

执行：

~~~powershell
npx wrangler whoami
npx wrangler login
~~~

如果使用了多个 Cloudflare 账号，确认浏览器授权的是正确账号。

### D1 database ID 无效

打开：

~~~powershell
notepad .\wrangler.jsonc
~~~

检查 database_id 是否已经从全 0 占位 ID 改成真实 UUID。

### No such D1 database

执行：

~~~powershell
npx wrangler whoami
npx wrangler d1 list
~~~

确认当前登录账号中确实有名为 glog 的 D1 数据库。

### 后台提示没有配置管理员密码

执行：

~~~powershell
npx wrangler secret put ADMIN_PASSWORD
npm run deploy
~~~

密码必须至少 12 个字符。

### 首页能打开，但文章页面是 404

确认执行的是：

~~~powershell
npm run deploy
~~~

不要只运行 npm run build。npm run build 只构建本地 dist，不会上传到 Cloudflare。

### 自定义域名打不开

检查：

- 域名是否已经添加到 Cloudflare
- nameserver 是否已经切换
- Custom Domain 是否添加到了 glog 这个 Worker
- 浏览器访问的是否是 https 地址
- DNS 中是否存在冲突记录

### 改了代码，但线上没有变化

执行：

~~~powershell
npm run deploy
~~~

然后：

1. 使用 Ctrl + F5 强制刷新
2. 使用浏览器无痕窗口访问
3. 查看 Cloudflare Dashboard 中 Worker 的最新部署时间
4. 确认访问的是当前 Worker 域名

---

## 第 20 步：查看线上日志

如果线上页面报错，可以查看 Worker 日志：

~~~powershell
npx wrangler tail
~~~

然后在另一个浏览器窗口访问网站，观察 PowerShell 中的请求和错误。

退出日志查看：

~~~text
Ctrl + C
~~~

不要把包含管理员信息、Cookie 或 Secret 的日志截图公开发布。

---

## 一键复制版

在已经创建数据库、并且已经把真实 database_id 写入 wrangler.jsonc 后，最短流程是：

~~~powershell
cd D:\project\blog2
npm ci
npx wrangler login
npx wrangler d1 migrations apply glog --remote
npm run deploy
npx wrangler secret put ADMIN_PASSWORD
# 可选：修改管理员用户名
npx wrangler secret put ADMIN_USERNAME
~~~

第一次部署必须先完成：

创建 D1 → 写入 database_id → 运行远程迁移 → 部署 Worker

---

## 官方文档

- [Cloudflare Workers 入门](https://developers.cloudflare.com/workers/get-started/guide/)
- [Wrangler 命令](https://developers.cloudflare.com/workers/wrangler/commands/)
- [Cloudflare D1 文档](https://developers.cloudflare.com/d1/)
- [D1 迁移](https://developers.cloudflare.com/d1/reference/migrations/)
- [Workers Secrets](https://developers.cloudflare.com/workers/configuration/secrets/)
- [Workers 自定义域名](https://developers.cloudflare.com/workers/configuration/routing/custom-domains/)
- [Workers 免费计划与限制](https://developers.cloudflare.com/workers/platform/pricing/)
- [D1 限制](https://developers.cloudflare.com/d1/platform/limits/)
