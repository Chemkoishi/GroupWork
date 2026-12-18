import { useMemo, useState } from 'react'
import {
  Archive,
  ArchiveRestore,
  BookOpen,
  BookPlus,
  Check,
  History,
  Link2,
  LockKeyhole,
  NotebookPen,
  PenLine,
  Pin,
  PinOff,
  Plus,
  RotateCcw,
  Search,
  Trash2,
  UsersRound,
  X,
  ChevronRight,
  ArrowUpRight,
  Copy,
  CopyPlus,
} from 'lucide-react'
import { Modal, Btn } from './views.jsx'
import { names, provider } from '../shared.mjs'
import { unique } from './client.js'
import { roomNotes, kinds, updateNote, cleanNote, memoryFor, suggestions, linked } from '../memory.mjs'
const when = (t) =>
  new Date(t).toLocaleString('zh-CN', {
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
const fresh = () => ({ text: '', kind: '背景', pin: false })
const excerpt = (m) =>
  m
    ? {
        text: m.text,
        kind: '背景',
        pin: false,
        source: { id: m.id, by: m.alias || names[m.who] || '我', at: m.atUnknown ? 0 : m.time },
      }
    : fresh()
export function MemoryDesk({ room, ui, s, close, extra, commit, go, prompt }) {
  const [openedAt] = useState(room.flowSeq || 0)
  const [tab, choose] = useState('room'),
    [items, local] = useState(roomNotes(room)),
    [books, store] = useState(ui.books || [])
  const [bookId, link] = useState(room.bookId || ''),
    [title, name] = useState(''),
    [draft, fill] = useState(excerpt(extra))
  const [search, filter] = useState(''),
    [archive, view] = useState(false),
    [err, warn] = useState(''),
    [history, inspect] = useState(''),
    [test, ask] = useState(prompt || '')
  const [confirm, remove] = useState(''),
    [hint, say] = useState('')
  const [focusedMemory, focus] = useState(!!room.focusedMemory)
  const book = books.find((b) => b.id === bookId)
  const targets = ui.rooms.filter((r) => r.id !== room.id && r.bookId === bookId && bookId)
  const current = tab === 'book' ? book?.items || [] : items
  const preview = useMemo(
    () => memoryFor({ books, rooms: ui.rooms }, { ...room, notes: items, bookId, focusedMemory }, test),
    [books, room, ui.rooms, items, bookId, test, focusedMemory],
  )
  const candidates = useMemo(
    () => (tab === 'suggest' ? suggestions(room.messages, [...items, ...(book?.items || [])]) : []),
    [tab, items, book, room.messages],
  )
  const sorted = current
    .filter((n) => !!n.archived === archive && n.text.toLowerCase().includes(search.trim().toLowerCase()))
    .sort((a, b) => Number(b.pin) - Number(a.pin) || b.updated - a.updated)
  const label = room.dm ? '私聊记忆' : '共享记忆'
  function select(next) {
    fill(fresh())
    choose(next)
    filter('')
    view(false)
    warn('')
    inspect('')
    remove('')
    say('')
  }
  function bookItems(next) {
    store(books.map((b) => (b.id === bookId ? { ...b, items: next, changed: Date.now() } : b)))
  }
  function replace(next) {
    tab === 'book' ? bookItems(next) : local(next)
  }
  function patch(item, updates) {
    replace(current.map((x) => (x.id === item.id ? updateNote(item, updates) : x)))
    warn('')
    inspect('')
    remove('')
  }
  function push(note, shared = tab === 'book') {
    const text = note.text.trim(),
      old = shared ? book?.items : items
    if (!old || !text) return null
    if (text.length > 8000) {
      warn('单条记忆请控制在 8000 字符内。')
      return null
    }
    if (old.some((i) => i.id !== note.id && !i.archived && cleanNote(i.text) === cleanNote(text))) {
      warn('已有相同内容，无需重复添加。')
      return null
    }
    const prior = old.find((n) => n.id === note.id)
    const entry = prior
      ? updateNote(prior, { text, kind: note.kind, pin: note.pin })
      : { ...note, id: unique(), text, updated: Date.now() }
    if (shared) delete entry.source
    const next = prior ? old.map((i) => (i.id === entry.id ? entry : i)) : [entry, ...old]
    if (shared) bookItems(next)
    else local(next)
    fill(fresh())
    warn('')
    view(false)
    filter('')
    say(shared ? '已加入共享本，保存后对关联会话生效。' : '已加入，点击下方保存记忆。')
    return { next, shared }
  }
  function save() {
    let nodes = items,
      library = books
    if (draft.text.trim()) {
      const result = push(draft)
      if (!result) return
      if (result.shared)
        library = books.map((b) => (b.id === bookId ? { ...b, items: result.next, changed: Date.now() } : b))
      else nodes = result.next
    } else if (draft.id) {
      warn('编辑内容不能为空。如需移除，请归档该条目。')
      return
    }
    const received = (room.notes || []).filter(
      (n) => n.flowSeq > openedAt && !nodes.some((other) => other.id === n.id),
    )
    commit({ notes: [...received, ...nodes], books: library, bookId, focusedMemory })
  }
  function createBook() {
    const label = title.trim()
    if (!label || books.some((b) => b.title === label)) {
      warn('请输入未使用的共享本名称。')
      return
    }
    const id = unique()
    store([...books, { id, title: label, items: [], changed: Date.now() }])
    link(id)
    name('')
    select('book')
  }
  const editor = tab === 'room' || (tab === 'book' && book)
  return (
    <Modal title={label} close={close} cls="memory-desk">
      <div className="tabs note-tabs">
        {[
          ['room', room.dm ? '当前私聊' : '当前群聊'],
          ['book', '跨会话共享本'],
          ['suggest', '提炼建议'],
          ['preview', '发送预览'],
        ].map(([t, n]) => (
          <button
            key={t}
            className={t === tab ? 'chosen' : ''}
            onClick={() => {
              if (t === tab) return
              if (draft.text.trim() || draft.id) {
                warn('请先添加、更新或取消正在编辑的条目。')
                return
              }
              select(t)
            }}
          >
            {n}
          </button>
        ))}
      </div>
      <div className="notes-body">
        {tab === 'room' && (
          <p className="note-guide">
            {room.primaryBranch
              ? '这里的条目仅用于本角色的主对话。发送时也会参考其所在群的有效记忆。'
              : room.dm
                ? '只供本次私聊使用。'
                : '群内所有角色共用这些记忆。'}
            {book ? '已关联共享本「' + book.title + '」。' : '其他会话不会自动收到这些内容。'}
          </p>
        )}
        {tab === 'book' && (
          <>
            <p className="note-guide">
              不同会话可关联同一个共享本。只有本中的条目会共享，原聊天记录、来源和本地记忆仍互相隔离。
            </p>
            <div className="book-controls">
              <select
                aria-label="选择共享本"
                value={bookId}
                onChange={(e) => {
                  link(e.target.value)
                  select('book')
                }}
                disabled={!!draft.text || !!draft.id}
              >
                <option value="">不关联共享本</option>
                {books.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.title}
                  </option>
                ))}
              </select>
              <div>
                <input
                  placeholder="新共享本名称"
                  maxLength={40}
                  value={title}
                  onChange={(e) => name(e.target.value)}
                />
                <button disabled={!title.trim() || !!draft.text} onClick={createBook}>
                  <Plus size={15} />
                  创建并关联
                </button>
              </div>
            </div>
            {book && (
              <div className="share-note">
                <Link2 size={15} />
                <span>
                  保存后共享给 {targets.length + 1} 个会话 ·{' '}
                  {[room, ...targets].map((r) => r.title).join('、')}
                </span>
              </div>
            )}
            {!book && (
              <div className="mid-blank">
                <BookOpen />
                <b>为同一个项目建立共享本</b>
                <span>在其他私聊或群聊中选择同名共享本即可复用。</span>
              </div>
            )}
          </>
        )}
        {editor && (
          <>
            <div className="write-note">
              <textarea
                autoFocus={!!extra}
                value={draft.text}
                maxLength={8000}
                onChange={(e) => fill({ ...draft, text: e.target.value })}
                placeholder={
                  tab === 'book' ? '仅添加允许关联会话共同使用的内容…' : '记录一条决定、约束、待办或背景…'
                }
              />
              <div>
                <select
                  aria-label="记忆类型"
                  value={draft.kind}
                  onChange={(e) => fill({ ...draft, kind: e.target.value })}
                >
                  {kinds.map((k) => (
                    <option key={k}>{k}</option>
                  ))}
                </select>
                <button
                  className={draft.pin ? 'text-act' : ''}
                  onClick={() => fill({ ...draft, pin: !draft.pin })}
                >
                  <Pin size={14} />
                  {draft.pin ? '已置顶' : '置顶'}
                </button>
                <small>{draft.text.length}/8000</small>
                {(draft.id || draft.text) && (
                  <button
                    className="text-act"
                    onClick={() => {
                      fill(fresh())
                      warn('')
                    }}
                  >
                    取消编辑
                  </button>
                )}
                <button className="secondary mini" disabled={!draft.text.trim()} onClick={() => push(draft)}>
                  {draft.id ? '更新条目' : '添加条目'}
                </button>
              </div>
            </div>
            <div className="note-filter">
              <button className={!archive ? 'selected' : ''} onClick={() => view(false)}>
                有效 {current.filter((n) => !n.archived).length}
              </button>
              <button className={archive ? 'selected' : ''} onClick={() => view(true)}>
                已归档 {current.filter((n) => n.archived).length}
              </button>
              <div>
                <Search size={14} />
                <input placeholder="搜索记忆" value={search} onChange={(e) => filter(e.target.value)} />
              </div>
            </div>
            {!sorted.length && (
              <div className="empty-note">
                {search
                  ? '没有匹配的条目'
                  : archive
                    ? '已归档的条目不会发送给模型。'
                    : '还没有条目。可以收藏消息，或从「提炼建议」中选择。'}
              </div>
            )}
            {sorted.map((n) => (
              <div className={'note-line ' + (n.archived ? 'muted' : '')} key={n.id}>
                <div className="note-title">
                  <span className={'kind k' + kinds.indexOf(n.kind)}>{n.kind}</span>
                  {n.pin && <Pin size={13} />}
                  <small>{when(n.updated)}</small>
                  {n.source && room.messages.some((m) => m.id === n.source.id) && (
                    <button
                      className="from-note"
                      title="跳转到来源消息，会关闭记忆窗口"
                      onClick={() => go(room.id, n.source.id)}
                    >
                      {n.source.by} · 来源
                      <ArrowUpRight size={12} />
                    </button>
                  )}
                  <div className="note-tools">
                    {n.versions?.length > 0 && (
                      <Btn title="历史版本" onClick={() => inspect(history === n.id ? '' : n.id)}>
                        <History />
                      </Btn>
                    )}
                    {!n.archived && (
                      <>
                        {tab === 'room' && book && (
                          <Btn
                            title="复制此条到共享本"
                            onClick={() => {
                              if (!draft.text.trim()) push({ text: n.text, kind: n.kind, pin: n.pin }, true)
                              else warn('请先保存正在编辑的条目。')
                            }}
                          >
                            <CopyPlus />
                          </Btn>
                        )}
                        <Btn
                          title={n.pin ? '取消置顶' : '置顶条目'}
                          onClick={() => patch(n, { pin: !n.pin })}
                        >
                          {n.pin ? <PinOff /> : <Pin />}
                        </Btn>
                        <Btn
                          title="编辑记忆"
                          onClick={() => {
                            if (draft.text.trim() && draft.id !== n.id)
                              return warn('请先保存正在编辑的条目。')
                            fill(n)
                            warn('')
                            document.querySelector('.notes-body')?.scrollTo(0, 0)
                          }}
                        >
                          <PenLine />
                        </Btn>
                      </>
                    )}
                    <Btn
                      title={n.archived ? '恢复使用' : '归档条目'}
                      onClick={() => {
                        if (draft.id === n.id) fill(fresh())
                        patch(n, { archived: !n.archived })
                      }}
                    >
                      {n.archived ? <ArchiveRestore /> : <Archive />}
                    </Btn>
                    {n.archived && (
                      <Btn title="删除归档" onClick={() => remove(n.id)}>
                        <Trash2 />
                      </Btn>
                    )}
                  </div>
                </div>
                <div className="note-text">{n.text}</div>
                {confirm === n.id && (
                  <div className="prior">
                    <span>永久删除该条及其历史版本？</span>
                    <button onClick={() => remove('')}>取消</button>
                    <button
                      className="red"
                      onClick={() => {
                        replace(current.filter((x) => x.id !== n.id))
                        remove('')
                      }}
                    >
                      确认删除
                    </button>
                  </div>
                )}
                {history === n.id &&
                  n.versions?.map((v, i) => (
                    <div className="prior" key={i}>
                      <small>
                        {when(v.updated)} · {v.kind}
                      </small>
                      <span>{v.text}</span>
                      <button className="text-act" onClick={() => patch(n, v)}>
                        恢复此版
                      </button>
                    </div>
                  ))}
              </div>
            ))}
          </>
        )}
        {tab === 'suggest' && (
          <>
            <p className="note-guide">
              从最近的对话中按关键词提取候选句。仅在本机处理，不调用模型。选中的条目仅保存到当前会话。
            </p>
            {!candidates.length && (
              <div className="mid-blank">
                <NotebookPen />
                <b>暂无新建议</b>
                <span>例如「决定采用本地存储」「待办 补齐接口测试」。也可直接收藏任意一条消息。</span>
              </div>
            )}
            {candidates.map((n, i) => (
              <div className="note-line" key={n.message.id + i}>
                <div className="note-title">
                  <span className={'kind k' + kinds.indexOf(n.kind)}>{n.kind}</span>
                  <small>{n.message.alias || names[n.message.who] || '我'}</small>
                  <button
                    className="text-act"
                    onClick={() => push({ ...excerpt(n.message), text: n.text, kind: n.kind }, false)}
                  >
                    <Plus size={14} />
                    采纳
                  </button>
                </div>
                <div className="note-text">{n.text}</div>
              </div>
            ))}
          </>
        )}
        {tab === 'preview' && (
          <>
            <p className="note-guide">
              预览将随下一条消息发送的记忆。置顶优先，其余按相关性、类别和更新时间排序。重复、归档和超出预算的条目不会加入。
            </p>
            <input
              className="field"
              value={test}
              onChange={(e) => ask(e.target.value)}
              placeholder="输入一个问题，预览匹配顺序"
            />
            <label className="tick">
              <input type="checkbox" checked={focusedMemory} onChange={(e) => focus(e.target.checked)} />
              精简模式 · 保留置顶、决定与约束，背景和待办只在匹配问题时带入
            </label>
            {room.members.some((k) => provider(k) === 'gemini') &&
              !s.cfg.appContext &&
              !room.allowHistory && (
                <p className="share-note">
                  Gemini 网页与手机的「附带近期对话和会话记忆」已关闭，不接收以下内容。
                </p>
              )}
            <div className="note-filter">
              将带入 {preview.included.length} 条 · {preview.text.length} / 8000 字符
            </div>
            <pre className="memory-preview">{preview.text || '本轮没有有效记忆。'}</pre>
            {!!preview.skipped.length && (
              <details>
                <summary>未带入 {preview.skipped.length} 条</summary>
                {preview.skipped.map((n) => (
                  <p key={n.id}>
                    {n.reason} · {n.text}
                  </p>
                ))}
              </details>
            )}
          </>
        )}
      </div>
      {err ? (
        <div className="import-warning">{err}</div>
      ) : (
        hint && <small className="saved-hint">{hint}</small>
      )}
      <div className="actions">
        <small>
          v{room.rev || 0} · {preview.included.length} 条可用
        </small>
        <button className="secondary" onClick={close}>
          取消
        </button>
        <button className="primary" onClick={save}>
          保存记忆
        </button>
      </div>
    </Modal>
  )
}
