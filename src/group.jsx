import { useState, useEffect } from 'react'
import {
  ArrowDown,
  ArrowUp,
  Check,
  ChevronDown,
  ChevronRight,
  Copy,
  CornerUpLeft,
  Edit3,
  Forward,
  GitBranch,
  LoaderCircle,
  LockKeyhole,
  MessagesSquare,
  Plus,
  Settings2,
  UsersRound,
  UserRoundPlus,
  X,
} from 'lucide-react'
import { names, provider, people, ids, roster, modelIds } from '../shared.mjs'
import { Logo, Modal, Btn } from './views.jsx'
import { presets } from './team.jsx'
import { busy, ready, status, unique } from './client.js'
import { branchFor, entry, memberError, nextLabel } from './group-logic.mjs'
import { automatic } from '../workflow.mjs'
import { Workflow } from 'lucide-react'

function badgeName(id) {
  const key = provider(id)
  return names[key] || '模型'
}
export function TeamEditor({ room, s, close, save, preferred }) {
  const [title, titleTo] = useState(room?.title || '')
  const [members, set] = useState(() => (room?.members || ids).map((id) => entry(id, room?.id)))
  const [model, select] = useState(
    preferred || room?.members.map(provider).find((k) => ready(s, k) && k !== 'gemini') || 'codex',
  )
  const [focus, edit] = useState(''),
    [error, warn] = useState(''),
    [more, others] = useState(false),
    [moving, mark] = useState(false)
  const [keep, both] = useState(false)
  const selected = members.find((x) => x.id === focus)
  useEffect(() => {
    if (focus) document.querySelector('.team-editor .role-detail')?.scrollIntoView({ block: 'nearest' })
  }, [focus])
  const candidates = roster(room?.id).filter((k) => !members.some((m) => m.id === k))
  const remaining = members.filter((p) => p.id !== model)
  const hasBase = remaining.length !== members.length
  const team = members.filter((m) => m.local)
  const modelName = names[model]
  function update(next) {
    set(next)
    warn('')
  }
  function append(plans) {
    const next = keep ? members.slice() : remaining.slice()
    const assigned = next.map((p) => p.name)
    const created = plans.map(([label, role, independent = false]) => {
      const name = nextLabel(label, assigned)
      assigned.push(name)
      return { id: 'role-' + unique(), provider: model, name, role, independent, local: true }
    })
    update([...next, ...created])
    edit(created.length === 1 ? created[0].id : '')
  }
  function change(props) {
    update(members.map((p) => (p.id === focus ? { ...p, ...props } : p)))
  }
  function remove(id) {
    update(members.filter((m) => m.id !== id))
    if (id === focus) edit('')
  }
  function shift(i, delta) {
    const next = members.slice()
    const [v] = next.splice(i, 1)
    next.splice(i + delta, 0, v)
    update(next)
  }
  function clone(p) {
    const duplicate = {
      ...p,
      id: 'role-' + unique(),
      local: true,
      name: nextLabel(
        p.name,
        members.map((x) => x.name),
      ),
    }
    update([...members, duplicate])
    edit(duplicate.id)
  }
  function submit() {
    const e = memberError(members)
    if (e) return warn(e)
    mark(true)
    Promise.resolve()
      .then(() => save({ id: room?.id, title, entries: members }))
      .catch((err) => {
        warn(err.message)
        mark(false)
      })
  }
  return (
    <Modal title={room ? '群成员与角色分工' : '新建群聊'} close={close} cls="team-editor">
      <div className="team-scroll">
        <label className="group-title-label">
          群聊名称
          <input
            className="field"
            maxLength={45}
            autoFocus={!room}
            value={title}
            onChange={(e) => titleTo(e.target.value)}
            placeholder="例如，产品研发组"
          />
        </label>
        <div className="role-studio">
          <div className="model-pick">
            <Logo id={model} size={23} />
            <select
              aria-label="选择群内角色使用的 AI"
              value={model}
              onChange={(e) => {
                select(e.target.value)
                both(false)
                warn('')
              }}
            >
              {modelIds().map((k) => (
                <option key={k} value={k}>
                  {names[k]} · {status(s, k)}
                </option>
              ))}
            </select>
            <button className="quick-add" onClick={() => append(presets.slice(0, 4))}>
              <UsersRound size={16} />
              一键添加四个角色
            </button>
          </div>
          <p>同一个 AI 可以同时负责总控、后端和两项独立评审。每个角色分别请求，使用同一账号的额度。</p>
          <div className="blueprints">
            {presets.map(([n, r]) => (
              <button key={n} title={r} onClick={() => append([[n, r]])}>
                <Plus size={12} />
                {n}
              </button>
            ))}
            <button onClick={() => append([['自定义角色', '']])}>
              <Plus size={12} />
              自定义
            </button>
          </div>
          {hasBase && (
            <label className="keep-base">
              <input type="checkbox" checked={keep} onChange={(e) => both(e.target.checked)} />
              添加角色后，保留 {modelName} 的普通成员席位
            </label>
          )}
        </div>
        {selected && (
          <div className="role-detail">
            <div className="team-line">
              <Logo id={selected.provider} size={20} />
              <b>{names[selected.provider]} · 本群角色</b>
              <button className="text-act" onClick={() => edit('')}>
                <Check size={14} />
                收起
              </button>
            </div>
            <label>
              角色名
              <input
                aria-label="群内角色名"
                maxLength={22}
                value={selected.name}
                onChange={(e) => change({ name: e.target.value })}
                className="field"
              />
            </label>
            <label>
              职责与回答要求
              <textarea
                aria-label="群内角色职责"
                className="field"
                rows={3}
                maxLength={1500}
                placeholder="例如，只评审 API 兼容性和边界条件…"
                value={selected.role}
                onChange={(e) => change({ role: e.target.value })}
              />
            </label>
            <label className="keep-base">
              <input
                type="checkbox"
                checked={!!selected.independent}
                onChange={(e) => change({ independent: e.target.checked })}
              />
              独立评审 · 只参考自己参与的历史问答，仍接收群记忆和本轮接力
            </label>
          </div>
        )}
        <div className="team-line subline">
          <b>成员与接力顺序 · {members.length}</b>
          <button className="text-act" onClick={() => others(!more)}>
            <UserRoundPlus size={15} />
            {more ? '收起可选成员' : '添加已有成员'}
          </button>
        </div>
        {more && (
          <div className="available-list">
            {!candidates.length && <small>全部可用成员已在群中。</small>}
            {candidates.map((id) => (
              <button key={id} onClick={() => update([...members, entry(id, room?.id)])}>
                <Logo id={id} size={17} />
                {names[id]}
                <Plus size={13} />
              </button>
            ))}
          </div>
        )}
        <div className="team-members">
          {members.map((p, i) => (
            <div key={p.id} className={'team-entry ' + (p.id === focus ? 'editing' : '')}>
              <small>{i + 1}</small>
              <Logo id={p.provider} size={p.provider === 'codex' ? 25 : 20} />
              <button
                className="member-data"
                onClick={() => (p.local ? edit(focus === p.id ? '' : p.id) : clone(p))}
                title={p.local ? '编辑本群的角色' : '以此成员为基础创建群内角色'}
              >
                <span>
                  <strong>{p.name || '未命名'}</strong>
                  {p.local || p.id !== p.provider ? <em>{names[p.provider]}</em> : <em>普通成员</em>}
                  {p.independent && <em>独立</em>}
                </span>
                <small className="truncate">{p.role || '请填写职责'}</small>
              </button>
              <div className="entry-tools">
                {p.local && (
                  <Btn title={'编辑 ' + p.name} onClick={() => edit(focus === p.id ? '' : p.id)}>
                    <Edit3 />
                  </Btn>
                )}
                <Btn title={'复制为新角色 ' + p.name} onClick={() => clone(p)}>
                  <Copy />
                </Btn>
                <Btn title={'上移 ' + p.name} disabled={!i} onClick={() => shift(i, -1)}>
                  <ArrowUp />
                </Btn>
                <Btn title={'下移 ' + p.name} disabled={i === members.length - 1} onClick={() => shift(i, 1)}>
                  <ArrowDown />
                </Btn>
                <Btn title={'移出群聊 ' + p.name} onClick={() => remove(p.id)}>
                  <X />
                </Btn>
              </div>
            </div>
          ))}
        </div>
        {!members.length && <div className="empty-note">先添加角色，或从已有成员中选择。</div>}
        {room && (
          <small className="leave-tip">
            移出成员后保留其对话，再次添加即可找回。角色名称只需在本群内唯一。
          </small>
        )}
      </div>
      {error && <div className="import-warning">{error}</div>}
      <div className="actions">
        <small>
          {members.length} 位成员 · {team.length} 个本群角色
        </small>
        <button className="secondary" onClick={close}>
          取消
        </button>
        <button className="primary" onClick={submit} disabled={!members.length || moving}>
          {room ? '保存到当前群' : '创建群聊'}
        </button>
      </div>
    </Modal>
  )
}

export function GroupTree({ groups, ui, room, go, openThread, manage }) {
  const [fold, set] = useState({})
  const id = room.groupId || room.id
  return groups.map((g) => {
    const active = g.id === id
    const open = fold[g.id] ?? active
    const children = ui.rooms.filter((r) => r.groupId === g.id)
    return (
      <div className="group-node" key={g.id}>
        <div className={'group-line ' + (room.id === g.id ? 'chosen' : '')}>
          <Btn title={(open ? '收起' : '展开') + g.title} onClick={() => set({ ...fold, [g.id]: !open })}>
            {open ? <ChevronDown /> : <ChevronRight />}
          </Btn>
          <button
            className="group-name"
            onClick={() => {
              go(g.id)
              set({ ...fold, [g.id]: true })
            }}
          >
            <MessagesSquare size={16} />
            <b className="truncate">{g.title}</b>
            {automatic(g.flow) ||
            g.messages.some(busy) ||
            (!open && children.some((c) => c.messages.some(busy))) ? (
              <LoaderCircle className="spin" size={14} />
            ) : (
              <small>{g.members.length}</small>
            )}
          </button>
          <Btn title={'为「' + g.title + '」添加角色'} onClick={() => manage(g)}>
            <Plus />
          </Btn>
        </div>
        {open && (
          <div className="group-children">
            {g.members.map((k) => {
              const primary = branchFor(ui, g.id, k)
              const custom = people[k].provider
              return (
                <div key={k}>
                  <div className={'branch-line ' + (primary?.id === room.id ? 'chosen' : '')}>
                    <button
                      className="branch-name"
                      title={names[k] + ' · ' + people[k].role}
                      onClick={() => openThread(g, k)}
                    >
                      <Logo id={k} size={provider(k) === 'codex' ? 21 : 16} />
                      <span className="truncate">{names[k]}</span>
                      {primary?.messages.some(busy) ? (
                        <LoaderCircle className="spin" size={12} />
                      ) : (
                        custom && <small>{badgeName(k)}</small>
                      )}
                    </button>
                    <Btn
                      title={'在「' + g.title + '」与 ' + names[k] + ' 新建对话'}
                      onClick={() => openThread(g, k, true)}
                    >
                      <Plus />
                    </Btn>
                  </div>
                  {children
                    .filter((r) => !r.primaryBranch && r.members[0] === k)
                    .map((r) => (
                      <button
                        className={'branch-more ' + (room.id === r.id ? 'chosen' : '')}
                        key={r.id}
                        onClick={() => go(r.id)}
                      >
                        <GitBranch size={13} />
                        <span className="truncate">{r.title}</span>
                        {r.messages.some(busy) && <LoaderCircle size={12} className="spin" />}
                      </button>
                    ))}
                </div>
              )
            })}
          </div>
        )}
      </div>
    )
  })
}

export function BranchBar({ group, room, openThread, manage, go, ui, auto }) {
  if (!group) return null
  return (
    <div className="branch-bar">
      {room.groupId && (
        <button className="back-group" onClick={() => go(group.id)} title={'返回群聊 ' + group.title}>
          <CornerUpLeft size={14} />
          <span>{group.title}</span>
        </button>
      )}
      <div className="branch-scroll">
        {!room.dm && <span className="section-label">角色对话</span>}
        {group.members.map((id) => {
          const branch = branchFor(ui, group.id, id)
          const current = room.groupId && room.members[0] === id
          return (
            <button
              className={'actor-token ' + (current ? 'marked' : '')}
              title={names[id] + ' · ' + badgeName(id) + '\n' + people[id].role}
              key={id}
              onClick={() => openThread(group, id)}
            >
              <Logo id={id} size={provider(id) === 'codex' ? 20 : 15} />
              {names[id]}
              {branch?.messages.some(busy) && <LoaderCircle size={12} className="spin" />}
            </button>
          )
        })}
      </div>
      {room.groupId ? (
        <Btn title="为当前角色新开对话" onClick={() => openThread(group, room.members[0], true)}>
          <Plus />
        </Btn>
      ) : null}
      <button
        className="add-actor"
        onClick={() => manage(group, room.groupId ? provider(room.members[0]) : undefined)}
      >
        <UserRoundPlus size={15} />
        添加角色
      </button>
      {!room.dm && (
        <button className="auto-launch" onClick={auto}>
          <Workflow size={15} />
          自动协作
        </button>
      )}
    </div>
  )
}

export function ForwardDialog({ msg, group, close, submit }) {
  return (
    <Modal title="转发到群聊" close={close}>
      <p>只把下面这条回答转发到「{group.title}」。其他角色可在后续群聊中看到它，本次转发不调用模型。</p>
      <pre className="forward-preview">{msg.text}</pre>
      <div className="actions">
        <button className="secondary" onClick={close}>
          取消
        </button>
        <button className="primary" onClick={submit}>
          <Forward size={16} />
          确认转发
        </button>
      </div>
    </Modal>
  )
}
