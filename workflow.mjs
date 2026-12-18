export const stageNames = {
  plan: '总控拆解',
  execute: '角色执行',
  review: '独立评审',
  repair: '退回修改',
  accept: '总控验收',
  advance: '等待下一轮',
  done: '任务完成',
}
export const stateNames = {
  running: '进行中',
  waiting: '等待中',
  paused: '已暂停',
  blocked: '需要处理',
  limited: '达到上限',
  completed: '已完成',
  cancelled: '已取消',
}
export const unfinished = (job) => !!job && !['completed', 'cancelled'].includes(job.status)
export const automatic = (job) => job?.status === 'running' || job?.status === 'waiting'
export function defaultDuties(members, label, available) {
  const choices = members.filter(available)
  const owner = choices.find((k) => /总控|协调|统筹|主管|lead|manager/i.test(label(k))) || choices[0]
  const rest = choices.filter((x) => x !== owner)
  const judges = rest.filter((k) => /评审|审查|审计|验收|审核|review|测试|质检/i.test(label(k)))
  for (const id of [...rest].reverse()) if (judges.length < 2 && !judges.includes(id)) judges.push(id)
  return Object.fromEntries(
    members.map((id) => [
      id,
      id === owner ? 'lead' : judges.includes(id) ? 'review' : rest.includes(id) ? 'work' : 'off',
    ]),
  )
}
export function teamError(team) {
  if (team.filter((p) => p.duty === 'lead').length !== 1) return '请选择一位总控。'
  if (!team.some((p) => p.duty === 'work')) return '请至少选择一位执行者。'
  if (team.filter((p) => p.duty === 'review').length < 2) return '至少需要两位不同的评审。'
  if (
    new Set(team.map((p) => p.id)).size !== team.length ||
    new Set(team.map((p) => p.name.trim().toLowerCase())).size !== team.length
  )
    return '每位成员只能任一项职责，名称不能重复。'
  return ''
}
// The server owns the workflow checkpoint and its messages. A normal UI save may
// race a background completion, so merge only server events newer than the UI.
export function flowDelta(room, since = 0) {
  if (!room.flowSeq || room.flowSeq <= since) return null
  return {
    id: room.id,
    seq: room.flowSeq,
    flow: room.flow,
    rev: room.rev,
    time: room.time,
    messages: room.messages.filter((m) => m.flowId && m.flowSeq > since),
    notes: (room.notes || []).filter((n) => n.flowSeq > since),
  }
}
export function applyDelta(room, d) {
  if (!d || d.id !== room.id || d.seq <= (room.flowSeq || 0)) return room
  const seen = new Set(room.messages.map((m) => m.id))
  const delta = d.messages.filter((m) => !seen.has(m.id))
  const next = {
    ...room,
    clearFlow: undefined,
    flow: d.flow,
    flowSeq: d.seq,
    time: Math.max(room.time || 0, d.time || 0),
    rev: Math.max(room.rev || 0, d.rev || 0),
  }
  if (delta.length) next.messages = [...room.messages, ...delta]
  if (d.notes.length) {
    const prior =
      room.notes ||
      (room.memory?.trim()
        ? [
            {
              id: 'legacy-' + room.id,
              kind: '背景',
              text: room.memory.trim(),
              pin: true,
              legacy: true,
              updated: room.time,
            },
          ]
        : [])
    const ids = new Set(prior.map((n) => n.id))
    next.notes = [...d.notes.filter((n) => !ids.has(n.id)), ...prior]
    next.memory = ''
  }
  return next
}
