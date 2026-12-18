import { useState, useEffect } from 'react'
import {
  Plus,
  UsersRound,
  RefreshCw,
  ChevronRight,
  UserRoundCog,
  MessagesSquare,
  SquarePen,
  Timer,
  ChartNoAxesColumn,
  BarChart3,
  LoaderCircle,
} from 'lucide-react'
import { names, ids, people, roster, provider, makeRoom, modelIds, roleAliases } from '../shared.mjs'
import { apiId } from '../models.mjs'
import { unique, api, busy, status, ready, useURL } from './client.js'
import { Modal, Logo, Btn, Anchor } from './views.jsx'
export const presets = [
  ['总控', '协调需求和分工，确定验收标准，检查证据并汇总不同成员的意见。不要代替其他成员发言。'],
  ['后端', '负责接口设计、数据模型、服务端实现和异常处理，说明兼容性与验证步骤。'],
  ['评审 1', '负责正确性评审，检查业务逻辑、回归风险、边界条件和测试覆盖。按影响排序并给出复现方法。'],
  ['评审 2', '独立评估可靠性、权限边界、性能与维护成本。关注遗漏，给出依据和可操作的改进建议。'],
  ['前端', '负责界面、交互与可访问性。明确说明空状态、错误状态、响应式布局和验证方式。'],
]
export function Threads({ ui, room, s, go, newChat, editRole, newRole, fold, section }) {
  return (
    <>
      {section('agents', '私聊')}
      {!fold.agents &&
        roster()
          .sort((a, b) => Number(ids.includes(a)) - Number(ids.includes(b)))
          .map((id) => {
            const chats = ui.rooms.filter((r) => r.dm && !r.groupId && r.members[0] === id)
            const first = chats.find((r) => r.id === id) || chats.at(-1)
            return (
              <div className="contact" key={id}>
                <div className={'person-row ' + (room.id === first?.id ? 'selected' : '')}>
                  <button
                    className="person"
                    onClick={() => (first ? go(first.id) : newChat(id))}
                    title={names[id] + ' · ' + status(s, id)}
                  >
                    <Logo id={id} size={provider(id) === 'codex' ? 25 : 19} />
                    <span className="truncate">{names[id]}</span>
                    {first?.messages.some(busy) ? (
                      <LoaderCircle size={14} className="spin" />
                    ) : apiId(id) ? (
                      <small>{status(s, id)}</small>
                    ) : !ids.includes(id) ? (
                      <small>{names[provider(id)]}</small>
                    ) : id === 'gemini' || !ready(s, id) ? (
                      <small>{status(s, id)}</small>
                    ) : (
                      <i className="dot" />
                    )}
                  </button>
                  {people[id].provider && (
                    <Btn title={'编辑角色 ' + names[id]} className="adjust" onClick={() => editRole(id)}>
                      <UserRoundCog />
                    </Btn>
                  )}
                  <Btn title={'与 ' + names[id] + ' 新建对话'} onClick={() => newChat(id)}>
                    <Plus />
                  </Btn>
                </div>
                {chats
                  .filter((r) => r.id !== first?.id)
                  .map((r) => (
                    <button
                      className={'thread ' + (r.id === room.id ? 'selected' : '')}
                      key={r.id}
                      onClick={() => go(r.id)}
                    >
                      <MessagesSquare size={14} />
                      <span className="truncate">{r.title}</span>
                      {r.messages.some(busy) && <LoaderCircle className="spin" size={12} />}
                    </button>
                  ))}
              </div>
            )
          })}
      <button className="new-role" onClick={newRole}>
        <Plus size={16} />
        新建角色
      </button>
    </>
  )
}
export function RoleEditor({ ui, room, current, close, change }) {
  const person = people[current]
  const [model, setModel] = useState(person?.provider || 'codex'),
    [name, rename] = useState(person?.name || ''),
    [text, fill] = useState(person?.role || '')
  const [add, include] = useState(!room.dm),
    [err, warn] = useState('')
  function free(base) {
    let label = base,
      i = 2
    while (roster().some((id) => names[id] === label)) label = base + ' ' + i++
    return label
  }
  const create = ([label, role]) => ({ id: 'role-' + unique(), name: label, provider: model, role })
  function bundle() {
    const roles = presets.slice(0, 4).map(([n, r]) => create([free(n), r]))
    const project = makeRoom(
      unique(),
      names[model] + ' 分工组',
      roles.map((p) => p.id),
    )
    change((st) => ({
      ...st,
      active: project.id,
      personas: [...st.personas, ...roles],
      rooms: [project, ...st.rooms, ...roles.map((p) => makeRoom(p.id, p.name, [p.id], true))],
    }))
    close()
  }
  function save(e) {
    e.preventDefault()
    const label = name.trim()
    if (!/^[\p{L}\p{N} ._-]{1,22}$/u.test(label) || !text.trim())
      return warn('请填写角色名和职责。名称可用中文、字母、数字、空格、点、短横线和下划线。')
    if (
      [
        ...new Set([
          ...roster(),
          ...ui.rooms
            .filter((g) => !g.dm && (g.members.includes(current) || (add && g.id === room.id)))
            .flatMap((g) => g.members),
        ]),
      ].some((id) => id !== current && people[id].alt.some((a) => roleAliases(label).includes(a))) ||
      ['所有人', '全体成员', 'all'].includes(label.toLowerCase())
    )
      return warn('名称或别名已使用，请换一个。')
    if (current) {
      change((st) => ({
        ...st,
        personas: st.personas.map((p) => (p.id === current ? { ...p, name: label, role: text.trim() } : p)),
        rooms: st.rooms.map((r) => (r.id === current ? { ...r, title: label } : r)),
      }))
    } else {
      const p = create([label, text.trim()])
      change((st) => ({
        ...st,
        active: add ? room.id : p.id,
        personas: [...st.personas, p],
        rooms: [
          ...st.rooms.map((r) => (r.id === room.id && add ? { ...r, members: [...r.members, p.id] } : r)),
          makeRoom(p.id, p.name, [p.id], true),
        ],
      }))
    }
    close()
  }
  return (
    <Modal title={current ? '编辑角色' : '新建角色'} close={close} cls="role-editor">
      <form onSubmit={save}>
        <label className="fieldname">
          使用的 AI
          <select
            className="field"
            aria-label="选择 AI"
            disabled={!!current}
            value={model}
            onChange={(e) => setModel(e.target.value)}
          >
            {modelIds().map((k) => (
              <option key={k} value={k}>
                {names[k]}
                {k === 'gemini' ? ' · 网页与手机' : k === 'agy' ? ' · agy' : apiId(k) ? ' · API' : ''}
              </option>
            ))}
          </select>
        </label>
        {!current && (
          <button type="button" className="quick-team" onClick={bundle}>
            <UsersRound size={21} />
            <div>
              <b>一键创建四人分工组</b>
              <small>总控、后端、两位独立评审 · 均使用 {names[model]}</small>
            </div>
            <ChevronRight size={16} />
          </button>
        )}
        <div className="preset-line">
          {presets.map(([n, r]) => (
            <button
              type="button"
              key={n}
              onClick={() => {
                rename(free(n))
                fill(r)
              }}
            >
              {n}
            </button>
          ))}
        </div>
        <label className="fieldname">
          角色名称
          <input
            autoFocus
            className="field"
            placeholder="如接口评审"
            maxLength={22}
            value={name}
            onChange={(e) => rename(e.target.value)}
          />
        </label>
        <label className="fieldname">
          职责与回答要求
          <textarea
            className="field"
            rows={4}
            maxLength={1500}
            placeholder="描述这个角色负责什么、如何回复…"
            value={text}
            onChange={(e) => fill(e.target.value)}
          />
        </label>
        {!current && !room.dm && (
          <label className="tick">
            <input type="checkbox" checked={add} onChange={(e) => include(e.target.checked)} />
            同时加入「{room.title}」
          </label>
        )}
        <small>角色有独立私聊。群聊共享发言，同一 AI 的不同角色共用账号额度。</small>
        {err && <p className="error">{err}</p>}
        <div className="actions">
          <button type="button" className="secondary" onClick={close}>
            取消
          </button>
          <button className="primary">{current ? '保存角色' : '创建角色'}</button>
        </div>
      </form>
    </Modal>
  )
}
export function NameChat({ room, close, edit }) {
  const [title, set] = useState(room.title)
  return (
    <Modal title="重命名对话" close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (title.trim()) {
            edit(room.id, (r) => ({ ...r, title: title.trim() }))
            close()
          }
        }}
      >
        <input
          autoFocus
          className="field"
          maxLength={45}
          value={title}
          onChange={(e) => set(e.target.value)}
        />
        <div className="actions">
          <button className="primary">保存名称</button>
        </div>
      </form>
    </Modal>
  )
}
const num = (x) => x.toLocaleString('zh-CN')
function quotaTime(v) {
  return new Date(v).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
}
export function Usage({ close, ui }) {
  const [limits, set] = useState(null),
    [loading, wait] = useState(false),
    [entries, log] = useState([]),
    [period, choose] = useState(7),
    [by, switchBy] = useState('who')
  const refresh = async (force) => {
    wait(true)
    api('usage')
      .then((r) => log(r.entries))
      .catch(() => {})
    try {
      set(await api('limits', { force }))
    } catch {
      set({ codex: [], agy: [] })
    } finally {
      wait(false)
    }
  }
  useEffect(() => {
    refresh(false)
  }, [])
  const start = new Date()
  start.setHours(0, 0, 0, 0)
  start.setDate(start.getDate() - period + 1)
  const values = entries.filter((x) => period === 0 || x.time >= start.getTime())
  const table = new Map()
  let total = 0,
    unknown = 0
  for (const x of values) {
    const id = x[by]
    const row = table.get(id) || {
      id,
      provider: x.provider,
      calls: 0,
      tokens: 0,
      counted: 0,
      input: 0,
      output: 0,
      detail: 0,
    }
    row.calls++
    if (x.total != null) {
      total += x.total
      row.tokens += x.total
      row.counted++
    } else unknown++
    if (x.in != null) {
      row.input += x.in
      row.output += x.out || 0
      row.detail++
    }
    table.set(id, row)
  }
  return (
    <Modal title="用量统计" close={close} cls="usage">
      <div className="line usage-title">
        <b>账号剩余额度</b>
        <small>{limits?.time ? '更新于 ' + quotaTime(limits.time) : ''}</small>
        <button disabled={loading} onClick={() => refresh(true)}>
          <RefreshCw className={loading ? 'spin' : ''} size={14} />
          刷新
        </button>
      </div>
      <div className="quotas">
        {['codex', 'agy'].map((id) => (
          <div className="quota" key={id}>
            <div className="line">
              <Logo id={id} size={22} />
              <b>{names[id]}</b>
            </div>
            {limits?.[id]?.length ? (
              limits[id].map((item, i) => (
                <div className="qbar" key={i}>
                  <div>
                    {item.window}
                    <b>{item.remaining}%</b>
                  </div>
                  <div className="track">
                    <i
                      style={{
                        width: item.remaining + '%',
                        background: item.remaining < 15 ? '#c27832' : id === 'codex' ? '#7684ee' : '#1ba58a',
                      }}
                    />
                  </div>
                  <small>{item.reset ? quotaTime(item.reset) + ' 重置' : '未提供重置时间'}</small>
                </div>
              ))
            ) : (
              <p>{loading ? '查询中…' : '当前连接未返回额度'}</p>
            )}
          </div>
        ))}
      </div>
      <div className="quota-links">
        <Anchor url={useURL}>ChatGPT 套餐用量</Anchor>
        <Anchor url="https://gemini.google.com/app">Gemini 设置 → 使用限额</Anchor>
      </div>
      <div className="line usage-title">
        <b>合筌中的回复</b>
        <select value={period} onChange={(e) => choose(Number(e.target.value))}>
          {[
            [1, '今天'],
            [7, '近 7 天'],
            [30, '近 30 天'],
            [0, '全部'],
          ].map(([v, n]) => (
            <option key={v} value={v}>
              {n}
            </option>
          ))}
        </select>
      </div>
      <div className="usage-counts">
        <div>
          <small>完成回复</small>
          <strong>{num(values.length)}</strong>
        </div>
        <div>
          <small>已报告的 tokens</small>
          <strong>{num(total)}</strong>
        </div>
        <div>
          <small>未返回 token 数</small>
          <strong>{unknown} 次</strong>
        </div>
      </div>
      <div className="seg">
        <button className={by === 'who' ? 'on' : ''} onClick={() => switchBy('who')}>
          按角色
        </button>
        <button className={by === 'provider' ? 'on' : ''} onClick={() => switchBy('provider')}>
          按 AI
        </button>
      </div>
      {table.size ? (
        <div className="usage-table">
          <table>
            <thead>
              <tr>
                <th>{by === 'who' ? '成员' : 'AI'}</th>
                <th>回复</th>
                <th>输入</th>
                <th>输出</th>
                <th>总 tokens</th>
              </tr>
            </thead>
            <tbody>
              {[...table.values()]
                .sort((a, b) => b.tokens - a.tokens)
                .map((r) => (
                  <tr key={r.id}>
                    <td>
                      <Logo id={r.provider} size={17} /> {names[r.id] || names[r.provider]}
                      {people[r.id]?.groupId && (
                        <small className="usage-parent">
                          {ui.rooms.find((g) => g.id === people[r.id].groupId)?.title}
                        </small>
                      )}
                    </td>
                    <td>{r.calls}</td>
                    <td>{r.detail ? num(r.input) : '—'}</td>
                    <td>{r.detail ? num(r.output) : '—'}</td>
                    <td>{r.counted ? num(r.tokens) : '—'}</td>
                  </tr>
                ))}
            </tbody>
          </table>
        </div>
      ) : (
        <p>这段时间还没有完成的回复。</p>
      )}
      <small>
        按账号共用限额。统计仅含本机完成的回复，未上报的字段以「—」表示。Gemini
        网页和手机只计回复次数。总量以服务返回为准，可能含推理或缓存。
      </small>
    </Modal>
  )
}
