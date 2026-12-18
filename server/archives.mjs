import { read, atomic, data } from './storage.mjs'
import { join } from 'node:path'
import { mkdirSync, unlinkSync } from 'node:fs'

const isRoomId = (x) => typeof x === 'string' && /^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(x)
function archivePath(id) {
  if (!isRoomId(id)) throw Error('导入会话 ID 格式错误。')
  return join('imports', id + '.json')
}
export function hydrate(snapshot) {
  const ui = snapshot.ui
  return {
    ...snapshot,
    ui: {
      ...ui,
      rooms: ui.rooms.map((r) => {
        if (!r.origin) return r
        let first
        try {
          first = read(archivePath(r.id), null)
        } catch {}
        if (!Array.isArray(first)) return { ...r, missingArchive: true }
        return { ...r, messages: first.concat(r.messages) }
      }),
    },
  }
}
export function saveSnapshot(snapshot, ui) {
  const old = new Map(snapshot.ui.rooms.filter((r) => r.origin).map((r) => [r.id, r]))
  const keep = new Set()
  const fresh = []
  const rooms = ui.rooms.map((room) => {
    const { missingArchive, ...r } = room
    if (!r.origin) return r
    if (keep.has(r.id) || !r.dm || r.members.length !== 1) throw Error('重复或无效的导入会话。')
    keep.add(r.id)
    const f = archivePath(r.id)
    if (!old.has(r.id)) {
      const msgs = r.messages.filter((m) => m.imported)
      if (
        !msgs.length ||
        msgs.some((m) => !['me', r.members[0]].includes(m.who) || typeof m.text !== 'string')
      )
        throw Error('找不到导入的消息。')
      fresh.push({ f, msgs })
    }
    return {
      ...r,
      origin: old.get(r.id)?.origin || r.origin,
      messages: r.messages.filter((m) => !m.imported),
    }
  })
  const result = { ui: { ...ui, rooms }, revision: snapshot.revision + 1, flows: snapshot.flows || {} }
  const state = JSON.stringify(result)
  if (Buffer.byteLength(state) > 31 * 1024 * 1024) throw Error('会话主文件过大，请先导出并清理部分会话。')
  const saved = []
  try {
    for (const { f, msgs } of fresh) {
      mkdirSync(join(data, 'imports'), { recursive: true, mode: 0o700 })
      atomic(f, JSON.stringify(msgs))
      saved.push(f)
    }
    atomic('chats.json', state)
  } catch (e) {
    for (const f of saved)
      try {
        unlinkSync(join(data, f))
      } catch {}
    throw e
  }
  for (const [id] of old)
    if (!keep.has(id)) {
      try {
        unlinkSync(join(data, archivePath(id)))
      } catch (err) {
        if (err.code !== 'ENOENT') console.warn('合筌未能删除本地导入副本，请检查数据目录。')
      }
    }
  return result
}
