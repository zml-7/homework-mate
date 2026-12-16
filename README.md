# 作业助手 · 手机版

> 参考 GitHub 项目 [Chaoxing-Homework-Assistant](https://github.com/3462974075-jpg/chaoxing-homework-assistant) 的功能思路，重写的一套**移动优先作业助手**：可安装到桌面的 PWA，加一个只在本机运行的 Node 服务；v1.1.0 起加入学习通视频进度助手，v1.2.0 起支持章节测验，v1.2.1 起补齐章节测验填空题/简答题填答；v1.3.0 起视频助手改为官方 1x 自动播放、自动答弹题与连播，不再伪造播放进度；v1.3.1 起章节测验扫描覆盖全部课程/章节，并保留已完成的历史记录；v1.3.2 起打开测验前会刷新 ktoken/enc，并修正已完成测验误标与 403 权限页误报；v1.3.3 起对存在未知任务状态的章节直接读取测验页真实状态，低于及格线需重做的测验保留为“待重做”；v1.4.0 起章节测验最高分低于80分即标为“低于80分”并计入未完成，低于80分的已完成测验会自动走重做入口；v1.4.1 起作业页按“章节测验 / 作业 / 考试”分类筛选；v1.4.2 起最高分低于80但没有重做次数的测验保留“已完成+低于80分”标记，不再进入自动重做，仍有重做次数的才按未完成处理；v1.5.0 起“视频”页直接列出各课程章节视频，点开即可进入观看；v1.5.1 起每份章节测验记录并显示真实满分；章节测验有重做次数时以“满分”为目标继续重做，没有重做次数时保留最高分；v1.6.0 起视频页的“自动完成”由软件后台用桌面模式按1x播放，结束后回到学习通核对任务点，确认完成才标为已完成；v1.6.1 修正章节测验重做规则：学习通已完成/已批阅的测验不再自动重做，只有学习通未完成或待重做的才进入队列；v1.7.0 起视频支持批量自动完成，每节经学习通确认后自动切下一节；v1.7.1 修复同章多视频选错播放器和播放器页面短暂失效后直接失败的问题；v1.7.2 在视频页加入当前视频的本节实时进度条，播放时按真实秒数填充。 v1.7.3 加入 Key 用量记录；v1.7.4 按刷视频/考试作业分类统计 AI 调用；v1.7.5 按 DeepSeek 官方价目换算人民币并区分高峰/空闲时段。 v1.7.6 移除 UID/本机路径展示，收紧数据目录和响应安全头，并加入隐私文档与提交前检查。v1.7.7 进一步隐藏学习通账号原文，并为本地状态变更 API 增加跨站请求拦截。
>
> 非官方项目，与超星学习通无关。

<p>
  <img src="docs/screenshots/01-home.png" width="24%" alt="工作台">
  <img src="docs/screenshots/02-works.png" width="24%" alt="作业列表">
  <img src="docs/screenshots/04-running.png" width="24%" alt="运行看板">
  <img src="docs/screenshots/07-settings.png" width="24%" alt="设置">
</p>

## 功能

| 模块 | 能力 |
| --- | --- |
| 工作台 | 未完成 / 24 小时内截止 / 已完成统计、三步引导、连接状态、最近截止作业、下一项推荐 |
| 作业 | 课程分组、搜索、筛选（全部 / 未完成 / 即将截止 / 已完成）、批量选择、作业详情与题目预览 |
| 章节测验 | 真实账号下点“章节测验”扫描全部课程、全部章节的任务点，把 `workid` 章节测验加入作业列表；自动判断已完成状态并保留历史记录，支持选择/判断题解答与保存/提交；学习通已完成/已批阅的测验不再自动重做；只有平台显示未完成或待重做的才进入队列；低分保留“低于满分”标记 |
| 运行 | 串行队列、百分比进度、五阶段步骤（取题 → 解答 → 核对 → 填答 → 提交/保存）、暂停 / 继续 / 停止、实时日志、逐题答案 |
| 等待确认 | 主观题提交前确认；非 99% 档展示「原答案 → 提交答案」；待提交作业可逐项确认提交 |
| AI 引擎 | DeepSeek / 通义千问 / Kimi / OpenAI / 自定义 OpenAI 兼容接口；连接测试；99% 档客观题三票多数 |
| 目标正确率 | 99 / 90 / 80 / 60 / 30% 五档，只调整选择题与填空题，按题数近似，不改主观题 |
| 学习通 | 演示模式；真实账号 HTTP 登录、课程与作业列表、题目解析、草稿保存与表单提交 |
| 视频 | 「视频」页签支持后台桌面模式自动完成和批量自动续播：按 1x 真实时长播放，结束后回到学习通核对任务点，确认完成才记成功；手机浏览器直接打开不记录学习进度；同章多视频按目标 objectId 精确选择；遇到人脸/拍照/滑块验证停住 |
| Key | 「Key」独立页按任务分类显示刷视频、考试/作业的本机 AI 调用次数、tokens 和估算人民币金额；AI 连通测试、其他程序和账户其他消耗不计入；之前的调用没有逐次记录 |
| 隐私 | 密钥仅保存在本机 `data/`（文件权限 600）、界面不回显已保存 Key、一键清除全部数据、密码字段默认隐藏 |
| PWA | 可安装到桌面、离线应用外壳（API 不缓存）、独立启动画面与主题色 |

## 作业助手安装包

作业助手是一个 PWA，占用本机 Node 服务的安装包是 ZIP，不是独立 Android APK：

[下载 作业助手-手机版-v1.7.7.zip](./作业助手-手机版-v1.7.7.zip)

解压后进入 `homework-mate` 目录，运行 `bash install.sh`（或已经配置好时运行 `./scripts/start.sh`）。DSH Go 是可选的运行宿主，不是作业助手本身。

## Android 安装包（DSH Go APK + 破甲插件）

在 Android 上使用时，先安装 DSH Go APK，再安装破甲插件：

- DSH Go 1.0.15 arm64 APK（202 MB，放在 GitHub Release 附件中）
- 破甲插件 `dsh-purge-community-1.7.26.tgz`

下载页：<https://github.com/zml-7/homework-mate/releases/tag/dsh-go-v1.0.15>

APK 超过 GitHub 普通仓库单文件 100 MB 限制，因此以 Release 附件发布；Release 同时提供插件 tgz 和 `SHA256SUMS.txt`。DSH Go 的源码与 AGPL-3.0 许可信息见 `third_party/dsh-go/`。

## 一键安装（作业助手 + 破甲插件）

安装流程会直接读取本仓库：

1. 安装作业助手的 Node 依赖。
2. 从 `plugins/dsh-purge-community` 打包破甲插件，调用 `dsh plugin` 安装到当前 DSH profile（默认 `web`）。
3. 启动作业助手本机服务。

在手机/Ubuntu 的 DSH 终端中执行：

```bash
git clone https://github.com/zml-7/homework-mate.git
cd homework-mate
bash install.sh
```

如果当前目录里已经有本项目，直接运行 `bash install.sh`。它默认读取当前 checkout 的插件源码；不在仓库目录时才会从 GitHub 克隆到 `~/homework-mate`。

常用选项：

- `bash install.sh --profile web`：指定要安装插件的 DSH profile。
- `bash install.sh --no-plugin`：只装作业助手。
- `bash install.sh --no-start`：安装后不启动服务。
- `bash install.sh --dry-run`：只打印计划。

插件安装完成后需要手动退出并重新打开 DSH 才会生效。视频自动完成还需要本机 Chromium，可用 `HM_CHROME_PATH` 指定其路径。安装脚本不处理你的账号、Cookie 或 API Key；这些仍然只保存在本机 `data/`。如果当前目录是带 `.git` 的仓库，安装前会先运行仓库隐私检查，检查失败会停止安装；插件依赖安装使用 `--ignore-scripts`。

## 快速开始

环境要求：Node.js 22+，Android / iOS 现代浏览器。章节测验的题干解码还需要 `python3` + `fonttools`：

```bash
pip install fonttools
```

项目已带 `package-lock.json` 和图标资源。

```bash
cd homework-mate
npm install            # 首次运行需要（已有 node_modules 可跳过）
./scripts/start.sh     # 启动本机服务，默认 http://127.0.0.1:8765/
```

打开 `http://127.0.0.1:8765/`。在手机浏览器菜单中选择 **「添加到主屏幕 / 安装应用」** 即可像 App 一样从桌面启动。停止服务：`./scripts/stop.sh`。

也可以直接：

```bash
PORT=8765 HOST=127.0.0.1 npm start
```

首次打开时还没有账号数据，有两种连接方式：

1. **演示模式（推荐先体验）**：首页点「体验演示」，7 项示例作业全部走本地内置题库，不访问学习通、不消耗 AI 额度，可完整体验选题、运行、确认、提交和日志。
2. **真实账号**：到「我的 → AI 引擎」填 API Key 并测试连接；再到「学习通」切到「真实账号」，填写学习通账号密码登录。

## 真实账号模式

1. **AI 引擎**：默认 DeepSeek，接口地址 `https://api.deepseek.com`，模型 `deepseek-chat`。也可以换成任意兼容 `/chat/completions` 的服务。
2. **学习通登录**：登录态保存在本机 `data/session.json`。遇到滑块、短信、二次验证时，先在手机浏览器打开学习通完成验证，再回来重试登录。
3. **刷新作业**：登录成功后自动拉取课程与作业；也可以在「作业」页右上角手动刷新。一次最多读取 10 门课程（`config.json` 可调）。
4. **开始运行**：默认**关闭自动提交**。每题先解答、填答并保存（暂存），你可以在「运行」页点开作业核对答案，再逐项点「提交这次作答」。
5. **建议**：第一次使用真实账号时先挑一项不重要的作业验证完整流程，确认当前学校/课程页面结构与读取、提交逻辑兼容，再批量使用。

真实模式实现方式：

- 学习通用「桌面 UA + Cookie 会话 + AES 登录表单」的 HTTP 流程；
- 课程、作业列表、作答页题目来自服务端 HTML 解析；
- 暂存与提交复用页面 `#submitForm` 的字段和 `pyFlag`、`questionIds`、`ua`、`formType` 等参数，提交前调用 `/work/validate`；
- 页面改版、字段缺失或提交被拒时，作业会标记失败并把答案保留在题目详情里，可复制后手动填写。

> **验证边界**：本仓库的演示流程、AI 设置、解析器、队列、确认与提交状态已通过自动化测试和 390×844 手机视口端到端检查。真实学习通页面会随学期和版本改版；使用时需按实际页面调整 `src/cx.mjs` 的选择器。仓库不包含账号 Cookie、密码或 API Key。

## 视频进度助手（v3.0.1）

![视频页签](docs/screenshots/08-video.png)

底部「视频」页签提供一个独立的用户脚本（`public/userscripts/cx-video-stealth.user.js`，v3.0.1）。它只在浏览器中打开学习通课程视频页面时生效，学习通 App 内部不会自动注入。

### 安装 / 更新

1. 用 **X浏览器** 打开学习通课程视频页。X浏览器自带用户脚本管理器；Android Firefox、Kiwi Browser + Tampermonkey 也可以使用（X浏览器里已经安装过旧版 v2.x 的话，必须更新到 v3.0.1）。
2. 在本机服务运行时打开脚本地址，点「安装 / 更新」：`http://127.0.0.1:8765/userscripts/cx-video-stealth.user.js`。
3. 打开视频页。如果浏览器拦截了自动播放，手动点一次播放即可；之后脚本会自动播放、续播和处理弹题。
4. 保持页面开着。视频必须按官方真实时长走完，进度才会记入学习通。遇到人脸/拍照/滑块验证会停下，需要你本人处理；视频结束后脚本会尝试自动点下一节。

### 它做什么

- **只做官方 1x，不接管播放器**：不覆盖 `HTMLMediaElement.prototype.currentTime`、`playbackRate`、`ended`，不静音、不循环、不伪造进度；学习通自己的播放器生成加密心跳和进度上报，所以任务点正常记录。
- **自动答弹题**：识别 `.ans-videoquiz` 等视频弹层，解析单选/多选/判断题的题干和选项，通过 X浏览器的 `GM_xmlhttpRequest` 调用本机接口 `/api/video/answer`，由已配置的 DeepSeek 给出答案；自动勾选、提交，答对后点「继续学习」并恢复播放。答错时把已试答案作为反馈重试。
- **自动续播与下一节**：视频被暂停时自动恢复；视频结束后尝试点下一节，部分播放器选择器需要在真实页面上微调。
- **安全停下**：检测到滑块、验证码、人脸/拍照验证或其他不明弹层时暂停自动续播，不会乱点。
- **字体还原**：弹题若使用 `cxSecretStyle` 字体混淆，服务端用 `scripts/decode_font.py` + `fonttools` 还原题干和选项后再交给 AI。
- 脚本元数据请求 `GM_xmlhttpRequest` 并 `@connect 127.0.0.1`；普通网页 `fetch` 访问 127.0.0.1 会被浏览器的本机地址保护拦截，X浏览器自带的 GM 跨域接口可以正常调用。

### 实测

- 3 秒视频仿真验证：脚本不调用 `video.playbackRate`、不改 `currentTime`，只调用合法播放/暂停和 DOM 点击。
- 开源项目的视频弹题测试页：自动选中多选题 A、B、D，提交后判定正确并点击「继续学习」；分别验证了 `GM_xmlhttpRequest` 与普通 fetch 两条路径（GM 优先）。
- 本机 `/api/video/answer` 用一道简单题实测真实返回 `{"ok":true,"choices":["A"]}`；X浏览器 GM 接口的跨域与私网访问限制已按该方式处理。
- 当前 40 项测试全部通过。弹题选择器与流程参考 [hanxing0432/learn_supernova_explosion](https://github.com/hanxing0432/learn_supernova_explosion)（GPL-3.0）。

### 边界

- 学习通按真实时长核对视频进度；本课程的 `schooldoublespeed` 为 0，实测一次性补报整段时长会返回 `isPassed:false`。**1.5x/2x 加速不会被记入进度**，所以 v3 已去掉加速档和虚拟时钟。
- 自动弹题当前覆盖单选、多选、判断题；其他题型会停在题目上。
- 页面 DOM 和播放器结构更新时，需要按实际页面调整 `QUIZ_*` / `MANUAL_GATE` 选择器。
- 作业助手的本机服务需要保持运行，才能从脚本地址更新脚本，以及让弹题 AI 接口可用。

## 章节测验


普通的「作业」列表接口（`work/list`）只返回老师发布的作业，**章节测验不在里面**。章节测验是每个章节知识卡片里的 `workid / workA` 任务点，所以 v1.2.0 增加了单独的扫描入口：

1. 在真实账号下打开「作业」页，点右上角的 **「章节测验」**。
2. 扫描会在后台进行：课程 N/M、章节 N/M、已找到 N 项会实时显示在顶部横幅里；找到的测验会陆续出现在作业列表中（标有「章节测验」灰色徽标）。
3. 扫描完成后，章节测验和普通作业一样可以勾选、查看题目详情、交给 AI 解答、保存与提交。
4. 扫描只处理**有未完成任务点的章节**，结果与普通作业缓存一起保存在 `data/works.json`；普通作业刷新会保留已扫描到的章节测验。

处理流程：

- 读取课程页的隐藏参数，请求 `mooc2-ans.chaoxing.com/mooc2-ans/mycourse/studentcourse` 拿到章节树；
- 对全部章节请求 `mooc-ans/knowledge/cards?num=0..3`，解析 `mArg` 数据里的 `workid` 附件，收集 `workid/jobid/ktoken/enc/cpi`；利用章节剩余任务数和非测验任务的 `isPassed` 状态推断测验是否已完成；
- 打开时先重新读取章节卡片，刷新 ktoken/enc/jobid，再走 `mooc-ans/api/work`，避免缓存令牌过期导致 403；章节测验页 403 会明确提示权限/解锁问题；
- 题干与部分选项带 `cxSecretStyle` 字体混淆，用 `scripts/decode_font.py` + `fonttools` 还原真实文字（字形哈希映射表放在 `resource/font_map_table.json`）；
- 保存/提交走页面自己的 `addStudentWorkNew` / `addStudentWorkNewWeb` 表单接口，自动填 `answer<qid>`、`pyFlag`、`answerwqbid` 等字段。

当前限制：

- 自动填答支持**单选、多选、判断、填空、简答**题。填空题按页面编辑器字段 `answerEditor<qid><n>` 与 `answer<qid>` 回填写入；简答题写入 `answer<qid>` / 编辑器字段。简答题属于主观题，默认会等待你确认后再保存/提交；
- 扫描会比较慢，课程/章节多时需要一两分钟以上；扫描期间不能同时启动作业队列或退出账号；
- 章节测验列表只覆盖未完成的章节；章节或测验页面结构改版时，需要调整 `src/cx.mjs` 的选择器；
- 已批阅/已完成的测验不会出现题目页，打开时会提示不需要重复作答。

## 运行策略

在「我的 → 运行策略」里修改，即时保存，从下一次运行开始生效：

- **自动提交**：开 = 解完直接提交；关 = 先暂存，逐项确认提交。默认关。
- **主观题确认**：简答、写作、翻译、编程题在填答前暂停，查看答案后确认或跳过。默认开。
- **目标正确率**：99% 时可选三票多数；90/80/60/30% 会按比例把部分客观题改成干扰答案，填答前暂停让你确认。30% 档会标红提示。
- **高正确率（三票多数）**：只在 99% 档、且存在客观题时生效。三次作答逐题取多数；三次都不一致时采用相对多数并在解析里标注，建议人工核对。
- **单项超时**：AI 单次请求的等待上限，默认 120 秒。

99% 指「目标正确率」，实际正确率取决于题目、模型和资料完整度，不构成任何结果承诺。

## 数据与隐私

所有数据保存在本机 `data/`：

| 文件 | 内容 |
| --- | --- |
| `config.json` | 接口地址、模型、运行策略、用户名、演示模式开关 |
| `secrets.json` | AI API Key、学习通密码（文件权限 600，不通过接口回显） |
| `session.json` | 登录 Cookie 与登录标记 |
| `works.json` | 作业列表缓存 |
| `last-run.json` | 最近一次运行进度、答案与日志 |
| `ai-usage.json` | 按刷视频/考试作业分类的 AI 调用次数、token、估算金额（不保存题目、答案或对话） |

- 浏览器只拿到 `hasApiKey`、`apiKeyHint`、`usernameHint` 等脱敏状态，不会拿到明文 Key、学习通账号、登录 UID 和本机绝对路径。
- `data/` 已加入 `.gitignore`，发布或分享项目时不要提交该目录。详见 [PRIVACY.md](PRIVACY.md) 与 [SECURITY.md](SECURITY.md)。
- 服务默认只监听 `127.0.0.1`。如果设置 `HOST=0.0.0.0` 给同一局域网的其他设备用，请自行确认网络环境可信。
- 「我的 → 数据与隐私 → 清除全部数据」会删除上述文件并重置演示模式。运行中的队列需要先停止。
- 提交前可运行 `npm run privacy:check`，检查敏感文件和密钥模式是否意外进入 Git。

## 配置项

| 环境变量 | 默认值 | 说明 |
| --- | --- | --- |
| `PORT` | `8765` | 本机监听端口 |
| `HOST` | `127.0.0.1` | 监听地址（手机本机使用保持默认） |
| `DATA_DIR` | `./data` | 数据目录，可指向其他可写位置 |
| `DEMO_SPEED` | `1` | 演示流程速度倍率，测试里用 `0.015` 加速 |

## 测试

```bash
npm test
```

当前 40 项测试全部通过：

- `tests/solver.test.mjs`：JSON 提取、题型归一化与答案校验、目标正确率、提示词结构；
- `tests/cx.test.mjs`：课程卡片、作业列表、题目与题型解析、章节列表与章节测验（单选/多选/判断、字体映射）解析；
- `tests/api.test.mjs`：页面与健康检查、视频脚本静态路由、演示登录、自动提交、低正确率确认与跳过、暂停/继续、关闭自动提交后的手动提交、主观题确认、作业刷新保留完成状态、清除数据；
- `tests/video-userscript.test.mjs`：v3 元数据与 GM 接口、不接管播放器时钟/倍速、真实弹题 DOM 识别、本机 AI 提交与续播/下一节逻辑；
- `tests/chapter-quiz-submit.test.mjs`：章节测验保存/提交请求的构造（模拟网络请求，不触碰真实测验），包括答案字段、判断题 true/false 映射、填空题编辑器字段与回退字段、简答题字段、validate 调用和缺答案阻断。

章节测验扫描与打开已在本机真实账号上做过只读验证；具体课程数量、完成情况和题目内容不随仓库公开。真实页面改版后可能需要按实际页面调整选择器和解析逻辑。

界面测试使用 Playwright 驱动 Chromium Headless Shell，在 390×844 手机视口检查了首页（未连接 / 演示）、作业列表、搜索筛选、题目详情、选择批量运行、运行中、等待确认、答案详情、视频页签、设置页、AI 连接失败提示、保存后手动提交、安装说明与清除确认；无横向溢出，除故意触发的 AI 接口失败外无控制台错误。

视频脚本另外用真实 3 秒 WebM 视频做了无头浏览器实测（见上文「实测结果」）；该测试依赖 Chromium，因此没有放进 `npm test`，仓库测试里保留的是脚本静态契约检查。

## 目录结构

```text
homework-mate/
├─ server.mjs              本机 HTTP 服务与 API
├─ install.sh              一键安装作业助手与破甲插件
├─ src/
│  ├─ config.mjs           配置/密钥/会话/重置
│  ├─ demo-data.mjs        7 项示例作业
│  ├─ solver.mjs           AI 调用、解析校验、三票、目标正确率
│  ├─ runner.mjs           队列、阶段、暂停/停止/确认
│  ├─ font.mjs             调用字体解码辅助脚本并缓存结果
│  ├─ cx.mjs               学习通真实账号 HTTP 客户端（作业、视频、章节测验）
│  └─ util.mjs
├─ public/
│  ├─ index.html
│  ├─ styles.css           移动端深色界面
│  ├─ app.js               单页应用逻辑
│  ├─ js/icons.js          内联 SVG 图标
│  ├─ manifest.webmanifest PWA 清单
│  ├─ sw.js                应用外壳缓存（不缓存 API / 用户脚本）
│  ├─ userscripts/
│  │  └─ cx-video-stealth.user.js  学习通视频自动助手（油猴脚本 v3.0.1）
│  └─ icons/               192/512/maskable/apple 图标
├─ scripts/start.sh        一键启动
├─ scripts/stop.sh         停止服务
├─ scripts/decode_font.py  章节测验字体混淆解码（需 fonttools）
├─ resource/font_map_table.json 字形哈希映射表
├─ tests/                  测试
├─ docs/screenshots/       本机截图
└─ plugins/
   └─ dsh-purge-community/ 当前安装的破甲插件源码快照 v1.7.26（MIT，独立许可证）
```

## API 速览

| 方法 | 路径 | 作用 |
| --- | --- | --- |
| GET | `/api/state` | 配置（脱敏）、登录状态、作业、当前运行 |
| POST | `/api/settings` | 保存 AI 与运行策略 |
| POST | `/api/ai/test` | 测试 AI 接口 |
| POST | `/api/login` | 演示登录 `{demo:true}` 或真实登录 `{username,password}` |
| POST | `/api/logout` | 退出并清除登录缓存 |
| POST | `/api/works/refresh` | 刷新作业列表（保留已扫描的章节测验） |
| POST | `/api/works/chapter-quizzes` | 后台扫描全部课程、全部章节的章节测验，保留已完成历史（真实账号） |
| POST | `/api/works/open` | 读取某作业题目预览 |
| POST | `/api/run` | 按 `workIds` 启动队列 |
| POST | `/api/run/pause` / `/resume` / `/stop` | 控制队列 |
| POST | `/api/run/confirm` | `{taskId, decision:"submit"\|"skip"}`，处理等待确认或提交已保存作业 |
| POST | `/api/run/reset` | 清除最近一次运行记录 |
| POST | `/api/privacy/clear` | 清除本机全部数据 |
| GET | `/userscripts/cx-video-stealth.user.js` | 视频自动助手用户脚本 v3（需本机服务运行） |
| POST | `/api/video/answer` | 视频弹题 AI 答题本机接口（仅允许学习通来源或带 `X-HM-Video` 标记的 GM 请求） |

## 常见问题

- **打不开 / 安装按钮不可用**：确认 `./scripts/start.sh` 在运行，并且浏览器访问的是 `http://127.0.0.1:8765/`。Service Worker 与安装能力只在 localhost 或 HTTPS 下可用；用局域网 IP 访问时能正常使用页面，但不能离线安装。
- **端口被占用**：`PORT=8770 ./scripts/start.sh`，然后访问对应端口。
- **章节测验按钮不见/扫描报错**：仅真实账号支持；先确认已登录学习通；扫描失败时会提示原因。题干解码报错时执行 `pip install fonttools` 后重试。
- **章节测验运行到一半失败**：常见选择、判断、填空、简答题已支持自动填答；遇到特殊交互题型时会在题目详情保留答案，可手动完成。
- **登录提示需要验证**：先在手机浏览器中完成学习通的滑块或短信验证；工具不会绕过验证码。
- **真实作业提交失败**：先看题目详情里的报错与提示；保留的答案可以复制。提交失败通常是页面字段变化、作业已截止或登录态失效。
- **视频脚本面板没出现**：确认脚本管理器已启用、当前页面是 `*.chaoxing.com` 的视频播放页、浏览器已经刷新；学习通 App 内不会运行油猴脚本。
- **视频脚本不自动连播**：面板里打开「连播：开」；不同版本播放器的「下一节」按钮选择器可能不同，需要改脚本里的 `NEXT_SELECTORS`。
- **想从零再来**：设置页最下方「清除全部数据」，或在服务停止后删除 `data/` 目录（会丢失账号与缓存）。

## 致谢

- 功能与交互灵感来自 [3462974075-jpg/chaoxing-homework-assistant](https://github.com/3462974075-jpg/chaoxing-homework-assistant)（学习通作业助手桌面版）。
- 协议字段与页面结构参考公开的学习通网页行为及该项目 README；此手机版为独立重写实现。

## License

[MIT](LICENSE)
