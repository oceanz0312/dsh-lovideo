# dsh-lovideo

[English](README.md) | 中文

lovideo 的 DeepSeek Harness 插件：在 DSH 的对话里用一句话做出任意风格的讲解视频。

- **导演**：一个 agent 预设（「lovideo 导演」）加一个 Skill，用的是 DSH 里选的模型。
- **制作**：在用户自己的电脑上进行。模型写每一镜的画面代码，本机 Chrome 逐帧渲染，再用 ffmpeg 拼成片。
- **风格**：官方风格从 lovideo.ai 下载（登录后免费），用户也可以把参考视频蒸馏成「我的风格」。
- **用户的图**：拖进对话的照片、截图、图表可以直接放进画面；导演把它们写进用到的那一镜，制作时插件把图放进这一镜的目录。
- **作品管理**：侧栏「lovideo 视频」里有作品、官方风格、我的风格和设置。对话里的卡片和管理页读的是同一份本机数据。
- **配音**：默认使用离线配音（首次做片前一键下载最小的 Kokoro 82M，哪台电脑都能跑），设置页按这台电脑的配置给每个模型标推荐 / 流畅 / 吃力 / 跑不动，用户自己选下载、切换模型和声音。用的那个配一部片子预计超过 3 分钟时，这部片子换成更快的，都来不及就退回系统语音。
- **配乐**：和配音分开设置。默认离线配乐（Stable Audio 3 Small，纯器乐，Mac 上一首几秒做好），也可以用自己的火山或 ElevenLabs key。
- **云服务只填一个 Key**：豆包语音、ElevenLabs、火山配乐的接口地址和模型都内置，声音从下拉里选（豆包内置网站上的 15 个，ElevenLabs 读账号里的），保存 Key 后自动试听，念出来了才切过去。不会弄 Key 的点「怎么拿到 API Key？」：可以让导演按随包的 `lovideo-setup` Skill 用浏览器替你开通、拿 Key，再用 `lovideo_configure` 填好；也可以复制说明发给别的 agent，或者照三步自己弄。系统自带语音、OpenAI 兼容收在「更多」里。会话里的检查卡一个按钮同时下载离线配音和配乐。
- **时长、配音、配乐、字幕**：支持 10 秒到 10 分钟（输入框快捷调节 10 秒到 5 分钟），每镜至少 15 秒；导演每次给出建议（配乐附中文说明和给模型的英文描述），用户在分镜卡上改，改过的导演再出分镜时照用户的来，改时长会自动请导演重出。成片下面三个开关随时切换，关掉的不播放、不进 MP4 和剪映工程。
- **导出**：MP4（可以把字幕烧进画面），或者在剪映专业版里直接打开。

用户看到的说明在 [docs/DETAIL.md](docs/DETAIL.md)。和网站保持一致的约定在 [docs/PROTOCOL.md](docs/PROTOCOL.md)。

## 演示

https://github.com/user-attachments/assets/88478f4b-a8f2-4b5e-9a8f-1afb25710616

## 安装

- **桌面版 / 网页版**：在 DeepSeek Harness「插件 → 添加插件」里填 npm 包名 `dsh-lovideo` 安装并重启。国内网络也建议用这个：DSH 装 npm 包时官方源连不上会自动换 npmmirror。填 GitHub 地址在国内可能装不上（Git 地址没有镜像可换）。npm 上新发的版本要过 24 小时才装得到（DSH 自带的 pnpm 的默认规则），想马上用新版、而且连得上 GitHub 时，填 `github:oceanz0312/dsh-lovideo#v<版本号>`。
- **命令行**：

```sh
dsh plugin --profile web add dsh-lovideo
```

第一次做片前点「准备」，电脑上没有的浏览器、ffmpeg、字体才会下载；每样都有国内镜像（npmmirror、jsDelivr、国内 PyPI 源），谁快用谁，一个地址卡住会自动换下一个。都下不动时会列出每个地址的原因，也可以自己装好 Chrome / Edge 或 ffmpeg 后再点一次。

## 交流群

用微信扫码加入「DeepSeek Harness & Lovideo」交流群，反馈问题、交流用法。

<img src="https://raw.githubusercontent.com/oceanz0312/dsh-lovideo/main/assets/wechat-group.png" alt="微信群「DeepSeek Harness & Lovideo」二维码" width="260">

微信群二维码 7 天有效，这一张到 12 月 9 日。过期了请在 Issues 里说一声，我们会换新的。

## 目录

| 路径 | 作用 |
| --- | --- |
| `src/host/` | 在 DSH 主机（Node）里运行：工具、本机接口（`/lovideo/api`）、制作、导出、蒸馏 |
| `src/client/` | 在 DSH 页面里运行：对话卡片、工具行、管理页（React 18，用 DSH 自带的 React） |
| `skills/lovideo-director/` | 导演的做法 |
| `cordis.patch.yml` | 注册插件和「lovideo 导演」预设 |
| `vendor/base-style/` | 蒸馏风格用的通用画布引擎和页面约定 |
| `vendor/jianying/` | 剪映导出器，从网站原样拷贝 |
| `vendor/tts/worker.py` | 离线配音、配乐的常驻进程（Apple 芯片用 mlx-audio，其他用 PyTorch；配乐的 PyTorch 版单独一个环境） |
| `test/` | 集成测试：用假模型和网站仓库里的一个风格，跑一遍制作和导出 |

本机数据放在 `~/.dsh/lovideo/`：`works/` 是作品，`styles/` 是风格，`runtime/` 放浏览器、ffmpeg、字体、剪映依赖和离线配音、配乐（`runtime/tts/`），`settings.json` 的权限是 0600。

## 开发

```bash
npm install
npm test               # 集成测试，约 30 秒，需要本机有 Chrome 和 ffmpeg
```

### 在 DeepSeek Harness 桌面版里热更开发

```bash
npm run dev:desktop    # 一次性：桌面版配置链接到本仓库，并打开后端热重载
npm run dev            # 开着：客户端改了自动重新打包
```

- **前端**（`src/client`）：存盘后约 1 秒，已打开的页面自动换上新插件，不用刷新（插件里的 React 状态会重置）。
- **后端**（`src/host`）：存盘后几秒内 DeepSeek Harness 在同一个进程里换上新代码。正在做的片子会先暂停，重载后点「继续」。
- `npm run dev:desktop` 和 `npm run dev:desktop:off` 要在桌面版彻底退出时运行（开着会被拦下，见下面「原理」），跑完再打开；之后改代码都不用重启。
- `npm run dev:desktop:status` 查看当前状态；`--profile <名字>` 换别的配置（默认 desktop）。
- 原理：用官方的 `dsh plugin add` 把桌面版的插件依赖改成 `link:` 到本仓库（它会自己把插件加进 profile 的插件列表）；profile 的 `cordis.patch.yml` 里加一段带标记的 `hmr` 配置，监听 `src/host`。这一段没有官方命令能加，只能脚本手写；官方不建议从外面改运行中的 profile，换掉已装的插件也要重启才会加载新代码，所以脚本要求先退出桌面版。客户端靠 DeepSeek Harness 轮询 `dist/client.js`；打包脚本先写临时文件再改名，保证它读到的永远是完整文件。

### 发版（先 GitHub、验过再 npm）

两种装法：在 DeepSeek Harness「插件 → 添加插件」里填 `dsh-lovideo`（从 npm 装，插件页会提示新版本、可以一键更新），或填 `https://github.com/oceanz0312/dsh-lovideo`（从 GitHub 装，不会提示更新；要固定版本填 `github:oceanz0312/dsh-lovideo#v<版本号>`）。npm 上新发的版本要过 24 小时才装得到：桌面版自带的 pnpm 默认不装 24 小时内刚发布的版本（`minimumReleaseAge` 默认 1440 分钟），填确切版本号 `dsh-lovideo@<版本号>` 也一样会被拦（2026-11-27 实测 0.6.0）；要马上用新版，填 GitHub 标签。从 GitHub 安装不会构建界面，所以 `dist/client.js` 跟着仓库走。

npm 不用在本机发：推 `v*` 标签时，GitHub Actions（`.github/workflows/publish-npm.yml`）先检查打包产物（`test/package.test.mjs`：界面格式、包里的文件清单、`package.json`），再用 npm 的可信发布发出去（不需要登录、不需要令牌）；这个版本 npm 上已经有了就什么都不发。只推 main 不会发 npm。npm 网站上 `dsh-lovideo` 的设置里已经绑定了本仓库和这个流程文件；改文件名要去那里同步改。发完在仓库的 Actions 页能看到结果。

在开发模式下把改动在桌面版里走通之后再发：

1. `npm test`
2. 把 `package.json` 的版本号加一，并改写 `lovideo.whatsNew`（这一版更新了什么，中英各一句，用户启动时的新版本提醒里会显示），提交到 main
3. `npm run release`：用已经提交的代码构建界面，只提交 `dist/client.js`，推送 main（不打标签，npm 还不会发）。工作区里没提交的改动不会混进去；脚本最后打印这次的提交号
4. 按用户的装法验一遍（这时只有 GitHub 上有新版）：
   - 桌面版「插件」里卸载 lovideo，再填 `https://github.com/oceanz0312/dsh-lovideo`（或脚本打印的 `github:oceanz0312/dsh-lovideo#<提交号>`）添加；
   - 添加后彻底退出 DeepSeek Harness（macOS 用 Cmd+Q，不是关窗口）再打开：换掉已装的插件要重启才会加载新代码；
   - 开一个新会话再试：改过的「lovideo 导演」模式和 Skill 只在新会话里生效，老会话还是旧的；
   - 把改到的地方点一遍，浅色、深色主题各看一遍，再把窗口拉窄看一遍；
   - 有问题就修好、提交，再从第 3 步来（还没打标签，npm 上没有这个版本，版本号不用再加）
5. 验过之后 `npm run release:tag`：确认本地 main 就是刚才推上去、验过的那个提交，打 `v<版本号>` 标签并推送，npm 随后自动发布。然后 `npm run dev:desktop` 回到开发模式

`npm run dev` 会改写 `dist/client.js`（开发版）。发版脚本会给它设 skip-worktree，git 不会把开发版当成改动；要看实际提交的版本用 `git show HEAD:dist/client.js`。

需要 DSH `>=0.2.2-rc.3 <0.3.0`。支持 macOS、Windows、Linux：电脑上没有 Chrome 或 ffmpeg 时，插件会下载 chrome-headless-shell 和静态版 ffmpeg。

## 需要注意的 DSH 约定

- 给导演发通知（`agent.followup`）时，消息必须带 `id` 和 `role: 'user'`。缺了这两个字段，会话历史会坏，DSH 会把这个会话从工作区里去掉。
- 后端不能留下没人接的 promise（比如单独写 `p.finally(...)` 而不处理它的拒绝）：DeepSeek Harness 把没人接的拒绝当成致命错误，整个后端会退出、桌面版要重启。后台任务一律用 `p.then(done, done)` 或自己 `catch`。
- 卡片挂在 `conversation.chat.turnTail` 上，所以工具行折叠起来以后卡片也看得见。工具行本身只显示一行（`tool.call.toolview`）。
- 打开外部网址（比如登录页）一律在页面里用 `window.open` 或 `target="_blank"` 的链接：桌面版会交给系统默认浏览器，网页版开新标签。不要让插件后端去跑 `open` / `explorer`：Windows 的 `explorer` 收到带 `?`、`&` 的网址可能打开文件夹，网页版远程访问时还会在跑 DSH 的那台电脑上打开。
- 客户端只用 DSH 的主题变量（`--dsw-alias-*`），不引用 DSH 的 UI 组件包。

## 社区目录收录声明

本项目授权 [DSH Plugin](https://dsh-plugin.org/) 收录本仓库，并在该站展示插件信息。
