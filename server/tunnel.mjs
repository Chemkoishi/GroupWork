import { createServer } from 'node:http'
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { existsSync } from 'node:fs'
import { setTimeout as delay } from 'node:timers/promises'
import { findBin } from './local.mjs'
const run = promisify(execFile)

export async function connectTunnel(serve, signal, failed = () => {}) {
  const providers = process.platform === 'win32' ? ['localhost.run', 'Cloudflare'] : ['Cloudflare']
  for (const service of providers) {
    signal.throwIfAborted()
    try {
      return await attempt(serve, signal, failed, service)
    } catch (e) {
      if (signal.aborted || service === providers.at(-1)) throw e
      await delay(1400, undefined, { signal })
    }
  }
}
async function attempt(serve, signal, failed, service) {
  const ssh = service === 'localhost.run'
  const bin = ssh ? join(process.env.SystemRoot, 'System32', 'OpenSSH', 'ssh.exe') : findBin('cloudflared')
  if (ssh && !existsSync(bin)) throw Error('本机没有 OpenSSH 客户端。')
  if (!bin) throw Error('未找到 cloudflared，请在合筌目录运行 win/install-cloudflared.ps1。')
  signal.throwIfAborted()
  const sock = createServer((req, res) => {
    res.on('error', () => {})
    if (!url) {
      res.writeHead(503)
      return res.end()
    }
    Promise.resolve()
      .then(() => serve(req, res, url))
      .catch(() => {
        if (!res.headersSent) res.writeHead(400)
        res.end()
      })
  })
  let url = '',
    proc,
    alive = false,
    up = false,
    buffer = '',
    problem = '',
    closed = false
  sock.maxConnections = 50
  sock.requestTimeout = 15000
  sock.headersTimeout = 10000
  sock.keepAliveTimeout = 3000
  const close = () => {
    if (closed) return
    closed = true
    if (proc?.pid && proc.exitCode === null) proc.kill()
    sock.close()
    sock.closeAllConnections()
  }
  try {
    await new Promise((resolve, reject) => {
      sock.once('error', reject)
      sock.listen(0, '127.0.0.1', resolve)
    })
    const address = 'http://127.0.0.1:' + sock.address().port
    signal.throwIfAborted()
    signal.addEventListener('abort', close, { once: true })
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([n]) =>
        /^(windir|systemroot|localappdata|appdata|temp|tmp|PATH|home|userprofile|PROGRAMFILES|PROGRAMDATA|COMSPEC|HTTPS_PROXY|HTTP_PROXY|NO_PROXY)$/i.test(
          n,
        ),
      ),
    )
    const args = ssh
      ? [
          '-F',
          'NUL',
          '-T',
          '-o',
          'BatchMode=yes',
          '-o',
          'UserKnownHostsFile=localhost-run.keys',
          '-o',
          'GlobalKnownHostsFile=NUL',
          '-o',
          'StrictHostKeyChecking=yes',
          '-o',
          'HostKeyAlgorithms=ssh-ed25519',
          '-o',
          'IdentitiesOnly=yes',
          '-o',
          'IdentityAgent=none',
          '-o',
          'PubkeyAuthentication=no',
          '-o',
          'PasswordAuthentication=no',
          '-o',
          'ServerAliveInterval=25',
          '-o',
          'ServerAliveCountMax=3',
          '-o',
          'ConnectTimeout=12',
          '-o',
          'ExitOnForwardFailure=yes',
          '-R',
          '80:127.0.0.1:' + sock.address().port,
          'nokey@localhost.run',
          '--',
          '--output',
          'json',
        ]
      : ['tunnel', '--no-autoupdate', '--url', address]
    proc = spawn(bin, args, {
      cwd: fileURLToPath(new URL('.', import.meta.url)),
      shell: false,
      windowsHide: true,
      env,
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    const receive = (data) => {
      buffer = (buffer + data).slice(-5200)
      if (ssh) {
        const matches = [
          ...buffer.matchAll(
            /"subject"\s*:\s*"([a-z0-9-]+(?:\.[a-z0-9-]+){0,2}\.(?:lhr\.life|localhost\.run))"/gi,
          ),
        ]
        const host = matches.at(-1)?.[1]
        if (host) {
          if (url && url !== 'https://' + host) {
            close()
            if (alive) failed('临时域名已轮换，请重新开启通道。')
            return
          }
          url = 'https://' + host
          up = true
        }
        return
      }
      if (!url) url = buffer.match(/https:\/\/[a-z0-9-]+\.trycloudflare\.com(?=\s|['"|])/i)?.[0] || ''
      if (/Registered tunnel connection|Connection .* registered/i.test(buffer)) up = true
      if (/failed to dial|connection refused|i\/o timeout/i.test(buffer))
        problem = '无法连接 Cloudflare 的隧道服务，请检查网络是否允许出站 TCP 7844。'
      if (/\b429\b|rate limit/i.test(buffer)) problem = 'Cloudflare 暂时限流，请稍后再试。'
    }
    proc.stdout.setEncoding('utf8').on('data', receive)
    proc.stderr.setEncoding('utf8').on('data', receive)
    proc.once('error', () => {
      problem = '无法启动 ' + service + '。'
    })
    proc.once('exit', () => {
      if (!closed && alive) {
        close()
        failed('临时隧道已断开，请重新开启。')
      }
    })
    const end = Date.now() + 38000
    while (Date.now() < end && proc.exitCode === null && !closed) {
      signal.throwIfAborted()
      if (url && up) {
        try {
          const endpoint = url + '/.well-known/oauth-protected-resource/mcp'
          const ok = await Promise.any([
            fetch(endpoint, {
              headers: { Accept: 'application/json' },
              signal: AbortSignal.any([signal, AbortSignal.timeout(6500)]),
              redirect: 'error',
            }).then((r) => r.json()),
            run(
              process.platform === 'win32' ? join(process.env.SystemRoot, 'System32', 'curl.exe') : 'curl',
              ['--disable', '-fsS', '-H', 'Accept: application/json', '--max-time', '8', endpoint],
              { signal, windowsHide: true, timeout: 9000, maxBuffer: 16384 },
            ).then((r) => JSON.parse(r.stdout)),
          ])
          if (!closed && ok.resource === url + '/mcp') {
            alive = true
            return { url, close, service }
          }
        } catch {}
      }
      await delay(1000, undefined, { signal })
    }
    throw Error(
      problem ||
        (up
          ? '隧道外部地址未通过可达性验证，请稍后重试。'
          : '未能建立 ' + service + ' 临时隧道，请稍后重试。'),
    )
  } catch (e) {
    close()
    throw e
  }
}
