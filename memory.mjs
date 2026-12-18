export const kinds = ['决定', '约束', '待办', '背景']
export const cleanNote = (s) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/\s+/g, '')
    .replace(/[，。,.!?！？；;]+$/, '')
export function roomNotes(room) {
  if (room.notes) return room.notes
  if (!room.memory?.trim()) return []
  return [
    {
      id: 'legacy-' + room.id,
      kind: '背景',
      text: room.memory.trim(),
      pin: true,
      updated: room.time,
      legacy: true,
    },
  ]
}
export const linked = (ui, r) => (ui.books || []).find((b) => b.id === r.bookId)
export function notePool(ui, r) {
  const parent =
    r.primaryBranch && ui.rooms?.find((g) => g.id === r.groupId && !g.dm && g.members.includes(r.members[0]))
  const inherited = parent
    ? [...roomNotes(parent), ...(parent.bookId !== r.bookId ? linked(ui, parent)?.items || [] : [])].map(
        (n) => ({ ...n, shared: true }),
      )
    : []
  return [...roomNotes(r), ...(linked(ui, r)?.items || []).map((n) => ({ ...n, shared: true })), ...inherited]
}
export const activeNotes = (ui, r) => notePool(ui, r).filter((n) => !n.archived && n.text?.trim())
export function updateNote(item, next) {
  const { text, kind, updated, pin, archived } = item
  const versions = [{ text, kind, updated, pin, archived }, ...(item.versions || [])].slice(0, 6)
  return { ...item, ...next, versions, updated: Date.now() }
}
function features(s) {
  const out = new Set()
  for (const part of s.toLowerCase().match(/[a-z0-9_.-]{2,}|[\u3400-\u9fff]{2,}/g) || []) {
    if (/[\u3400-\u9fff]/.test(part)) for (let i = 0; i < part.length - 1; i++) out.add(part.slice(i, i + 2))
    else out.add(part)
  }
  return out
}
export function memoryFor(ui, room, prompt = '', budget = 8000) {
  const query = features(prompt)
  const all = activeNotes(ui, room)
  const ranked = all
    .map((n) => {
      let overlaps = 0
      if (query.size) for (const term of features(n.text)) if (query.has(term)) overlaps++
      const score =
        (n.pin ? 1000 : 0) +
        Math.min(100, overlaps * 14) +
        ({ 决定: 8, 约束: 9, 待办: 5, 背景: 1 }[n.kind] || 0)
      return { ...n, score, overlaps }
    })
    .sort((a, b) => b.score - a.score || b.updated - a.updated)
  const included = [],
    skipped = [],
    seen = new Set()
  let text = ''
  for (const n of ranked) {
    const key = cleanNote(n.text)
    if (seen.has(key)) {
      skipped.push({ ...n, reason: '重复' })
      continue
    }
    if (room.focusedMemory && !n.pin && !n.overlaps && ['背景', '待办'].includes(n.kind)) {
      skipped.push({ ...n, reason: '未匹配问题' })
      continue
    }
    const prefix =
      (text ? '\n' : '') +
      (n.legacy || (!text && n.text.length > budget - 16)
        ? ''
        : '[' + (n.shared ? '共享 · ' : '') + n.kind + '] ')
    if (text.length + prefix.length + n.text.length > budget) {
      skipped.push({ ...n, reason: '超过预算' })
      continue
    }
    text += prefix + n.text
    seen.add(key)
    included.push(n)
  }
  return { text, included, skipped }
}
export function suggestions(messages, existing) {
  const keys = new Set(existing.map((n) => cleanNote(n.text)))
  const candidates = []
  const patterns = [
    ['待办', /^(?:待办|下一步|TODO|后续任务|行动项|尚需|需要完成|待确认|未解决)/i],
    ['约束', /^(?:必须|务必|请勿|禁止|不得|不要|要求|约束|仅允许|请始终|偏好|请记住|必须使用)/],
    [
      '决定',
      /^(?:已确认|决定|已决定|结论|确定|我们采用|最终方案|达成一致|确认使用|以后使用|统一使用|默认使用|决议|选定|决策)/,
    ],
    ['背景', /^(?:项目背景|项目目标|背景|目标|技术栈|环境要求|接口约定)/],
  ]
  for (let i = messages.length - 1; i >= 0 && candidates.length < 16; i--) {
    const m = messages[i]
    if (!m.text || (m.status && m.status !== 'done')) continue
    let fenced = false
    for (let line of m.text.split('\n')) {
      if (/^\s*(?:~~~|```)/.test(line)) {
        fenced = !fenced
        continue
      }
      if (fenced || line.startsWith('>')) continue
      line = line
        .replace(/^[\s#>•*\-\d.)、]+/, '')
        .replace(/\*\*/g, '')
        .trim()
      if (
        line.length < 5 ||
        line.length > 360 ||
        /(?:sk-[A-Za-z0-9]|api[_ -]?key\s*[=:：]|password\s*[=:：]|bearer\s+\S+|令牌[：:]|配对码|密钥[：:]|密码[：:])/i.test(
          line,
        )
      )
        continue
      const match = patterns.find((p) => p[1].test(line))
      const key = cleanNote(line)
      if (!match || keys.has(key)) continue
      keys.add(key)
      candidates.push({ text: line, kind: match[0], message: m })
      if (candidates.length >= 16) break
    }
  }
  return candidates
}
