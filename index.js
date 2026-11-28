/**
 * ask-about-reply — host half.
 *
 * Serves one loopback-only HTTP route that answers a question about a single
 * assistant reply of an existing session. The question is answered by an
 * independent one-shot model call: nothing is appended to the session log, so
 * the main conversation is never touched.
 *
 * Route: POST /dsh-ask-about-reply/ask
 *   body   { sessionId, messageId, question, history?: [{ q, a }] }
 *   reply  ndjson lines: {"type":"meta"|"delta"|"done"|"error", ...}
 */

/** Public plugin name (matches the bundle row). */
export const name = 'ask-about-reply'

/** The route needs the web server; without it the plugin stays inactive. */
export const inject = ['webServer']

/**
 * Tunables live in the bundle row so a profile patch can override them.
 * The schema is optional: a local bundle may sit outside the dsh install's
 * module graph, where `@deepseek-ai/schemastery` does not resolve. Without it
 * the row's config is applied unvalidated over the defaults below.
 */
async function loadConfigSchema() {
  try {
    const module = await import('@deepseek-ai/schemastery')
    const z = module.default ?? module
    return z.object({
      provider: z.string().default('deepseek-account').description('LLM provider id used for the side answer.'),
      model: z.string().default('deepseek-flash').description('Model id used for the side answer.'),
      contextMessages: z.natural().default(0).description('Messages quoted as context; 0 quotes the whole conversation up to the reply.'),
      maxChars: z.natural().default(40000).description('Upper bound on the quoted context, in characters.'),
      maxQuestionChars: z.natural().default(4000).description('Upper bound on one question.'),
      maxHistoryTurns: z.natural().default(12).description('Earlier turns of the same side thread to include.'),
      maxTokens: z.natural().default(1600).description('Output-token cap for one side answer.'),
      timeoutMs: z.natural().default(120000).description('Deadline for one side answer.'),
    })
  } catch {
    return undefined
  }
}

/** Loader-visible config schema, or undefined when schemastery is not resolvable. */
export const Config = await loadConfigSchema()

const ROUTE_ASK = '/dsh-ask-about-reply/ask'
const ROUTE_HEALTH = '/dsh-ask-about-reply/health'
const ROUTE_HELLO = '/dsh-ask-about-reply/hello'

const SYSTEM_PROMPT = [
  '你是 DSH 对话界面里的「旁路追问」助手，是同一条对话的一个分支，不是新开的对话。',
  '用户读着主对话里某一条助手回答，对其中某处不理解，就在这条回答旁边向你追问。',
  '',
  '你拿到的内容是：这条对话从头到现在的记录（标着「assistant ◀ 就是这条回答」的那条就是用户正在读的），',
  '以及这条分支上已经问过的问题。请把它们当作你自己已经熟悉的上下文：',
  '- 用户说「这里」「这一步」「你刚才说的」时，指的就是上面记录里的内容，不要去猜别的。',
  '- 可以引用更早的消息（比如用户最初的原始要求），用来解释当前这条回答为什么这样写。',
  '- 这条分支上的前几次追问同样是上下文，已问过的不必重问。',
  '',
  '回答要求：',
  '1. 只解释用户问到的那个点，不要复述整段回答，不要重写那条回答，不要给出与问题无关的建议。',
  '2. 回答要短、具体、有条理；需要时用小标题或编号列表；必要时给一个最小例子。',
  '3. 默认使用用户提问所用的语言。',
  '4. 上下文是只读的：你无法修改主对话，也不要声称已经修改。',
  '5. 如果确实无法从记录中判断用户指的是哪一处，说明你的假设或不确定点，不要编造。',
].join('\n')

/** Answer a loopback request or report why not. */
function isLoopback(req) {
  const address = req.socket?.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function writeJson(res, status, payload) {
  if (res.writableEnded) return
  const text = JSON.stringify(payload)
  res.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'content-length': Buffer.byteLength(text),
    'cache-control': 'no-store',
  })
  res.end(text)
}

/** Read a JSON request body with a hard size cap. */
async function readJsonBody(req, limit) {
  const chunks = []
  let size = 0
  for await (const chunk of req) {
    size += chunk.length
    if (size > limit) throw new Error('request body too large')
    chunks.push(chunk)
  }
  const raw = Buffer.concat(chunks).toString('utf8')
  if (raw.trim() === '') return {}
  return JSON.parse(raw)
}

/** Concatenate the text blocks of one model message; ignore tool traffic. */
function textOfMessage(message) {
  if (message === null || typeof message !== 'object') return ''
  const content = message.content
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  const parts = []
  for (const block of content) {
    if (block === null || typeof block !== 'object') continue
    if (block.type === 'text' && typeof block.text === 'string') parts.push(block.text)
    else if (block.type === 'image') parts.push('[图片]')
  }
  return parts.join('\n').trim()
}

/**
 * Model-visible messages of one session, oldest first.
 * Prefers the session's own projection and falls back to a raw log scan.
 */
function sessionMessages(session) {
  if (typeof session?.deriveMessages === 'function') {
    try {
      const derived = session.deriveMessages()
      if (Array.isArray(derived)) return derived
    } catch {
      // fall through to the raw log
    }
  }
  const events = Array.isArray(session?.events) ? session.events : []
  const out = []
  for (const event of events) {
    const type = event?.type
    if (type !== 'assistant/message' && type !== 'user/message') continue
    const message = event.data?.message
    if (message !== undefined) out.push(message)
  }
  return out
}

/**
 * Turn the session history around one message into a compact text transcript.
 * Only human and assistant text takes part: the system prompt and tool traffic
 * would swamp the window without helping an explanation.
 * @returns {{ transcript: string, snippet: string, found: boolean }}
 */
function buildTranscript(messages, messageId, contextMessages, maxChars) {
  const rows = []
  for (const message of messages) {
    const role = String(message?.role ?? '')
    if (role !== 'user' && role !== 'assistant') continue
    const text = textOfMessage(message)
    if (text === '') continue
    rows.push({ id: message.id, role, text })
  }
  const targetIndex = rows.findIndex((row) => row.id === messageId)

  // A missing target still yields a usable tail: the panel then explains the
  // question against the end of the conversation instead of failing outright.
  const end = targetIndex === -1 ? rows.length - 1 : targetIndex
  const start = contextMessages > 0 ? Math.max(0, end - contextMessages + 1) : 0
  const window = rows.slice(start, end + 1)

  // Walk back from the reply under discussion, so the budget always keeps the
  // newest part of the thread and drops only the oldest messages.
  const blocks = []
  let used = 0
  let omitted = start
  for (let index = window.length - 1; index >= 0; index -= 1) {
    const row = window[index]
    const isTarget = targetIndex !== -1 && row.id === messageId
    const label = isTarget ? 'assistant ◀ 就是这条回答' : row.role
    const cap = isTarget ? 16000 : 5000
    const body = row.text.length > cap ? `${row.text.slice(0, cap)}…（本条过长，已截断）` : row.text
    const block = `【${label}】\n${body}\n`
    if (used + block.length > maxChars && !isTarget) {
      omitted += index + 1
      break
    }
    blocks.unshift(block)
    used += block.length
  }

  const header = omitted > 0
    ? `（更早的 ${omitted} 条消息因长度限制省略，下面是能放下的部分）\n`
    : ''
  const target = window.find((row) => row.id === messageId)
  const snippet = target === undefined ? '' : target.text.slice(0, 260)
  return { transcript: header + blocks.join('\n'), snippet, found: target !== undefined }
}

/** Assemble the single user turn shown to the model. */
function buildPrompt({ transcript, question, history, targetFound }) {
  const sections = []
  sections.push('# 这条对话到目前为止的记录（按时间顺序，同一棵树的树干）')
  if (transcript.trim() === '') {
    sections.push('（没能读到该会话的正文；请只根据问题本身作答，并说明你缺少上下文。）')
  } else {
    sections.push(transcript.trim())
    if (!targetFound) sections.push('（注意：没有定位到用户所指的那条回答，上面的内容是会话末尾。）')
  }
  if (Array.isArray(history) && history.length > 0) {
    const turns = history
      .filter((turn) => typeof turn?.q === 'string' && typeof turn?.a === 'string' && turn.a.trim() !== '')
      .map((turn, index) => `【第 ${index + 1} 次追问】\n我：${turn.q}\n你：${turn.a}`)
    if (turns.length > 0) {
      sections.push('# 这条分支上已经问过的（延续它们，不要重复）')
      sections.push(turns.join('\n\n'))
    }
  }
  sections.push('# 我现在的问题')
  sections.push(question)
  return sections.join('\n\n')
}

/** Resolve a session through the query service, then the live registry. */
function resolveSession(ctx, sessionId) {
  const query = safeGet(ctx, 'sessionQuery')
  if (query !== undefined && typeof query.inspectSession === 'function') {
    return { via: 'sessionQuery', run: (read) => query.inspectSession(sessionId, read) }
  }
  const sessions = safeGet(ctx, 'sessions')
  if (sessions !== undefined && typeof sessions.get === 'function') {
    return {
      via: 'sessions',
      run: async (read) => {
        const session = sessions.get(sessionId)
        if (session === undefined) throw new Error(`session not found: ${sessionId}`)
        return read(session)
      },
    }
  }
  return undefined
}

/** Shape report for one session; the health route exposes it for diagnosis. */
function describeSession(session) {
  const events = Array.isArray(session?.events) ? session.events : []
  let derivedCount = -1
  let derivedError
  let derived = []
  try {
    const value = typeof session?.deriveMessages === 'function' ? session.deriveMessages() : undefined
    if (Array.isArray(value)) {
      derived = value
      derivedCount = value.length
    }
  } catch (error) {
    derivedError = String(error?.message ?? error)
  }
  const blockTypes = new Set()
  const rows = []
  for (const message of derived) {
    const content = message?.content
    if (Array.isArray(content)) {
      for (const block of content) blockTypes.add(String(block?.type))
    } else {
      blockTypes.add(typeof content)
    }
    const text = textOfMessage(message)
    if (text !== '') rows.push({ id: String(message?.id ?? ''), role: String(message?.role), chars: text.length, head: text.slice(0, 40) })
  }
  return {
    eventCount: events.length,
    eventTypes: [...new Set(events.map((event) => String(event?.type)))].slice(0, 24),
    derivedCount,
    derivedError,
    blockTypes: [...blockTypes],
    rowCount: rows.length,
    firstRows: rows.slice(0, 4),
    lastRows: rows.slice(-6),
    lastAssistants: rows.filter((row) => row.role === 'assistant').slice(-3),
  }
}

/** Read a Cordis service without letting a missing one throw. */
function safeGet(ctx, serviceName) {
  try {
    const value = ctx.get(serviceName)
    return value === null ? undefined : value
  } catch {
    return undefined
  }
}

/** Stream one answer: ndjson deltas written as the model produces them. */
async function streamAnswer({ res, llm, config, prompt, deadlineAt, snippet, stats }) {
  res.writeHead(200, {
    'content-type': 'application/x-ndjson; charset=utf-8',
    'cache-control': 'no-store, no-transform',
    'x-content-type-options': 'nosniff',
  })
  if (typeof res.flushHeaders === 'function') res.flushHeaders()
  const send = (payload) => {
    if (res.writableEnded) return
    res.write(`${JSON.stringify(payload)}\n`)
  }
  send({ type: 'meta', snippet, stats })

  let answer = ''
  let failure
  try {
    const remaining = Math.max(1000, deadlineAt - Date.now())
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), remaining)
    try {
      const stream = llm.stream({
        provider: config.provider,
        model: config.model,
        messages: [
          { role: 'system', content: [{ type: 'text', text: SYSTEM_PROMPT }] },
          { role: 'user', content: [{ type: 'text', text: prompt }] },
        ],
        maxTokens: config.maxTokens,
        signal: controller.signal,
      })
      for await (const chunk of stream) {
        if (chunk === null || typeof chunk !== 'object') continue
        if (chunk.type === 'text-delta' && typeof chunk.text === 'string') {
          answer += chunk.text
          send({ type: 'delta', text: chunk.text })
        } else if (chunk.type === 'finish') {
          if (chunk.kind === 'error' || chunk.kind === 'aborted') {
            const code = chunk.failure?.code ?? chunk.kind
            const message = chunk.failure?.message ?? String(code)
            failure = `模型调用失败（${code}）：${message}`
          } else if (answer.trim() === '') {
            failure = '模型没有返回任何文本。'
          }
        }
      }
    } finally {
      clearTimeout(timer)
    }
  } catch (error) {
    failure = `模型调用异常：${String(error?.message ?? error)}`
  }

  if (failure !== undefined) send({ type: 'error', message: failure })
  else send({ type: 'done', chars: answer.length })
  if (!res.writableEnded) res.end()
}

/**
 * Register the route against the web server.
 * @param ctx - Host plugin context.
 * @param config - resolved bundle-row config.
 */
export function apply(ctx, config) {
  const resolved = {
    provider: 'deepseek-account',
    model: 'deepseek-flash',
    contextMessages: 0,
    maxChars: 40000,
    maxQuestionChars: 4000,
    maxHistoryTurns: 12,
    maxTokens: 1600,
    timeoutMs: 120000,
    ...(config ?? {}),
  }

  // The web client announces each boot stage, so one health read proves how
  // far the browser half got in this page.
  let clientBoot = null
  const clientPings = []

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_HEALTH,
    handler: async (req, res) => {
      if (!isLoopback(req)) { writeJson(res, 403, { error: 'loopback only' }); return }
      const url = new URL(req.url ?? '/', 'http://localhost')
      const sessionId = url.searchParams.get('sessionId')
      const base = {
        ok: true,
        build: 'b2',
        provider: resolved.provider,
        model: resolved.model,
        llm: (() => {
          const llm = safeGet(ctx, 'llm')
          return llm !== undefined && typeof llm.stream === 'function'
        })(),
        sessionQuery: safeGet(ctx, 'sessionQuery') !== undefined,
        clientBoot,
        clientPings: clientPings.slice(-12),
      }
      const registry = safeGet(ctx, 'sessions')
      if (registry !== undefined && typeof registry.list === 'function') {
        try {
          base.liveSessions = registry.list().slice(-5).map((session) => String(session?.header?.id ?? session?.id ?? session))
        } catch (error) {
          base.liveSessionsError = String(error?.message ?? error)
        }
      }
      const clientModules = safeGet(ctx, 'clientModules')
      if (clientModules !== undefined && typeof clientModules.graph === 'function') {
        try {
          const graph = clientModules.graph()
          const text = JSON.stringify(graph)
          base.graphKeys = graph !== null && typeof graph === 'object' ? Object.keys(graph) : []
          base.graphHasMe = text.includes('ask-about-reply')
          base.graphHasNeighbour = text.includes('computer-user-vision')
          base.graphMine = Array.isArray(graph?.entries)
            ? graph.entries.filter((entry) => String(entry?.id ?? '').includes('ask-about-reply'))
            : []
          base.graphIds = Array.isArray(graph?.entries) ? graph.entries.map((entry) => String(entry?.id ?? '')) : []
          base.graphSample = text.slice(0, 1200)
        } catch (error) {
          base.graphError = String(error?.message ?? error)
        }
      } else {
        base.graphError = 'clientModules service not found'
      }
      if (sessionId === null || sessionId === '') { writeJson(res, 200, base); return }
      const source = resolveSession(ctx, sessionId)
      if (source === undefined) { writeJson(res, 200, { ...base, session: { error: 'no session service' } }); return }
      try {
        const info = await source.run((session) => describeSession(session))
        writeJson(res, 200, { ...base, via: source.via, session: info })
      } catch (error) {
        writeJson(res, 200, { ...base, via: source.via, session: { error: String(error?.message ?? error) } })
      }
    },
  }), 'ask-about-reply: health route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_HELLO,
    handler: async (req, res) => {
      if (!isLoopback(req)) { writeJson(res, 403, { error: 'loopback only' }); return }
      if (req.method !== 'POST') {
        res.writeHead(405, { allow: 'POST' })
        res.end('method not allowed')
        return
      }
      let body = {}
      try {
        body = await readJsonBody(req, 8192)
      } catch {
        body = {}
      }
      clientBoot = {
        at: new Date().toISOString(),
        path: String(body.path ?? ''),
        build: String(body.build ?? ''),
        slots: String(body.slots ?? ''),
      }
      clientPings.push({ stage: String(body.stage ?? ''), detail: String(body.detail ?? ''), at: clientBoot.at })
      while (clientPings.length > 12) clientPings.shift()
      writeJson(res, 200, { ok: true })
    },
  }), 'ask-about-reply: client hello route')

  ctx.effect(() => ctx.webServer.register({
    kind: 'exact',
    path: ROUTE_ASK,
    handler: async (req, res) => {
      if (!isLoopback(req)) { writeJson(res, 403, { error: 'loopback only' }); return }
      if (req.method !== 'POST') {
        res.writeHead(405, { allow: 'POST' })
        res.end('method not allowed')
        return
      }

      let body
      try {
        body = await readJsonBody(req, 512 * 1024)
      } catch (error) {
        writeJson(res, 400, { error: `bad request body: ${String(error?.message ?? error)}` })
        return
      }

      const sessionId = typeof body.sessionId === 'string' ? body.sessionId : ''
      const messageId = typeof body.messageId === 'string' ? body.messageId : ''
      const question = typeof body.question === 'string' ? body.question.trim() : ''
      if (sessionId === '') { writeJson(res, 400, { error: 'missing sessionId' }); return }
      if (question === '') { writeJson(res, 400, { error: 'empty question' }); return }
      if (question.length > resolved.maxQuestionChars) {
        writeJson(res, 400, { error: `question longer than ${resolved.maxQuestionChars} characters` })
        return
      }

      const llm = safeGet(ctx, 'llm')
      if (llm === undefined || typeof llm.stream !== 'function') {
        writeJson(res, 503, { error: 'LLM service is not available in this profile' })
        return
      }

      let transcript = ''
      let targetFound = false
      let snippet = ''
      let readNote
      let messageCount = 0
      const source = resolveSession(ctx, sessionId)
      if (source === undefined) {
        readNote = 'no session service available'
      } else {
        try {
          const read = source.run((session) => {
            const messages = sessionMessages(session)
            const built = buildTranscript(messages, messageId, resolved.contextMessages, resolved.maxChars)
            return { ...built, messageCount: messages.length }
          })
          const result = await read
          transcript = result.transcript
          targetFound = result.found
          snippet = result.snippet
          messageCount = result.messageCount
        } catch (error) {
          readNote = String(error?.message ?? error)
        }
      }
      if (readNote !== undefined) ctx.logger?.warn?.(`[ask-about-reply] session read failed: ${readNote}`)

      const history = Array.isArray(body.history) ? body.history.slice(-resolved.maxHistoryTurns) : []
      const prompt = buildPrompt({ transcript, question, history, targetFound })

      try {
        await streamAnswer({
          res,
          llm,
          config: resolved,
          prompt,
          deadlineAt: Date.now() + resolved.timeoutMs,
          snippet,
          stats: {
            via: source?.via,
            messages: messageCount,
            transcriptChars: transcript.length,
            targetFound,
            readNote,
          },
        })
      } catch (error) {
        if (!res.headersSent) writeJson(res, 500, { error: String(error?.message ?? error) })
        else if (!res.writableEnded) res.end()
      }
    },
  }), 'ask-about-reply: ask route')

  ctx.logger?.info?.(
    `[ask-about-reply] ready: ${resolved.provider}/${resolved.model} at ${ROUTE_ASK}`,
  )
}
