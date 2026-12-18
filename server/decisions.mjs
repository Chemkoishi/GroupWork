import { createHash } from 'node:crypto'
import { teamError } from '../workflow.mjs'
export function check(ok, message) {
  if (!ok) throw Error(message)
}
export function field(v, max = 2000) {
  check(typeof v === 'string' && v.trim() && v.length <= max, '缺少必要的文字字段或输出过长。')
  return v.trim()
}
export function bounded(value, low, high) {
  check(Number.isInteger(value) && value >= low && value <= high, '参数超出范围。')
  return value
}
function same(a, b) {
  return (
    Array.isArray(a) && a.length === b.length && new Set(a).size === a.length && b.every((v) => a.includes(v))
  )
}
export function parseOutput(text) {
  const raw = String(text || '')
    .trim()
    .replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, '$1')
    .trim()
  let v
  try {
    v = JSON.parse(raw)
  } catch {}
  check(
    v && typeof v === 'object' && !Array.isArray(v),
    '模型未返回有效 JSON，未通过验收。请检查模型能力后重试。',
  )
  return v
}
export function planOf(v, team) {
  if (v.question) throw Error('总控请求澄清：' + field(v.question, 600))
  check(
    Array.isArray(v.tasks) && v.tasks.length >= 1 && v.tasks.length <= 8,
    '总控本轮需分配 1 至 8 项子任务。',
  )
  const tasks = v.tasks.map((t, i) => {
    const name = field(t?.owner, 60).replace(/^@/, '')
    const member = team.find((p) => p.duty === 'work' && p.name === name)
    check(member, '总控指派了未选中的执行者，已停止派发。')
    return {
      id: 'T' + (i + 1),
      owner: name,
      actor: member.id,
      task: field(t.task),
      criteria: field(t.criteria, 1200),
    }
  })
  return { step: field(v.step, 700), tasks }
}
export function workOf(v) {
  if (v.status === 'blocked') throw Error('执行者报告阻塞：' + field(v.reason || v.result, 1500))
  check(v.status === 'done', '执行结果没有明确完成标记。')
  return { result: field(v.result, 16000), evidence: field(v.evidence, 5000) }
}
function revisions(v, ids) {
  check(Array.isArray(v) && v.length > 0 && v.length <= 24, '退回必须包含明确的任务编号和修改要求。')
  return v.map((f) => {
    check(ids.includes(f?.id), '修改意见包含未知任务编号。')
    return { id: f.id, change: field(f.change, 1200) }
  })
}
export function voteOf(v, ids) {
  check(same(v.checked, ids), '评审未覆盖本轮所有子任务。')
  if (v.verdict === 'blocked') throw Error('评审请求处理：' + field(v.reason, 1500))
  check(['pass', 'revise'].includes(v.verdict), '评审必须明确通过或退回。')
  if (v.verdict === 'pass')
    check(Array.isArray(v.fixes) && v.fixes.length === 0, '通过意见中仍有未解决的修改要求。')
  return {
    verdict: v.verdict,
    reason: field(v.reason, 2200),
    checked: ids,
    fixes: v.verdict === 'revise' ? revisions(v.fixes, ids) : [],
  }
}
export function auditPacket(job) {
  const last = job.rounds.at(-1),
    batch = last.attempts.at(-1)
  const judges = job.team.filter((p) => p.duty === 'review')
  const ids = last.tasks.map((t) => t.id)
  check(
    !teamError(job.team) &&
      ids.length &&
      batch.work.length === ids.length &&
      same(
        batch.work.map((w) => w.id),
        ids,
      ),
    '执行结果不完整，无法验收。',
  )
  check(
    same(
      batch.votes.map((v) => v.actor),
      judges.map((p) => p.id),
    ) && batch.votes.every((v) => v.verdict === 'pass' && !v.fixes.length && same(v.checked, ids)),
    '仍有评审未通过，禁止验收。',
  )
  const reports = []
  const receipts = []
  for (const round of job.rounds) {
    const attempts = round.attempts.map((a) => {
      for (const row of [...a.work, ...a.votes]) if (!row.reused) receipts.push(row.receipt)
      return { version: a.version, work: a.work, reviews: a.votes, changes: a.changes, controller: a.ruling }
    })
    reports.push({ round: round.number, step: round.step, tasks: round.tasks, attempts })
  }
  check(receipts.every(Boolean) && new Set(receipts).size === receipts.length, '验收凭据不完整或重复。')
  const digest = createHash('sha256')
    .update(JSON.stringify({ job: job.id, reports, notes: job.guidance }))
    .digest('hex')
    .slice(0, 20)
  return { digest, receipts, reports }
}
export function rulingOf(v, job, packet) {
  const current = auditPacket(job)
  check(v.digest === current.digest && packet.digest === current.digest, '验收版本不匹配，不能推进。')
  check(same(v.checked, current.receipts), '总控没有逐项确认所有执行和评审记录，不能推进。')
  const reason = field(v.reason, 3000)
  if (v.decision === 'revise' && v.accepted === false)
    return {
      decision: 'revise',
      accepted: false,
      reason,
      fixes: revisions(
        v.fixes,
        job.rounds.at(-1).tasks.map((t) => t.id),
      ),
      digest: v.digest,
      checked: v.checked,
    }
  if (v.decision === 'hold' && v.accepted === false) throw Error('总控暂停推进：' + reason)
  check(v.accepted === true && ['finish', 'next'].includes(v.decision), '总控未明确验收，不能推进。')
  check(!v.fixes || (Array.isArray(v.fixes) && !v.fixes.length), '验收结论包含待修改事项。')
  check(job.long || v.decision === 'finish', '单次任务不能自动进入下一轮。')
  const memory = field(v.memory, 1000)
  check(
    !/(?:sk-[a-z0-9_-]{12,}|gh[pousr]_[\w-]{15,}|bearer\s+\S{8,}|(?:密码|密钥|api[_ -]?key|token)\s*[:=：]\s*\S+)/i.test(
      memory,
    ),
    '记忆中可能含凭据，请总控去除敏感内容后重试。',
  )
  return {
    decision: v.decision,
    accepted: true,
    reason,
    summary: field(v.summary, 7000),
    memory,
    next: v.decision === 'next' ? field(v.next, 1200) : '',
    digest: v.digest,
    checked: v.checked,
  }
}
export function assertAdvance(job) {
  const round = job.rounds.at(-1),
    a = round?.attempts.at(-1),
    r = a?.ruling
  check(
    job.long &&
      round.number === job.rounds.length &&
      r?.accepted === true &&
      r.decision === 'next' &&
      r.next &&
      round.memoryId,
    '缺少总控验收或记忆提交。',
  )
  const copy = structuredClone(job)
  delete copy.rounds.at(-1).attempts.at(-1).ruling
  copy.guidance = job.guidance.slice(0, round.guidanceCount)
  const evidence = auditPacket(copy)
  check(
    r.digest === evidence.digest && same(r.checked, evidence.receipts),
    '验收凭证已失效，不能进入下一轮。',
  )
}
