import { randomUUID } from 'node:crypto'
import {
  check,
  bounded,
  field,
  parseOutput,
  planOf,
  workOf,
  voteOf,
  rulingOf,
  auditPacket,
  assertAdvance,
} from './decisions.mjs'
import { makeWorkOrder } from './flow-prompts.mjs'
import { teamError, unfinished, automatic, stageNames } from '../workflow.mjs'
import { cleanError } from './storage.mjs'
const uid = () => randomUUID()
const latest = (j) => j.rounds.at(-1)
const batch = (j) => latest(j)?.attempts.at(-1)
const judges = (j) => j.team.filter((p) => p.duty === 'review')
const master = (j) => j.team.find((p) => p.duty === 'lead')
const find = (j, id) => j.team.find((p) => p.id === id)
const textList = (fixes) => fixes.map((f) => '- ' + f.id + ' · ' + f.change).join('\n')
const pendingBatch = () => ({ version: 1, work: [], votes: [], changes: [] })
function event(j, p, phase, text, extra = {}) {
  const who = p?.id || 'me'
  return {
    id: uid(),
    who,
    provider: p?.provider,
    alias: p?.name,
    flowId: j.id,
    phaseLabel: phase,
    text,
    time: Date.now(),
    parent: p ? j.root : undefined,
    targets: p ? undefined : [master(j).id],
    status: p ? 'done' : undefined,
    ...extra,
  }
}
export function describe(j) {
  const r = latest(j),
    a = batch(j)
  return {
    id: j.id,
    goal: j.goal,
    criteria: j.criteria,
    long: j.long,
    status: j.status,
    stage: j.stage,
    round: j.stage === 'plan' ? j.rounds.length + 1 : r?.number || 1,
    step: r?.step || '',
    version: a?.version || 1,
    maxRounds: j.maxRounds,
    maxReworks: j.maxReworks,
    calls: j.calls,
    maxCalls: j.maxCalls,
    delay: j.delay,
    nextAt: j.nextAt,
    reason: j.reason,
    limit: j.limit,
    write: j.write,
    updated: j.updated,
    started: j.started,
    team: j.team.map(({ id, name, duty, provider }) => ({ id, name, duty, provider })),
    milestones: j.rounds.map((row) => {
      const latest = row.attempts.at(-1)
      return {
        number: row.number,
        step: row.step,
        accepted: !!row.memoryId,
        tasks: row.tasks,
        attempts: row.attempts.map((v) => ({
          version: v.version,
          work: v.work.map((w) => ({ id: w.id, reused: w.reused, receipt: w.receipt })),
          votes: v.votes.map(({ actor, verdict, reason, receipt }) => ({ actor, verdict, reason, receipt })),
          fixes: v.changes,
          ruling: v.ruling && {
            decision: v.ruling.decision,
            reason: v.ruling.reason,
            checked: v.ruling.checked.length,
            summary: v.ruling.summary,
            next: v.ruling.next,
          },
        })),
      }
    }),
    active: j.active || [],
  }
}
export class WorkflowEngine {
  constructor({ get, commit, invoke, verify = () => {}, clock = Date.now }) {
    Object.assign(this, { get, commit, invoke, verify, clock })
    this.workers = new Map()
  }
  current(ctx) {
    return this.workers.get(ctx.job.roomId) === ctx && !ctx.ctrl.signal.aborted
  }
  record(j, events = [], note) {
    j.updated = this.clock()
    this.commit(structuredClone(j), events, note)
  }
  start(spec) {
    const error = teamError(spec.team)
    check(!error, error)
    check(
      spec.team.every((p) => ['work', 'review', 'lead'].includes(p.duty)),
      '请选择有效的角色分工。',
    )
    check(!unfinished(this.get(spec.roomId)) && !this.workers.has(spec.roomId), '本群已有未结束的协作。')
    const long = spec.long === true
    const j = {
      id: uid(),
      roomId: spec.roomId,
      team: spec.team,
      long,
      goal: field(spec.goal, 12000),
      criteria: field(spec.criteria, 3500),
      file: spec.file || null,
      memory: spec.memory || '',
      workspace: spec.workspace || '',
      write: spec.write === true,
      maxCalls: bounded(spec.maxCalls ?? (long ? 80 : 24), 4, 500),
      maxRounds: long ? bounded(spec.maxRounds ?? 5, 2, 50) : 1,
      delay: long ? bounded(spec.delay ?? 0, 0, 1440) : 0,
      maxReworks: bounded(spec.maxReworks ?? 2, 0, 8),
      calls: 0,
      rounds: [],
      guidance: [],
      status: 'running',
      stage: 'plan',
      active: [],
      started: this.clock(),
      reason: '',
      limit: '',
    }
    this.verify(j)
    const opening = event(j, null, long ? '长期目标' : '自动协作', j.goal + '\n\n验收标准：' + j.criteria)
    j.root = opening.id
    if (j.file) opening.file = j.file
    this.record(j, [opening])
    this.launch(j)
    return describe(j)
  }
  launch(job) {
    const ctx = { job, ctrl: new AbortController() }
    this.workers.set(job.roomId, ctx)
    ctx.task = Promise.resolve()
      .then(() => this.drive(ctx))
      .catch((e) => {
        if (!this.current(ctx)) return
        const j = structuredClone(this.get(job.roomId))
        j.active = []
        j.status = 'blocked'
        j.reason = cleanError(e)
        this.record(j)
      })
      .finally(() => {
        if (this.current(ctx)) this.workers.delete(job.roomId)
      })
    ctx.task.catch(() => console.error('协作检查点写入失败，请检查磁盘空间。'))
    return ctx.task
  }
  abort(id) {
    const ctx = this.workers.get(id)
    if (ctx) {
      this.workers.delete(id)
      clearTimeout(ctx.timer)
      ctx.ctrl.abort()
    }
  }
  control(id, jobId, action, params = {}) {
    const j = structuredClone(this.get(id))
    check(j && j.id === jobId && unfinished(j), '任务已变更或已结束。')
    if (action === 'pause' || action === 'cancel') {
      check(action === 'cancel' || automatic(j), '当前任务已暂停。')
      this.abort(id)
      j.active = []
      j.status = action === 'pause' ? 'paused' : 'cancelled'
      j.reason =
        action === 'pause' ? '已暂停。恢复后从未完成的步骤继续。' : '已停止。已完成的项目修改不会自动撤销。'
      this.record(j)
    } else {
      check(action === 'resume' && !automatic(j) && !this.workers.has(id), '当前状态不能继续。')
      check(!j.write || params.confirmWrite === true, '恢复前请重新确认项目编辑权限。')
      if (j.limit === 'rounds') j.maxRounds = bounded(params.maxRounds, j.maxRounds + 1, 50)
      if (j.limit === 'calls') j.maxCalls = bounded(params.maxCalls, j.maxCalls + 1, 500)
      if (j.limit === 'reworks') j.maxReworks = bounded(params.maxReworks, j.maxReworks + 1, 8)
      this.verify(j)
      const additions = []
      if (params.note?.trim()) {
        const note = field(params.note, 2200)
        j.guidance.push(note)
        additions.push(event(j, null, '补充说明', note))
      }
      j.status = 'running'
      j.reason = ''
      j.limit = ''
      j.active = []
      this.record(j, additions)
      this.launch(j)
    }
    return describe(j)
  }
  recover(list) {
    for (const original of list) {
      if (!automatic(original)) continue
      this.abort(original.roomId)
      this.record({
        ...original,
        active: [],
        status: 'paused',
        reason: '服务曾中断，已保留检查点。请核对最后一次执行的实际变更后再恢复。',
      })
    }
  }
  limit(j, kind, text) {
    j.limit = kind
    j.status = 'limited'
    j.reason = text
    j.active = []
    this.record(j)
  }
  reserve(j, count) {
    if (j.calls + count <= j.maxCalls) return true
    this.limit(j, 'calls', '剩余调用次数不足以完成当前阶段。')
    return false
  }
  async ask(ctx, person, phase, unit) {
    const j = ctx.job
    check(this.current(ctx), '协作已中止。')
    this.verify(j)
    const order = makeWorkOrder(j, person, phase, unit)
    const callId = uid()
    j.calls++
    j.active.push({ id: callId, who: person.id, name: person.name, step: unit?.id || '' })
    this.record(j)
    try {
      const result = await this.invoke({
        job: j,
        member: person,
        phase,
        order,
        callId,
        signal: ctx.ctrl.signal,
      })
      check(this.current(ctx), '已丢弃旧任务的返回。')
      return { v: parseOutput(result.text), meta: { usage: result.usage, model: result.model } }
    } finally {
      j.active = j.active.filter((a) => a.id !== callId)
    }
  }
  async drive(ctx) {
    const j = ctx.job,
      lead = master(j)
    while (this.current(ctx) && automatic(j)) {
      const round = latest(j),
        a = batch(j)
      if (j.stage === 'advance') {
        assertAdvance(j)
        if (j.rounds.length >= j.maxRounds)
          return this.limit(j, 'rounds', '已达轮数上限。最后一轮已验收，总目标尚未完成。')
        if (j.nextAt > this.clock()) {
          j.status = 'waiting'
          this.record(j)
          await new Promise((resolve) => {
            ctx.timer = setTimeout(resolve, Math.max(1, j.nextAt - this.clock()))
            ctx.ctrl.signal.addEventListener('abort', resolve, { once: true })
          })
          if (!this.current(ctx)) return
          continue
        }
        j.status = 'running'
        j.stage = 'plan'
        j.nextAt = null
        this.record(j)
        continue
      }
      if (j.stage === 'plan') {
        if (round) assertAdvance(j)
        if (!this.reserve(j, 1)) return
        const { v, meta } = await this.ask(ctx, lead, 'plan')
        if (!this.current(ctx)) return
        const plan = planOf(v, j.team),
          number = j.rounds.length + 1
        j.rounds.push({ ...plan, number, attempts: [pendingBatch()] })
        j.stage = 'execute'
        const text =
          '**' +
          plan.step +
          '**\n\n' +
          plan.tasks
            .map((t) => '- ' + t.id + ' @' + t.owner + ' ' + t.task + '\n  - 验收：' + t.criteria)
            .join('\n')
        this.record(j, [event(j, lead, '第 ' + number + ' 轮 · 分配', text, meta)])
        continue
      }
      const tag = '第 ' + round.number + ' 轮 · 第 ' + a.version + ' 版'
      if (j.stage === 'execute') {
        const t = round.tasks.find((t) => !a.work.some((w) => w.id === t.id))
        if (!t) {
          j.stage = 'review'
          this.record(j)
          continue
        }
        if (!this.reserve(j, 1)) return
        const worker = find(j, t.actor)
        const { v, meta } = await this.ask(ctx, worker, 'execute', t)
        if (!this.current(ctx)) return
        const delivery = workOf(v)
        a.work.push({
          ...delivery,
          id: t.id,
          actor: worker.id,
          owner: worker.name,
          receipt: 'R' + round.number + 'V' + a.version + t.id,
        })
        this.record(j, [
          event(
            j,
            worker,
            tag + ' · ' + t.id,
            delivery.result + '\n\n**验证依据**\n\n' + delivery.evidence,
            meta,
          ),
        ])
        continue
      }
      if (j.stage === 'review') {
        const pending = judges(j).filter((p) => !a.votes.some((v) => v.actor === p.id))
        if (!this.reserve(j, pending.length)) return
        const evaluate = async (reviewer) => {
          const { v, meta } = await this.ask(ctx, reviewer, 'review')
          if (!this.current(ctx)) return
          const vote = voteOf(
            v,
            round.tasks.map((t) => t.id),
          )
          const no = judges(j).findIndex((p) => p.id === reviewer.id) + 1
          a.votes.push({
            ...vote,
            actor: reviewer.id,
            name: reviewer.name,
            receipt: 'R' + round.number + 'V' + a.version + 'J' + no,
          })
          this.record(j, [
            event(
              j,
              reviewer,
              tag + ' · ' + (vote.verdict === 'pass' ? '通过' : '退回'),
              vote.reason + (vote.fixes.length ? '\n\n' + textList(vote.fixes) : ''),
              meta,
            ),
          ])
        }
        const responses = []
        for (let i = 0; i < pending.length; i += 5) {
          if (!this.current(ctx)) return
          responses.push(...(await Promise.allSettled(pending.slice(i, i + 5).map(evaluate))))
        }
        if (!this.current(ctx)) return
        const failed = responses.findIndex((r) => r.status === 'rejected')
        if (failed >= 0)
          throw Error('@' + pending[failed].name + ' 未完成有效评审。' + cleanError(responses[failed].reason))
        check(a.votes.length === judges(j).length, '评审尚未齐全。')
        if (a.votes.some((v) => v.verdict !== 'pass'))
          this.requestChanges(
            j,
            a.votes.flatMap((v) => v.fixes),
            lead,
            tag,
          )
        else {
          j.stage = 'accept'
          this.record(j)
        }
        continue
      }
      if (j.stage === 'repair') {
        if (a.version > j.maxReworks) return this.limit(j, 'reworks', '本轮已达返工上限，仍有未通过的事项。')
        const repairs = a.required
        check(repairs?.length, '缺少有效返工要求。')
        const work = a.work
          .filter((w) => !repairs.some((f) => f.id === w.id))
          .map((w) => ({ ...w, reused: true }))
        round.attempts.push({ version: a.version + 1, work, votes: [], changes: repairs })
        j.stage = 'execute'
        this.record(j)
        continue
      }
      check(j.stage === 'accept', '无法识别任务阶段。')
      const packet = auditPacket(j)
      if (!this.reserve(j, 1)) return
      const { v, meta } = await this.ask(ctx, lead, 'accept')
      if (!this.current(ctx)) return
      const verdict = rulingOf(v, j, packet)
      a.ruling = verdict
      if (!verdict.accepted) {
        this.requestChanges(j, verdict.fixes, lead, tag, meta, verdict.reason)
        continue
      }
      round.guidanceCount = j.guidance.length
      const message = event(
        j,
        lead,
        tag + ' · 验收通过',
        verdict.summary +
          '\n\n**验收依据**\n\n' +
          verdict.reason +
          (verdict.next ? '\n\n**下一步**\n\n' + verdict.next : '') +
          '\n\n**已写入群记忆**\n\n' +
          verdict.memory,
        meta,
      )
      const note = {
        id: uid(),
        kind: '决定',
        text: verdict.memory,
        pin: false,
        updated: this.clock(),
        source: { id: message.id, by: lead.name, at: message.time },
        flowId: j.id,
      }
      round.memoryId = note.id
      if (verdict.decision === 'finish') {
        j.stage = 'done'
        j.status = 'completed'
      } else {
        j.stage = 'advance'
        j.nextAt = this.clock() + j.delay * 60000
      }
      this.record(j, [message], note)
    }
  }
  requestChanges(j, fixes, person, tag, meta = {}, reason = '未获全体评审通过。') {
    const r = latest(j),
      a = batch(j)
    a.required = fixes
    j.stage = 'repair'
    const lines = fixes.map(
      (f) => '- @' + r.tasks.find((t) => t.id === f.id).owner + ' ' + f.id + ' · ' + f.change,
    )
    this.record(j, [
      event(j, person, tag + ' · 返工派发', reason + '\n\n' + lines.join('\n'), { ...meta, routed: true }),
    ])
  }
}
