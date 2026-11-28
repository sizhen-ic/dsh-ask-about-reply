<p align="center">
  <img src="icon.svg" width="72" height="72" alt="" />
</p>

<h1 align="center">回答旁路提问</h1>

<p align="center">
  在 <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> 里，为每条助手回答配一个追问窗口 ——
  带着整段对话的上下文回答，却不往对话里写一个字。
</p>

<p align="center">
  <a href="README.md">English</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="LICENSE">MIT</a>
</p>

![回答旁边浮出的追问窗口，正常渲染 LaTeX、表格与代码块](docs/preview.png)

## 为什么做这个

读一长段回答时，总有一句话没接住。要在输入框里问，就得另起一轮：重新跑一遍 agent、
把对话记录撑长、还容易把原本的思路带偏 —— 只为了弄懂一个词。

这个插件把这个问题挪到回答旁边：由一次独立的模型调用在一个只属于这条回答的小窗口里回答。
会话日志、模型的上下文、主对话本身全都保持原样；窗口自己保留后续追问，
所以它像这条对话的一个分支，而不是新开一个对话。

## 功能

- **每条回答一个按钮**：问号按钮加入每条已完成回答的操作栏（复制 / 分支 / 反馈旁边）。
- **可移动、可调大小的窗口**：拖标题栏移动，拖右下角手柄改大小；位置和大小限制在可视区内并记在浏览器里。`Esc` 关闭。
- **整段对话作为上下文**：回答前 Host 读取会话日志，从开头一直到这条回答（默认 4 万字符，
  超长时优先丢弃最旧的消息），在记录中标出正在讨论的那条，并带上本窗口之前的追问。
- **与主对话一致的渲染**：回答交给应用自己的 `MarkdownText` 渲染，标题、列表、表格、
  带复制/换行工具条的代码块以及 LaTeX（`$…$`、`$$…$$`）都和正式回答一致。
  该模块不可用时会退回内置的 Markdown 子集，而不是坏掉。
- **流式输出**：NDJSON 增量随模型生成实时显示，可随时停止。
- **不写入会话**：不追加任何事件、不开启新回合，模型可见的历史不变。

## 环境要求

| | |
|---|---|
| DeepSeek Harness | 0.2.x —— 在 **Desktop 0.2.2-rc.5**（`desktop` profile）上开发与验证 |
| Host 服务 | `webServer`、`llm`、`sessionQuery`（均为官方 Web / Desktop 组合自带） |
| 模型 | 任何可通过 `ctx.llm` 访问的 provider / model，可在配置行里修改（默认 `deepseek-account` / `deepseek-flash`） |

本插件是 Web 客户端 bundle：需要 Web GUI（Desktop 窗口或 `dsh web`）。纯 CLI 的 profile 里它自动不激活。

## 安装

### 从插件页安装

1. **设置 → 插件 → 添加插件**
2. 选择本目录（含 `package.json` 的那一层）
3. 确认开关为开启，然后刷新 GUI 页面

### 用插件管理工具

```text
plugin_manager(action: "install_bundle", target: "<本目录的绝对路径>")
```

### 手动（写进 profile）

```jsonc
// ~/.dsh/profiles/<profile>/package.json
{
  "dependencies": { "dsh-ask-about-reply": "file:C:/path/to/ask-about-reply" },
  "dsh": { "profile": { "bundles": ["dsh-ask-about-reply"] } }
}
```

重启应用（新增的**客户端** bundle 刷新页面后生效；已安装的改动同样需要刷新页面）。

## 使用

1. 等一条回答生成完毕 —— 它的操作栏里会出现问号按钮。
2. 点一下，窗口从右侧打开，顶部引用这条回答的开头。
3. 写下没看懂的地方；`Ctrl/Cmd + Enter` 也可以直接发送。
4. 回答流式显示；继续问就是同一分支的延续。
5. 拖标题栏移动、拖右下角改大小，`Esc` 关闭。

每条回答各有一份问答记录，**清空**只清这一份，与主会话无关。

## 工作原理

```text
客户端（浏览器）                                 Host（与应用同进程）
──────────────────────────────────────────     ──────────────────────────────────────────
conversation.chat.assistant-actions  ──┐
  每条回答一个「?」按钮                │
  <dialog> 窗口，拖动 / 缩放           │
  fetch POST /dsh-ask-about-reply/ask ─┴──►  sessionQuery.inspectSession(sessionId)
                                               └─ 到这条回答为止的记录
                                             ctx.llm.stream({ provider, model, ... })
                                               └─ NDJSON 增量 ──► 面板
```

| 组成 | 文件 | 作用 |
|---|---|---|
| Host 插件 | [`index.js`](index.js) | 注册 loopback 路由、从会话日志组装上下文、流式返回回答 |
| 客户端插件 | [`client.js`](client.js) | 注册操作栏条目并渲染窗口 |
| Bundle patch | [`cordis.patch.yml`](cordis.patch.yml) | 插入 Host 行 |
| 元数据 | [`locale/zh.json`](locale/zh.json)、[`locale/en.json`](locale/en.json)、[`icon.svg`](icon.svg) | 插件列表里的标题、描述、图标 |

### 路由

`POST /dsh-ask-about-reply/ask` —— 仅本机回环，JSON 入、NDJSON 出：

```json
{ "sessionId": "session-…", "messageId": "…", "question": "…", "history": [{ "q": "…", "a": "…" }] }
```

```text
{"type":"meta","snippet":"…","stats":{…}}
{"type":"delta","text":"…"}
{"type":"done","chars":243}
```

`GET /dsh-ask-about-reply/health` —— 当前模型、服务可用性、页面最近上报的启动阶段，
以及客户端图里是否有本包。`POST /dsh-ask-about-reply/hello` —— 页面启动时的上报。

## 配置

所有字段都在 bundle 行里，写进 profile 补丁即可在升级后保留：

| 字段 | 默认值 | 含义 |
|---|---|---|
| `provider` | `deepseek-account` | 侧栏回答使用的 provider |
| `model` | `deepseek-flash` | 侧栏回答使用的模型 |
| `contextMessages` | `0` | 作为上下文引用的消息条数；`0` = 到该回答为止的全部 |
| `maxChars` | `40000` | 上下文引用的字符上限 |
| `maxQuestionChars` | `4000` | 单个问题的字符上限 |
| `maxHistoryTurns` | `12` | 同一窗口里更早的问答轮数 |
| `maxTokens` | `1600` | 单次回答的输出上限 |
| `timeoutMs` | `120000` | 单次回答的超时时间 |

```yaml
# ~/.dsh/profiles/<profile>/cordis.patch.yml
- id: ask-about-reply
  config:
    model: deepseek-flash
    maxChars: 20000
```

## 数据与隐私

- **读取**：当前会话自己的消息，通过 `sessionQuery`（活动会话或已落盘的会话）。
- **发送给模型**：上述记录、本窗口的提问、你刚问的问题，仅此而已。
- **本地保存**：每条回答的问答记录与窗口位置大小，存在本浏览器的 `localStorage`，清站点数据即消失。
- **不落盘**：回答本身从不进入会话日志。
- **网络**：Host 路由只监听回环地址，且不校验 GUI 的 cookie，因此本机任何进程都能调用；关闭该 bundle 即可移除。

## 已知限制

- 窗口是模态浮层：打开时主输入框不接收输入（`Esc` 关闭，背后页面仍可滚动）。
- 按钮只出现在**已完成**的回答上，被中断的半截回答没有。
- 侧栏回答不能调用工具，也看不到附件里的图片内容。
- 面板挂在按钮所属的消息行内，该行被虚拟滚动卸载时窗口会关闭。
- 渲染一致性依赖应用继续暴露 `@deepseek-ai/dsh-client-ui-primitives`；将来若不暴露，会降级为内置的 Markdown 子集。

## 开发

```text
ask-about-reply/
├── index.js            Host 半：路由、上下文、流式
├── client.js           Web 半：操作栏条目、窗口、渲染
├── cordis.patch.yml    插入 Host 行的 bundle 补丁
├── package.json        `dsh.bundle` 与 `dsh.client` 声明
├── locale/{en,zh}.json 插件列表元数据
├── icon.svg            插件图标
└── docs/preview.png    上方截图
```

没有构建步骤：两半都是普通的 ESM / 浏览器模块。迭代方式：

1. 改 `client.js`（或 `index.js`），客户端改动刷新 GUI 页面即可。
2. Host 改动把行关掉再打开（`plugin_manager` 的 `set_plugin`），加载器会重新 import。
3. `GET /dsh-ask-about-reply/health` 会报告运行中实例看到的状态；页面每次启动都会向
   `/hello` 上报阶段，因此读一次 health 就能判断浏览器半是否加载。

## 许可

[MIT](LICENSE) © 2026 sizhen-ic
