import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, readdirSync, statSync } from 'node:fs'
import { join, delimiter, isAbsolute, basename } from 'node:path'
import { homedir } from 'node:os'
import { data, windows, psExe, emptyRoot, legacyDir, option } from './storage.mjs'

const call = promisify(execFile)
const local = process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
const winRoot = process.env.SystemRoot || 'C:\\Windows'
export const env = () =>
  Object.fromEntries(
    Object.entries(process.env).filter(
      ([key]) =>
        !/^(OPENAI_API_KEY|GOOGLE_API_KEY|GEMINI_API_KEY|ANTHROPIC_API_KEY|(?:GROUPWORK|TONGXI)_.*|CODEX_(?!HOME$|API_KEY$).*|.*_AUTH_TOKEN|.*_SECRET)$/i.test(
          key,
        ),
    ),
  )
let chosenBins = {}
export function configureTools(paths = {}) {
  chosenBins = { ...paths }
}
export function localFile(path) {
  if (!path || typeof path !== 'string' || !isAbsolute(path) || /^[/\\]{2}/.test(path)) return false
  try {
    return statSync(path).isFile()
  } catch {
    return false
  }
}
export function validWorkspace(value) {
  if (!value || typeof value !== 'string' || !isAbsolute(value)) return false
  try {
    return statSync(value).isDirectory()
  } catch {
    return false
  }
}
export function findBin(kind) {
  if (!['codex', 'agy', 'cloudflared'].includes(kind)) return
  const exe = kind + (windows ? '.exe' : '')
  const candidates = [
    chosenBins[kind],
    option(kind.toUpperCase() + '_BIN'),
    join(local, 'GroupWork', 'bin', exe),
    join(data, 'bin', exe),
    join(legacyDir, 'bin', exe),
    join(local, kind, 'bin', exe),
    join(homedir(), '.local', 'bin', exe),
    join(homedir(), 'bin', exe),
  ]
  const dirs = (process.env.PATH || '')
    .split(delimiter)
    .map((d) => d.trim().replace(/^"|"$/g, ''))
    .filter((d) => isAbsolute(d))
  candidates.push(...dirs.map((dir) => join(dir, exe)))
  if (windows) {
    candidates.push(
      join(local, 'Microsoft', 'WinGet', 'Links', exe),
      join(homedir(), 'scoop', 'shims', exe),
      join(local, 'Programs', kind, 'bin', exe),
    )
  }
  if (windows && kind === 'codex') {
    const runtime = process.env.CODEX_APP_RUNTIME_CLI_PATH
    if (runtime && basename(runtime).toLowerCase() === 'codex.exe') candidates.push(runtime)
    const root = join(local, 'OpenAI', 'Codex', 'bin')
    try {
      candidates.push(
        ...readdirSync(root)
          .map((p) => join(root, p, exe))
          .filter((f) => existsSync(f))
          .sort((a, b) => statSync(b).mtimeMs - statSync(a).mtimeMs),
      )
    } catch {}
    const arch = process.env.PROCESSOR_ARCHITECTURE === 'ARM64' || process.arch === 'arm64' ? 'arm64' : 'x64'
    const platform = (arch === 'x64' ? 'x86_64' : 'aarch64') + '-pc-windows-msvc'
    for (const dir of [join(process.env.APPDATA || '', 'npm'), process.env.npm_config_prefix, ...dirs].filter(
      Boolean,
    )) {
      const pkg = join(dir, 'node_modules', '@openai', 'codex')
      candidates.push(
        join(pkg, 'node_modules', '@openai', 'codex-win32-' + arch, 'vendor', platform, 'codex', exe),
        join(pkg, 'vendor', platform, 'codex', exe),
      )
    }
  }
  return candidates.find(localFile)
}
export async function pickTool(kind) {
  if (!windows || !['codex', 'agy', 'cloudflared'].includes(kind)) throw Error('不能选择此工具。')
  const exe = kind + '.exe'
  const cmd =
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $f=New-Object System.Windows.Forms.OpenFileDialog; $f.Filter='" +
    exe +
    '|' +
    exe +
    "'; $f.Title='GROUP WORK - " +
    exe +
    "'; $w=New-Object System.Windows.Forms.Form; $w.TopMost=$true; if($f.ShowDialog($w) -eq 'OK'){[Console]::Write($f.FileName)}"
  const file = await query(psExe, ['-NoProfile', '-STA', '-Command', cmd], 180000)
  if (!file) return
  if (basename(file).toLowerCase() !== exe || !localFile(file)) throw Error('请选择本机的 ' + exe + '。')
  return file
}
export async function query(bin, args, timeout = 8000) {
  const result = await call(bin, args, {
    timeout,
    windowsHide: true,
    env: env(),
    encoding: 'utf8',
    cwd: emptyRoot,
    maxBuffer: 1024 * 1024,
  })
  return (result.stdout || result.stderr || '').trim().replace(/\u001b\[[0-9;]*m/g, '')
}
export function external(url, app = false) {
  if (!windows) {
    spawn(process.platform === 'darwin' ? 'open' : 'xdg-open', [url], {
      stdio: 'ignore',
      detached: true,
    }).unref()
    return
  }
  const edge = [process.env['ProgramFiles(x86)'], process.env.ProgramFiles]
    .filter(Boolean)
    .map((x) => join(x, 'Microsoft', 'Edge', 'Application', 'msedge.exe'))
    .find((f) => existsSync(f))
  const child =
    app && edge
      ? spawn(edge, ['--app=' + url, '--window-size=1280,860'], {
          detached: true,
          stdio: 'ignore',
          windowsHide: false,
        })
      : spawn(join(winRoot, 'System32', 'rundll32.exe'), ['url.dll,FileProtocolHandler', url], {
          detached: true,
          stdio: 'ignore',
          windowsHide: true,
        })
  child.unref()
}
export async function folder() {
  if (!windows) throw Error('请使用 GROUPWORK_WORKSPACE 环境变量指定项目目录。')
  const cmd =
    "[Console]::OutputEncoding=[Text.Encoding]::UTF8; Add-Type -AssemblyName System.Windows.Forms; $f=New-Object System.Windows.Forms.FolderBrowserDialog; $f.Description='GROUP WORK - Select a project folder'; $w=New-Object System.Windows.Forms.Form; $w.TopMost=$true; if($f.ShowDialog($w) -eq 'OK'){[Console]::Write($f.SelectedPath)}"
  return query(psExe, ['-NoProfile', '-STA', '-Command', cmd], 240000)
}
export function loginCli(id) {
  if (!windows) throw Error('请在终端运行 ' + (id === 'agy' ? 'agy' : 'codex login'))
  const bin = findBin(id)
  if (!bin) throw Error('未找到命令行程序。')
  // Only fixed platform executables and fixed commands are launched. The user signs in in their own terminal.
  const command = '& $env:GROUPWORK_EXE login'
  const child = spawn(psExe, ['-NoProfile', '-NoExit', '-Command', command], {
    cwd: emptyRoot,
    env: { ...env(), GROUPWORK_EXE: bin },
    detached: true,
    stdio: 'ignore',
    windowsHide: false,
  })
  child.unref()
}
export function terminate(child) {
  if (!child.pid || child.exitCode !== null) return
  if (windows)
    execFile(
      join(winRoot, 'System32', 'taskkill.exe'),
      ['/PID', String(child.pid), '/T', '/F'],
      { windowsHide: true },
      () => {
        if (child.exitCode === null) child.kill()
      },
    )
  else child.kill('SIGTERM')
}
export async function streams(bin, args, cwd, stdin, signal, handle) {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, {
      env: env(),
      cwd,
      windowsHide: true,
      shell: false,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    let stderr = '',
      buffer = '',
      issue
    const abort = () => terminate(child)
    signal.addEventListener('abort', abort, { once: true })
    child.stdin.on('error', () => {})
    child.stderr.setEncoding('utf8').on('data', (s) => {
      stderr = (stderr + s).slice(-2400)
    })
    const parse = (line) => {
      if (!line || issue) return
      let event
      try {
        event = JSON.parse(line)
      } catch {
        return
      }
      try {
        handle(event)
      } catch (e) {
        issue = e
        abort()
      }
    }
    child.stdout.setEncoding('utf8').on('data', (s) => {
      const parts = (buffer + s).split('\n')
      buffer = parts.pop()
      for (const line of parts) parse(line)
    })
    child.on('error', reject)
    child.once('close', (code) => {
      signal.removeEventListener('abort', abort)
      parse(buffer)
      if (signal.aborted) reject(Error('已停止'))
      else if (issue) reject(issue)
      else if (code !== 0) {
        const error = stderr.split(/\r?\n/).filter(Boolean).slice(-3).join(' ')
        reject(
          Error(
            /authentica|logged in|sign in|login required|unauthorized/i.test(stderr)
              ? '尚未登录或授权已失效。请在连接设置中重新登录。'
              : error || '命令行未正常结束（' + code + '）',
          ),
        )
      } else resolve()
    })
    child.stdin.end(stdin, 'utf8')
  })
}
