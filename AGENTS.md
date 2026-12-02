# AGENTS.md

给在这个仓库里干活的 agent 看的说明。目录、开发、发版的完整步骤在 [README.zh.md](README.zh.md)（英文版 [README.md](README.md)，两份内容要一致，改一份就同步改另一份），协议在
[docs/PROTOCOL.md](docs/PROTOCOL.md)，这里只写动手前必须知道的规矩。

## 这是什么

`dsh-lovideo` 是 lovideo 的 DeepSeek Harness（DSH）插件：`src/host/` 在 DSH 主机（Node）里跑，
`src/client/` 在 DSH 页面里跑（React 18，用 DSH 自带的 React），`skills/` 是随包的 Skill。
这是公开仓库，也会发到公共 npm。

## 常用命令

- `npm install`
- `npm test`：集成测试，约 30 秒，需要本机有 Chrome 和 ffmpeg
- `npm run dev`：客户端改了自动重新打包
- `npm run dev:desktop` / `dev:desktop:off` / `dev:desktop:status`：桌面版热更开发，要在桌面版彻底退出时运行

## 做完一件事的标准

1. `npm test` 通过。
2. 提交并推送 `main`。只提交自己这次改的文件；别的会话可能同时在改这个仓库，不要把别人的改动一起提交，
   也不要重置或丢弃看不懂的改动。
3. **不要自己发版。** `npm run release` 和 `npm run release:tag` 只在任务明确要求发版时才运行。
   发版中间有一步要人在桌面版里按用户的装法验一遍（README.zh.md「发版」第 4 步），agent 替代不了；
   推 `v*` 标签会自动发到 npm，发出去收不回来。

要求发版时，严格按 README.zh.md「发版」的五步走：先加版本号并改写 `package.json` 的 `lovideo.whatsNew`
（中英各一句），`npm run release` 只推 main，验过之后才 `npm run release:tag`。

## 写代码的规矩

- **界面文字全走字典。** 用 `src/client/i18n.js` 的 `t()` / `useT()`，新文字同时写进
  `src/client/locale/zh.js` 和 `en.js`；`test/i18n.test.mjs` 会检查两份的键和占位符一致。
- **读改写作品走跨进程锁**（`src/host/lock.js`）：桌面版和网页版可能同时开着。
- **下载走 `src/host/download.js`**：带两段超时和镜像，不要自己写下载。
- **Key 不经工具参数。** 需要用户的 Key 时让用户在卡片里自己粘贴，不要把 Key 放进工具入参或日志。
- **`dist/client.js` 不手工提交。** 它由发版脚本用已提交的代码构建后单独提交；开发版改动已被
  skip-worktree 忽略。
- **`vendor/jianying/` 是从网站原样拷贝的**，不要手改；要更新用 `npm run sync-vendor -- <网站包目录>` 同步。
- **三个平台都要能跑**：macOS、Windows、Linux。不要写死路径分隔符、shell 或只有某个系统才有的命令。
- **代码注释和提交说明用中文**，和现有的保持一致。
- **公开仓库不放私有信息**：本机路径、私有仓库名、公司邮箱、任何密钥都不能进代码、测试、文档和提交记录。

## DSH 宿主的坑

README.zh.md「需要注意的 DSH 约定」一节是必读的，最容易踩的三条：

- 后端不能留下没人接的 promise，否则整个 DSH 后端会退出。后台任务一律 `p.then(done, done)` 或自己 `catch`。
- 给导演发通知（`agent.followup`）必须带 `id` 和 `role: 'user'`，缺了会话历史会坏。
- 客户端只用 DSH 的主题变量（`--dsw-alias-*`），不引用 DSH 的 UI 组件包，也不自带 React。

## 验证时别影响正在用的环境

- 改 `src/host` 会触发开发 profile 热重载，正在做的片子会暂停。和别的会话同时验证前先确认没人在做片子。
- 验证安装包时用隔离的 `DSH_HOME`，不要动日常用的桌面版配置。

## 和网站的关系

插件调用的网站接口（设备码登录、风格下载等）在网站仓库里，约定写在 [docs/PROTOCOL.md](docs/PROTOCOL.md)。
接口要改时两边一起改，并同步更新这份协议；只在本仓库里改调用方会和线上对不上。
