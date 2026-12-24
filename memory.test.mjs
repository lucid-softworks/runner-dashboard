import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import assert from 'node:assert/strict'
import { execFile, spawn } from 'node:child_process'
import { promisify } from 'node:util'
import { readFile, writeFile, mkdtemp, rm } from 'node:fs/promises'
import { fusionUsage, parseGuest, macSample } from './memory.mjs'
const exec = promisify(execFile)
test('Fusion uses guestVar without credentials and rejects stale or malformed measurements', async () => {
  const now = Date.now(),
    ts = Math.floor(now / 1000)
  const path = '/VM Store/slot.vmx'
  const result = await fusionUsage(
    'vmrun',
    path,
    'macOS',
    async (cmd, args, options) => {
      assert.equal(cmd, 'vmrun')
      assert.deepEqual(args, [
        '-T',
        'fusion',
        'readVariable',
        path,
        'guestVar',
        'runnerMetrics',
      ])
      assert.equal(options.maxBuffer, 1024)
      return { stdout: ts + ':800:121:0:2\n' }
    },
  )
  assert.deepEqual(result, { rss: 800, cpu: 121, swap: 0, level: 2 })
  for (const bad of [
    'idle',
    ts + ':1:2:3:9',
    ts + ':1:2:3:1<script>',
    ts + ':1234567:2:3:1',
    ts - 16 + ':1:2:3:1',
    ts + 30 + ':1:2:3:1',
  ])
    assert.equal(parseGuest(bad, 'macOS', now), null)
  assert.equal(parseGuest(ts + ':100:10:0:10001', 'Linux', now), null)
  assert.equal(parseGuest(ts + ':100:10:0:-', 'Linux', now).psi, null)
  assert.equal(
    await fusionUsage('vmrun', path, 'Linux', async () => {
      throw Error('Tools missing')
    }),
    null,
  )
})
test('guest publisher embeds the Tart macOS sampler', async () => {
  await exec('bash', ['-n', 'guest.sh'])
  assert.ok((await readFile('guest.sh', 'utf8')).includes(macSample))
})
test(
  'Linux reads real process RSS, CPU and swap without a hypervisor',
  { skip: process.platform !== 'linux' },
  async () => {
    const dir = await mkdtemp(join(tmpdir(), 'guest-rpc-'))
    const child = spawn('bash', [
      '-c',
      'echo -n Runner.Worker > /proc/self/comm; read -r -t 10 line',
    ])
    try {
      const { stdout } = await exec('bash', ['guest.sh', '--sample'], {
        timeout: 5000,
      })
      const sample = parseGuest(
        Math.floor(Date.now() / 1000) +
          ':' +
          stdout.trim().split('\n').join(':'),
        'Linux',
      )
      assert.ok(sample.rss > 0)
      assert.ok(sample.cpu >= 0 && sample.swap >= 0)
      await writeFile(
        join(dir, 'vmware-rpctool'),
        '#!/usr/bin/env bash\necho "$1"\n',
        { mode: 0o700 },
      )
      const reply = await exec('bash', ['guest.sh', '--once'], {
        timeout: 5000,
        env: { ...process.env, PATH: dir + ':' + process.env.PATH },
      })
      const prefix = 'info-set guestinfo.runnerMetrics '
      assert.ok(reply.stdout.startsWith(prefix))
      assert.ok(parseGuest(reply.stdout.slice(prefix.length), 'Linux').rss > 0)
    } finally {
      child.kill()
      await rm(dir, { recursive: true, force: true })
    }
  },
)
