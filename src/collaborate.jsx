import { useState } from 'react'
import {
  ArrowRight,
  Check,
  ChevronRight,
  Clock3,
  Pause,
  Play,
  Plus,
  ShieldCheck,
  Square,
  Target,
  UsersRound,
  Workflow,
  LoaderCircle,
  ClipboardCheck,
  LockKeyhole,
} from 'lucide-react'
import { Modal, Logo } from './views.jsx'
import { names, provider, modelIds, people } from '../shared.mjs'
import { automatic, unfinished, stageNames, stateNames, defaultDuties, teamError } from '../workflow.mjs'
import { ready, busy, unique } from './client.js'
import { saveTeam, entry, nextLabel } from './group-logic.mjs'
import { presets } from './team.jsx'

const roles = { lead: '总控', work: '执行', review: '评审', off: '不参与' }
const when = (ms) =>
  new Date(ms).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: '2-digit',
    hour12: false,
  })
const canRun = (s, id) => provider(id) !== 'gemini' && ready(s, id)
function summary(job) {
  if (job.status === 'waiting') return '计划于 ' + when(job.nextAt) + ' 开始下一轮'
  if (job.reason) return job.reason
  if (job.status === 'completed') return job.milestones.at(-1)?.attempts.at(-1)?.ruling?.summary
  if (job.active?.length) return job.active.map((a) => '@' + a.name + ' ' + a.step).join('、')
  return job.step || job.goal
}
export function FlowStrip({ job, open, control, notify }) {
  return (
    <div className={'flow-strip ' + job.status}>
      <button onClick={open} className="strip-content">
        {automatic(job) ? (
          <LoaderCircle className="spin" size={16} />
        ) : job.status === 'completed' ? (
          <ShieldCheck size={17} />
        ) : (
          <Target size={17} />
        )}
        <strong>
          {stateNames[job.status]} · 第 {job.round} 轮{job.version > 1 ? ' 第 ' + job.version + ' 版' : ''} ·{' '}
          {stageNames[job.stage]}
        </strong>
        <span className="truncate">{summary(job)}</span>
      </button>
      {automatic(job) && (
        <button
          className="strip-action"
          onClick={() => control('pause', { id: job.id }).catch((e) => notify(e.message))}
        >
          <Pause size={14} />
          暂停
        </button>
      )}
      <button className="strip-action" onClick={open}>
        {unfinished(job) && !automatic(job) ? '处理任务' : '进度详情'}
        <ChevronRight size={14} />
      </button>
    </div>
  )
}
function FlowDetails({ job, control, close, onNew }) {
  const [err, warn] = useState(''),
    [note, setNote] = useState(''),
    [waiting, setWait] = useState(false)
  const [confirm, ask] = useState(false),
    [write, toggle] = useState(false)
  const limits = {
    rounds: ['maxRounds', '轮数', 50, 3],
    calls: ['maxCalls', '调用次数', 500, 20],
    reworks: ['maxReworks', '每轮返工次数', 8, 1],
  }
  const cap = limits[job.limit],
    maxed = cap && job[cap[0]] >= cap[2]
  const [extra, change] = useState(cap ? Math.min(cap[2], job[cap[0]] + cap[3]) : 0)
  async function act(action) {
    setWait(true)
    warn('')
    try {
      const payload = { id: job.id, note, confirmWrite: write }
      if (cap) payload[cap[0]] = extra
      await control(action, payload)
      setNote('')
      ask(false)
      toggle(false)
    } catch (e) {
      warn(e.message)
    } finally {
      setWait(false)
    }
  }
  return (
    <Modal
      cls="flow-window"
      title={job.long ? '长期目标 · 进度与验收' : '自动协作 · 进度与验收'}
      close={close}
    >
      <div className="flow-scroll">
        <div className="flow-summary">
          <div className="flow-line">
            <b>
              {stateNames[job.status]} · {stageNames[job.stage]}
            </b>
            <small>
              第 {job.round} / {job.maxRounds} 轮　调用 {job.calls} / {job.maxCalls}
            </small>
          </div>
          <div className="goal-quote">{job.goal}</div>
          <details>
            <summary>验收标准与成员</summary>
            <p>{job.criteria}</p>
            {job.team.map((m) => (
              <span className="team-tag" key={m.id}>
                {m.name} · {roles[m.duty]}
              </span>
            ))}
            <p>
              每轮最多返工 {job.maxReworks} 次。
              {job.write ? '仅选中的 Codex 执行者可编辑项目。' : '全程只读。'}
            </p>
          </details>
        </div>
        {automatic(job) && (
          <div className="running-now">
            <LoaderCircle className="spin" size={15} />
            {summary(job)}
          </div>
        )}
        {job.reason && <p className="flow-problem">{job.reason}</p>}
        {unfinished(job) && !automatic(job) && (
          <>
            {cap && (
              <label className="limit-row">
                {cap[1]}上限从 {job[cap[0]]} 调整到
                <input
                  type="number"
                  min={job[cap[0]] + 1}
                  max={cap[2]}
                  value={extra}
                  onChange={(e) => change(Number(e.target.value))}
                  disabled={maxed}
                />
                {maxed && <small>已达硬上限，需结束当前任务。</small>}
              </label>
            )}
            <label className="fieldname">
              给总控和参与成员补充说明（可选）
              <textarea
                value={note}
                onChange={(e) => setNote(e.target.value)}
                className="field"
                rows={2}
                maxLength={2200}
                placeholder="补充背景或纠正误解。恢复后继续未完成的阶段，不能跳过验收。"
              />
            </label>
            {job.write && (
              <label className="tick">
                <input type="checkbox" checked={write} onChange={(e) => toggle(e.target.checked)} />
                我已检查上次修改，允许 Codex 继续编辑原项目
              </label>
            )}
          </>
        )}
        <div className="round-log">
          {[...job.milestones].reverse().map((r) => (
            <details className="round-panel" key={r.number} open={r.number === job.milestones.length}>
              <summary>
                第 {r.number} 轮 · {r.step}
                <em>{r.accepted ? '已验收' : '未验收'}</em>
              </summary>
              {r.tasks.map((t) => (
                <p key={t.id}>
                  <b>
                    {t.id}　@{t.owner}
                  </b>{' '}
                  {t.task}
                  <small>验收依据 · {t.criteria}</small>
                </p>
              ))}
              {r.attempts.map((a) => (
                <div key={a.version} className="batch-panel">
                  <b>第 {a.version} 版</b>
                  <small>
                    交付 {a.work.length}/{r.tasks.length}　评审 {a.votes.length}/
                    {job.team.filter((x) => x.duty === 'review').length}
                  </small>
                  {a.fixes.map((f, i) => (
                    <p key={i}>
                      {f.id} 修改 · {f.change}
                    </p>
                  ))}
                  {a.votes.map((v) => (
                    <p key={v.actor}>
                      <strong className={v.verdict === 'pass' ? 'passed' : 'returned'}>
                        {job.team.find((m) => m.id === v.actor)?.name} ·{' '}
                        {v.verdict === 'pass' ? '通过' : '退回'}
                      </strong>{' '}
                      {v.reason}
                    </p>
                  ))}
                  {a.ruling && (
                    <>
                      <p>
                        <b>总控{a.ruling.decision === 'revise' ? '退回' : '验收通过'}</b> · 已核对{' '}
                        {a.ruling.checked} 份记录
                      </p>
                      <p>{a.ruling.reason}</p>
                      {a.ruling.summary && <p>{a.ruling.summary}</p>}
                      {a.ruling.next && <p>下一步 · {a.ruling.next}</p>}
                    </>
                  )}
                </div>
              ))}
            </details>
          ))}
        </div>
        {!job.milestones.length && <p>等待总控给出第一轮分工。</p>}
      </div>
      {err && <div className="import-warning">{err}</div>}
      <div className="actions">
        {unfinished(job) ? (
          confirm ? (
            <>
              <small>结束后不能恢复，已写入的内容会保留。</small>
              <button className="secondary" onClick={() => ask(false)}>
                返回
              </button>
              <button className="danger" disabled={waiting} onClick={() => act('cancel')}>
                确认终止
              </button>
            </>
          ) : (
            <>
              <button className="flow-stop" onClick={() => ask(true)}>
                <Square size={13} />
                终止任务
              </button>
              <button className="secondary" onClick={close}>
                收起
              </button>
              {automatic(job) ? (
                <button className="primary" disabled={waiting} onClick={() => act('pause')}>
                  <Pause size={14} />
                  暂停
                </button>
              ) : (
                <button
                  className="primary"
                  disabled={waiting || maxed || (job.write && !write)}
                  onClick={() => act('resume')}
                >
                  <Play size={14} />
                  恢复任务
                </button>
              )}
            </>
          )
        ) : (
          <>
            <small>{when(job.updated)}</small>
            <button className="secondary" onClick={close}>
              关闭
            </button>
            <button className="primary" onClick={onNew}>
              新建任务
            </button>
          </>
        )}
      </div>
    </Modal>
  )
}
function Setup({ room, s, change, call, draft, close, onStart, long }) {
  const valid = (id) => canRun(s, id)
  const [assign, set] = useState(() => {
    const roles = room.members.filter((k) => people[k]?.provider && valid(k))
    const prior = room.flow?.team?.filter((p) => room.members.includes(p.id) && valid(p.id)) || []
    if (prior.length && prior.length === room.flow.team.length)
      return Object.fromEntries(prior.map((p) => [p.id, p.duty]))
    return defaultDuties(
      room.members,
      (k) => names[k],
      (k) => valid(k) && (roles.length < 4 || roles.includes(k)),
    )
  })
  const [goal, goalTo] = useState(draft.text || ''),
    [criteria, criteriaTo] = useState('逐项满足需求，提供可以复核的结果和验证依据，解决所有评审提出的问题。')
  const [multi, mode] = useState(long),
    [rounds, max] = useState(5),
    [interval, every] = useState(0),
    [reworks, fix] = useState(2),
    [calls, limit] = useState(long ? 80 : 24)
  const [allow, permit] = useState(false),
    [busyNow, progress] = useState(false),
    [err, warn] = useState('')
  const options = modelIds().filter(valid)
  const [model, pick] = useState(options.includes('codex') ? 'codex' : options[0] || '')
  const team = room.members
    .filter((k) => valid(k) && assign[k] && assign[k] !== 'off')
    .map((id) => ({ id, name: names[id], duty: assign[id] }))
  const error = teamError(team)
  const canEdit = s.cfg.workspace && team.some((m) => m.duty === 'work' && provider(m.id) === 'codex')
  function duty(id, value) {
    const next = { ...assign }
    if (value === 'lead') for (const key of Object.keys(next)) if (next[key] === 'lead') next[key] = 'off'
    next[id] = value
    set(next)
    warn('')
  }
  async function build() {
    if (!model) return
    progress(true)
    try {
      const list = room.members.map((k) => entry(k, room.id))
      const map = Object.fromEntries(room.members.map((k) => [k, 'off']))
      for (const [i, [n, role]] of presets.slice(0, 4).entries()) {
        const id = 'role-' + unique(),
          name = nextLabel(
            n,
            list.map((x) => x.name),
          )
        list.push({ id, name, role, provider: model, local: true, independent: i > 1 })
        map[id] = ['lead', 'work', 'review', 'review'][i]
      }
      const ok = await change((st) => saveTeam(st, { id: room.id, title: room.title, entries: list }))
      if (!ok) throw Error('未能保存角色。')
      set(map)
      warn('')
    } catch (e) {
      warn(e.message)
    } finally {
      progress(false)
    }
  }
  async function submit(e) {
    e.preventDefault()
    if (error || !goal.trim() || !criteria.trim()) return
    progress(true)
    warn('')
    try {
      await call(room.id, 'start', {
        team: team.map(({ id, duty }) => ({ id, duty })),
        goal,
        criteria,
        long: multi,
        maxReworks: reworks,
        maxRounds: multi ? rounds : 1,
        delay: interval,
        maxCalls: calls,
        write: !!(canEdit && allow),
        project: s.cfg.workspace,
        file: draft.file,
      })
      onStart(room)
    } catch (e) {
      warn(e.message)
      progress(false)
    }
  }
  return (
    <Modal cls="flow-window" title={'自动协作 · ' + room.title} close={close}>
      <form onSubmit={submit}>
        <div className="flow-scroll">
          <div className="seg flow-modes">
            {[false, true].map((m, i) => (
              <button
                key={i}
                type="button"
                className={multi === m ? 'on' : ''}
                onClick={() => {
                  if (m !== multi) {
                    mode(m)
                    limit(m ? 80 : 24)
                  }
                }}
              >
                {m ? <Target size={16} /> : <Workflow size={16} />}
                {m ? '长期目标' : '单次协作'}
              </button>
            ))}
          </div>
          <div className="flow-process">
            {['总控拆解', '分工执行', '独立评审', '总控验收', '写入记忆'].map((t, i) => (
              <span key={t}>
                {i > 0 && <ChevronRight size={13} />}
                {t}
              </span>
            ))}
          </div>
          <label className="fieldname">
            {multi ? '长期目标' : '任务需求'}
            <textarea
              className="field"
              aria-label="任务需求"
              value={goal}
              onChange={(e) => goalTo(e.target.value)}
              rows={3}
              required
              maxLength={12000}
              placeholder={
                multi
                  ? '描述总目标与完成条件，总控每轮只推进一个可验收的里程碑。'
                  : '例如，审查订单模块，修复重复提交并列出验证结果。'
              }
            />
          </label>
          {draft.file && <small>本轮附件 · {draft.file.name}</small>}
          <label className="fieldname">
            验收标准
            <textarea
              required
              className="field"
              value={criteria}
              maxLength={3500}
              onChange={(e) => criteriaTo(e.target.value)}
              rows={2}
            />
          </label>
          <div className="flow-line">
            <b>参与成员</b>
            <small>1 位总控 · 至少 1 位执行者 · 至少 2 位评审</small>
          </div>
          {error && (
            <div className="quick-flow">
              {options.length ? (
                <>
                  <select aria-label="为自动协作选择 AI" value={model} onChange={(e) => pick(e.target.value)}>
                    {options.map((k) => (
                      <option key={k} value={k}>
                        {names[k]}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    className="secondary mini"
                    disabled={busyNow || !model}
                    onClick={build}
                  >
                    <Plus size={14} />
                    在本群添加四个角色
                  </button>
                </>
              ) : (
                <p>请先在「连接设置」或「模型与 API」配置可自动调用的模型。</p>
              )}
            </div>
          )}
          <div className="assignment-grid">
            {room.members.map((id) => (
              <label key={id}>
                <Logo id={id} size={provider(id) === 'codex' ? 23 : 18} />
                <span className="truncate">
                  {names[id]}
                  <small>{provider(id) === id ? people[id].title : names[provider(id)]}</small>
                </span>
                <select
                  aria-label={names[id] + ' 任务分工'}
                  disabled={!valid(id)}
                  value={assign[id] || 'off'}
                  onChange={(e) => duty(id, e.target.value)}
                >
                  {Object.entries(roles).map(([key, value]) => (
                    <option value={key} key={key}>
                      {!valid(id) && key === 'off'
                        ? provider(id) === 'gemini'
                          ? '需手动'
                          : '未连接'
                        : value}
                    </option>
                  ))}
                </select>
              </label>
            ))}
          </div>
          {error && <p className="duty-error">{error}</p>}
          <div className="flow-budgets">
            {multi && (
              <label>
                最多轮数
                <input
                  type="number"
                  required
                  min={2}
                  max={50}
                  value={rounds}
                  onChange={(e) => max(+e.target.value)}
                />
              </label>
            )}
            {multi && (
              <label>
                轮间分钟
                <input
                  type="number"
                  required
                  min={0}
                  max={1440}
                  value={interval}
                  onChange={(e) => every(+e.target.value)}
                />
              </label>
            )}
            <label>
              每轮最多返工
              <input
                type="number"
                required
                min={0}
                max={8}
                value={reworks}
                onChange={(e) => fix(+e.target.value)}
              />
            </label>
            <label>
              总调用上限
              <input
                type="number"
                required
                min={4}
                max={500}
                value={calls}
                onChange={(e) => limit(+e.target.value)}
              />
            </label>
          </div>
          {canEdit ? (
            <label className="tick">
              <input type="checkbox" checked={allow} onChange={(e) => permit(e.target.checked)} />
              允许本任务的 Codex 执行者编辑项目「{s.cfg.workspace}」
            </label>
          ) : (
            <p className="read-note">
              <LockKeyhole size={13} />
              只读模式。指定可信项目和 Codex 执行者后才可授权编辑。
            </p>
          )}
          <p className="flow-notice">
            所选模型会收到任务、附件、有效群记忆及必要的协作记录，调用分别计入额度。各评审独立作答。
            {multi ? '全员通过、总控验收并写入记忆后，才可进入下一轮。' : ''}
            关窗后仍会继续，服务重启后需手动恢复。
          </p>
        </div>
        {err && <div className="import-warning">{err}</div>}
        <div className="actions">
          <small>
            {team.length} 人参与 · {allow && canEdit ? '允许项目编辑' : '只读'}
          </small>
          <button type="button" className="secondary" onClick={close}>
            取消
          </button>
          <button
            type="submit"
            className="primary"
            disabled={!!error || !goal.trim() || !criteria.trim() || busyNow || room.messages.some(busy)}
          >
            <Play size={14} />
            {multi ? '启动长期目标' : '开始协作'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
export function AutoDialog(props) {
  const { room, close, call, detail, onNew } = props
  if (!room)
    return (
      <Modal title="自动协作" close={close}>
        <p>请先创建一个群聊。</p>
      </Modal>
    )
  if (room.flow && (detail || unfinished(room.flow)))
    return (
      <FlowDetails
        key={room.flow.id + room.flow.status}
        job={room.flow}
        control={(action, data) => call(room.id, action, data)}
        close={close}
        onNew={onNew}
      />
    )
  return <Setup {...props} />
}
