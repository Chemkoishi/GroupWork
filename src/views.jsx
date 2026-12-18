import { useEffect, useRef, useState } from 'react'
import Markdown from 'react-markdown'
import remarkGfm from 'remark-gfm'
import {
  X,
  ArrowUpRight,
  Check,
  ChevronDown,
  Search,
  SquareTerminal,
  Clipboard,
  Copy,
  RefreshCw,
  BookmarkPlus,
  ArrowRight,
  AlertCircle,
  FileText,
  UsersRound,
  CopyCheck,
  MessageSquare,
  Layers3,
  ListChecks,
  Scale,
  CodeXml,
  MessagesSquare,
  LoaderCircle,
  BookOpenText,
  LockKeyhole,
  ArrowRightLeft,
  MessageSquareQuote,
  Plus,
  ArrowDown,
  Settings2,
  SlidersHorizontal,
  MoreHorizontal,
  UserRoundPlus,
  NotebookPen,
  ExternalLink,
} from 'lucide-react'
import { people, ids, names, provider, roster } from '../shared.mjs'
import { Takeover } from './relay.jsx'
import { Boxes } from 'lucide-react'
import { apiId } from '../models.mjs'
import { status, ready, stamp, individual, busy, useURL, exportChat } from './client.js'

export function Logo({ id, size = 22 }) {
  id = provider(id)
  if (apiId(id)) return <Boxes size={size} color="#147665" aria-hidden="true" />
  return (
    <img
      className={'logo ' + id}
      width={size}
      height={size}
      src={'/' + id + '.svg'}
      alt=""
      draggable={false}
    />
  )
}
export function Btn({ title, children, className = '', ...props }) {
  return (
    <button title={title} aria-label={title} className={'icon ' + className} {...props}>
      {children}
    </button>
  )
}
export function Modal({ title, close, children, cls = '' }) {
  const ref = useRef()
  useEffect(() => {
    const d = ref.current
    d.showModal()
    return () => d.close()
  }, [])
  return (
    <dialog
      className={cls}
      ref={ref}
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      onClick={(e) => {
        if (e.target === ref.current) close()
      }}
    >
      <div className="dialog-content">
        <div className="mod-head">
          <h2>{title}</h2>
          <Btn title="关闭" onClick={close}>
            <X />
          </Btn>
        </div>
        {children}
      </div>
    </dialog>
  )
}
export function Anchor({ url, children, className = '' }) {
  return (
    <a href={url} target="_blank" rel="noreferrer noopener" className={className}>
      {children}
      <ArrowUpRight size={14} />
    </a>
  )
}
export function GroupEdit({ room, close, save }) {
  const [title, setTitle] = useState(room?.title || ''),
    [members, setMembers] = useState(room?.members || ids)
  function flip(id) {
    setMembers(members.includes(id) ? members.filter((x) => x !== id) : [...members, id])
  }
  return (
    <Modal title={room ? '群聊设置' : '新建群聊'} close={close}>
      <form
        onSubmit={(e) => {
          e.preventDefault()
          if (members.length) save(title.trim(), members)
        }}
      >
        <label className="fieldname">
          群聊名称
          <input
            className="field"
            autoFocus
            placeholder="输入群聊名称"
            value={title}
            maxLength={45}
            onChange={(e) => setTitle(e.target.value)}
          />
        </label>
        <div className="fieldname">选择成员</div>
        <p className="tip">依次接力会按勾选顺序回答。取消勾选后可重新排序。</p>
        {roster().map((id) => (
          <button key={id} className="choose-row" type="button" onClick={() => flip(id)}>
            <Logo id={id} size={24} />
            <b>{names[id]}</b>
            <span>{people[id].title}</span>
            <span className={'check ' + (members.includes(id) ? 'yes' : '')}>
              {members.indexOf(id) + 1 || ''}
            </span>
          </button>
        ))}
        <div className="actions">
          <small>{members.length} 位成员</small>
          <button type="button" className="secondary" onClick={close}>
            取消
          </button>
          <button className="primary" disabled={!members.length}>
            {room ? '保存更改' : '创建群聊'}
          </button>
        </div>
      </form>
    </Modal>
  )
}
export function SearchBox({ ui, close, go }) {
  const [q, set] = useState('')
  const query = q.trim().toLowerCase()
  const results = ui.rooms
    .flatMap((r) => {
      const ret = r.title.toLowerCase().includes(query) ? [{ r }] : []
      if (query)
        for (const m of [...r.messages].reverse()) {
          const pos = m.text.toLowerCase().indexOf(query)
          if (pos >= 0)
            ret.push({ r, m, preview: (pos > 18 ? '…' : '') + m.text.slice(Math.max(0, pos - 18), pos + 65) })
        }
      return ret
    })
    .slice(0, 60)
  return (
    <Modal title="搜索会话" close={close}>
      <div className="search-box">
        <Search size={17} />
        <input
          autoFocus
          value={q}
          placeholder="搜索群聊、私聊或消息"
          onChange={(e) => set(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && results.length) go(results[0].r.id, results[0].m?.id)
          }}
        />
      </div>
      <div className="results">
        {!results.length && <p>没有匹配的会话</p>}
        {results.map(({ r, m, preview }) => (
          <button key={m?.id || r.id} onClick={() => go(r.id, m?.id)}>
            {r.dm ? <Logo id={r.members[0]} /> : <MessagesSquare size={20} />}
            <div>
              <b>{r.title}</b>
              {m && <p>{preview}</p>}
            </div>
            <ArrowRight size={16} />
          </button>
        ))}
      </div>
    </Modal>
  )
}

const ideas = [
  [
    ListChecks,
    '拆解需求',
    '梳理目标与实施步骤',
    '请帮我拆解下面的需求，列出最小可行版本、实施步骤和验收标准。\n\n需求：',
  ],
  [
    CodeXml,
    '代码评审',
    '检查问题与改进空间',
    '请审查下面的代码，优先列出有实际影响的问题，说明触发条件，并给出修复与测试建议。\n\n',
  ],
  [
    Scale,
    '对比方案',
    '权衡利弊并给出建议',
    '请对比下面两种方案的成本、风险和适用条件，给出你的建议和理由。\n\n方案 A：\n方案 B：',
  ],
]
export function Welcome({ room, s, fill, connect }) {
  const { dm, members } = room
  const needs = members.filter((id) => !ready(s, id) && status(s, id) !== '检测中')
  return (
    <section className="welcome">
      <div className="art">
        <div className="halo" />
        <svg viewBox="0 0 372 114" className="tracks" aria-hidden="true">
          <path
            d="M23 70C39 49 46 93 84 72S135 17 177 31 234 97 279 70 318 36 350 54"
            stroke="#9dcfc4"
            fill="none"
            strokeWidth="1.4"
            strokeDasharray="3 5"
            strokeLinecap="round"
          />
          <g fill="#61b8a5">
            <circle cx="40" cy="70" r="3" />
            <circle cx="328" cy="46" r="3" />
            <circle cx="294" cy="86" r="2.5" />
          </g>
          <path
            d="M81 15q1 8 8 9-7 1-8 9-1-8-8-9 7-1 8-9M309 64q1 6 6 7-5 1-6 7-1-6-6-7 5-1 6-7"
            fill="#77cdb6"
          />
          <path d="M278 8q1 6 6 7-5 1-6 7-1-6-6-7 5-1 6-7" fill="#8ca8f7" />
        </svg>
        {members.slice(0, 4).map((id) => (
          <button
            title={names[id] + ' · ' + status(s, id)}
            aria-label={'设置 ' + names[id]}
            key={id}
            onClick={() => connect(id)}
            className={'art-badge ' + provider(id)}
          >
            <Logo id={id} size={provider(id) === 'codex' ? 52 : 39} />
            {!ids.includes(id) && <small>{names[id]}</small>}
          </button>
        ))}
      </div>
      <h1>{dm ? '与 ' + room.title + ' 对话' : '今天想一起做点什么？'}</h1>
      <p>
        {dm
          ? ready(s, members[0])
            ? provider(members[0]) === 'gemini'
              ? '发送问题后，选择网页交接、手机扫码或 MCP 回传。'
              : '这是独立私聊，消息不会进入群聊。'
            : '连接 ' + room.title + ' 后，即可在这里单独对话。'
          : '向群聊提问，或用 @ 指定成员回答'}
      </p>
      <div className="ideas">
        {ideas.map(([Icon, title, hint, text], i) => (
          <button className={'idea idea' + i} key={i} onClick={() => fill(text)}>
            <div>
              <Icon size={18} />
              <strong>{title}</strong>
              <ArrowUpRight className="idea-arr" size={15} />
            </div>
            <span>{hint}</span>
          </button>
        ))}
      </div>
      {needs.length > 0 && (
        <button className="connect-tip" onClick={() => connect(needs[0])}>
          {dm
            ? '连接 ' + names[needs[0]]
            : needs.length === 1
              ? '连接 ' + names[needs[0]] + ' 加入讨论'
              : '设置成员连接'}
          <ArrowRight size={14} />
        </button>
      )}
    </section>
  )
}
function Code({ children }) {
  const [copied, set] = useState(false)
  const copy = async (e) => {
    await navigator.clipboard.writeText(e.currentTarget.nextElementSibling.innerText)
    set(true)
    setTimeout(() => set(false), 1800)
  }
  return (
    <div className="code">
      <button onClick={copy}>{copied ? <Check size={14} /> : <Copy size={14} />}</button>
      <pre>{children}</pre>
    </div>
  )
}
const mdParts = {
  pre: Code,
  a: ({ href, children }) =>
    /^https?:\/\//i.test(href || '') ? <Anchor url={href}>{children}</Anchor> : <span>{children}</span>,
  img: ({ alt }) => <span>{alt}</span>,
}
export function Message({ m, dm, s, connect, retry, pin, copy, reply }) {
  const me = m.who === 'me'
  return (
    <article id={'m' + m.id} className={me ? 'msg me' : 'msg bot'}>
      {!me && (
        <div className="face">
          <Logo id={m.who} size={m.who === 'codex' ? 29 : 22} />
        </div>
      )}
      <div className="msg-body">
        <div className="msg-top">
          {!me ? (
            <>
              <strong>{m.alias || names[m.who]}</strong>
              <span className="label">{m.model || individual[provider(m.who)]}</span>
            </>
          ) : !dm ? (
            <span>{m.targets.map((id) => '@' + names[id]).join(' ')}</span>
          ) : null}
          <time>
            {m.atUnknown
              ? ''
              : m.imported
                ? new Date(m.time).toLocaleDateString('zh-CN') + ' ' + stamp(m.time)
                : stamp(m.time)}
          </time>
        </div>
        {m.file && (
          <div className="attached">
            <FileText size={16} />
            {m.file.name}
          </div>
        )}
        {me ? (
          <div className="bubble">{m.text}</div>
        ) : (
          <div className="rich">
            <Markdown remarkPlugins={[remarkGfm]} components={mdParts} skipHtml>
              {m.text}
            </Markdown>
          </div>
        )}
        {busy(m) && (
          <div className="waiting">
            <LoaderCircle className="spin" size={15} />
            {m.status === 'pending' ? '等待上一位完成' : m.progress || m.stage || '正在连接'}
          </div>
        )}
        {m.takeover && busy(m) && <Takeover job={m.id} s={s} connect={connect} />}
        {m.status === 'stopped' && <small>已停止</small>}
        {m.error && (
          <div className="error">
            <AlertCircle size={16} />
            <span>{m.error}</span>
            <button onClick={() => connect(m.who)}>连接设置</button>
          </div>
        )}
        {!busy(m) && (
          <div className="message-tools">
            {m.text && (
              <Btn title="复制消息" onClick={() => copy(m.text)}>
                <Copy />
              </Btn>
            )}
            {m.text && (
              <Btn title="保存到记忆" onClick={() => pin(m)}>
                <BookmarkPlus />
              </Btn>
            )}
            {m.text && (
              <Btn title="引用回复" onClick={() => reply(m)}>
                <MessageSquareQuote />
              </Btn>
            )}
            {!me && !m.imported && (
              <Btn title="重新生成" onClick={() => retry(m)}>
                <RefreshCw />
              </Btn>
            )}
            {!!m.memoryCount && <small>已引用 {m.memoryCount} 条记忆</small>}
            {m.usage > 0 && <small>{m.usage.toLocaleString()} tokens</small>}
          </div>
        )}
      </div>
    </article>
  )
}

export function Header({ room, s, collapsed, toggle, modal, open, setOpen, edit, connect, notify, notes }) {
  const menu = useRef()
  useEffect(() => {
    const close = (e) => {
      if (!menu.current?.contains(e.target)) setOpen('')
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  function action(name) {
    setOpen('')
    modal(name)
  }
  return (
    <header>
      {collapsed && toggle}
      <button className="room-title" onClick={() => (room.dm ? connect(room.members[0]) : edit())}>
        {room.dm ? <Logo id={room.members[0]} size={24} /> : <MessagesSquare size={21} />}
        <h2>{room.title}</h2>
        <ChevronDown size={15} />
      </button>
      {!room.dm && <span className="num">{room.members.length} 位成员</span>}
      <div className="toolbar" ref={menu}>
        <button className="memory-btn" title="查看和编辑记忆" onClick={() => action('memory')}>
          <BookOpenText size={17} />
          <span>{room.dm ? '私聊记忆' : '共享记忆'}</span>
          {notes > 0 && <small>{notes} 条</small>}
        </button>
        {!room.dm && (
          <button
            className="members-btn"
            title="成员设置"
            onClick={() => setOpen(open === 'members' ? '' : 'members')}
          >
            <span className="stack">
              {room.members.slice(0, 4).map((id) => (
                <span key={id}>
                  <Logo id={id} size={provider(id) === 'codex' ? 22 : 16} />
                </span>
              ))}
            </span>
            <UserRoundPlus size={16} />
          </button>
        )}
        <Btn title="更多操作" onClick={() => setOpen(open === 'more' ? '' : 'more')}>
          <MoreHorizontal />
        </Btn>
        {open === 'members' && (
          <div className="popup members-pop">
            <h4>群聊成员</h4>
            {room.members.map((id) => (
              <button
                key={id}
                onClick={() => {
                  setOpen('')
                  connect(id)
                }}
              >
                <Logo id={id} />
                {names[id]}
                <small>{status(s, id)}</small>
              </button>
            ))}
            <hr />
            <button onClick={() => action('edit')}>
              <SlidersHorizontal />
              管理成员与顺序
            </button>
          </div>
        )}
        {open === 'more' && (
          <div className="popup">
            {!room.dm && (
              <button onClick={() => action('edit')}>
                <NotebookPen />
                编辑群聊
              </button>
            )}
            {!room.dm && (
              <button onClick={() => action('role')}>
                <UserRoundPlus />
                新建角色
              </button>
            )}
            {room.dm && (
              <button onClick={() => action('more-chat')}>
                <Plus />
                新建独立对话
              </button>
            )}
            {room.dm && room.id !== room.members[0] && (
              <button onClick={() => action('rename')}>
                <NotebookPen />
                重命名对话
              </button>
            )}
            <button
              onClick={() => {
                exportChat(room)
                setOpen('')
              }}
            >
              <ExternalLink />
              导出 Markdown
            </button>
            <button onClick={() => action('clear')}>清空消息</button>
            {(!room.dm || room.id !== room.members[0]) && (
              <button className="red" onClick={() => action('delete')}>
                删除{room.dm ? '对话' : '群聊'}
              </button>
            )}
          </div>
        )}
      </div>
    </header>
  )
}
