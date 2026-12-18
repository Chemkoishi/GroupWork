import { test } from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { mkdtempSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { parseText } from '../public/import-worker.js'
import { codexList, unpackChunks, nativeMessages } from '../server/native-history.mjs'
import { activeNotes, roomNotes, memoryFor, updateNote, suggestions } from '../memory.mjs'

test('ChatGPT 只取当前路径及可见文本，不导入系统、隐藏和工具消息', () => {
  const m = (parent, role, text, extra = {}) => ({
    parent,
    message: { author: { role }, content: { parts: [text] }, ...extra },
  })
  const conv = {
    current_node: 'last',
    mapping: {
      s: m(null, 'system', 'system'),
      u: m('s', 'user', '你好'),
      old: m('u', 'assistant', 'old answer'),
      tool: m('u', 'tool', 'tool output'),
      hidden: m('tool', 'assistant', 'hidden', { metadata: { is_visually_hidden_from_conversation: true } }),
      last: m('hidden', 'assistant', '新回答'),
    },
  }
  const [out] = parseText(JSON.stringify([conv]), 'conversations-003.json', 'chat')
  assert.deepEqual(
    out.rows.map((r) => r.text),
    ['你好', '新回答'],
  )
})
test('Gemini Takeout 同一网址按原时间排序，缺少标识的条目分开保留', () => {
  const entry = (n, url) => ({
    header: 'Gemini Apps',
    time: '2026-03-0' + n,
    title: 'Prompted 测试' + n,
    titleUrl: url,
    safeHtmlItem: [{ html: '<p>答复' + n + '</p><script>alert(1)</script>' }],
  })
  const url = 'https://gemini.google.com/app/xyz'
  const all = parseText(
    JSON.stringify([entry(3, url), entry(1, url), entry(2), entry(4)]),
    'MyActivity.json',
    'gemini',
  )
  assert.equal(all.length, 3)
  assert.deepEqual(
    all[0].rows.map((m) => m.text),
    ['测试1', '答复1', '测试3', '答复3'],
  )
  assert.ok(all[1].single)
})
test('Gemini HTML 只抽取文本', () => {
  const raw =
    '<div class="outer-cell mdl-cell"><div class="content-cell">Prompted 示例<br>May 4, 2026, 10:11:50 AM UTC<br><p>回答</p><iframe src="https://example.com">忽略</iframe></div></div>'
  const a = parseText(raw, 'MyActivity.html', 'gemini')
  assert.deepEqual(
    a[0].rows.map((m) => m.text),
    ['示例', '回答'],
  )
})
test('Codex JSONL 优先使用消息，排除事件副本和工具调用', () => {
  const data = [
    { type: 'event_msg', payload: { type: 'user_message', message: '重复' } },
    {
      type: 'response_item',
      payload: { type: 'message', role: 'user', content: [{ type: 'input_text', text: '问题' }] },
    },
    { type: 'response_item', payload: { type: 'function_call', name: 'tool' } },
    {
      type: 'response_item',
      payload: {
        type: 'message',
        role: 'assistant',
        phase: 'final_answer',
        content: [{ type: 'output_text', text: '答案' }],
      },
    },
  ]
  const [out] = parseText(data.map((x) => JSON.stringify(x)).join('\n'), 'rollout.jsonl', 'codex')
  assert.deepEqual(
    out.rows.map((m) => m.text),
    ['问题', '答案'],
  )
})
test('Antigravity 多字节偏移保留问答顺序和非空片段', () => {
  const row = {
    user_body: '问题一\n问题二',
    user_step_byte_offsets: Buffer.from('[[0,0],[8,10]]'),
    agent_body: '\n答复一\n答复二',
    agent_step_byte_offsets: '[[1,0],[3,1],[13,11]]',
  }
  assert.deepEqual(
    unpackChunks([row]).map((m) => m.text),
    ['问题一', '答复一', '问题二', '答复二'],
  )
  assert.throws(() => nativeMessages('../', 'key'))
})
test('Antigravity Markdown 保留代码块中的角色名且不带入工具输出', () => {
  const [out] = parseText(
    '### User Input\n例子\n### Planner Response\n~~~\nUser: literal\n~~~\n### Tool Output\nprivate',
    'demo.md',
    'agy',
  )
  assert.deepEqual(
    out.rows.map((m) => m.text),
    ['例子', '~~~\nUser: literal\n~~~'],
  )
})
test('本机 Codex 分页数据库，按序解析并只保留最终回复', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'gw-index-'))
  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const db = new DatabaseSync(join(dir, 'state_5.sqlite'))
  db.exec(
    "CREATE TABLE threads(id,name,title,updated_at,archived);INSERT INTO threads VALUES ('a',null,'只读验证',1710000000,1)",
  )
  db.close()
  const h = new DatabaseSync(join(dir, 'thread_history_1.sqlite'))
  h.exec(
    "CREATE TABLE thread_turns(thread_id,turn_id,final_agent_item_id);INSERT INTO thread_turns VALUES ('a','t','3');CREATE TABLE thread_items(thread_id,turn_id,item_type,item_id,item_json,created_at_ms,rollout_ordinal)",
  )
  const ins = h.prepare("INSERT INTO thread_items VALUES ('a','t',?,?,?,1710000000000,?)")
  for (const [id, type, payload] of [
    ['1', 'userMessage', { content: [{ type: 'text', text: '测试' }] }],
    ['2', 'agentMessage', { phase: 'commentary', text: 'progress' }],
    ['3', 'agentMessage', { text: '完成' }],
  ])
    ins.run(type, id, JSON.stringify(payload), Number(id))
  h.close()
  assert.equal(codexList(dir)[0].archived, true)
  assert.deepEqual(
    nativeMessages('codex', 'a', dir).map((x) => x.text),
    ['测试', '完成'],
  )
})
test('共享本仅关联会话可见，保留原有记忆，移除归档及重复', () => {
  const ui = {
    books: [
      {
        id: 'k',
        items: [
          { text: '发布前确认版本。', kind: '待办' },
          { text: '被归档', archived: true },
        ],
      },
    ],
  }
  const room = { id: 'demo', memory: '旧版记忆' }
  assert.equal(memoryFor(ui, room).text, '旧版记忆')
  assert.equal(roomNotes(room).length, 1)
  room.bookId = 'k'
  assert.equal(activeNotes(ui, room).length, 2)
  assert.match(memoryFor(ui, room).text, /发布前/)
  room.notes = [{ text: '发布前 确认版本', kind: '待办' }]
  assert.equal(memoryFor(ui, room).included.length, 1)
  assert.doesNotMatch(memoryFor(ui, room).text, /被归档/)
})
test('精简模式按中英文匹配，优先置顶，限制总长度，不截断约束', () => {
  const room = {
    notes: [
      { text: '部署说明', kind: '背景' },
      { text: '数据库迁移说明', kind: '背景' },
      { text: '确认需求', pin: true, kind: '待办' },
      { text: '允许测试', kind: '决定' },
    ],
    focusedMemory: true,
  }
  const result = memoryFor({}, room, '怎样迁移数据库？')
  assert.equal(result.included[0].text, '确认需求')
  assert.match(result.text, /数据库迁移/)
  assert.doesNotMatch(result.text, /部署说明/)
  assert.equal(result.skipped[0].reason, '未匹配问题')
  assert.ok(memoryFor({}, room, '部署', 12).text.length <= 12)
})
test('提炼只给候选，跳过敏感行、引用和代码，保留回滚版本', () => {
  const candidate = suggestions(
    [{ text: '决定：完成后发布\n> 待办：不采纳\n~~~\n约束：示例\n~~~\n待办：密码：1234', who: 'me' }],
    [],
  )
  assert.equal(candidate.length, 1)
  const newValue = updateNote({ kind: '背景', text: '旧内容', updated: 1 }, { text: '新内容' })
  assert.equal(newValue.versions[0].text, '旧内容')
  assert.equal(newValue.text, '新内容')
})
