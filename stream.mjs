import { readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createInterface } from 'node:readline'

// Inline only trusted local module imports. The remote Node process receives no files or keys.
export function bundle(file) {
  return readFileSync(new URL(file, import.meta.url), 'utf8').replace(
    /from '([.][/]\w+[.]mjs)'/g,
    (_, dep) =>
      "from 'data:text/javascript;base64," +
      Buffer.from(bundle(dep)).toString('base64') +
      "'",
  )
}
export function connect(host, receive) {
  const child = spawn(
    'ssh',
    [
      '-T',
      '-oBatchMode=yes',
      '-oForwardAgent=no',
      '-oStrictHostKeyChecking=yes',
      '-oConnectTimeout=5',
      '-oServerAliveInterval=15',
      '-oServerAliveCountMax=2',
      host.ssh,
      'cd ~/.local/share/lumen-tart/dashboard && DRIVER=' +
        host.driver +
        ' PATH=/opt/homebrew/bin:/usr/local/bin:/usr/bin:/bin node --input-type=module -',
    ],
    { stdio: ['pipe', 'pipe', 'ignore'] },
  )
  child.stdin.on('error', () => {})
  child.stdin.end(bundle('./probe.mjs'))
  let watchdog
  function reset() {
    clearTimeout(watchdog)
    watchdog = setTimeout(() => child.kill('SIGKILL'), 45000)
  }
  reset()
  createInterface({ input: child.stdout }).on('line', (line) => {
    let next
    try {
      next = JSON.parse(line)
    } catch {
      return
    }
    if (next.host?.driver !== host.driver || !next.github) return
    reset()
    receive(next)
  })
  child.on('error', (err) => console.error(host.name, err.code))
  child.once('close', () => {
    clearTimeout(watchdog)
    setTimeout(() => connect(host, receive), 5000)
  })
  return child
}
