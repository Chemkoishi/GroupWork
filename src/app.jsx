import { createRoot } from 'react-dom/client'
import { useState, useEffect, useRef, useLayoutEffect } from 'react'
import {
  PanelLeft,
  Plus,
  UsersRound,
  ChevronDown,
  ArrowUpRight,
  ArrowDown,
  Search,
  Settings as Gear,
  MessagesSquare,
  ShieldCheck,
  X,
  MessageSquarePlus,
  FolderOpen,
  Monitor,
  LockKeyhole,
  ArrowRight,
  Check,
  RefreshCw,
  ChevronRight,
  LoaderCircle,
} from 'lucide-react'
import { ids, people, names, makeRoom, provider, groupParent, roleFeed } from '../shared.mjs'
import { UserRoundPlus, ChartNoAxesColumn, Cloud, Import as ImportIcon, History, Boxes } from 'lucide-react'
import { apiId, withModels } from '../models.mjs'
import { ModelManager } from './models.jsx'
import { Threads, RoleEditor, NameChat, Usage } from './team.jsx'
import { api, ready, status, count, unique, busy, useURL } from './client.js'
import { Logo, Btn, Anchor, Modal, SearchBox, Welcome, Header, Message } from './views.jsx'
import { GroupTree, BranchBar, TeamEditor, ForwardDialog } from './group.jsx'
import { newBranch, removeRoom, forwardAnswer, saveTeam, scopeOf } from './group-logic.mjs'
import { MemoryDesk } from './memory.jsx'
import { ImportDialog } from './import.jsx'
import { activeNotes } from '../memory.mjs'
import { Settings } from './settings.jsx'
import { Composer } from './composer.jsx'
import { useDesk } from './desk.js'
import './style.css'
import './responsive.css'
import './team.css'
import './library.css'
import './models.css'
import './group.css'
import { AutoDialog, FlowStrip } from './collaborate.jsx'
import { unfinished } from '../workflow.mjs'
import './collaborate.css'

function App() {
  const {
    ui,
    s,
    update,
    failure,
    toast,
    notify,
    change,
    edit,
    send,
    retry,
    stop,
    persist,
    importBatch,
    collaborate,
  } = useDesk()
  const [visible, showCount] = useState(80)
  const [collapsed, collapse] = useState(innerWidth <= 810),
    [popup, menu] = useState(''),
    [modal, show] = useState(''),
    [tab, setTab] = useState('chat')
  const [extra, pin] = useState(''),
    [drafts, setDrafts] = useState({}),
    [below, indicator] = useState(false),
    [quit, exit] = useState(false)
  const [person, choosePerson] = useState(null)
  const [isLong, longMode] = useState(false)
  const [configGroup, configure] = useState(null),
    [share, forward] = useState(null)
  const area = useRef(),
    list = useRef(),
    follow = useRef(true),
    jump = useRef(),
    [fold, setFold] = useState({})
  const room = ui?.rooms.find((r) => r.id === ui.active) || ui?.rooms[0],
    running = room?.messages.some(busy)
  const draft = drafts[room?.id] || {}
  const locked = unfinished(room?.flow)
  function openAuto(long = false) {
    menu('')
    longMode(long)
    show(locked ? 'progress' : 'auto')
  }
  const group = room?.dm ? groupParent(ui, room) : room
  const messages = roleFeed(ui, room)
  const threadCount = ui?.rooms.filter((r) => r.groupId === room?.id).length || 0
  const busyBelow = ui?.rooms.some((r) => r.groupId === room?.id && r.messages.some(busy))
  function patch(d) {
    setDrafts((prev) => ({ ...prev, [room.id]: { ...prev[room.id], ...d } }))
  }
  function close() {
    show('')
    pin('')
    menu('')
    configure(null)
    forward(null)
  }
  function connect(id) {
    setTab(provider(id))
    show(apiId(provider(id)) ? 'models' : 'settings')
  }
  function newChat(id) {
    const n = ui.rooms.filter((r) => r.dm && !r.groupId && r.members[0] === id).length + 1
    const other = makeRoom(unique(), names[id] + ' · 对话 ' + n, [id], true)
    change((st) => ({ ...st, active: other.id, rooms: [other, ...st.rooms] }))
    follow.current = true
    close()
    if (innerWidth <= 810) collapse(true)
  }
  function action(key) {
    if (key === 'more-chat') {
      if (room.groupId) openThread(group, room.members[0], true)
      else newChat(room.members[0])
      return
    }
    if (key === 'edit' || key === 'group-role') return manage(group)
    if (key === 'role') choosePerson(null)
    show(key)
  }
  useEffect(() => {
    const route = () => {
      const route = location.hash.slice(1)
      if (['connect', 'gemini', 'local'].includes(route)) connect(route === 'connect' ? 'chat' : route)
      else if (['models', 'usage', 'role', 'import', 'memory', 'team', 'auto', 'goal'].includes(route))
        action(route)
      else return
      history.replaceState(null, '', location.pathname)
    }
    route()
    window.addEventListener('hashchange', route)
    return () => window.removeEventListener('hashchange', route)
  }, [])
  function go(id, mid) {
    close()
    if (innerWidth <= 810) collapse(true)
    follow.current = !mid
    const target = ui.rooms.find((r) => r.id === id)
    showCount(
      mid
        ? Math.max(80, roleFeed(ui, target).length - roleFeed(ui, target).findIndex((m) => m.id === mid) + 10)
        : 80,
    )
    jump.current = mid
    change((state) => ({ ...state, active: id }))
    if (mid)
      requestAnimationFrame(() => {
        const elem = document.getElementById('m' + mid)
        elem?.scrollIntoView({ block: 'center' })
        elem?.animate([{ background: '#d7f4e8' }, { background: 'transparent' }], { duration: 1800 })
      })
  }
  function insert(text, who) {
    patch({ text, target: room.members.includes(who) ? who : '', write: false })
    area.current.focus()
    requestAnimationFrame(() => area.current.setSelectionRange(text.length, text.length))
  }
  function manage(g, preferred) {
    menu('')
    if (!g) return
    if (unfinished(g.flow)) return notify('请先完成或终止当前协作，再调整成员。')
    configure({ id: g.id, preferred })
    show('team')
  }
  function openThread(g, who, fresh = false) {
    if (!g?.members.includes(who)) return
    follow.current = true
    showCount(80)
    change((st) => newBranch(st, g.id, who, fresh))
    if (innerWidth <= 810) collapse(true)
    close()
  }
  async function saveGroup(record) {
    if (record.id && ui.rooms.some((r) => scopeOf(r) === record.id && r.messages.some(busy)))
      throw Error('这组对话正在生成，请等待结束或先停止回复。')
    follow.current = true
    showCount(80)
    const ok = await change((st) => saveTeam(st, record))
    if (!ok) throw Error('保存失败，请刷新后重试。')
    if (record.id)
      setDrafts((all) => ({ ...all, [record.id]: { ...all[record.id], target: '', write: false } }))
    setFold((old) => ({ ...old, groups: false }))
    if (innerWidth <= 810) collapse(true)
    close()
  }
  async function copy(text) {
    try {
      await navigator.clipboard.writeText(text)
      notify('已复制')
    } catch {
      notify('浏览器无法写入剪贴板。')
    }
  }
  const updateScroll = () => {
    const el = list.current
    if (!el) return
    follow.current = el.scrollHeight - el.scrollTop - el.clientHeight < 72
    indicator(!follow.current)
  }
  useLayoutEffect(() => {
    const el = list.current
    if (el && follow.current) {
      el.scrollTop = el.scrollHeight
      indicator(false)
    }
  }, [room?.id, room?.messages, group?.messages])
  useEffect(() => {
    const listener = (e) => {
      if (e.key === 'Escape') {
        menu('')
        return
      }
      if (modal || !(e.ctrlKey || e.metaKey)) return
      if (e.key.toLowerCase() === 'k') {
        e.preventDefault()
        show('search')
      }
      if (e.key.toLowerCase() === 'j') {
        e.preventDefault()
        show('new')
      }
      if (e.key.toLowerCase() === 'b') {
        e.preventDefault()
        collapse((c) => !c)
      }
    }
    const resize = () => {
      if (innerWidth <= 810) collapse(true)
    }
    document.addEventListener('keydown', listener)
    window.addEventListener('resize', resize)
    return () => {
      document.removeEventListener('keydown', listener)
      window.removeEventListener('resize', resize)
    }
  }, [modal])
  useEffect(() => {
    if (s?.chat.welcome) show('welcome')
  }, [s?.chat.welcome])
  useEffect(() => {
    if (room) document.title = room.title + ' · 合筌 GROUP WORK'
  }, [room?.title])
  if (quit)
    return (
      <div className="loading">
        <img src="/logo.svg" width={40} />
        合筌已退出，可以关闭窗口。
      </div>
    )
  if (!room || !s)
    return (
      <div className="loading">
        <img src="/logo.svg" width={40} />
        {failure || '正在启动合筌…'}
        {failure && <button onClick={() => location.reload()}>刷新</button>}
      </div>
    )
  const sidebarToggle = (
    <Btn className="side-toggle" title="切换侧边栏 (Ctrl+B)" onClick={() => collapse(!collapsed)}>
      <PanelLeft />
    </Btn>
  )
  const section = (id, title) => (
    <button className="section" onClick={() => setFold({ ...fold, [id]: !fold[id] })}>
      {title}
      <ChevronDown className={fold[id] ? 'rotate' : ''} size={13} />
    </button>
  )
  const groups = ui.rooms.filter((r) => !r.dm).sort((a, b) => b.time - a.time)
  const welcomeDone = () => {
    api('welcomed')
      .then(update)
      .catch((e) => notify(e.message))
    close()
  }
  return (
    <div className={'shell ' + (collapsed ? 'collapsed' : '')}>
      {!collapsed && (
        <>
          <button className="scrim" aria-label="关闭导航" onClick={() => collapse(true)} />
          <aside>
            <div className="brand">
              <img width={36} height={36} src="/logo.svg" alt="" />
              <div className="wordmark">
                <strong>合筌</strong>
                <span lang="en">GROUP WORK</span>
              </div>
              {sidebarToggle}
            </div>
            <div className="shortcut">
              <button className="new" onClick={() => show('new')}>
                <Plus size={18} />
                新建群聊<kbd>Ctrl J</kbd>
              </button>
              <button className="find" onClick={() => show('import')}>
                <ImportIcon size={17} />
                导入会话
              </button>
              <button className="find" onClick={() => action('role')}>
                <UserRoundPlus size={17} />
                角色与分工
              </button>
              <button className="find" onClick={() => show('search')}>
                <Search size={17} />
                搜索会话<kbd>Ctrl K</kbd>
              </button>
            </div>
            <nav>
              {section('groups', '群聊')}
              {!fold.groups && <GroupTree {...{ groups, ui, room, go, openThread, manage }} />}
              {!fold.groups && !groups.length && (
                <button className="none" onClick={() => show('new')}>
                  ＋ 创建群聊
                </button>
              )}
              <Threads
                {...{ ui, room, s, go, newChat, fold, section }}
                editRole={(id) => {
                  choosePerson(id)
                  show('role')
                }}
                newRole={() => action('role')}
              />
            </nav>
            <div className="side-bottom">
              <Anchor className="web-link" url="https://chatgpt.com/">
                <Logo id="chat" size={17} />
                ChatGPT 网页
              </Anchor>
              <button
                className="nav-row config-btn"
                onClick={() => {
                  setTab('')
                  show('models')
                }}
              >
                <Boxes size={18} />
                模型与 API{s.profiles.length > 0 && <span className="counter">{s.profiles.length}</span>}
              </button>
              <button className="nav-row config-btn" onClick={() => show('usage')}>
                <ChartNoAxesColumn size={18} />
                用量统计
              </button>
              <button className="nav-row config-btn" onClick={() => connect('gemini')}>
                <Cloud size={18} />
                Gemini 手机与网页<span className="counter">{s.relay?.url ? '已开' : '设置'}</span>
              </button>
              <button className="nav-row config-btn" onClick={() => connect('chat')}>
                <Gear size={18} />
                连接设置<span className="counter">{count(s)} / 4</span>
              </button>
            </div>
          </aside>
        </>
      )}
      <main>
        <Header
          {...{ room, s, collapsed, connect, notify }}
          notes={activeNotes(ui, room).length}
          toggle={sidebarToggle}
          modal={action}
          open={popup}
          setOpen={menu}
          edit={() => manage(group)}
        />
        <BranchBar {...{ group, room, openThread, manage, go, ui }} auto={() => openAuto(false)} />
        {!room.dm && room.flow && (
          <FlowStrip
            job={room.flow}
            open={() => show('progress')}
            control={(action, params) => collaborate(room.id, action, params)}
            notify={notify}
          />
        )}
        {failure && (
          <button className="notice" onClick={() => location.reload()}>
            {failure} <RefreshCw size={14} />
          </button>
        )}
        <div className="scroll-area" ref={list} onScroll={updateScroll}>
          {!messages.length ? (
            <Welcome {...{ room, s, connect }} fill={insert} />
          ) : (
            <div className="feed">
              {room.origin && (
                <div className="import-badge">
                  <History size={15} />
                  {room.origin.client} · 已导入 {room.origin.count} 条消息
                  {room.missingArchive ? ' · 本机副本缺失' : ' · 独立副本'}
                </div>
              )}
              {messages.length > visible && (
                <button
                  className="more-original"
                  onClick={() => {
                    const el = list.current,
                      old = el.scrollHeight,
                      y = el.scrollTop
                    follow.current = false
                    showCount((n) => n + 80)
                    requestAnimationFrame(() => (el.scrollTop = el.scrollHeight - old + y))
                  }}
                >
                  加载更早消息 · 还有 {messages.length - visible} 条
                </button>
              )}
              {messages.slice(-visible).map((m, i) => (
                <div key={m.id}>
                  {room.origin &&
                    messages[messages.length - Math.min(visible, messages.length) + i - 1]?.imported &&
                    !m.imported && <div className="import-badge">在合筌中继续的对话</div>}
                  <Message
                    m={m}
                    s={s}
                    dm={room.dm}
                    connect={connect}
                    forward={
                      room.groupId && group?.members.includes(m.who) && !m.fromGroup
                        ? () => {
                            forward(m)
                            show('forward')
                          }
                        : null
                    }
                    discuss={!room.dm && room.members.includes(m.who) ? () => openThread(room, m.who) : null}
                    original={m.fromGroup ? () => go(m.fromGroup, m.id) : null}
                    copy={copy}
                    retry={(x) => {
                      if (!ready(s, x.who)) return connect(x.who)
                      follow.current = true
                      retry(room, x)
                    }}
                    pin={(msg) => {
                      pin(msg)
                      show('memory')
                    }}
                    reply={(m) =>
                      insert('> ' + m.text.slice(0, 2400).replaceAll('\n', '\n> ') + '\n\n', m.who)
                    }
                  />
                </div>
              ))}
            </div>
          )}
        </div>
        <div className="foot">
          {below && messages.length > 0 && (
            <Btn
              className="jump"
              title="滚动至最新消息"
              onClick={() => {
                list.current.scrollTop = list.current.scrollHeight
                follow.current = true
              }}
            >
              <ArrowDown />
            </Btn>
          )}
          {room.origin?.source === 'gemini' && !s.cfg.appContext && (
            <label className="tick allow-history">
              <input
                type="checkbox"
                checked={!!room.allowHistory}
                onChange={(e) => {
                  const value = e.target.checked
                  edit(room.id, (r) => ({ ...r, allowHistory: value }))
                }}
              />
              向 Gemini 附带这次私聊的近期记录和记忆
            </label>
          )}
          {locked ? (
            <div className="flow-footer">
              <span>自动协作期间，补充说明请先暂停任务。</span>
              <button onClick={() => show('progress')}>查看进度与操作</button>
            </div>
          ) : (
            <Composer
              auto={openAuto}
              key={room.id}
              {...{ room, s, area, draft, notify, connect }}
              setDraft={patch}
              send={(p) => {
                follow.current = true
                send(room, p)
              }}
              busy={running}
              stop={() => stop(room.id)}
            />
          )}
        </div>
      </main>
      {['auto', 'goal', 'progress'].includes(modal) && (
        <AutoDialog
          room={group || groups[0]}
          ui={ui}
          s={s}
          close={close}
          change={change}
          long={isLong || modal === 'goal'}
          detail={modal === 'progress'}
          draft={room.dm ? {} : draft}
          call={collaborate}
          onStart={(g) => {
            follow.current = true
            if (room.id === g.id) patch({ text: '', file: null, write: false, target: '' })
            go(g.id)
          }}
          onNew={() => openAuto(false)}
          notify={notify}
        />
      )}
      {modal === 'settings' && (
        <Settings
          initial={tab}
          {...{ s, update, close, notify }}
          quit={async () => {
            try {
              await persist()
              await api('exit')
              exit(true)
            } catch (e) {
              notify(e.message)
            }
          }}
        />
      )}
      {modal === 'models' && (
        <ModelManager
          {...{ s, close }}
          selected={tab}
          openChat={go}
          showLocal={() => connect('local')}
          apply={async (next, n) => {
            update(next)
            const ok = await change((st) => withModels(st, next.profiles))
            if (!ok) throw Error('模型已保存，请刷新以重新加载会话。')
            setFold({ ...fold, agents: false })
            close()
            notify('已保存 ' + n + ' 个模型。可在私聊或群聊设置中选择。')
          }}
        />
      )}
      {(modal === 'new' || modal === 'team') && (
        <TeamEditor
          room={modal === 'new' ? null : ui.rooms.find((g) => g.id === configGroup?.id) || group || groups[0]}
          s={s}
          preferred={configGroup?.preferred}
          close={close}
          save={saveGroup}
        />
      )}
      {modal === 'forward' && share && group && (
        <ForwardDialog
          msg={share}
          group={group}
          close={close}
          submit={async () => {
            follow.current = true
            showCount(80)
            const ok = await change((st) => forwardAnswer(st, room.id, share.id))
            close()
            if (ok) notify('已转发到「' + group.title + '」')
          }}
        />
      )}
      {modal === 'role' && <RoleEditor current={person} {...{ ui, room, close, change }} />}
      {modal === 'usage' && <Usage ui={ui} close={close} />}
      {modal === 'rename' && <NameChat {...{ room, close, edit }} />}
      {modal === 'search' && <SearchBox {...{ ui, close, go }} />}
      {modal === 'import' && (
        <ImportDialog
          {...{ ui, close, go }}
          importRooms={async (batch) => {
            follow.current = true
            showCount(80)
            await importBatch(batch)
            close()
            setFold({ ...fold, agents: false })
            if (innerWidth <= 810) collapse(true)
            notify('已导入 ' + batch.length + ' 个独立会话')
          }}
        />
      )}
      {modal === 'memory' && (
        <MemoryDesk
          {...{ room: { ...room, messages }, ui, s, extra, close, go }}
          prompt={draft.text}
          commit={async ({ notes, bookId, books, focusedMemory }) => {
            const ok = await change((st) => ({
              ...st,
              books,
              rooms: st.rooms.map((r) =>
                r.id === room.id
                  ? { ...r, notes, bookId, focusedMemory, memory: '', rev: (r.rev || 0) + 1 }
                  : r,
              ),
            }))
            if (ok) {
              close()
              notify('记忆已保存')
            }
          }}
        />
      )}
      {modal === 'welcome' && (
        <Modal title="已连接 ChatGPT" close={welcomeDone}>
          <p>
            合筌中符合条件的聊天请求将使用你的 ChatGPT 套餐额度。你可以在 ChatGPT 设置中查看和调整应用用量。
          </p>
          <div className="actions">
            <Anchor url={useURL}>管理用量</Anchor>
            <button className="primary" onClick={welcomeDone}>
              开始聊天
            </button>
          </div>
        </Modal>
      )}
      {['clear', 'delete'].includes(modal) && (
        <Modal title={modal === 'clear' ? '清空消息？' : room.dm ? '删除对话？' : '删除群聊？'} close={close}>
          <p>
            {locked
              ? '请先完成或终止自动协作，再执行此操作。'
              : running || (modal === 'delete' && busyBelow)
                ? '请先停止本轮回复。'
                : modal === 'clear'
                  ? '将清空「' + room.title + '」的全部本地消息，保留会话记忆。此操作无法撤销。'
                  : '将删除「' +
                    room.title +
                    '」及其所有本地消息和记忆，' +
                    (threadCount ? '包括 ' + threadCount + ' 个群内角色对话，' : '') +
                    '此操作无法撤销。'}
          </p>
          <div className="actions">
            <button className="secondary" onClick={close}>
              取消
            </button>
            <button
              className="danger"
              disabled={locked || running || (modal === 'delete' && busyBelow)}
              onClick={() => {
                if (modal === 'delete') change((st) => removeRoom(st, room.id))
                else
                  edit(room.id, (r) => ({
                    ...r,
                    messages: [],
                    clearFlow: r.flowSeq || 0,
                    flowSeq: 0,
                    flow: undefined,
                    hiddenThrough: r.primaryBranch ? Date.now() : undefined,
                    origin: undefined,
                    missingArchive: false,
                    allowHistory: false,
                  }))
                close()
              }}
            >
              确认{modal === 'clear' ? '清空' : '删除'}
            </button>
          </div>
        </Modal>
      )}
      {toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </div>
  )
}
createRoot(document.getElementById('root')).render(<App />)
