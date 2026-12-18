import { readdirSync, readFileSync, writeFileSync } from 'node:fs'
const pkgs = JSON.parse(readFileSync('package-lock.json')).packages
let notices = [
  'GROUP WORK 0.9.0 – Third party notices\n\nProduct names and logos are trademarks of their respective owners.\nThe OpenAI, Google and Cloudflare command line tools are external dependencies, not bundled in this package.',
  '@lobehub/icons-static-svg (OpenAI, Codex, Gemini, Antigravity) · https://github.com/lobehub/lobe-icons\n\n' +
    readFileSync('win/lobe-license.txt', 'utf8'),
]
for (const [folder, pkg] of Object.entries(pkgs)) {
  if (!folder || pkg.dev) continue
  const license = readdirSync(folder).find((n) => /^licen[cs]e|^copying/i.test(n))
  if (!license) throw new Error('Missing license: ' + folder)
  notices.push(
    folder.slice(folder.lastIndexOf('node_modules/') + 13) +
      ' ' +
      pkg.version +
      '\n\n' +
      readFileSync(folder + '/' + license, 'utf8'),
  )
}
writeFileSync('THIRD-PARTY.txt', notices.join('\n\n----------------------------------------\n\n'))
