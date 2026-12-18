import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { homedir } from 'node:os'
import { readdirSync, existsSync } from 'node:fs'

function latest(root, prefix) {
  if (!existsSync(root)) return ''
  const files = readdirSync(root).filter(
    (name) => name.startsWith(prefix + '_') && /^\d+\.sqlite$/.test(name.slice(prefix.length + 1)),
  )
  const file = files.sort((a, b) => b.localeCompare(a, 'en', { numeric: true }))[0]
  return file ? join(root, file) : ''
}
const stamp = (v) => {
  const n = Number(v)
  if (Number.isFinite(n) && n > 0) return Math.round(n < 1e11 ? n * 1000 : n)
  const t = Date.parse(
    String(v || '')
      .replace(' ', 'T')
      .replace(/\.(\d{3})\d+/, '.$1')
      .replace(' +', '+'),
  )
  return Number.isFinite(t) ? t : 0
}
function database(path, query) {
  if (!path || !existsSync(path)) throw Error('没有找到本机会话索引。也可导入导出文件。')
  let db
  try {
    db = new DatabaseSync(path, { readOnly: true, allowExtension: false })
    db.exec('PRAGMA query_only = ON; PRAGMA busy_timeout=1500;')
    return query(db)
  } catch (e) {
    if (e.code?.includes('SQLITE')) throw Error('本地历史库正在使用或格式不同，请稍后重试或使用文件导入。')
    throw e
  } finally {
    db?.close()
  }
}
const mapRow = (r, source, client) => ({
  source,
  client,
  id: r.id,
  title: String(r.title || '未命名对话').slice(0, 160),
  at: stamp(r.changed),
  archived: !!r.archived,
})
const codexBase = () => process.env.CODEX_HOME || join(homedir(), '.codex')
export function codexList(base = codexBase()) {
  return database(latest(base, 'state'), (db) => {
    if (!latest(base, 'thread_history')) throw Error('未发现分页历史库，请选择 Codex 的 JSONL 文件。')
    const cols = new Set(
      db
        .prepare('PRAGMA table_info(threads)')
        .all()
        .map((r) => r.name),
    )
    const title = cols.has('name') ? "coalesce(nullif(name,''),title)" : 'title'
    const changed = cols.has('updated_at_ms') ? 'coalesce(updated_at_ms,updated_at)' : 'updated_at'
    return db
      .prepare(
        'SELECT id,' +
          title +
          ' AS title,' +
          changed +
          ' AS changed, archived FROM threads ORDER BY changed DESC',
      )
      .all()
      .map((r) => mapRow(r, 'codex', 'Codex'))
  })
}
const validId = (id) => typeof id === 'string' && /^[a-zA-Z0-9_.:-]{1,128}$/.test(id)
function codexMessages(base, id) {
  return database(latest(base, 'thread_history'), (db) => {
    const result = []
    const query = db.prepare(
      "SELECT h.item_type AS type,h.item_id AS id,h.item_json AS data,h.created_at_ms AS time,t.final_agent_item_id AS final FROM thread_items h LEFT JOIN thread_turns t ON t.thread_id=h.thread_id AND t.turn_id=h.turn_id WHERE h.thread_id=? AND h.item_type IN ('userMessage','agentMessage') ORDER BY h.rollout_ordinal",
    )
    for (const row of query.iterate(id)) {
      let item
      try {
        item = JSON.parse(row.data)
      } catch {
        continue
      }
      if (item.hidden || item.metadata?.is_visually_hidden_from_conversation) continue
      const user = row.type === 'userMessage'
      if (
        !user &&
        (item.phase === 'commentary' || (row.final && row.id !== row.final && item.phase !== 'final_answer'))
      )
        continue
      let text = user
        ? Array.isArray(item.content)
          ? item.content
              .filter((p) => p?.type === 'text')
              .map((p) => p.text)
              .join('\n')
          : item.text
        : item.text
      text = typeof text === 'string' ? text.trim() : ''
      if (
        !text ||
        (user &&
          /^<(environment_context|permissions instructions|user_instructions|turn_aborted|subagent_notification)>/i.test(
            text,
          ))
      )
        continue
      result.push({ user, text, at: stamp(row.time) })
    }
    return result
  })
}
const roots = { desktop: 'antigravity', cli: 'antigravity-cli' }
const agyPath = (base, key) => join(base, roots[key], 'conversation_summaries.db')
export function agyList(base = process.env.GROUPWORK_GEMINI_HOME || join(homedir(), '.gemini')) {
  const all = [],
    found = new Set(),
    warnings = []
  for (const key of Object.keys(roots)) {
    const p = agyPath(base, key)
    if (!existsSync(p)) continue
    const client = key === 'cli' ? 'agy CLI' : 'Antigravity'
    try {
      const list = database(p, (d) =>
        d
          .prepare(
            'SELECT s.conversation_id AS id,s.title AS title,s.last_modified_time AS changed FROM conversation_summaries s JOIN (SELECT DISTINCT conversation_id FROM conversations_fts WHERE length(user_body)>0 OR length(agent_body)>0) f ON s.conversation_id=f.conversation_id',
          )
          .all(),
      )
      for (const r of list) {
        if (!validId(r.id) || found.has(r.id)) continue
        found.add(r.id)
        all.push({ ...mapRow(r, key, client), indexed: true })
      }
    } catch {
      warnings.push(client + ' 索引暂时不可用')
    }
  }
  return { items: all.sort((a, b) => b.at - a.at), warning: warnings.join('，') }
}
const bytes = (value) => (Buffer.isBuffer(value) ? value : Buffer.from(value || ''))
export function unpackChunks(rows) {
  const byStep = new Map()
  for (const row of rows) {
    for (const side of ['user', 'agent']) {
      const buf = bytes(row[side + '_body'])
      if (!buf.length) continue
      let offsets
      try {
        offsets = JSON.parse(bytes(row[side + '_step_byte_offsets']).toString('utf8'))
      } catch {
        continue
      }
      if (!Array.isArray(offsets)) continue
      for (let i = 0; i < offsets.length; i++) {
        const [step, start] = offsets[i] || []
        const end = offsets[i + 1]?.[1] ?? buf.length
        if (![step, start, end].every(Number.isSafeInteger) || start < 0 || start >= end || end > buf.length)
          continue
        const text = buf.subarray(start, end).toString('utf8').trim()
        if (!text) continue
        const k = step + side
        if (!byStep.has(k)) byStep.set(k, { user: side === 'user', text, step, at: 0 })
      }
    }
  }
  return [...byStep.values()].sort((a, b) => a.step - b.step)
}
export function nativeMessages(source, id, root) {
  if (!validId(id)) throw Error('会话标识无效。')
  let rows
  if (source === 'codex') rows = codexMessages(root || codexBase(), id)
  else if (Object.hasOwn(roots, source))
    rows = database(
      agyPath(root || process.env.GROUPWORK_GEMINI_HOME || join(homedir(), '.gemini'), source),
      (db) => {
        const result = db
          .prepare(
            'SELECT user_step_byte_offsets,agent_step_byte_offsets,CAST(user_body AS BLOB) AS user_body,CAST(agent_body AS BLOB) AS agent_body FROM conversations_fts WHERE conversation_id=? ORDER BY chunk_index',
          )
          .all(id)
        return unpackChunks(result)
      },
    )
  else throw Error('未识别的本机来源。')
  if (!rows.length) throw Error('没有可读取的用户或助手文本。可以尝试导入文件。')
  return rows
}
