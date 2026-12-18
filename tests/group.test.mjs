import test from 'node:test'
import assert from 'node:assert/strict'
import {
  initial,
  bind,
  groupInvariant,
  roleFeed,
  roleHistory,
  mentions,
  roster,
  provider,
  names,
} from '../shared.mjs'
import {
  newBranch,
  branchFor,
  saveTeam,
  removeRoom,
  memberError,
  forwardAnswer,
  nextLabel,
} from '../src/group-logic.mjs'
import { memoryFor } from '../memory.mjs'

function group(ui, groupId = 'group', title = '工作组') {
  const entries = ['总控', '后端', '评审 1', '评审 2'].map((name, i) => ({
    name,
    provider: 'codex',
    local: true,
    independent: i === 2,
    role: '职责 ' + name,
    id: 'role-' + crypto.randomUUID(),
  }))
  return bind(saveTeam(ui, { id: groupId, title, entries }))
}
function fixture() {
  const ui = group(bind(initial()))
  const g = ui.rooms.find((r) => r.id === 'group')
  const [lead, backend, review] = g.members
  const child = branchFor(ui, g.id, backend)
  g.notes = [{ id: 'n', text: '团队约定', kind: '约束' }]
  g.messages = [
    { id: 'u', who: 'me', text: '公开问题', time: 1 },
    { id: 'b', parent: 'u', who: backend, status: 'done', text: '后端回答', time: 2 },
    { id: 'r', parent: 'u', who: review, status: 'done', text: '独立评审', time: 3 },
  ]
  child.messages = [
    { id: 'a', who: 'me', text: '机密追问', time: 4 },
    { id: 'response', parent: 'a', who: backend, text: '确认的结论', time: 5, status: 'done', usage: 8 },
  ]
  child.notes = [{ id: 'x', text: '本对话记忆', kind: '约束' }]
  return { ui, g, lead, backend, review, child }
}
test('向现有群添加四个同源角色，保持群 ID、消息与记忆', () => {
  const { ui, g } = fixture()
  const next = saveTeam(ui, {
    id: g.id,
    title: '原群改名',
    entries: ui.personas.map((x) => ({ ...x, local: true })),
  })
  assert.equal(next.rooms.filter((r) => !r.dm).length, 1)
  assert.deepEqual(next.rooms.find((r) => r.id === g.id).messages, g.messages)
  assert.deepEqual(next.rooms.find((r) => r.id === g.id).notes, g.notes)
  assert.equal(new Set(g.members.map(provider)).size, 1)
  assert.equal(new Set(g.members).size, 4)
  assert.equal(
    roster().some((id) => g.members.includes(id)),
    false,
  )
  assert.equal(groupInvariant(next), true)
  assert.equal(next.rooms.filter((r) => r.groupId === g.id).length, 4)
})
test('不同群角色可以同名，点名按群解析，组内名称去重', () => {
  const { ui, g } = fixture()
  const other = group(ui, null, '项目二')
  const second = other.rooms[0]
  for (const r of [g, second]) {
    assert.deepEqual(mentions('@评审1 @评审 2', r.members), r.members.slice(2))
    assert.equal(names[r.members[1]], '后端')
  }
  assert.notEqual(g.members[1], second.members[1])
  assert.equal(nextLabel('评审 1', ['评审1', '评审 2']), '评审 3')
  assert.match(memberError(other.personas.map((p) => ({ ...p, local: true }))), /重复/)
  assert.equal(groupInvariant(other), true)
  const invalid = structuredClone(other)
  invalid.rooms[0].members = [g.members[1]]
  assert.equal(groupInvariant(invalid), false)
})
test('主对话只带入所属角色的公开问答，记忆单向继承，追加对话全新', () => {
  const { ui, child, backend, g } = fixture()
  assert.deepEqual(
    roleFeed(ui, child).map((m) => m.id),
    ['u', 'b', 'a', 'response'],
  )
  assert.match(memoryFor(ui, child).text, /团队约定/)
  assert.doesNotMatch(memoryFor(ui, g).text, /本对话记忆/)
  const changed = newBranch(ui, g.id, backend, true)
  const topic = changed.rooms.find((r) => r.id === changed.active)
  assert.deepEqual(roleFeed(changed, topic), [])
  assert.equal(memoryFor(changed, topic).text, '')
  assert.equal(newBranch(changed, g.id, backend).active, child.id)
  assert.equal(groupInvariant(changed), true)
})
test('独立评审看不到其他成员的历史答复，仍能接收本轮接力', () => {
  const { g, review, lead } = fixture()
  assert.deepEqual(
    roleHistory(g, review, g.messages, []).map((x) => x.text),
    ['公开问题', '独立评审'],
  )
  assert.deepEqual(
    roleHistory(g, review, g.messages, [{ who: lead, text: '接力', status: 'done' }]).map((x) => x.text),
    ['公开问题', '独立评审', '接力'],
  )
  assert.equal(roleHistory(g, lead, g.messages, []).length, 3)
})
test('转发只复制选中答案且可去重，不复制隐藏追问与用量', () => {
  const { ui, child, g } = fixture()
  const result = forwardAnswer(forwardAnswer(ui, child.id, 'response'), child.id, 'response')
  const next = result.rooms.find((r) => r.id === g.id)
  assert.equal(next.messages.length, 4)
  assert.equal(next.messages.at(-1).text, '确认的结论')
  assert.equal(next.messages.at(-1).usage, undefined)
  assert.ok(!JSON.stringify(next).includes('机密追问'))
  assert.throws(() => forwardAnswer(ui, child.id, 'a'))
  assert.equal(roleFeed(result, child).length, 4)
})
test('移出可以恢复，删除群后只清理所属对话与本群角色', () => {
  const { ui, g, backend, child } = fixture()
  const entries = ui.personas.map((p) => ({ ...p, local: true }))
  const paused = saveTeam(ui, { id: g.id, title: g.title, entries: entries.filter((p) => p.id !== backend) })
  assert.equal(memoryFor(paused, child).text.includes('团队约定'), false)
  assert.equal(roleFeed(paused, child).length, 2)
  const resumed = saveTeam(paused, { id: g.id, title: g.title, entries })
  assert.equal(branchFor(resumed, g.id, backend).messages.length, 2)
  const cleaned = removeRoom(group(resumed, null, '另一个群'), g.id)
  assert.equal(cleaned.personas.length, 4)
  assert.ok(cleaned.rooms.every((r) => r.groupId !== g.id))
  assert.ok(cleaned.rooms.some((r) => r.id === 'codex'))
  assert.equal(groupInvariant(cleaned), true)
})
