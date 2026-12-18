import test from 'node:test'
import assert from 'node:assert/strict'
import { WorkflowEngine } from '../server/workflow.mjs'
import { auditPacket, assertAdvance } from '../server/decisions.mjs'
import { mergeFlowSave } from '../server/flow-store.mjs'
import { applyDelta, flowDelta } from '../workflow.mjs'

const team = [
  ['总控', 'lead'],
  ['后端', 'work'],
  ['前端', 'work'],
  ['评审1', 'review'],
  ['评审2', 'review'],
].map(([name, duty], i) => ({ id: 'member' + i, provider: 'codex', name, duty, role: '负责' + name }))
const spec = {
  roomId: 'group',
  team,
  goal: '统一两个界面',
  criteria: '两处实现都要通过校验',
  long: true,
  maxRounds: 3,
  write: true,
  workspace: 'demo',
}
function answer(phase, data, schema) {
  if (phase === 'plan')
    return {
      step: '里程碑' + data.round,
      tasks: ['后端', '前端'].map((owner) => ({ owner, task: '实现' + owner, criteria: '验证' + owner })),
    }
  if (phase === 'execute')
    return { status: 'done', result: '交付' + data.assigned.id, evidence: '依据' + data.version }
  if (phase === 'review') return { ...schema, reason: '检查全部交付物' }
  return {
    ...schema,
    decision: data.round < 2 ? 'next' : 'finish',
    next: '第二轮',
    memory: '第' + data.round + '轮已通过。',
  }
}
function simulation(handler) {
  const notes = [],
    events = [],
    calls = []
  let saved
  const engine = new WorkflowEngine({
    get: () => saved,
    commit(j, rows, note) {
      saved = j
      events.push(...rows)
      if (note) notes.push(note)
    },
    async invoke({ phase, order, member, signal }) {
      const { data, schema } = JSON.parse(order.input)
      const input = { phase, data, schema, order, member, signal }
      calls.push(input)
      const result = await handler?.(input, calls)
      return {
        text: typeof result === 'string' ? result : JSON.stringify(result ?? answer(phase, data, schema)),
      }
    },
  })
  const wait = async () => {
    await engine.workers.get('group')?.task
  }
  return {
    engine,
    get: () => saved,
    wait,
    events,
    notes,
    calls,
    run: async (opts = {}) => {
      engine.start({ ...spec, ...opts })
      await wait()
    },
    control: async (action, args = {}) => {
      engine.control('group', saved.id, action, { confirmWrite: true, ...args })
      if (action === 'resume') await wait()
    },
  }
}
test('多轮任务：退回只重做相关交付，全员重新独立评审，全部记录交总控验收后才能推进', async () => {
  const sim = simulation(({ phase, data, schema, member }) => {
    if (phase === 'review' && data.round === 1 && data.version === 1 && member.name === '评审2')
      return {
        ...schema,
        verdict: 'revise',
        reason: '缺少接口验证',
        fixes: [{ id: 'T1', change: '补齐验证' }],
      }
  })
  await sim.run()
  assert.equal(sim.get().status, 'completed')
  assert.equal(sim.notes.length, 2)
  const first = sim.calls.filter((c) => c.data.round === 1)
  assert.deepEqual(
    first.filter((c) => c.phase === 'execute').map((c) => c.data.assigned.id),
    ['T1', 'T2', 'T1'],
  )
  const reviews = first.filter((c) => c.phase === 'review')
  assert.equal(reviews.length, 4)
  assert.deepEqual(reviews[0].data, reviews[1].data)
  assert.deepEqual(reviews[2].data, reviews[3].data)
  assert.doesNotMatch(JSON.stringify(reviews[2].data), /缺少接口验证|补齐验证/)
  assert.equal(first.filter((c) => c.phase === 'accept').length, 1)
  assert.equal(first.at(-1).data.receipts.length, 7)
  assert.equal(first.at(-1).data.reports[0].attempts[0].reviews.length, 2)
  assert.equal(sim.calls.at(-1).data.reports.length, 2)
  assert.equal(sim.calls.at(-1).data.receipts.length, 11)
  assert.ok(sim.calls.filter((c) => c.phase !== 'execute').every((c) => !c.order.write))
  assert.ok(sim.calls.filter((c) => c.phase === 'execute').every((c) => c.order.write))
  assert.ok(sim.events.some((e) => e.text.includes('@后端 T1')))
  assert.ok(sim.events.some((e) => e.text.includes('@前端')))
})
test('任一评审返回无效时暂停，只重试缺失的评审，不能提前验收', async () => {
  let bad = true
  const sim = simulation(({ phase, member }) => {
    if (phase === 'review' && bad && member.name === '评审2') return '没问题'
  })
  await sim.run()
  assert.equal(sim.get().status, 'blocked')
  assert.ok(!sim.calls.some((c) => c.phase === 'accept'))
  assert.equal(sim.notes.length, 0)
  bad = false
  await sim.control('resume')
  assert.equal(sim.get().status, 'completed')
  assert.equal(sim.calls.filter((c) => c.phase === 'review' && c.data.round === 1).length, 3)
})
test('总控漏看、旧版验收、含糊通过和不安全记忆都不写入、不前进', async () => {
  for (const invalid of [
    { checked: [] },
    { digest: 'wrong' },
    { accepted: 'yes' },
    { decision: 'hold', accepted: false },
    { memory: '密码：示例不要保存' },
  ]) {
    const sim = simulation(({ phase, schema }) => (phase === 'accept' ? { ...schema, ...invalid } : null))
    await sim.run()
    assert.equal(sim.get().status, 'blocked')
    assert.equal(sim.get().rounds.length, 1)
    assert.equal(sim.notes.length, 0)
  }
})
test('总控可以在评审全过后退回并重新验收', async () => {
  let first = true
  const sim = simulation(({ phase, schema }) => {
    if (phase === 'accept' && first) {
      first = false
      return { ...schema, accepted: false, decision: 'revise', fixes: [{ id: 'T2', change: '补技术依据' }] }
    }
    if (phase === 'accept') return schema
  })
  await sim.run({ long: false })
  assert.equal(sim.get().status, 'completed')
  assert.equal(sim.calls.filter((c) => c.phase === 'accept').length, 2)
  assert.equal(sim.calls.filter((c) => c.phase === 'review').length, 4)
  assert.equal(sim.notes.length, 1)
})
test('返工上限、调用预算和轮次上限不会被自动突破', async () => {
  const failed = simulation(({ phase, schema }) =>
    phase === 'review' ? { ...schema, verdict: 'revise', fixes: [{ id: 'T2', change: '修复' }] } : null,
  )
  await failed.run({ maxReworks: 1 })
  assert.equal(failed.get().limit, 'reworks')
  assert.equal(failed.notes.length, 0)
  const capped = simulation()
  await capped.run({ maxCalls: 4 })
  assert.equal(capped.get().limit, 'calls')
  assert.equal(capped.get().calls, 3)
  assert.equal(capped.notes.length, 0)
  const long = simulation(({ phase, schema }) =>
    phase === 'accept' ? { ...schema, decision: 'next', next: '后续工作' } : null,
  )
  await long.run({ maxRounds: 2 })
  assert.equal(long.get().limit, 'rounds')
  assert.equal(long.notes.length, 2)
  assertAdvance(long.get())
  const bad = structuredClone(long.get())
  bad.rounds[0].attempts[0].work[0].result = '篡改'
  assert.throws(() => assertAdvance(bad))
  const noVote = structuredClone(long.get())
  noVote.rounds.at(-1).attempts[0].votes.pop()
  assert.throws(() => auditPacket(noVote))
})
test('取消后迟到结果不落盘，重复启动和越权分派被拒绝', async () => {
  let release, started
  const signal = new Promise((r) => (started = r))
  const sim = simulation(async () => {
    started()
    await new Promise((r) => (release = r))
  })
  sim.engine.start(spec)
  const wait = sim.wait()
  await signal
  assert.throws(() => sim.engine.start(spec))
  await sim.control('cancel')
  release()
  await wait
  assert.equal(sim.get().status, 'cancelled')
  assert.equal(sim.notes.length, 0)
  assert.equal(sim.calls.length, 1)
  const other = simulation(({ phase }) =>
    phase === 'plan' ? { step: '错误分工', tasks: [{ owner: '评审1', task: '执行', criteria: '无' }] } : null,
  )
  await other.run()
  assert.equal(other.get().status, 'blocked')
  assert.equal(other.calls.length, 1)
  assert.throws(() => simulation().engine.start({ ...spec, team: team.slice(0, 4) }))
})
test('进程中断后暂停，恢复要重新确认编辑范围', async () => {
  const sim = simulation()
  await sim.run({ maxCalls: 4 })
  sim.engine.recover([{ ...sim.get(), status: 'running', limit: '' }])
  assert.equal(sim.get().status, 'paused')
  assert.throws(() => sim.engine.control('group', sim.get().id, 'resume', {}))
})
test('普通窗口旧快照不能冲掉协作记录和记忆，也不能伪造流程结果', () => {
  const old = { id: 'g', messages: [], memory: '旧记忆', members: ['codex'] }
  const live = {
    ...old,
    flowSeq: 2,
    flow: { id: 'one', stage: 'done' },
    messages: [{ flowId: 'one', flowSeq: 1, id: 'm' }],
    notes: [{ id: 'n', flowSeq: 2, text: '新记忆' }],
  }
  const pasted = applyDelta(old, flowDelta(live))
  assert.equal(pasted.notes.length, 2)
  const m = mergeFlowSave({ ui: { rooms: [live] }, flows: {} }, { rooms: [{ ...old, flow: { id: 'fake' } }] })
  assert.equal(m.ui.rooms[0].flow.id, 'one')
  assert.equal(m.ui.rooms[0].messages[0].id, 'm')
  assert.deepEqual(
    m.ui.rooms[0].notes.map((n) => n.text),
    ['新记忆', '旧记忆'],
  )
})
