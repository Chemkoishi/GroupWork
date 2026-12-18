import { useState, useEffect, useRef } from 'react'
import {
  Archive,
  ArrowDownToLine,
  Check,
  ChevronLeft,
  Database,
  FileUp,
  History,
  LoaderCircle,
  Monitor,
  Search,
  ShieldCheck,
  X,
  FolderOpen,
} from 'lucide-react'
import { Modal, Anchor, Logo } from './views.jsx'
import { api, unique } from './client.js'
import { names, provider, roster, makeRoom, people } from '../shared.mjs'

const channels = ['codex', 'agy', 'chat', 'gemini']
const formats = {
  codex: '本机 Codex 桌面及 CLI 会话。也可选择 JSONL、JSON 或带发言者的 Markdown。',
  agy: '读取桌面版与 agy 的可搜索文本。未建立索引的内容可能缺失，可选择 JSON、Markdown 或 TXT 补充。',
  chat: '选择 ChatGPT 数据导出的 ZIP、conversations.json 或多个 conversations-*.json 分卷。保留当前分支的可见文本。',
  gemini:
    '选择 Google Takeout 的 Gemini 活动 ZIP、MyActivity.json、MyActivity.html 或对话 JSON。无会话编号的活动会按单轮分开。',
}
const date = (t) =>
  t
    ? new Date(t).toLocaleDateString('zh-CN', { year: 'numeric', month: '2-digit', day: '2-digit' })
    : '时间未知'
const toMessages = (rows, owner, base, at) => {
  let parent = null
  return rows.map((row) => {
    const id = unique(),
      time = row.at || at || Date.now()
    if (row.user) parent = id
    return {
      id,
      time,
      atUnknown: !row.at,
      text: row.text,
      imported: true,
      ...(row.user
        ? { who: 'me', targets: [owner] }
        : { who: owner, provider: base, alias: names[base], status: 'done', parent, model: '导入记录' }),
    }
  })
}
export function ImportDialog({ ui, close, importRooms, go }) {
  const [source, tab] = useState('codex'),
    [owner, setOwner] = useState('codex'),
    [local, mode] = useState(true)
  const [list, rows] = useState([]),
    [query, filter] = useState(''),
    [checked, select] = useState([]),
    [focus, focusOn] = useState(null)
  const [error, warn] = useState(''),
    [progress, loading] = useState(''),
    [preview, display] = useState(null),
    [more, expand] = useState(false)
  const [limit, show] = useState(70),
    [writing, writingNow] = useState(false)
  const files = useRef(),
    worker = useRef(),
    pending = useRef(new Map()),
    cache = useRef(new Map()),
    epoch = useRef(0)
  const previous = new Map(ui.rooms.filter((r) => r.origin).map((r) => [r.origin.key, r.id]))
  const support = source === 'codex' || source === 'agy'
  const visible = list.filter((r) =>
    (r.title + ' ' + (r.client || '')).toLowerCase().includes(query.trim().toLowerCase()),
  )
  function clear() {
    epoch.current++
    worker.current?.terminate()
    worker.current = null
    for (const x of pending.current.values()) x.reject(Error('已取消读取。'))
    pending.current.clear()
    cache.current.clear()
    rows([])
    select([])
    focusOn(null)
    display(null)
    warn('')
    loading('')
    filter('')
    show(70)
  }
  function init(base, scan) {
    clear()
    tab(base)
    setOwner(base)
    mode(scan)
    if (!scan) return
    const n = epoch.current
    loading('只读扫描本机索引…')
    api('import-list', { provider: base })
      .then(({ items, warning }) => {
        if (n !== epoch.current) return
        rows(items.map((r) => ({ ...r, key: r.source + ':' + r.id + ':' + r.at })))
        warn(warning || (!items.length ? '未找到可读取的会话，可切换到导入文件。' : ''))
      })
      .catch((e) => {
        if (n === epoch.current) warn(e.message)
      })
      .finally(() => {
        if (n === epoch.current) loading('')
      })
  }
  useEffect(() => {
    init('codex', true)
    return () => {
      epoch.current++
      worker.current?.terminate()
    }
  }, [])
  function loadFiles(input) {
    if (!input?.length) return
    const f = Array.from(input)
    clear()
    mode(false)
    loading('正在本机解析文件…')
    const w = (worker.current = new Worker('/import-worker.js', { type: 'module' }))
    w.onmessage = ({ data: d }) => {
      if (w !== worker.current) return
      if (d.get !== undefined) {
        pending.current.get(d.get)?.resolve(d.rows)
        pending.current.delete(d.get)
        return
      }
      if (d.progress) {
        loading('正在读取 ' + d.progress.split('/').at(-1))
        return
      }
      loading('')
      if (d.error) {
        warn(d.error)
        return
      }
      const uniqueItems = [
        ...new Map(d.list.map((x) => [x.key, { ...x, key: source + ':' + x.key }])).values(),
      ].sort((a, b) => b.at - a.at)
      rows(uniqueItems)
      if (uniqueItems.length === 1) focusOn(uniqueItems[0])
      if (d.warning) warn('部分文件未读取。' + d.warning)
    }
    w.onerror = () => {
      warn('无法解析文件，请尝试解压后导入 JSON。')
      loading('')
    }
    w.postMessage({ provider: source, files: f })
  }
  function read(item) {
    if (cache.current.has(item.key)) return cache.current.get(item.key)
    const result =
      item.source === 'file'
        ? new Promise((resolve, reject) => {
            pending.current.set(item.id, { resolve, reject })
            worker.current.postMessage({ get: item.id })
          })
        : api('import-read', { source: item.source, id: item.id }).then((r) => r.rows)
    cache.current.set(item.key, result)
    if (cache.current.size > 12) cache.current.delete(cache.current.keys().next().value)
    return result
  }
  useEffect(() => {
    let stale = false
    display(null)
    expand(false)
    if (focus)
      read(focus)
        .then((v) => {
          if (!stale) display(v)
        })
        .catch((e) => {
          if (!stale) {
            display([])
            warn(e.message)
          }
        })
    return () => {
      stale = true
    }
  }, [focus])
  function flip(r) {
    focusOn(r)
    if (previous.has(r.key)) return
    select((old) => (old.includes(r.key) ? old.filter((k) => k !== r.key) : [...old, r.key]))
  }
  async function perform() {
    const selected = checked.length ? list.filter((i) => checked.includes(i.key)) : focus ? [focus] : []
    if (!selected.length) return
    if (selected.length === 1 && previous.has(selected[0].key)) {
      go(previous.get(selected[0].key))
      return
    }
    writingNow(true)
    warn('')
    try {
      const batch = []
      let bytes = 0
      for (const r of selected) {
        if (previous.has(r.key)) continue
        loading('准备导入 ' + (batch.length + 1) + ' / ' + selected.length)
        const input = await read(r)
        if (!input?.length) throw Error('「' + r.title + '」没有可导入的文本，请取消勾选。')
        const room = makeRoom(unique(), r.title, [owner], true)
        room.time = r.at || Date.now()
        room.origin = {
          source,
          client: r.client || names[source],
          key: r.key,
          count: input.length,
          at: r.at || 0,
          importedAt: Date.now(),
        }
        room.messages = toMessages(input, owner, source, r.at)
        bytes += new Blob([JSON.stringify(room)]).size
        if (bytes > 24 * 1024 * 1024) throw Error('本批对话超过 24 MB，请减少勾选数量，分批导入。')
        batch.push(room)
      }
      if (!batch.length) throw Error('所选记录已导入。')
      await importRooms(batch)
    } catch (e) {
      warn(e.message)
    } finally {
      loading('')
      writingNow(false)
    }
  }
  const help =
    source === 'chat' ? (
      <Anchor url="https://help.openai.com/zh-hans-cn/articles/7260999-exporting-your-chatgpt-history-and-data">
        如何导出
      </Anchor>
    ) : source === 'gemini' ? (
      <Anchor url="https://takeout.google.com/">Google Takeout</Anchor>
    ) : null
  const existing = focus && previous.get(focus.key)
  return (
    <Modal
      cls="importer"
      title="导入会话"
      close={() => {
        if (!writing) close()
      }}
    >
      <div className="tabs">
        {channels.map((k) => (
          <button
            key={k}
            disabled={writing}
            className={source === k ? 'chosen' : ''}
            onClick={() => init(k, ['codex', 'agy'].includes(k))}
          >
            <Logo id={k} size={k === 'codex' ? 24 : 18} />
            {names[k]}
          </button>
        ))}
      </div>
      <div className="ingest-intro">
        <div>
          {formats[source]} {help}
        </div>
        {support && (
          <button
            className={local ? 'text-act' : 'secondary mini'}
            disabled={writing}
            onClick={() => init(source, true)}
          >
            <Database size={14} />
            {local ? '重新扫描' : '本机记录'}
          </button>
        )}
        <button className="secondary mini" disabled={writing} onClick={() => files.current.click()}>
          <FileUp size={15} />
          选择文件
        </button>
        <input
          type="file"
          multiple
          hidden
          ref={files}
          accept=".zip,.json,.jsonl,.md,.txt,.html,.htm"
          onChange={(e) => {
            loadFiles(e.target.files)
            e.target.value = ''
          }}
        />
      </div>
      {error && <div className="import-warning">{error}</div>}
      {!local && !list.length && !progress ? (
        <button
          className="drop-zone"
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault()
            loadFiles(e.dataTransfer.files)
          }}
          onClick={() => files.current.click()}
        >
          <div className="drop-icon">
            <FileUp size={27} />
          </div>
          <b>拖入导出文件，或点此选择</b>
          <span>只在本机解析，勾选后才保存会话</span>
        </button>
      ) : (
        <div className={'import-columns ' + (focus ? 'show-preview' : '')}>
          <section className="import-catalog">
            <div className="find-archive">
              <Search size={16} />
              <input
                value={query}
                onChange={(e) => {
                  filter(e.target.value)
                  show(70)
                }}
                placeholder="搜索会话标题"
                disabled={writing}
              />
            </div>
            <div className="check-list">
              <span>{visible.length} 个会话</span>
              <button
                disabled={writing}
                onClick={() =>
                  select(
                    checked.length
                      ? []
                      : visible
                          .slice(0, limit)
                          .filter((r) => !previous.has(r.key))
                          .map((r) => r.key),
                  )
                }
              >
                {checked.length ? '取消勾选' : '选择已显示项'}
              </button>
            </div>
            <div className="originals">
              {visible.slice(0, limit).map((r) => (
                <div className={'original ' + (focus?.key === r.key ? 'active' : '')} key={r.key}>
                  <input
                    aria-label={'勾选 ' + r.title}
                    type="checkbox"
                    disabled={writing || previous.has(r.key)}
                    checked={checked.includes(r.key) || previous.has(r.key)}
                    onChange={() => flip(r)}
                  />
                  <button disabled={writing} title={r.title} onClick={() => focusOn(r)}>
                    <b className="truncate">{r.title}</b>
                    <small>
                      {date(r.at)}
                      {r.client ? ' · ' + r.client : ''}
                      {r.count ? ' · ' + r.count + ' 条' : ''}
                      {r.archived ? ' · 归档' : ''}
                      {previous.has(r.key) ? ' · 已导入' : ''}
                    </small>
                  </button>
                </div>
              ))}
              {visible.length > limit && (
                <button className="more-original" onClick={() => show(limit + 70)}>
                  加载更多
                </button>
              )}
              {!visible.length && <div className="empty-note">{progress || '没有匹配的会话'}</div>}
            </div>
          </section>
          <section className="import-preview">
            {focus ? (
              <>
                <div className="preview-head">
                  <button onClick={() => focusOn(null)} className="return-list">
                    <ChevronLeft size={14} />
                    列表
                  </button>
                  <b className="truncate">{focus.title}</b>
                  {preview && <small>{preview.length} 条</small>}
                </div>
                {!preview ? (
                  <div className="mid-blank">
                    <LoaderCircle className="spin" />
                  </div>
                ) : (
                  <div className="preview-scroll">
                    {focus.single && <p>此活动没有会话标识，将单独导入。</p>}
                    {preview.length > 6 && !more && (
                      <button className="text-act" onClick={() => expand(true)}>
                        展开前面的 {preview.length - 6} 条消息
                      </button>
                    )}
                    {!preview.length && <p>没有可导入的文本</p>}
                    {preview.slice(more ? 0 : -6).map((m, i) => (
                      <div className="preview-message" key={i}>
                        <b>{m.user ? '我' : names[source]}</b>
                        <span>{m.text}</span>
                      </div>
                    ))}
                    {checked.length === 0 && !existing && (
                      <button
                        className="text-act return-list"
                        onClick={() => {
                          flip(focus)
                          focusOn(null)
                        }}
                      >
                        勾选并返回列表
                      </button>
                    )}
                  </div>
                )}
              </>
            ) : (
              <div className="mid-blank">
                <History size={29} />
                <b>选择会话预览</b>
                <span>点击标题可查看消息，勾选可批量导入。</span>
              </div>
            )}
          </section>
        </div>
      )}
      <div className="import-footer">
        <small>
          <ShieldCheck size={14} />
          只复制可见文本，原会话保持不变
        </small>
        <label>
          继续对话用
          <select disabled={writing} value={owner} onChange={(e) => setOwner(e.target.value)}>
            {roster()
              .filter((id) => provider(id) === source)
              .map((k) => (
                <option key={k} value={k}>
                  {names[k]}
                </option>
              ))}
          </select>
        </label>
        <button
          className="primary"
          disabled={!!progress || (!checked.length && !focus) || (!checked.length && preview?.length === 0)}
          onClick={perform}
        >
          {progress ? <LoaderCircle className="spin" size={15} /> : <ArrowDownToLine size={15} />}
          {writing
            ? progress
            : checked.length
              ? '导入 ' + checked.length + ' 个会话'
              : existing
                ? '打开已导入会话'
                : '导入当前会话'}
        </button>
      </div>
    </Modal>
  )
}
