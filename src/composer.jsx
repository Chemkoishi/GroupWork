import { useEffect, useRef, useState } from 'react'
import {
  ChevronDown,
  ArrowUp,
  Square,
  AtSign,
  Paperclip,
  FolderOpen,
  FileText,
  UsersRound,
  X,
  Check,
  GitFork,
  ArrowRightLeft,
  LockKeyhole,
  PenLine,
  Waypoints,
  Split,
  ShieldCheck,
  ArrowRight,
  Link2,
  MessagesSquare,
  ChevronsRight,
  Columns2,
} from 'lucide-react'
import { Logo, Btn, Anchor } from './views.jsx'
import { people, names, mentions, provider, parseMentions, roster } from '../shared.mjs'
import { ready, status, useURL } from './client.js'

export function Composer({ room, s, draft, setDraft, send, stop, notify, busy, connect, area, auto }) {
  const { text = '', target = '', mode = 'parallel', file, write = false } = draft
  const [menu, show] = useState(''),
    box = useRef(),
    picker = useRef()
  const { members, dm } = room
  const tagged = dm ? [] : mentions(text, members)
  const chosen = dm ? members : tagged.length ? tagged : members.includes(target) ? [target] : members
  const plan = chosen.some((id) => provider(id) === 'chat') && s.cfg.chatMode === 'plan' && s.chat.plan
  const canEdit = s.cfg.workspace && chosen.length === 1 && provider(chosen[0]) === 'codex'
  const relay = mode === 'relay'
  useEffect(() => {
    const close = (e) => {
      if (!box.current.contains(e.target)) show('')
    }
    document.addEventListener('pointerdown', close)
    return () => document.removeEventListener('pointerdown', close)
  }, [])
  useEffect(() => {
    const el = area.current
    el.style.height = '0px'
    el.style.height = Math.min(el.scrollHeight, 170) + 'px'
  }, [text])
  function select(id) {
    const stripped = tagged.length ? parseMentions(text, members, true) : text
    setDraft({ target: id, text: stripped, write: false })
    area.current.focus()
    show('')
  }
  function mention(id) {
    const p = area.current.selectionStart,
      head = text.slice(0, p).replace(/@[\w]*$/, '')
    const prefix = head + (!head || /\s$/.test(head) ? '' : ' ') + '@' + names[id] + ' '
    setDraft({ target: '', text: prefix + text.slice(p), write: false })
    show('')
    requestAnimationFrame(() => {
      area.current.focus()
      area.current.setSelectionRange(prefix.length, prefix.length)
    })
  }
  function submit() {
    if (busy || !text.trim()) return
    show('')
    const auto =
      !dm && ((!target && !tagged.length) || /(?:^|[^\w@])@(?:all|所有人|全体成员)(?!\w)/i.test(text))
    if (
      !dm &&
      mentions(text, [...new Set([...members, ...roster(room.id)])]).some((id) => !members.includes(id)) &&
      !/@(all|所有人|全体成员)/i.test(text)
    )
      return notify('点名的成员尚未加入当前群，请先在群聊设置中添加。')
    const targets = auto
      ? chosen.filter(
          (id) => ready(s, id) && (provider(id) !== 'gemini' || s.cfg.includeGemini || members.length === 1),
        )
      : chosen
    const offline = chosen.filter((id) => !ready(s, id))
    if (!targets.length && !offline.length)
      return notify('请直接选择 Gemini 应用成员，或在设置中开启参与群发。')
    if (!targets.length || (!auto && offline.length)) {
      notify('请先连接 ' + names[offline[0]])
      connect(offline[0])
      return
    }
    if (auto && targets.length < chosen.length)
      notify('本轮发送给 ' + targets.map((id) => names[id]).join('、') + '。')
    send({ text: text.trim(), file, mode, targets, write: !!(write && canEdit) })
    setDraft({ text: '', file: undefined, write: false })
    area.current.focus()
  }
  async function attach(f) {
    if (!f) return
    if (f.size > 160000) return notify('请选择 160 KB 以内的文本文件。')
    const content = await f.text()
    if (content.includes('\0') || content.match(/\ufffd/g)?.length > 6)
      return notify('请使用 UTF-8 文本或代码文件。')
    if (content.length > 45000) return notify('附件最多支持 45000 个字符。')
    setDraft({ file: { name: f.name, text: content } })
  }
  return (
    <div className="composer-wrap" ref={box}>
      <div className="composer-head">
        {!dm ? (
          <div className="targets">
            <button
              className={!tagged.length && !members.includes(target) ? 'picked' : ''}
              onClick={() => select('')}
              title="发送给本群所有已连接成员。Gemini 应用默认按点名交接。"
            >
              <UsersRound size={15} />
              所有人
            </button>
            {members.map((id) => (
              <button
                key={id}
                title={names[id] + ' · ' + status(s, id)}
                className={(tagged.length ? tagged.includes(id) : target === id) ? 'picked' : ''}
                onClick={() => select(id)}
              >
                <Logo id={id} size={provider(id) === 'codex' ? 20 : 15} />
                {names[id]}
                {!ready(s, id) && <i />}
                {provider(id) === 'gemini' && !s.cfg.includeGemini && <small>点名</small>}
              </button>
            ))}
          </div>
        ) : (
          <div className="private">
            <LockKeyhole size={14} />
            {room.groupId
              ? '仅发送给 ' + names[members[0]] + ' · 不自动发到群里'
              : '单独发送给 ' + room.title}
          </div>
        )}
        {!dm && (
          <div className="mode">
            <button onClick={() => show(menu === 'mode' ? '' : 'mode')}>
              {relay ? <ChevronsRight size={16} /> : <Columns2 size={15} />}
              <span>{relay ? '依次接力' : '并行回复'}</span>
              <ChevronDown size={14} />
            </button>
            {menu === 'mode' && (
              <div className="popup mode-list">
                {['parallel', 'relay'].map((m, i) => (
                  <button
                    key={m}
                    onClick={() => {
                      show('')
                      setDraft({ mode: m })
                    }}
                  >
                    <div>
                      <b>{i ? '依次接力' : '并行回复'}</b>
                      <small>{i ? '后一位能看到本轮之前的回答' : '同时提问，各成员独立回答'}</small>
                    </div>
                    {mode === m && <Check />}
                  </button>
                ))}
                <button
                  onClick={() => {
                    show('')
                    auto(false)
                  }}
                >
                  <div>
                    <b>自动协作</b>
                    <small>拆解、执行、独立评审与验收</small>
                  </div>
                </button>
                <button
                  onClick={() => {
                    show('')
                    auto(true)
                  }}
                >
                  <div>
                    <b>长期目标</b>
                    <small>总控验收后逐轮推进</small>
                  </div>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
      <div
        className="composer"
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault()
          attach(e.dataTransfer.files[0])
        }}
      >
        {file && (
          <div className="attached">
            <FileText size={15} />
            {file.name}
            <Btn title="移除附件" onClick={() => setDraft({ file: null })}>
              <X />
            </Btn>
          </div>
        )}
        <textarea
          ref={area}
          rows={1}
          maxLength={24000}
          value={text}
          placeholder={dm ? '给 ' + room.title + ' 发消息…' : '发送群消息，输入 @ 提及成员…'}
          aria-label="输入消息"
          onChange={(e) => {
            setDraft({ text: e.target.value })
            show(!dm && /(?:^|\s)@$/.test(e.target.value.slice(0, e.target.selectionStart)) ? 'at' : '')
          }}
          onKeyDown={(e) => {
            if (e.nativeEvent.isComposing || e.keyCode === 229) return
            if (e.key === 'Enter' && !e.shiftKey) {
              e.preventDefault()
              submit()
            }
            if (e.key === 'Escape') show('')
          }}
        />
        <div className="composer-bar">
          <input
            type="file"
            hidden
            ref={picker}
            onChange={(e) => {
              attach(e.target.files[0])
              e.target.value = ''
            }}
          />
          <Btn title="添加文本或代码文件" onClick={() => picker.current.click()}>
            <Paperclip />
          </Btn>
          {!dm && (
            <Btn title="提及成员" onClick={() => show(menu === 'at' ? '' : 'at')}>
              <AtSign />
            </Btn>
          )}
          {menu === 'at' && (
            <div className="popup at-list">
              {members.map((id) => (
                <button key={id} onClick={() => mention(id)}>
                  <Logo id={id} size={18} />
                  {names[id]}
                  <small>{people[id].title}</small>
                </button>
              ))}
            </div>
          )}
          <span className="divider" />
          <button
            className="folder"
            title={s.cfg.workspace || '未选择项目目录'}
            onClick={() => connect('local')}
          >
            <FolderOpen size={16} />
            <span>{s.cfg.workspace?.split(/[\\/]/).pop() || '选择项目'}</span>
            <ChevronDown size={13} />
          </button>
          {canEdit && (
            <button
              className={'edit-once ' + (write ? 'armed' : '')}
              title="仅对单独指定的 Codex 允许本轮写入所选项目"
              onClick={() => setDraft({ write: !write })}
            >
              {write ? <PenLine size={14} /> : <ShieldCheck size={14} />}
              {write ? '允许本轮编辑' : '只读'}
            </button>
          )}
          <button
            className={'send ' + (busy ? 'stop' : '')}
            aria-label={busy ? '停止生成' : '发送消息'}
            title={busy ? '停止生成' : '发送消息 (Enter)'}
            onClick={busy ? stop : submit}
            disabled={!busy && !text.trim()}
          >
            {busy ? <Square size={15} fill="currentColor" /> : <ArrowUp size={21} strokeWidth={2.3} />}
          </button>
        </div>
      </div>
      <div className="below">
        {plan ? (
          <span>
            使用 ChatGPT 套餐 · <Anchor url={useURL}>管理用量</Anchor>
          </span>
        ) : (
          <span>
            {chosen.every((id) => provider(id) === 'gemini')
              ? '发送后在 Gemini 网页或手机应用继续'
              : chosen.some((id) => provider(id) === 'chat') && s.cfg.chatMode === 'api' && s.chat.apiKey
                ? 'ChatGPT 使用 API 余额'
                : 'Enter 发送 · Shift + Enter 换行'}
          </span>
        )}
      </div>
    </div>
  )
}
