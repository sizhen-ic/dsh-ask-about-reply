/**
 * ask-about-reply — web client half.
 *
 * Adds one "?" button to every finalized assistant message's action strip.
 * Clicking it opens a small floating panel anchored beside that reply, where
 * the user can ask what they did not understand. The answer comes from an
 * independent one-shot model call served by this plugin's Host half, so the
 * main conversation is never touched.
 *
 * Hand-written module (no build step) in the same shape as the Host templates.
 */

window.__ModuleLoader__.load({
  id: 'dsh-ask-about-reply',
  factory: (require) => {
    const React = require('react')
    const h = React.createElement

    // The chat's own Markdown renderer, so answers look exactly like assistant
    // messages (headings, tables, code fences, LaTeX). Optional: when the page
    // does not expose the primitives module, the built-in fallback renders.
    let primitives = null
    try {
      primitives = require('@deepseek-ai/dsh-client-ui-primitives')
    } catch {
      primitives = null
    }
    const MarkdownText = primitives !== null && primitives.MarkdownText != null
      ? primitives.MarkdownText
      : null

    const NS = 'askAboutReply'
    const API = '/dsh-ask-about-reply/ask'
    const STORE_KEY = 'dsh-ask-about-reply:v1'

    /** Chinese-first copy; English is the fallback for other locales. */
    const zh = {
      action: '追问这条回答',
      title: '这条回答的追问',
      subtitle: '同一条对话的分支 · 回答不写回主对话',
      placeholder: '哪里没看懂？例如：这里的「幂等」具体指什么？',
      send: '提问',
      stop: '停止',
      close: '关闭',
      thinking: '正在想…',
      empty: '围绕这条回答问点什么。它会带着这段对话到目前为止的完整上下文来回答，只是答案留在这个窗口里，不写回主对话。',
      quote: '正在解释的回答（开头）',
      clear: '清空记录',
      failed: '失败',
      retry: '重试',
      tip: 'Esc 关闭 · 拖标题栏移动 · 右下角调大小',
      dragHint: '拖动这里移动窗口',
      resizeHint: '拖动调整窗口大小',
      mdCopy: '复制', mdCopied: '已复制', mdCode: '代码', mdWrap: '自动换行', mdUnwrap: '取消换行', mdFootnotes: '脚注',
    }
    const en = {
      action: 'Ask about this reply',
      title: 'Questions about this reply',
      subtitle: 'A branch of the same conversation · nothing is written back',
      placeholder: 'What did not make sense? For example: what does "idempotent" mean here?',
      send: 'Ask',
      stop: 'Stop',
      close: 'Close',
      thinking: 'Thinking…',
      empty: 'Ask anything about this reply. The whole conversation so far travels as context; the answer stays in this window.',
      quote: 'Explaining this reply (opening)',
      clear: 'Clear',
      failed: 'Failed',
      retry: 'Retry',
      tip: 'Esc closes · drag the title bar · resize from the corner',
      dragHint: 'Drag here to move the window',
      resizeHint: 'Drag to resize the window',
      mdCopy: 'Copy', mdCopied: 'Copied', mdCode: 'Code', mdWrap: 'Wrap', mdUnwrap: 'No wrap', mdFootnotes: 'Footnotes',
    }

    const CSS = [
      '.__aar_btn{display:inline-flex;align-items:center;justify-content:center;width:26px;height:26px;padding:0;border:none;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;line-height:1}',
      '.__aar_btn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.__aar_btn:focus-visible{outline:none;box-shadow:0 0 0 2px var(--dsw-alias-border-l3)}',
      '.__aar_btn[data-active="true"]{color:var(--dsw-alias-brand-primary)}',
      // The surface token is translucent in themes with a wallpaper, so the
      // panel stacks it over an opaque base: same hue, readable in both themes.
      '.__aar_panel{position:fixed;z-index:1200;box-sizing:border-box;right:auto;bottom:auto;margin:0;padding:0;display:flex;flex-direction:column;border:1px solid var(--dsw-alias-border-l2);border-radius:16px;color:var(--dsw-alias-label-primary);box-shadow:0 18px 48px rgba(0,0,0,.28),0 2px 8px rgba(0,0,0,.12);font-size:14px;line-height:22px;overflow:hidden;background-color:var(--dsw-alias-bg-layer-1,#1b1e26);background-image:linear-gradient(var(--dsw-alias-bg-layer-1,transparent),var(--dsw-alias-bg-layer-1,transparent)),linear-gradient(var(--dsw-alias-bg-layer-1,transparent),var(--dsw-alias-bg-layer-1,transparent)),linear-gradient(var(--dsw-alias-bg-layer-1,transparent),var(--dsw-alias-bg-layer-1,transparent)),linear-gradient(var(--dsw-alias-bg-layer-1,transparent),var(--dsw-alias-bg-layer-1,transparent))}',
      '.__aar_panel::backdrop{background:transparent;pointer-events:none}',
      '.__aar_head{display:flex;align-items:center;gap:8px;padding:14px 16px 12px;border-bottom:1px solid var(--dsw-alias-border-l2);background:linear-gradient(180deg,rgba(59,125,216,.06),transparent);cursor:move;user-select:none;touch-action:none;flex:none}',
      '.__aar_grip{position:absolute;right:0;bottom:0;width:18px;height:18px;display:flex;align-items:flex-end;justify-content:flex-end;padding:0 2px 2px 0;color:var(--dsw-alias-label-dimmed);cursor:nwse-resize;touch-action:none}',
      '.__aar_grip:hover{color:var(--dsw-alias-label-secondary)}',
      '.__aar_md{font-size:14px;line-height:23px;color:inherit;word-break:break-word}',
      '.__aar_md table{max-width:100%}',
      '.__aar_md pre{max-width:100%}',
      '.__aar_headText{display:flex;flex-direction:column;gap:2px;min-width:0;flex:1}',
      '.__aar_title{font-weight:600;font-size:14px;line-height:20px;color:var(--dsw-alias-label-primary)}',
      '.__aar_sub{font-size:12px;line-height:17px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.__aar_iconBtn{display:inline-flex;align-items:center;justify-content:center;width:28px;height:28px;padding:0;border:none;border-radius:7px;background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer;flex:none}',
      '.__aar_iconBtn:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}',
      '.__aar_body{flex:1;min-height:0;overflow:auto;padding:14px 16px;display:flex;flex-direction:column;gap:14px}',
      '.__aar_quote{border-left:2px solid var(--dsw-alias-brand-primary,#3B7DD8);padding:2px 0 2px 10px;font-size:12px;line-height:19px;color:var(--dsw-alias-label-tertiary);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden}',
      '.__aar_empty{font-size:13px;line-height:21px;color:var(--dsw-alias-label-tertiary);padding:4px 0}',
      '.__aar_turn{display:flex;flex-direction:column;gap:6px;border-top:1px solid var(--dsw-alias-border-l2);padding-top:12px}',
      '.__aar_turn:first-of-type{border-top:none;padding-top:0}',
      '.__aar_q{font-size:13px;line-height:20px;font-weight:600;color:var(--dsw-alias-label-secondary);white-space:pre-wrap;word-break:break-word}',
      '.__aar_q::before{content:"我 ";color:var(--dsw-alias-brand-primary,#3B7DD8);font-weight:500}',
      '.__aar_a{font-size:14px;line-height:23px;color:var(--dsw-alias-label-primary);word-break:break-word}',
      '.__aar_a p{margin:0}',
      '.__aar_h{font-weight:600;font-size:13.5px;line-height:21px;margin:2px 0 1px;color:var(--dsw-alias-label-primary)}',
      '.__aar_li{display:flex;gap:6px;padding-left:2px}',
      '.__aar_liMark{color:var(--dsw-alias-brand-primary,#3B7DD8);flex:none}',
      '.__aar_gap{height:7px}',
      '.__aar_code{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;font-size:12.5px;padding:1px 5px;border-radius:5px;background:rgba(127,127,127,.16)}',
      '.__aar_kv{white-space:pre-wrap;word-break:break-word}',
      '.__aar_pending{font-size:13px;line-height:20px;color:var(--dsw-alias-label-tertiary);display:inline-flex;align-items:center;gap:6px}',
      '.__aar_dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-brand-primary,#3B7DD8);animation:__aar_pulse 1s ease-in-out infinite}',
      '@keyframes __aar_pulse{0%,100%{opacity:.25}50%{opacity:1}}',
      '.__aar_err{font-size:13px;line-height:20px;color:var(--dsw-alias-state-error-primary);white-space:pre-wrap;word-break:break-word}',
      '.__aar_foot{border-top:1px solid var(--dsw-alias-border-l2);padding:12px 20px 18px;display:flex;flex-direction:column;gap:10px;flex:none}',
      '.__aar_input{box-sizing:border-box;width:100%;min-height:74px;max-height:190px;resize:vertical;padding:10px 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:11px;background:transparent;font:inherit;font-size:14px;line-height:22px;color:var(--dsw-alias-label-primary)}',
      '.__aar_input:focus{outline:none;border-color:var(--dsw-alias-brand-primary,#3B7DD8)}',
      '.__aar_input::placeholder{color:var(--dsw-alias-label-dimmed)}',
      '.__aar_row{display:flex;align-items:center;gap:8px}',
      '.__aar_hint{flex:1;font-size:11px;line-height:16px;color:var(--dsw-alias-label-tertiary);white-space:nowrap;overflow:hidden;text-overflow:ellipsis}',
      '.__aar_primary{display:inline-flex;align-items:center;justify-content:center;height:32px;padding:0 16px;border:none;border-radius:16px;background:var(--dsw-alias-button-primary-fill);color:var(--dsw-alias-label-primary-foreground);font:inherit;font-size:13px;line-height:20px;cursor:pointer;white-space:nowrap}',
      '.__aar_primary:hover:not(:disabled){background:var(--dsw-alias-button-primary-hover)}',
      '.__aar_primary:disabled{opacity:.4;cursor:default}',
      '.__aar_ghost{display:inline-flex;align-items:center;justify-content:center;height:32px;padding:0 12px;border:1px solid var(--dsw-alias-border-l2);border-radius:16px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:13px;line-height:20px;cursor:pointer;white-space:nowrap}',
      '.__aar_ghost:hover{background:var(--dsw-alias-interactive-bg-hover)}',
      '@media (max-width:900px){.__aar_panel{width:min(470px,92vw);right:4vw}}',
    ].join('')

    // ── durable side threads, keyed by session + message ────────────────────
    /** @type {Map<string, Array<{q: string, a: string, error?: string}>>} */
    const threads = new Map()
    /** Opening lines of the reply each thread explains, so a reopen keeps the quote. */
    const snippets = new Map()
    const SNIPPET_KEY = '__snippets'
    let persisted = false

    const threadKey = (sessionId, messageId) => `${sessionId}\u0000${messageId}`

    function loadStore() {
      if (persisted) return
      persisted = true
      try {
        const raw = window.localStorage.getItem(STORE_KEY)
        if (typeof raw !== 'string') return
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object') return
        for (const [key, value] of Object.entries(parsed)) {
          if (key === SNIPPET_KEY) {
            if (value !== null && typeof value === 'object') {
              for (const [snippetKey, text] of Object.entries(value)) {
                if (typeof text === 'string' && text !== '') snippets.set(snippetKey, text)
              }
            }
            continue
          }
          if (Array.isArray(value)) threads.set(key, value.slice(-20))
        }
      } catch {
        // a corrupt or unavailable store only costs history, never the feature
      }
    }

    function saveStore() {
      try {
        const out = {}
        for (const key of [...threads.keys()].slice(-40)) {
          const turns = threads.get(key) ?? []
          if (turns.length > 0) out[key] = turns.slice(-20)
        }
        const snippetOut = {}
        for (const key of [...snippets.keys()].slice(-40)) {
          const text = snippets.get(key)
          if (typeof text === 'string' && text !== '') snippetOut[key] = text
        }
        if (Object.keys(snippetOut).length > 0) out[SNIPPET_KEY] = snippetOut
        window.localStorage.setItem(STORE_KEY, JSON.stringify(out))
      } catch {
        // quota or private mode: keep the in-memory copy only
      }
    }

    function threadOf(sessionId, messageId) {
      loadStore()
      const key = threadKey(sessionId, messageId)
      let turns = threads.get(key)
      if (turns === undefined) {
        turns = []
        threads.set(key, turns)
      }
      return turns
    }

    // ── open panel state, shared by every action button ────────────────────
    const listeners = new Set()
    /** @type {null | {sessionId: string, messageId: string, anchor: {x: number, y: number, w: number, h: number}}} */
    let opened = null

    const subscribe = (listener) => {
      listeners.add(listener)
      return () => { listeners.delete(listener) }
    }
    const snapshot = () => opened
    const useOpenState = React.useSyncExternalStore !== undefined
      ? () => React.useSyncExternalStore(subscribe, snapshot)
      : () => {
        const [value, setValue] = React.useState(opened)
        React.useEffect(() => subscribe(() => setValue(opened)), [])
        return value
      }

    function setOpened(next) {
      opened = next
      for (const listener of listeners) listener()
    }

    function i18n(props, key) {
      const t = props?.t
      return typeof t === 'function' ? t(key) : zh[key] ?? key
    }

    // ── one answer request, streamed as ndjson ─────────────────────────────
    async function requestAnswer(options) {
      const { sessionId, messageId, question, history, signal, onMeta, onDelta } = options
      const response = await fetch(API, {
        method: 'POST',
        headers: { 'content-type': 'application/json', accept: 'application/x-ndjson' },
        body: JSON.stringify({ sessionId, messageId, question, history }),
        signal,
      })
      const contentType = response.headers.get('content-type') ?? ''
      if (!response.ok || contentType.includes('application/json')) {
        let message = `HTTP ${response.status}`
        try {
          const payload = await response.json()
          if (typeof payload?.error === 'string') message = payload.error
        } catch {
          // keep the status line
        }
        throw new Error(message)
      }
      if (response.body === null) throw new Error('empty response body')

      const reader = response.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      let answer = ''
      let failure = null
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let index = buffer.indexOf('\n')
        while (index !== -1) {
          const line = buffer.slice(0, index).trim()
          buffer = buffer.slice(index + 1)
          index = buffer.indexOf('\n')
          if (line === '') continue
          let event
          try {
            event = JSON.parse(line)
          } catch {
            continue
          }
          if (event.type === 'delta' && typeof event.text === 'string') {
            answer += event.text
            onDelta(event.text)
          } else if (event.type === 'meta') {
            onMeta(event.snippet ?? '')
          } else if (event.type === 'error') {
            failure = typeof event.message === 'string' ? event.message : 'unknown failure'
          }
        }
      }
      if (failure !== null) throw new Error(failure)
      if (answer.trim() === '') throw new Error('模型没有返回任何文本。')
      return answer
    }

    // ── window geometry (draggable + resizable, remembered) ────────────────
    const GEO_KEY = 'dsh-ask-about-reply:geometry:v1'
    const MIN_W = 340
    const MIN_H = 280

    function defaultGeometry() {
      const viewportW = window.innerWidth
      const viewportH = window.innerHeight
      const width = Math.min(520, Math.max(MIN_W, viewportW - 44))
      const height = Math.max(MIN_H, viewportH - 176)
      return { left: Math.max(12, viewportW - width - 22), top: 88, width, height }
    }

    function loadGeometry() {
      try {
        const raw = window.localStorage.getItem(GEO_KEY)
        if (typeof raw !== 'string') return null
        const parsed = JSON.parse(raw)
        if (parsed === null || typeof parsed !== 'object') return null
        const numbers = [parsed.left, parsed.top, parsed.width, parsed.height].map((value) => Number(value))
        if (numbers.some((value) => !Number.isFinite(value))) return null
        return { left: numbers[0], top: numbers[1], width: numbers[2], height: numbers[3] }
      } catch {
        return null
      }
    }

    /** Keep the window inside the viewport so its header and grip stay reachable. */
    function clampGeometry(geometry) {
      const viewportW = window.innerWidth
      const viewportH = window.innerHeight
      const width = Math.min(Math.max(geometry.width, MIN_W), Math.max(MIN_W, viewportW - 16))
      const height = Math.min(Math.max(geometry.height, MIN_H), Math.max(MIN_H, viewportH - 16))
      const maxLeft = Math.max(0, viewportW - width - 8)
      const maxTop = Math.max(0, viewportH - height - 8)
      const left = Math.min(Math.max(geometry.left, 0), maxLeft)
      const top = Math.min(Math.max(geometry.top, 0), maxTop)
      return { left, top, width, height }
    }

    function saveGeometry(geometry) {
      try {
        window.localStorage.setItem(GEO_KEY, JSON.stringify(geometry))
      } catch {
        // a full or blocked store only costs the remembered position
      }
    }

    // ── answer rendering ───────────────────────────────────────────────────
    // A tiny Markdown subset (**bold**, `code`, headings, list items) so the
    // model's usual formatting reads as formatting instead of raw asterisks.
    function inlineNodes(text, keyPrefix) {
      const nodes = []
      const pattern = /(\*\*[^*]+\*\*|`[^`]+`)/g
      let last = 0
      let match
      let index = 0
      while ((match = pattern.exec(text)) !== null) {
        if (match.index > last) nodes.push(text.slice(last, match.index))
        const token = match[0]
        const key = `${keyPrefix}-${index}`
        index += 1
        if (token.startsWith('**') && token.endsWith('**') && token.length > 4) {
          nodes.push(h('strong', { key }, token.slice(2, -2)))
        } else if (token.startsWith('`') && token.endsWith('`') && token.length > 2) {
          nodes.push(h('code', { key, className: '__aar_code' }, token.slice(1, -1)))
        } else {
          nodes.push(token)
        }
        last = match.index + token.length
      }
      if (last < text.length) nodes.push(text.slice(last))
      return nodes
    }

    function RichText({ text }) {
      const lines = String(text).split('\n')
      return h('div', { className: '__aar_a' }, lines.map((line, index) => {
        const key = `l${index}`
        const heading = /^\s*#{1,6}\s+(.*)$/.exec(line)
        if (heading !== null) return h('div', { key, className: '__aar_h' }, inlineNodes(heading[1], key))
        const bullet = /^\s*[-*•]\s+(.*)$/.exec(line)
        if (bullet !== null) {
          return h('div', { key, className: '__aar_li' },
            h('span', { className: '__aar_liMark' }, '·'),
            h('span', null, inlineNodes(bullet[1], key)))
        }
        const numbered = /^\s*(\d+)[.)、]\s+(.*)$/.exec(line)
        if (numbered !== null) {
          return h('div', { key, className: '__aar_li' },
            h('span', { className: '__aar_liMark' }, `${numbered[1]}.`),
            h('span', null, inlineNodes(numbered[2], key)))
        }
        if (line.trim() === '') return h('div', { key, className: '__aar_gap' })
        return h('div', { key, className: '__aar_kv' }, inlineNodes(line, key))
      }))
    }

    /** Localized chrome for the shared Markdown renderer (code-fence toolbar). */
    function markdownLabels(t) {
      const tr = (key, fallback) => {
        try {
          const value = typeof t === 'function' ? t(key) : undefined
          return typeof value === 'string' && value !== '' && value !== key ? value : fallback
        } catch {
          return fallback
        }
      }
      return {
        code: {
          copyLabel: tr('mdCopy', '复制'),
          copiedLabel: tr('mdCopied', '已复制'),
          toolbarLabels: {
            codeLabel: tr('mdCode', '代码'),
            wrapLabel: tr('mdWrap', '自动换行'),
            unwrapLabel: tr('mdUnwrap', '取消换行'),
          },
        },
        footnotes: tr('mdFootnotes', '脚注'),
      }
    }

    /** Falls back to the built-in renderer if the shared one ever throws. */
    class MarkdownBoundary extends React.Component {
      constructor(props) {
        super(props)
        this.state = { failed: false }
      }

      static getDerivedStateFromError() {
        return { failed: true }
      }

      componentDidCatch() {
        // The panel must stay usable: the fallback renderer takes over.
      }

      render() {
        if (this.state.failed) return h(RichText, { text: this.props.text })
        return this.props.children
      }
    }

    /**
     * Render one answer exactly like an assistant message when the app's own
     * Markdown renderer is reachable, and with the local subset otherwise.
     */
    function AnswerBody({ text, labels }) {
      if (MarkdownText === null) return h(RichText, { text })
      return h('div', { className: '__aar_md' },
        h(MarkdownBoundary, { text },
          h(MarkdownText, { text, streaming: false, labels })))
    }

    // ── the button ─────────────────────────────────────────────────────────
    function QuestionMark() {
      return h('svg', {
        viewBox: '0 0 16 16', width: 15, height: 15, fill: 'none',
        stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round',
        'aria-hidden': 'true',
      },
        h('path', { d: 'M5.6 5.7a2.4 2.4 0 1 1 3.3 2.2c-.6.3-.9.8-.9 1.5' }),
        h('circle', { cx: 8, cy: 12.1, r: 0.85, fill: 'currentColor', stroke: 'none' }),
      )
    }

    function AskAction(props) {
      const openState = useOpenState()
      const active = openState !== null
        && openState.messageId === props.messageId
      const label = i18n(props, 'action')

      const onClick = React.useCallback(() => {
        if (active) {
          setOpened(null)
          return
        }
        // Keep the reply that owns this button in view: the panel docks to the
        // right of the conversation and explains the reply still on screen.
        try {
          const row = document.querySelector(`[data-message-id="${props.messageId}"]`)
          if (row !== null && typeof row.scrollIntoView === 'function') {
            row.scrollIntoView({ block: 'center', behavior: 'smooth' })
          }
        } catch {
          // placement never blocks opening the panel
        }
        setOpened({ sessionId: props.__sessionId, messageId: props.messageId })
      }, [active, props.__sessionId, props.messageId])

      return h(React.Fragment, null,
        h('button', {
          type: 'button',
          className: '__aar_btn',
          title: label,
          'aria-label': label,
          'aria-expanded': active ? 'true' : 'false',
          'data-active': active ? 'true' : undefined,
          onClick,
        }, h(QuestionMark)),
        active ? h(AskPanel, {
          sessionId: openState.sessionId,
          messageId: openState.messageId,
          onClose: () => setOpened(null),
          t: props.t,
        }) : null,
      )
    }

    // ── the floating panel ─────────────────────────────────────────────────
    function AskPanel(props) {
      const { sessionId, messageId, onClose, t } = props
      loadStore()
      const key = threadKey(sessionId, messageId)
      const [turns, setTurns] = React.useState(() => (threads.get(key) ?? []).map((turn) => ({ ...turn, status: 'done' })))
      const [draft, setDraft] = React.useState('')
      const [snippet, setSnippet] = React.useState(() => snippets.get(key) ?? '')
      const [busy, setBusy] = React.useState(false)
      const dialogRef = React.useRef(null)
      const bodyRef = React.useRef(null)
      const abortRef = React.useRef(null)
      const alive = React.useRef(true)

      // Floating-window geometry: dragged by the header, resized from the
      // bottom-right grip, remembered across sessions.
      const [geometry, setGeometry] = React.useState(() => clampGeometry(loadGeometry() ?? defaultGeometry()))
      const geometryRef = React.useRef(geometry)
      const applyGeometry = React.useCallback((next) => {
        geometryRef.current = next
        setGeometry(next)
      }, [])

      React.useEffect(() => { geometryRef.current = geometry }, [geometry])
      React.useEffect(() => {
        const onResize = () => applyGeometry(clampGeometry(geometryRef.current))
        window.addEventListener('resize', onResize)
        return () => { window.removeEventListener('resize', onResize) }
      }, [applyGeometry])

      const labels = React.useMemo(() => markdownLabels(t), [t])

      const startDrag = React.useCallback((event) => {
        if (event.button !== 0) return
        if (event.target !== null && typeof event.target.closest === 'function' && event.target.closest('button') !== null) return
        event.preventDefault()
        const startX = event.clientX
        const startY = event.clientY
        const base = { ...geometryRef.current }
        const move = (moveEvent) => {
          applyGeometry(clampGeometry({
            ...base,
            left: base.left + (moveEvent.clientX - startX),
            top: base.top + (moveEvent.clientY - startY),
          }))
        }
        const up = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', up)
          saveGeometry(geometryRef.current)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
      }, [applyGeometry])

      const startResize = React.useCallback((event) => {
        if (event.button !== 0) return
        event.preventDefault()
        event.stopPropagation()
        const startX = event.clientX
        const startY = event.clientY
        const base = { ...geometryRef.current }
        const move = (moveEvent) => {
          applyGeometry(clampGeometry({
            ...base,
            width: base.width + (moveEvent.clientX - startX),
            height: base.height + (moveEvent.clientY - startY),
          }))
        }
        const up = () => {
          window.removeEventListener('pointermove', move)
          window.removeEventListener('pointerup', up)
          window.removeEventListener('pointercancel', up)
          saveGeometry(geometryRef.current)
        }
        window.addEventListener('pointermove', move)
        window.addEventListener('pointerup', up)
        window.addEventListener('pointercancel', up)
      }, [applyGeometry])


      React.useEffect(() => () => { alive.current = false }, [])

      // A native modal dialog renders in the top layer: no ancestor overflow,
      // transform or z-index can clip it, and Esc closes it for free.
      React.useEffect(() => {
        const dialog = dialogRef.current
        if (dialog === null) return undefined
        if (typeof dialog.showModal === 'function' && !dialog.open) {
          try { dialog.showModal() } catch { /* already open */ }
        }
        const onCancel = (event) => { event.preventDefault(); onClose() }
        dialog.addEventListener('cancel', onCancel)
        return () => {
          dialog.removeEventListener('cancel', onCancel)
          if (typeof dialog.close === 'function' && dialog.open) dialog.close()
        }
      }, [onClose])

      // The panel docks to the right of the conversation with a fixed width
      // and full-height column; the stylesheet owns the geometry.
      const scrollToEnd = React.useCallback(() => {
        const body = bodyRef.current
        if (body === null) return
        body.scrollTop = body.scrollHeight
      }, [])

      React.useEffect(scrollToEnd, [turns, scrollToEnd])
      const ask = React.useCallback(() => {
        const question = draft.trim()
        if (question === '' || busy) return
        const history = (threads.get(key) ?? [])
          .filter((turn) => turn.a !== '')
          .slice(-12)
          .map((turn) => ({ q: turn.q, a: turn.a }))
        const index = turns.length
        const nextTurns = [...turns, { q: question, a: '', status: 'streaming', error: undefined }]
        setTurns(nextTurns)
        setDraft('')
        setBusy(true)
        setSnippet((current) => current)
        const controller = new AbortController()
        abortRef.current = controller

        const patch = (patchValue) => {
          setTurns((current) => current.map((turn, position) => (
            position === index ? { ...turn, ...patchValue } : turn
          )))
        }

        let streamed = ''
        requestAnswer({
          sessionId,
          messageId,
          question,
          history,
          signal: controller.signal,
          onMeta: (value) => {
            if (value === '') return
            setSnippet(value)
            snippets.set(key, value)
          },
          onDelta: (text) => {
            streamed += text
            patch({ a: streamed })
          },
        }).then((answer) => {
          if (!alive.current) return
          patch({ a: answer, status: 'done' })
          const stored = threads.get(key) ?? []
          const entry = { q: question, a: answer }
          threads.set(key, [...stored, entry].slice(-20))
          saveStore()
        }).catch((error) => {
          if (!alive.current) return
          const message = String(error?.message ?? error)
          const aborted = controller.signal.aborted
          patch({
            a: streamed,
            status: 'error',
            error: aborted ? '已停止。' : message,
          })
          if (streamed !== '') {
            const stored = threads.get(key) ?? []
            threads.set(key, [...stored, { q: question, a: streamed }].slice(-20))
            saveStore()
          }
        }).finally(() => {
          if (!alive.current) return
          setBusy(false)
          abortRef.current = null
        })
      }, [busy, draft, key, messageId, sessionId, turns])

      const onKeyDown = React.useCallback((event) => {
        if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) {
          event.preventDefault()
          ask()
        }
      }, [ask])

      const stop = React.useCallback(() => {
        abortRef.current?.abort()
      }, [])

      const clear = React.useCallback(() => {
        threads.set(key, [])
        saveStore()
        setTurns([])
        setSnippet('')
      }, [key])

      const close = React.useCallback(() => { onClose() }, [onClose])

      return h('dialog', {
        ref: dialogRef,
        className: '__aar_panel',
        'aria-label': i18n({ t }, 'title'),
        style: {
          left: `${Math.round(geometry.left)}px`,
          top: `${Math.round(geometry.top)}px`,
          width: `${Math.round(geometry.width)}px`,
          height: `${Math.round(geometry.height)}px`,
        },
        onClick: (event) => { if (event.target === dialogRef.current) close() },
      },
        h('div', { className: '__aar_head', onPointerDown: startDrag, title: i18n({ t }, 'dragHint') },
          h('div', { className: '__aar_headText' },
            h('span', { className: '__aar_title' }, i18n({ t }, 'title')),
            h('span', { className: '__aar_sub' }, i18n({ t }, 'subtitle')),
          ),
          turns.length > 0
            ? h('button', {
              type: 'button', className: '__aar_iconBtn',
              title: i18n({ t }, 'clear'), 'aria-label': i18n({ t }, 'clear'),
              onClick: clear,
            }, h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', 'aria-hidden': 'true' },
              h('path', { d: 'M4 5.5h8M6.5 5.5V4h3v1.5M5.2 5.5l.5 7h4.6l.5-7' })))
            : null,
          h('button', {
            type: 'button', className: '__aar_iconBtn',
            title: i18n({ t }, 'close'), 'aria-label': i18n({ t }, 'close'),
            onClick: close,
          }, h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.5, strokeLinecap: 'round', 'aria-hidden': 'true' },
            h('path', { d: 'M4.5 4.5l7 7M11.5 4.5l-7 7' }))),
        ),

        h('div', { className: '__aar_body', ref: bodyRef },
          snippet !== ''
            ? h('div', { className: '__aar_quote' },
              h('div', { style: { opacity: 0.7, marginBottom: '2px' } }, i18n({ t }, 'quote')),
              snippet)
            : null,
          turns.length === 0
            ? h('div', { className: '__aar_empty' }, i18n({ t }, 'empty'))
            : turns.map((turn, index) => h('div', { className: '__aar_turn', key: index },
              h('div', { className: '__aar_q' }, turn.q),
              turn.a !== ''
                ? h(AnswerBody, { text: turn.a, labels })
                : null,
              turn.status === 'streaming'
                ? h('div', { className: '__aar_pending' },
                  h('span', { className: '__aar_dot' }),
                  h('span', null, i18n({ t }, 'thinking')))
                : null,
              turn.error !== undefined
                ? h('div', { className: '__aar_err' }, `${i18n({ t }, 'failed')}：${turn.error}`)
                : null,
            )),
        ),

        h('div', { className: '__aar_foot' },
          h('textarea', {
            className: '__aar_input',
            value: draft,
            placeholder: i18n({ t }, 'placeholder'),
            rows: 2,
            onChange: (event) => setDraft(event.target.value),
            onKeyDown,
          }),
          h('div', { className: '__aar_row' },
            h('span', { className: '__aar_hint' }, i18n({ t }, 'tip')),
            busy
              ? h('button', { type: 'button', className: '__aar_ghost', onClick: stop }, i18n({ t }, 'stop'))
              : null,
            h('button', {
              type: 'button',
              className: '__aar_primary',
              onClick: ask,
              disabled: busy || draft.trim() === '',
            }, i18n({ t }, 'send')),
          ),
        ),
        h('div', {
          className: '__aar_grip',
          role: 'separator',
          'aria-label': i18n({ t }, 'resizeHint'),
          onPointerDown: startResize,
        },
          h('svg', { viewBox: '0 0 16 16', width: 14, height: 14, fill: 'none', stroke: 'currentColor', strokeWidth: 1.4, strokeLinecap: 'round', 'aria-hidden': 'true' },
            h('path', { d: 'M14 6L6 14M14 10l-4 4' }))),
      )
    }

    const inject = ['slots', 'locale']

    /** Report one boot stage to the Host route; never let a failure escape. */
    function ping(stage, detail) {
      try {
        void fetch('/dsh-ask-about-reply/hello', {
          method: 'POST',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({
            stage,
            detail: detail === undefined ? '' : String(detail).slice(0, 300),
            path: window.location.pathname,
            build: 'c2',
            slots: '1',
          }),
        }).catch(() => {})
      } catch {
        // a missing route only costs the diagnostic
      }
    }

    function apply(ctx) {
      ping('apply-start')
      // Diagnostics: which answer renderer this page ended up with.
      try {
        ping('probe', `md=${MarkdownText === null ? 'none' : typeof MarkdownText}; keys=${Object.keys(primitives || {}).filter((key) => /Markdown|Json|Code/i.test(key)).join(',')}`)
      } catch (error) {
        ping('probe-error', error?.message ?? error)
      }
      try {
        const bind = typeof ctx.locale?.bind === 'function'
          ? ctx.locale.bind(NS)
          : (key) => zh[key] ?? key

        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.plugin = 'ask-about-reply'
          style.textContent = CSS
          document.head.appendChild(style)
          return () => { style.remove() }
        }, 'ask-about-reply: styles')
        ping('styles')

        ctx.effect(() => ctx.locale.register(NS, { zh, en }), 'ask-about-reply: dictionaries')

        ctx.slots.inject('conversation.chat.assistant-actions', () => ctx.slots.register({
          name: 'conversation.chat.assistant-actions',
          id: 'ask-about-reply',
          order: 20,
          locale: NS,
          inject: (sessionId) => ({ __sessionId: sessionId }),
        }, AskAction))
        ping('registered')
        // Read-only page marker: proves in DevTools which surface this build
        // registered, without needing a finalized reply on screen.
        globalThis.__ASK_ABOUT_REPLY__ = {
          version: 'c3',
          surface: 'conversation.chat.assistant-actions',
          registered: true,
          origin: String(window.location.origin),
        }

        // eslint-disable-next-line no-console
        console.info(`[ask-about-reply] client ready (${bind('action')})`)
      } catch (error) {
        ping('error', error?.message ?? error)
        throw error
      }
    }

    return { inject, apply }
  },
})
