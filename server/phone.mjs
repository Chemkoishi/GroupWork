function page(nonce, main, script = '') {
  return (
    '<!doctype html><html lang="zh-CN"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>合筌 · Gemini</title><style nonce="' +
    nonce +
    '">' +
    'body{background:#f5f8f7;margin:0;color:#213631;font:15px/1.65 system-ui,"Microsoft YaHei",sans-serif}main{max-width:530px;margin:7vh auto;padding:22px;background:white;border-radius:20px;box-shadow:0 7px 40px #143f300c}header{color:#13796c;font-size:17px;font-weight:700}h2{margin:22px 0 10px}small,p{color:#677671}a,button,textarea,input{box-sizing:border-box;padding:12px;font:inherit;font-size:16px;border-radius:11px;width:100%;border:1px solid #d2ded9;background:white;display:block;margin:10px 0}a,button{cursor:pointer;color:#136d61;text-decoration:none;text-align:center}button:disabled{opacity:.6}.go{background:#13796c;color:white;border:0}textarea{resize:vertical;min-height:114px}.status{margin:12px 0;color:#107969}strong{color:#117565}@media(max-width:600px){main{margin:12px;padding:20px}}[hidden]{display:none!important}</style>' +
    '<main><header>合筌 <span lang="en">GROUP WORK</span>　/　Gemini</header>' +
    main +
    '</main>' +
    (script ? '<script nonce="' + nonce + '">' + script + '</script>' : '') +
    '</html>'
  )
}
export const consentPage = (nonce, id, failed) =>
  page(
    nonce,
    '<h2>连接 Gemini 应用</h2><p>仅允许 Gemini 依据你提供的任务号读取一条问题并回传一次回答。不会授予访问其他会话、文件或桌面的权限。</p>' +
      '<p>Allow Gemini to fetch and answer a task by ticket. No access to other chats or files.</p>' +
      '<form action="/authorize" method="post"><input type="hidden" name="request" value="' +
      id +
      '"><label>在合筌的 Gemini 设置中生成一次性配对码<input required name="pair" autocomplete="off" placeholder="12 位配对码 · Pairing code" maxlength="20" autocapitalize="characters"></label>' +
      (failed ? '<p>配对码无效或已过期。请在合筌重新生成。</p>' : '') +
      '<button class="go">授权并返回 Google · Allow</button></form><small>如非本人操作，请关闭此页。配对码不要发给聊天机器人。</small>',
  )
export function taskPage(nonce) {
  return page(
    nonce,
    '<h2>单次任务</h2><div class="status" id="status">验证任务中…</div><section hidden id="body">' +
      '<label>本轮交给 Gemini 的内容<textarea id="question" readonly rows="6"></textarea></label>' +
      '<button id="copy" class="go">复制问题</button><button hidden id="command">复制 MCP 取件指令</button><a href="https://gemini.google.com/app" target="_blank" rel="noopener noreferrer">打开 Gemini ↗</a>' +
      '<p>把问题粘贴到 Gemini 网页或手机应用。若已经配对，也可粘贴取件指令，由 Gemini 工具回传。</p>' +
      '<label>粘贴 Gemini 的回答<textarea id="answer" maxlength="48000" placeholder="回传后将显示在电脑的当前会话里"></textarea></label><button class="go" id="submit">发回合筌</button><small>本链接仅对本次任务有效，请勿分享。</small></section>',
    '(' + phoneClient.toString() + ')()',
  )
}

function phoneClient() {
  const el = (id) => document.getElementById(id)
  const secret = location.hash.slice(1)
  const info = (text) => (el('status').textContent = text)
  const close = (text) => {
    el('body').hidden = true
    el('answer').value = ''
    el('question').value = ''
    history.replaceState(null, '', '/task')
    info(text)
  }
  const post = async (path, obj = {}) => {
    const r = await fetch('/task/' + path, {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + secret, 'Content-Type': 'application/json' },
      body: JSON.stringify(obj),
    })
    if (!r.ok) throw Error()
    return r.json()
  }
  const copy = async (text) => {
    try {
      await navigator.clipboard.writeText(text)
      info('已复制，请切换到 Gemini 粘贴发送。')
    } catch {
      el('question').value = text
      el('question').select()
      info('请长按选中的文字复制。')
    }
  }
  if (!secret) return close('请扫描电脑上本次任务的二维码。')
  post('read')
    .then((r) => {
      info('此任务请在 ' + new Date(r.expires).toLocaleTimeString() + ' 前完成。')
      el('body').hidden = false
      el('question').value = r.question
      el('copy').onclick = () => copy(r.question)
      if (r.command) {
        el('command').hidden = false
        el('command').onclick = () => copy(r.command)
      }
      el('submit').onclick = async () => {
        const answer = el('answer').value.trim()
        if (!answer) return info('请先粘贴回答。')
        el('submit').disabled = true
        try {
          await post('answer', { answer })
          close('回答已送达合筌。此链接已失效。')
        } catch {
          el('submit').disabled = false
          info('无法送达，请检查任务状态或网络。')
        }
        scrollTo(0, 0)
      }
    })
    .catch(() => close('任务不存在、已取消或已完成。'))
}
