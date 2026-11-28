<p align="center">
  <img src="icon.svg" width="72" height="72" alt="" />
</p>

<h1 align="center">Ask about a reply</h1>

<p align="center">
  A follow-up window beside every assistant reply in <a href="https://github.com/deepseek-ai/deepseek-harness">DeepSeek Harness</a> —
  answers from the whole conversation, writes nothing back to it.
</p>

<p align="center">
  <a href="README.zh.md">中文说明</a> ·
  <a href="CHANGELOG.md">Changelog</a> ·
  <a href="LICENSE">MIT</a>
</p>

![The follow-up window beside a reply, rendering LaTeX, a table and a fenced code block](docs/preview.png)

## Why

Reading a long answer, one sentence does not land. Asking in the composer starts a
new turn: it re-runs the agent, grows the transcript and pulls the conversation off
course — just to understand a phrase.

This plugin moves that question beside the answer. A one-shot model call answers it
in a small window that belongs to that reply. The session log, the model's context
and the conversation itself stay exactly as they were, and the window keeps its own
thread of follow-ups, so it behaves like a branch of the conversation instead of a
new chat.

## Features

- **A button on every reply.** A question mark joins the copy/branch/feedback actions
  of each finished assistant message.
- **Movable, resizable window.** Drag the title bar to move it, drag the bottom-right
  grip to resize it; position and size are clamped to the viewport and remembered per
  browser. `Esc` closes it.
- **The whole conversation as context.** Before answering, the Host quotes the session
  log from the beginning up to that reply (40 000 characters by default, oldest
  messages dropped first), marks the reply under discussion, and replays the earlier
  questions of the same window.
- **Assistant-grade rendering.** Answers go through the application's own
  `MarkdownText`, so headings, lists, tables, fenced code with its copy/wrap toolbar
  and LaTeX (`$…$`, `$$…$$`) match a real reply. If that module is unavailable the
  plugin falls back to a built-in Markdown subset instead of breaking.
- **Streaming answers.** NDJSON deltas arrive as the model produces them, with a stop
  button that aborts the call.
- **Nothing written to the session.** No events are appended, no turn is started, the
  model's visible history does not change.

## Requirements

| | |
|---|---|
| DeepSeek Harness | 0.2.x — developed and tested against **Desktop 0.2.2-rc.5** (`desktop` profile) |
| Host services | `webServer`, `llm`, `sessionQuery` (all part of the stock web/desktop compositions) |
| Model | any provider/model reachable through `ctx.llm`; configured per row (default `deepseek-account` / `deepseek-flash`) |

The plugin is a Web-client bundle: it needs the Web GUI (Desktop window or `dsh web`).
A CLI-only profile simply leaves it inactive.

## Install

### From the Plugins page

1. **Settings → Plugins → Add plugin**
2. Pick this directory (the one containing `package.json`)
3. Turn the row on if it is off, then reload the GUI page

### With the plugin-manager tool

```text
plugin_manager(action: "install_bundle", target: "<absolute path to this directory>")
```

### Manual (profile package)

```jsonc
// ~/.dsh/profiles/<profile>/package.json
{
  "dependencies": { "dsh-ask-about-reply": "file:C:/path/to/ask-about-reply" },
  "dsh": { "profile": { "bundles": ["dsh-ask-about-reply"] } }
}
```

Then restart the app (a newly added **client** bundle is picked up on reload; a changed
one needs a reload of the page as well).

## Usage

1. Wait for a reply to finish — the question-mark button appears in its action row.
2. Click it. The window opens on the right with the opening line of that reply quoted.
3. Type what did not make sense. `Ctrl/Cmd + Enter` also sends.
4. The answer streams in; ask again to continue the same branch.
5. Move the window by its title bar, resize it from the corner, close it with `Esc`.

Each reply keeps its own thread. **Clear** empties it; nothing is shared with the
session.

## How it works

```text
client (browser)                              host (same process as the app)
──────────────────────────────────────────    ─────────────────────────────────────────
conversation.chat.assistant-actions  ──┐
  "?" button per reply                 │
  <dialog> panel, drag/resize          │
  fetch POST /dsh-ask-about-reply/ask ─┴──►  sessionQuery.inspectSession(sessionId)
                                             └─ transcript up to that reply
                                           ctx.llm.stream({ provider, model, ... })
                                             └─ NDJSON deltas ──► panel
```

| Piece | File | Role |
|---|---|---|
| Host plugin | [`index.js`](index.js) | Registers the loopback routes, assembles context from the session log, streams the answer |
| Client plugin | [`client.js`](client.js) | Registers the action-strip entry and renders the window |
| Bundle patch | [`cordis.patch.yml`](cordis.patch.yml) | Inserts the Host row |
| Metadata | [`locale/en.json`](locale/en.json), [`locale/zh.json`](locale/zh.json), [`icon.svg`](icon.svg) | Plugin list title, description, icon |

### Routes

`POST /dsh-ask-about-reply/ask` — loopback only, JSON in, NDJSON out:

```json
{ "sessionId": "session-…", "messageId": "…", "question": "…", "history": [{ "q": "…", "a": "…" }] }
```

```text
{"type":"meta","snippet":"…","stats":{…}}
{"type":"delta","text":"…"}
{"type":"done","chars":243}
```

`GET /dsh-ask-about-reply/health` — configured model, service availability, the last
stages the page reported, and whether the client graph carries this package.
`POST /dsh-ask-about-reply/hello` — the page's boot announcement.

## Configuration

Every field lives in the bundle row, so a profile patch survives upgrades:

| Field | Default | Meaning |
|---|---|---|
| `provider` | `deepseek-account` | LLM provider id for the side answer |
| `model` | `deepseek-flash` | Model id for the side answer |
| `contextMessages` | `0` | Messages quoted as context; `0` = the whole conversation up to the reply |
| `maxChars` | `40000` | Cap on the quoted context |
| `maxQuestionChars` | `4000` | Cap on one question |
| `maxHistoryTurns` | `12` | Earlier turns of the same window included |
| `maxTokens` | `1600` | Output-token cap per answer |
| `timeoutMs` | `120000` | Deadline for one answer |

```yaml
# ~/.dsh/profiles/<profile>/cordis.patch.yml
- id: ask-about-reply
  config:
    model: deepseek-flash
    maxChars: 20000
```

## Data and privacy

- **Read:** the current session's own messages, through `sessionQuery` (live or persisted).
- **Sent to the model:** that transcript, the questions of this window, and your new
  question. Nothing else.
- **Stored locally:** per-reply question history and the window geometry, in this
  browser's `localStorage`. Clearing site data removes them.
- **Not stored anywhere:** the answers themselves never enter the session log.
- **Network:** the Host route listens on loopback only and does not check the GUI
  cookie, so any local process can call it. Turn the bundle off to remove it.

## Limitations

- The window is a modal dialog: while it is open the composer does not take text
  (`Esc` closes it, the page behind still scrolls).
- The button only exists on **finalized** replies; an interrupted partial gets none.
- The side answer cannot call tools and cannot see attachments' bytes or images.
- The panel mounts inside the message row that owns the button; if that row is
  unmounted (virtualized scrolling far away) the window closes.
- Rendering parity depends on the app exposing `@deepseek-ai/dsh-client-ui-primitives`;
  a future release that stops doing so downgrades to the built-in Markdown subset.

## Development

```text
ask-about-reply/
├── index.js            Host half — routes, context, streaming
├── client.js           Web half — action-strip entry, window, rendering
├── cordis.patch.yml    Bundle patch that inserts the Host row
├── package.json        `dsh.bundle` + `dsh.client` declarations
├── locale/{en,zh}.json Plugin-list metadata
├── icon.svg            Plugin icon
└── docs/preview.png    Screenshot used above
```

There is no build step: both halves are plain ESM / browser modules. To iterate:

1. Edit `client.js` (or `index.js`), reload the GUI page for client changes.
2. For Host changes, toggle the row off and on (`plugin_manager` `set_plugin`) — the
   loader re-imports the module.
3. `GET /dsh-ask-about-reply/health` reports what the running instance sees; the page
   announces each boot stage on `/hello`, so a single health read shows whether the
   browser half loaded.

## License

[MIT](LICENSE) © 2026 sizhen-ic
