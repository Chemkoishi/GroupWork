import { makeRoom, names, people, provider, roleAliases, modelIds } from '../shared.mjs'
export const scopeOf = (r) => (r.dm ? r.groupId : r.id)
export const uuid = () => crypto.randomUUID()
export function branchFor(state, groupId, who) {
  return state.rooms.find((r) => r.groupId === groupId && r.primaryBranch && r.members[0] === who)
}
export function newBranch(ui, groupId, who, fresh = false) {
  const group = ui.rooms.find((r) => r.id === groupId && !r.dm)
  if (!group?.members.includes(who)) throw Error('该成员已不在群中。')
  const main = branchFor(ui, groupId, who)
  if (!fresh && main) return { ...ui, active: main.id }
  const label = names[who]
  const primary = makeRoom(uuid(), label, [who], true)
  primary.groupId = groupId
  primary.primaryBranch = true
  const rooms = main ? ui.rooms : [...ui.rooms, primary]
  if (!fresh) return { ...ui, rooms, active: primary.id }
  const peers = rooms.filter((r) => r.groupId === groupId && r.members[0] === who)
  let i = 2
  while (peers.some((r) => r.title === label + ' · 对话 ' + i)) i++
  const topic = { ...makeRoom(uuid(), label + ' · 对话 ' + i, [who], true), groupId }
  return { ...ui, active: topic.id, rooms: [...rooms, topic] }
}
export function nextLabel(base, used) {
  const all = new Set(used.flatMap(roleAliases))
  const taken = (label) => roleAliases(label).some((a) => all.has(a))
  if (!taken(base)) return base
  const stem = base
    .replace(/\s*\d+$/, '')
    .trim()
    .slice(0, 18)
  let n = 2
  while (taken(stem + ' ' + n)) n++
  return stem + ' ' + n
}
export function memberError(entries) {
  if (!entries.length) return '请至少选择一名群成员。'
  const used = new Set(['所有人', '全体成员', 'all'])
  for (const p of entries) {
    if (p.local) {
      if (!/^[\p{L}\p{N} ._-]{1,22}$/u.test(p.name.trim()) || !p.name.trim())
        return '角色名需为 1 至 22 个字符，可包含数字、空格和短横线。'
      if (!p.role.trim() || p.role.trim().length > 1500) return '请填写「' + p.name + '」的职责。'
      if (!modelIds().includes(p.provider)) return '请为每个角色选择可用的 AI。'
      if (modelIds().some((k) => people[k].alt.includes(p.name.trim().toLowerCase())))
        return '「' + p.name + '」与模型名称或别名冲突。'
    }
    const aliases = p.local ? roleAliases(p.name) : people[p.id].alt
    if (aliases.some((a) => used.has(a))) return '本群中「' + p.name + '」的名称或别名重复，请重新命名。'
    aliases.forEach((a) => used.add(a))
  }
  return ''
}
export function entry(id, groupId) {
  return {
    id,
    name: names[id],
    role: people[id].role,
    provider: provider(id),
    local: !!groupId && people[id].groupId === groupId,
    independent: !!people[id].independent,
  }
}
export function saveTeam(ui, { id, title, entries }) {
  const error = memberError(entries)
  if (error) throw Error(error)
  const parent = ui.rooms.find((r) => r.id === id && !r.dm)
  const groupId = parent?.id || uuid()
  const current = entries.map((e) => e.id)
  const group = {
    ...(parent || makeRoom(groupId, '', [], false)),
    members: current,
    title: title.trim() || parent?.title || '新群聊 ' + (ui.rooms.filter((r) => !r.dm).length + 1),
  }
  const actors = new Map(ui.personas.map((p) => [p.id, p]))
  for (const e of entries.filter((p) => p.local)) {
    const prior = actors.get(e.id)
    if (prior && (prior.groupId !== groupId || prior.provider !== e.provider))
      throw Error('不能修改其他群的角色或切换已有角色的模型。')
    actors.set(e.id, {
      id: e.id,
      groupId,
      name: e.name.trim(),
      role: e.role.trim(),
      provider: e.provider,
      independent: !!e.independent,
    })
  }
  const rooms = ui.rooms.map((r) => {
    if (r.id === groupId) return group
    if (r.primaryBranch && r.groupId === groupId && actors.has(r.members[0]))
      return { ...r, title: actors.get(r.members[0]).name }
    return r
  })
  if (!parent) rooms.unshift(group)
  for (const p of entries) {
    if (!p.local || branchFor({ rooms }, groupId, p.id)) continue
    rooms.push({ ...makeRoom(uuid(), p.name.trim(), [p.id], true), groupId, primaryBranch: true })
  }
  return { ...ui, active: groupId, rooms, personas: [...actors.values()] }
}
export function removeRoom(ui, id) {
  const room = ui.rooms.find((r) => r.id === id)
  if (!room || room.primaryBranch) throw Error('角色主对话随群聊保留，可单独清空消息。')
  const rooms = ui.rooms.filter((r) => r.id !== id && r.groupId !== id)
  const active = rooms.find((r) => r.id === room.groupId)?.id || rooms[0].id
  return { ...ui, rooms, active, personas: ui.personas.filter((p) => p.groupId !== id) }
}
export function forwardAnswer(ui, threadId, messageId) {
  const child = ui.rooms.find((r) => r.id === threadId && r.groupId)
  const group = child && ui.rooms.find((r) => r.id === child.groupId && !r.dm)
  const msg = child?.messages.find((m) => m.id === messageId)
  if (
    !msg ||
    !group?.members.includes(msg.who) ||
    msg.who !== child.members[0] ||
    !msg.text ||
    msg.status !== 'done'
  )
    throw Error('只能转发当前群成员的完整回答。')
  if (group.messages.some((m) => m.forwarded === messageId)) return { ...ui, active: group.id }
  const share = {
    id: uuid(),
    who: msg.who,
    alias: msg.alias || names[msg.who],
    provider: provider(msg.who),
    model: msg.model,
    status: 'done',
    time: Date.now(),
    text: msg.text,
    forwarded: messageId,
  }
  return {
    ...ui,
    active: group.id,
    rooms: ui.rooms.map((r) =>
      r === group ? { ...r, time: share.time, messages: [...r.messages, share] } : r,
    ),
  }
}
