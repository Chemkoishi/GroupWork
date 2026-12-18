import { flowDelta, applyDelta, unfinished, automatic } from '../workflow.mjs'
import { memoryFor, roomNotes } from '../memory.mjs'
import { people, ids } from '../shared.mjs'
import { check, field } from './decisions.mjs'
import { describe, WorkflowEngine } from './workflow.mjs'
import { atomic } from './storage.mjs'

export function mergeFlowSave(snapshot, ui) {
  const flows = { ...snapshot.flows }
  const old = new Map(snapshot.ui.rooms.map((r) => [r.id, r]))
  for (const job of Object.values(flows)) {
    const room = ui.rooms.find((r) => r.id === job.roomId && !r.dm)
    if (unfinished(job)) {
      check(room, '请先结束该群的自动协作，再删除群聊。')
      for (const actor of job.team) {
        const p = ui.personas.find((x) => x.id === actor.id)
        check(
          room.members.includes(actor.id) &&
            (!actor.id.startsWith('role-') ||
              (p && p.name === actor.name && p.provider === actor.provider && p.role === actor.role)),
          '本群任务尚未结束，请勿更改参与角色。',
        )
      }
    }
    if (!room) delete flows[job.roomId]
  }
  const rooms = ui.rooms.map((incoming) => {
    const prev = old.get(incoming.id)
    const { flow, flowSeq, clearFlow, ...normal } = incoming
    if (!prev?.flowSeq) return normal
    if (clearFlow) {
      check(!unfinished(prev.flow) && clearFlow === prev.flowSeq, '请先结束自动协作并更新群聊。')
      delete flows[prev.id]
      return normal
    }
    const merged = applyDelta({ ...normal, flowSeq: flowSeq || 0 }, flowDelta(prev, flowSeq || 0))
    return { ...merged, flowSeq: prev.flowSeq, flow: prev.flow }
  })
  return { flows, ui: { ...ui, rooms } }
}

function participant(ui, group, id, duty, state) {
  check(group.members.includes(id) && ['lead', 'work', 'review'].includes(duty), '所选成员或分工无效。')
  const persona = ui.personas.find((p) => p.id === id)
  const key = persona?.provider || id
  const profile = state.profiles.find((p) => p.id === key)
  const name = persona?.name || people[key]?.name || profile?.name
  check(name, '没有找到参与角色。')
  check(key !== 'gemini', 'Gemini 网页需要人工交接。自动任务请选 Antigravity 或 Gemini API。')
  if (key === 'chat')
    check(state.cfg.chatMode === 'plan' ? state.chat.plan : state.chat.apiKey, '请先连接 ChatGPT。')
  else if (key === 'codex' || key === 'agy') check(state.cli[key]?.ready, name + ' 尚未连接。')
  else check(profile?.ready, '请检查 ' + name + ' 的模型接口配置。')
  const role = persona?.role || state.cfg.roles[key] || people[key]?.role || '按要求提供准确、可验证的结果。'
  const source = profile
    ? [profile.protocol, profile.base, profile.model]
    : key === 'chat'
      ? [state.cfg.chatMode, state.cfg.chatMode === 'api' ? state.cfg.apiModel : state.cfg.planModel]
      : [state.cfg[key + 'Model'] || '']
  return { id, duty, name, provider: key, role, source }
}

export function createFlowService({ readState, writeState, state, invoke }) {
  const get = (id) => readState().flows?.[id]
  const room = (id) => readState().ui.rooms.find((r) => r.id === id && !r.dm)
  const engine = new WorkflowEngine({
    get,
    invoke,
    verify(job) {
      const s = state()
      const group = room(job.roomId)
      check(group, '原群聊不可用。')
      if (job.team.some((p) => ['codex', 'agy'].includes(p.provider)))
        check(job.workspace === s.cfg.workspace, '项目目录已变更。请恢复原目录或结束本次协作。')
      for (const actor of job.team) {
        const current = participant(readState().ui, group, actor.id, actor.duty, s)
        check(
          JSON.stringify(current) === JSON.stringify(actor),
          '参与角色、模型或接口发生变化，请恢复配置或重新创建任务。',
        )
      }
    },
    commit(job, events, note) {
      const current = readState(),
        original = room(job.roomId)
      const flowSeq = (original.flowSeq || 0) + 1
      const next = { ...original, flowSeq, flow: describe(job) }
      if (events.length) {
        next.time = job.updated
        next.messages = [...original.messages, ...events.map((m) => ({ ...m, flowSeq }))]
      }
      if (note) {
        next.notes = [{ ...note, flowSeq }, ...roomNotes(original)]
        next.memory = ''
        next.rev = (original.rev || 0) + 1
      }
      const snapshot = {
        ...current,
        flows: { ...current.flows, [job.roomId]: job },
        ui: { ...current.ui, rooms: current.ui.rooms.map((r) => (r === original ? next : r)) },
      }
      const bytes = JSON.stringify(snapshot)
      check(
        Buffer.byteLength(bytes) < (events.length || note ? 29 : 31) * 1024 * 1024,
        '会话存储接近上限，已停止推进。请先导出并清理历史。',
      )
      atomic('chats.json', bytes)
      writeState(snapshot)
    },
  })
  engine.recover(Object.values(readState().flows || {}))
  return {
    active: () => Object.values(readState().flows || {}).some(automatic),
    writing: () => Object.values(readState().flows || {}).some((j) => j.write && automatic(j)),
    runningIn: (id) => automatic(get(id)),
    start(body) {
      const group = room(body.roomId)
      check(group, '请在群聊内创建任务。')
      const s = state()
      check(
        Array.isArray(body.team) && body.team.length <= 24 && body.team.length >= 4,
        '请指定总控、执行者和至少两名评审。',
      )
      const team = body.team.map((p) => participant(readState().ui, group, p.id, p.duty, s))
      if (body.write)
        check(
          team.some((p) => p.provider === 'codex' && p.duty === 'work') &&
            s.cfg.workspace &&
            s.cfg.workspace === body.project,
          '须确认当前工作区和 Codex 执行者。',
        )
      const memory = memoryFor(readState().ui, group, String(body.goal || '')).text
      const file = body.file ? { name: field(body.file.name, 220), text: field(body.file.text, 45000) } : null
      return engine.start({
        roomId: group.id,
        goal: body.goal,
        criteria: body.criteria,
        team,
        long: body.long,
        file,
        maxRounds: body.maxRounds,
        maxReworks: body.maxReworks,
        delay: body.delay,
        maxCalls: body.maxCalls,
        memory,
        write: body.write,
        workspace: s.cfg.workspace,
      })
    },
    control: (b) => engine.control(b.roomId, b.id, b.action, b),
    changes: (since = {}) =>
      readState()
        .ui.rooms.filter((r) => r.flowSeq)
        .map((r) => flowDelta(r, Number(since?.[r.id]) || 0))
        .filter(Boolean),
    pauseAll: () => engine.recover(Object.values(readState().flows || {})),
  }
}
