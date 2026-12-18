import { useEffect, useState } from 'react'
import QRCode from 'qrcode'
import {
  ArrowUpRight,
  Clipboard,
  Check,
  Smartphone,
  Monitor,
  LoaderCircle,
  KeyRound,
  ScanLine,
  Cloud,
  Copy,
  Send,
  ShieldCheck,
  Unplug,
} from 'lucide-react'
import { api, stamp } from './client.js'

function CopyBtn({ value, label }) {
  const [msg, set] = useState('')
  return (
    <button
      className="secondary mini"
      onClick={async () => {
        try {
          await navigator.clipboard.writeText(value)
          set('已复制')
        } catch {
          set('复制失败，请手动选择')
        }
        setTimeout(() => set(''), 2000)
      }}
    >
      {msg ? <Check size={14} /> : <Copy size={14} />}
      {msg || label}
    </button>
  )
}
const Link = ({ url, children }) => (
  <a href={url} target="_blank" rel="noreferrer noopener">
    {children}
    <ArrowUpRight size={14} />
  </a>
)
export function RelayPanel({ s, execute, busy, change, draft }) {
  const bus = s.relay
  const [pair, set] = useState(null),
    [error, warn] = useState('')
  const create = async () => {
    try {
      set(await api('relay-pair'))
      warn('')
    } catch (e) {
      warn(e.message)
    }
  }
  return (
    <div className="relay-panel">
      <div className="line relay-title">
        <img src="/gemini.svg" width="23" alt="" />
        <b>Gemini 网页与手机</b>
        <span className={'badge ' + (bus.url ? 'online' : '')}>
          {bus.paired ? 'MCP 已配对' : bus.url ? '通道已开' : bus.starting ? '正在连接' : '本机交接'}
        </span>
      </div>
      <p>
        点名 @Gemini 后，在网页或手机应用发起对话。两端按同一 Gemini 应用账号使用额度，独立于 Antigravity。
      </p>
      <div className="mcp-box">
        <div className="line">
          <ShieldCheck size={17} />
          <b>临时 HTTPS 通道</b>
          {bus.url ? (
            <button className="link" onClick={() => execute('relay-close')}>
              关闭通道
            </button>
          ) : (
            <button className="link" disabled={busy || bus.starting} onClick={() => execute('relay-open')}>
              {busy || bus.starting ? '启动中…' : '开启 2 小时'}
            </button>
          )}
        </div>
        {!bus.url && bus.starting && (
          <p>
            正在验证临时地址，先尝试 localhost.run，再尝试 Cloudflare。
            <button className="link" onClick={() => execute('relay-close')}>
              取消连接
            </button>
          </p>
        )}
        {bus.url ? (
          <>
            <p>
              {bus.service} · 最晚 {stamp(bus.expires)} 关闭。只收发指定任务，临时域名可能提前轮换。
            </p>
            <div className="endpoint">
              <input
                aria-label="MCP 地址"
                readOnly
                value={bus.url + '/mcp'}
                onClick={(e) => e.target.select()}
              />
              <CopyBtn value={bus.url + '/mcp'} label="复制地址" />
            </div>
            <details open={!bus.paired}>
              <summary>配对 Gemini 自定义应用</summary>
              <p>
                在 <Link url="https://gemini.google.com/apps">Gemini Connected Apps</Link> 的 Custom apps
                中添加上方 MCP 地址，使用自动注册。跳转到授权页后输入此处生成的配对码。
              </p>
              <div className="line">
                {bus.paired ? (
                  <button className="secondary mini" onClick={() => execute('relay-revoke')}>
                    <Unplug size={14} />
                    撤销配对
                  </button>
                ) : (
                  <>
                    <button className="secondary mini" onClick={create}>
                      <KeyRound size={14} />
                      {pair ? '重新生成' : '生成配对码'}
                    </button>
                    {pair?.expires > Date.now() && (
                      <>
                        <code className="pair">{pair.value}</code>
                        <CopyBtn value={pair.value} label="复制" />
                      </>
                    )}
                  </>
                )}
              </div>
              {!bus.paired && (
                <small>
                  {pair ? '配对码 10 分钟有效，只填入授权页。' : '部分地区或账号没有此入口，可直接扫码交接。'}
                </small>
              )}
            </details>
          </>
        ) : (
          <p>
            开启后可扫码在手机上领取任务、回传答案。也可在 Google 支持的账号上配对
            MCP。无需开放本机桌面和项目目录。
          </p>
        )}
        {(error || bus.problem) && <p className="warning">{error || bus.problem}</p>}
      </div>
      <label className="tick">
        <input
          type="checkbox"
          checked={!!draft.includeGemini}
          onChange={(e) => change({ includeGemini: e.target.checked })}
        />
        参与「所有人」群发，每次需在 Gemini 端发起
      </label>
      <label className="tick">
        <input
          type="checkbox"
          checked={!!draft.appContext}
          onChange={(e) => change({ appContext: e.target.checked })}
        />
        附带近期对话和会话记忆
      </label>
      <p className="fine">
        默认只发送角色说明、本轮问题和本轮文本附件。接力还会包含本轮前面的回答。请勿分享任务链接和二维码。
      </p>
      <Link url="https://gemini.google.com/app">打开 Gemini 网页</Link>
    </div>
  )
}
export function Takeover({ job, s, connect }) {
  const [data, set] = useState(null),
    [mode, tab] = useState('web'),
    [qr, image] = useState(''),
    [text, fill] = useState(''),
    [error, warn] = useState('')
  useEffect(() => {
    let active = true
    api('relay-task', { job })
      .then(async (r) => {
        if (!active) return
        set(r)
        if (r.link) {
          const src = await QRCode.toDataURL(r.link, { width: 196, margin: 2, color: { dark: '#14342d' } })
          if (active) image(src)
        } else image('')
      })
      .catch((e) => {
        if (active) warn(e.message)
      })
    return () => {
      active = false
    }
  }, [job, s.relay.url, s.relay.paired])
  if (!data) return <small>{error || '生成交接任务…'}</small>
  return (
    <section className="takeover">
      <div className="relay-switch">
        <button className={mode === 'web' ? 'active' : ''} onClick={() => tab('web')}>
          <Monitor size={14} />
          网页版
        </button>
        <button className={mode === 'phone' ? 'active' : ''} onClick={() => tab('phone')}>
          <Smartphone size={14} />
          手机扫码
        </button>
        <button className={mode === 'mcp' ? 'active' : ''} onClick={() => tab('mcp')}>
          MCP 回传
        </button>
        <small>{stamp(data.deadline)} 到期</small>
      </div>
      {mode === 'web' && (
        <>
          <div className="line">
            <CopyBtn value={data.content} label="复制问题" />
            <Link url="https://gemini.google.com/app">打开 Gemini</Link>
          </div>
          <details>
            <summary>查看本轮交接内容</summary>
            <pre>{data.content}</pre>
          </details>
          <textarea
            aria-label="粘贴 Gemini 回答"
            className="field"
            rows={3}
            value={text}
            maxLength={48000}
            placeholder="把问题粘贴到 Gemini 发送，再把回答粘贴到这里…"
            onChange={(e) => fill(e.target.value)}
          />
          <button
            className="primary mini"
            disabled={!text.trim()}
            onClick={() => api('relay-answer', { job, answer: text }).catch((e) => warn(e.message))}
          >
            <Send size={14} />
            回填到对话
          </button>
        </>
      )}
      {mode === 'phone' &&
        (qr && data.link ? (
          <div className="phone-row">
            <img src={qr} alt="单次任务二维码" />
            <div>
              <strong>用手机相机扫码领取</strong>
              <p>复制到 Gemini 手机应用，回答后回到手机交接页粘贴并提交。合筌会在这里显示回答。</p>
              <small>仅限本题，提交一次后失效。请勿分享二维码。</small>
            </div>
          </div>
        ) : (
          <p>
            扫码需要开启临时 HTTPS 通道。
            <button className="link" onClick={() => connect('gemini')}>
              前往设置
            </button>
          </p>
        ))}
      {mode === 'mcp' &&
        (s.relay.paired ? (
          <>
            <p>将取件指令粘贴到已配对的 Gemini 网页或手机应用，允许它调用 GROUP WORK 的取件与回传工具。</p>
            <div className="line">
              <CopyBtn value={data.instruction} label="复制取件指令" />
              <Link url="https://gemini.google.com/app">打开 Gemini</Link>
            </div>
          </>
        ) : (
          <p>
            需先在 Google 的 Custom apps 中配对。
            <button className="link" onClick={() => connect('gemini')}>
              设置 MCP
            </button>
          </p>
        ))}
      {error && <p className="warning">{error}</p>}
    </section>
  )
}
