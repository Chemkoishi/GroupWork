import { parseDocument } from 'htmlparser2'
import { ZipReader, BlobReader, TextWriter, configure } from '@zip.js/zip.js/index-native.js'
configure({ useWebWorkers: false, useCompressionStream: true })
export const maxFileSize = 192 * 1024 * 1024
function time(x) {
  const n = +x
  if (n > 0 && n < 8e15) return Math.round(n < 1e11 ? n * 1000 : n)
  return typeof x === 'string' && x.length > 6 ? Date.parse(x) || 0 : 0
}
function parts(x) {
  if (typeof x === 'string') return x
  if (Array.isArray(x)) return x.map(parts).filter(Boolean).join('\n')
  if (
    !x ||
    typeof x !== 'object' ||
    x.thought ||
    ['reasoning', 'thinking', 'thoughts', 'tool_use', 'tool_result', 'reasoning_summary'].includes(
      x.type || x.content_type,
    )
  )
    return ''
  return parts(x.parts ?? x.text ?? x.content ?? x.value)
}
function norm(input) {
  if (
    !input ||
    input.metadata?.is_visually_hidden_from_conversation ||
    input.hidden ||
    ['analysis', 'commentary'].includes(input.channel) ||
    input.phase === 'commentary' ||
    (input.recipient && input.recipient !== 'all')
  )
    return null
  const role = String(
    input.author?.role || input.role || input.sender || input.author || input.type || '',
  ).toLowerCase()
  const user = ['user', 'human', 'me', 'usermessage', 'user_message', '用户', '我'].includes(role)
  if (
    !user &&
    ![
      'assistant',
      'model',
      'ai',
      'bot',
      'agent',
      'agent_message',
      'agentmessage',
      'gemini',
      'chatgpt',
      'codex',
      '助手',
    ].includes(role)
  )
    return null
  const text = parts(input.content ?? input.parts ?? input.text ?? input.message).trim()
  if (
    !text ||
    (user &&
      /^<(environment_context|permissions instructions|user_instructions|turn_aborted|subagent_notification)>/i.test(
        text,
      ))
  )
    return null
  return { user, text, at: time(input.create_time || input.timestamp || input.time || input.createdAt) }
}
function threadMessages(record) {
  const mapping = record?.mapping
  if (mapping && typeof mapping === 'object') {
    const all = Object.values(mapping)
    const visited = new Set(),
      messages = []
    let cur =
      mapping[record.current_node] ||
      all
        .filter((n) => n?.message)
        .sort((a, b) => time(b.message.create_time) - time(a.message.create_time))[0]
    while (cur && !visited.has(cur)) {
      visited.add(cur)
      const msg = norm(cur.message)
      if (msg) messages.push(msg)
      cur = cur.parent && Object.hasOwn(mapping, cur.parent) ? mapping[cur.parent] : null
    }
    return messages.reverse()
  }
  const raw = Array.isArray(record)
    ? record
    : record.messages ||
      record.contents ||
      record.turns ||
      record.history ||
      record.chunkedPrompt?.chunks ||
      record.steps ||
      []
  return Array.isArray(raw)
    ? raw
        .flatMap((x) => (Array.isArray(x?.items) ? x.items : [x]))
        .map(norm)
        .filter(Boolean)
    : []
}
function session(record, rows, fallback, customId) {
  if (!rows.length) return null
  const first = rows.find((x) => x.user) || rows[0]
  const title = String(record.title || record.name || record.summary || first.text || fallback || '导入会话')
    .replace(/\s+/g, ' ')
    .trim()
  return {
    title: title.slice(0, 100),
    sourceId: String(customId || record.conversation_id || record.conversationId || record.id || '').slice(
      0,
      200,
    ),
    at: time(record.update_time || record.updatedAt) || rows.findLast((x) => x.at)?.at || 0,
    rows,
  }
}
function cleanText(node) {
  if (!node) return ''
  if (node.type === 'text') return node.data || ''
  const n = node.name
  if (
    [
      'script',
      'style',
      'iframe',
      'head',
      'object',
      'svg',
      'embed',
      'noscript',
      'template',
      'form',
      'button',
      'img',
    ].includes(n)
  )
    return ''
  if (n === 'br') return '\n'
  const value = (node.children || []).map(cleanText).join('')
  return n === 'pre'
    ? '\n~~~\n' + value + '\n~~~\n'
    : n === 'li'
      ? '\n- ' + value.trim() + '\n'
      : /^(div|section|article|p|h[1-6]|tr)$/.test(n)
        ? value + '\n'
        : value
}
const plain = (x) =>
  cleanText(parseDocument(x))
    .replace(/\n{3,}/g, '\n\n')
    .trim()
function htmlPart(x) {
  if (Array.isArray(x)) return x.map(htmlPart).join('\n')
  if (typeof x === 'string') return plain(x)
  if (x?.html) return htmlPart(x.html)
  return ''
}
function activityRecord(obj) {
  const title = String(obj.title || '')
  const question = title
    .replace(
      /^(?:Prompted\s+|You asked\s+|提示词[：:]\s*|您(?:提问了|问道|输入了|询问了|发出了提示|发送了提示|提出的问题是|的提示(?:词)?(?:是)?)\s*[：:]?\s*)/iu,
      '',
    )
    .trim()
  const answer = htmlPart(obj.safeHtmlItem || obj.html) || parts(obj.answer ?? obj.response)
  if (
    !question ||
    (!answer && question === title) ||
    /^(?:Viewed|Visited|Searched for|Used|访问了|查看了)\s/i.test(title)
  )
    return null
  const at = time(obj.time || obj.timestamp)
  const key =
    obj.conversationId ||
    obj.conversation_id ||
    obj.chatId ||
    obj.chatID ||
    String(obj.titleUrl || obj.url || '').match(
      /gemini\.google\.com\/(?:u\/\d+\/)?app\/([a-zA-Z0-9_-]+)/,
    )?.[1]
  return {
    key,
    at,
    rows: [{ user: true, text: question, at }, ...(answer ? [{ user: false, text: answer.trim(), at }] : [])],
  }
}
function activities(entries) {
  const groups = new Map()
  for (const item of entries) {
    if (!item) continue
    const key = item.key || Symbol()
    if (!groups.has(key)) groups.set(key, [])
    groups.get(key).push(item)
  }
  return [...groups.values()].map((turns) => {
    turns.sort((a, b) => a.at - b.at)
    const s = session(
      {},
      turns.flatMap((t) => t.rows),
      'Gemini',
      turns[0].key,
    )
    if (!turns[0].key) s.single = true
    return s
  })
}
function htmlTakeout(raw) {
  const root = parseDocument(raw),
    list = []
  function walk(node) {
    if (node.attribs?.class?.split(' ').includes('outer-cell')) {
      const cells = []
      function visit(n) {
        if (n.attribs?.class?.split(' ').includes('content-cell')) cells.push(n)
        else n.children?.forEach(visit)
      }
      visit(node)
      const cell = cells.find((c) => /Prompted |您|提示词|You asked/i.test(cleanText(c))) || cells[0]
      if (!cell) return
      const children = cell.children || []
      const lines = cleanText(cell).trim().split(/\n+/)
      const title = lines.shift() || ''
      const date = lines.findIndex((line) => /20\d\d/.test(line) && /(:\d\d|年)/.test(line))
      const answer = lines
        .slice(date === 0 ? 1 : 0)
        .filter((x, i) => !(date > 0 && i === date))
        .join('\n')
      const url = children.find((c) => c.attribs?.href?.includes('gemini.google.com/app/'))?.attribs.href
      list.push(activityRecord({ title, answer, time: lines[date], url }))
    } else node.children?.forEach(walk)
  }
  walk(root)
  return activities(list)
}
function markdown(raw, fallback) {
  const lines = raw.replace(/\r/g, '').split('\n')
  const msgs = []
  let role = null,
    body = [],
    code = false
  const flush = () => {
    const text = body.join('\n').trim()
    if (text && role !== null) msgs.push({ user: role, text, at: 0 })
    body = []
  }
  for (const line of lines) {
    if (/^ *(?:~~~|```)/.test(line)) code = !code
    const m =
      !code &&
      line.match(
        /^(?:#{1,6}\s*)?(?:\*\*)?(User(?: Prompt| Input| Request)?|You(?: said)?|Human|Me|Assistant(?: Response)?|AI|ChatGPT(?: said)?|Gemini|Antigravity|Codex|Agent|Planner Response|Model Response|用户|我|你说|助手|模型)(?:\*\*)?(?:(?:\s*[:：]\s*(?:\*\*)?\s*|\s+·\s+)(.*)|\s*)$/i,
      )
    if (!code && /^#{1,6}\s+(?:Tool (?:Call|Output|Response)|System|Reasoning|Thinking)\b/i.test(line)) {
      flush()
      role = null
      continue
    }
    if (!m) {
      body.push(line)
      continue
    }
    flush()
    role = /^(user|you|human|me|用户|我|你说)/i.test(m[1])
    if (m[2] && !line.includes(' · ')) body.push(m[2])
  }
  flush()
  return session({ title: lines[0]?.match(/^# (.+)$/)?.[1] || fallback }, msgs, fallback)
}
function codexLog(raw, fallback) {
  const messages = [],
    events = []
  let id
  for (const line of raw.split('\n')) {
    if (!line.trim()) continue
    let e
    try {
      e = JSON.parse(line)
    } catch {
      continue
    }
    const p = e.payload || e
    if (e.type === 'session_meta') {
      id = p.id
      continue
    }
    if (p.type === 'message' || p.type === 'userMessage' || p.type === 'agentMessage') {
      const m = norm({ ...p, timestamp: e.timestamp || p.timestamp })
      if (m) messages.push(m)
    } else if (p.type === 'user_message' || p.type === 'agent_message' || e.type === 'item.completed') {
      const m = norm({ ...(e.item || p), timestamp: e.timestamp })
      if (m) events.push(m)
    }
  }
  return session({}, messages.length ? messages : events, fallback, id)
}
export function parseText(raw, filename, provider) {
  raw = raw.replace(/^\uFEFF/, '').trim()
  const fallback = filename
    .split(/[\\/]/)
    .pop()
    .replace(/\.[^.]+$/, '')
  if (!raw) return []
  if (/\.html?$/i.test(filename)) {
    if (provider === 'gemini') return htmlTakeout(raw)
    const m = raw.match(/(?:var|const|let)\s+jsonData\s*=\s*(\[[\s\S]*?\])\s*;?\s*<\/script>/i)
    if (!m) throw Error('请改选 ZIP 内的 conversations*.json，合筌不会执行导出网页中的脚本。')
    raw = m[1]
  }
  if (/\.jsonl$/i.test(filename)) return [codexLog(raw, fallback)].filter(Boolean)
  if (!/^[\[{]/.test(raw)) return [markdown(raw, fallback)].filter(Boolean)
  let value
  try {
    value = JSON.parse(raw)
  } catch {
    const log = codexLog(raw, fallback)
    if (log) return [log]
    throw Error('JSON 解析失败，请检查文件是否完整。')
  }
  const arr = Array.isArray(value) ? value : value?.conversations || value?.chats || value?.activities
  if (
    provider === 'gemini' &&
    Array.isArray(arr) &&
    arr.some((x) => x?.safeHtmlItem || x?.header || x?.products || (x?.title && x?.time && !x.messages))
  ) {
    return activities(
      arr
        .filter((x) => x && (!x.header || /gemini|bard/i.test(x.header + ' ' + String(x.products))))
        .map(activityRecord),
    )
  }
  if (
    Array.isArray(arr) &&
    arr.some((x) => x?.role || x?.author || x?.sender || ['userMessage', 'agentMessage'].includes(x?.type))
  ) {
    return [session({}, threadMessages(arr), fallback)].filter(Boolean)
  }
  const records = arr || [value?.thread || value]
  return Array.isArray(records)
    ? records
        .filter((x) => x && typeof x === 'object')
        .map((x) => session(x, threadMessages(x), fallback))
        .filter(Boolean)
    : []
}
function accepted(path, source) {
  const file = path.split('/').at(-1)
  if (source === 'chat') return /^conversations(?:[-_]\d+)?\.json$/i.test(file)
  if (source === 'gemini')
    return (
      (/gemini|bard/i.test(path) && /\.(?:json|html?)$/i.test(file)) ||
      /^myactivity\.(?:json|html?)$/i.test(path)
    )
  return /\.(?:jsonl|json|md|txt)$/i.test(file)
}
export async function fileSessions(files, source, progress = () => {}) {
  const result = [],
    errors = []
  let expanded = 0
  function check(bytes) {
    if (bytes > maxFileSize || expanded + bytes > maxFileSize * 2)
      throw Error('单个会话文件超过 192 MB 或本批累计超过 384 MB，请分批选择较小的 JSON 分卷。')
    expanded += bytes
  }
  function parse(text, name) {
    try {
      for (const s of parseText(text, name, source)) result.push(s)
    } catch (e) {
      errors.push(e.message)
    }
  }
  for (const f of files) {
    if (/\.zip$/i.test(f.name)) {
      const zip = new ZipReader(new BlobReader(f))
      try {
        let entries = (await zip.getEntries()).filter((e) => !e.directory && accepted(e.filename, source))
        if (source === 'gemini' && entries.some((e) => /\.json$/i.test(e.filename)))
          entries = entries.filter((e) => /\.json$/i.test(e.filename))
        for (const e of entries) {
          progress(e.filename)
          check(e.uncompressedSize)
          if (e.encrypted) throw Error('压缩包已加密，请解压后选择会话 JSON 文件。')
          parse(await e.getData(new TextWriter(), { checkSignature: true }), e.filename)
        }
      } finally {
        await zip.close()
      }
    } else {
      check(f.size)
      progress(f.name)
      parse(await f.text(), f.name)
    }
  }
  if (!result.length) throw Error(errors[0] || '没有找到可识别的对话。请核对平台和文件格式。')
  return { result, errors }
}
