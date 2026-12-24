import test from 'node:test'
import assert from 'node:assert/strict'
import { mount } from './ui-fixture.mjs'
import { fleet, response } from './fleet.mjs'
import { inventory, settings, fusionInfo } from './drivers.mjs'
const sources = JSON.stringify([
  { name: 'Pulsar', ssh: 'a.local', driver: 'tart' },
  { name: 'Mini', ssh: 'b.local', driver: 'fusion' },
])
test('Fusion reads only expected slot files, with mixed guests and paths containing spaces', async () => {
  const root = '/VM Store',
    file = (i) =>
      root +
      '/lucid-disposable-' +
      i +
      '.vmwarevm/lucid-disposable-' +
      i +
      '.vmx'
  const cmd = async (...args) => {
    assert.deepEqual(args, ['vmrun', '-T', 'fusion', 'list'])
    return ['Total running VMs: 3', file(1), file(2), '/other/secret.vmx'].join(
      '\n',
    )
  }
  const read = async (path) => {
    assert.ok([file(1), file(2)].includes(path))
    return (
      'numvcpus = "3"\nmemsize = "10240"\nguestOS = "' +
      (path === file(1) ? 'darwin24-64' : 'ubuntu-64') +
      '"'
    )
  }
  const vms = await inventory(
    'fusion',
    cmd,
    { FUSION_ROOT: root, VMRUN: 'vmrun' },
    read,
    async (_cmd, path) =>
      path === file(1) ? { cpu: 90, rss: 768, swap: 0, level: 1 } : null,
  )
  assert.deepEqual(
    vms.map((v) => [v.os, v.info.Memory, v.info.CPU, v.usage]),
    [
      ['macOS', 10240, 3, { cpu: 90, rss: 768, swap: 0, level: 1 }],
      ['Linux', 10240, 3, null],
    ],
  )
  assert.throws(() => fusionInfo('memsize = "oops"'))
  await assert.rejects(
    inventory('fusion', async () => ''),
    /inventory/,
  )
})
test('Tart ignores unrelated VMs and both drivers recognize pooled and legacy labels', async () => {
  assert.equal(settings({}).driver, 'tart')
  assert.throws(() => settings({ DRIVER: 'other' }))
  assert.deepEqual(settings({}).labels, ['lucid-macos-arm64', 'pulsar-macos'])
  assert.deepEqual(settings({ DRIVER: 'fusion' }).labels, [
    'lucid-macos-x64',
    'lucid-linux-x64',
    'quasar-macos',
    'intel-macos',
    'intel-linux',
  ])
  assert.deepEqual(
    await inventory('tart', async () =>
      JSON.stringify([{ Running: true, Name: 'personal' }]),
    ),
    [],
  )
})
test('one response includes unavailable hosts and omits connection details', () => {
  const hosts = fleet(sources)
  hosts[0].state = { host: { ts: 123 }, github: {} }
  const status = response(hosts, '/status')
  assert.deepEqual(
    status.hosts.map((h) => h.name),
    ['Pulsar', 'Mini'],
  )
  assert.equal(status.hosts[1].host, undefined)
  assert.doesNotMatch(JSON.stringify(status), /local/)
  assert.throws(() => fleet(sources.replace('a.local', '-oProxyCommand=x')))
  assert.throws(() => fleet(sources.replace('Mini', 'Pulsar')))
})
import { combine } from './src/model.js'
test('fleet deduplicates jobs, retains per-runner peaks and estimates from eligible host only', () => {
  const now = Date.now()
  const source = (name, id, duration) => ({
    name,
    host: { ts: now, svc: true, capacity: { limit: 2 }, vms: [{}] },
    metrics: { peaks: { 'lumen-1': [duration, now] } },
    github: {
      lumen: {
        ts: now,
        jobs: [
          {
            id,
            repo: 'lumen',
            runner: 1,
            name: 'test',
            created: now - duration - 1000,
            started: now - duration,
            ended: now,
            status: 'success',
          },
          {
            id: id + 1,
            repo: 'lumen',
            name: 'test',
            created: now,
            status: 'queued',
          },
        ],
      },
      browser: { ts: now, jobs: [] },
    },
  })
  const tart = source('Tart', 1, 45000),
    fusion = source('Fusion', 3, 180000)
  fusion.github.lumen.jobs.push({ ...tart.github.lumen.jobs[0] })
  const all = combine([tart, fusion], now)
  assert.equal(all.jobs.length, 4)
  assert.equal(all.limit, 4)
  assert.equal(all.used, 2)
  assert.deepEqual(
    all.jobs.map((j) => j.eta?.finish),
    [undefined, 75000, undefined, 210000],
  )
  assert.deepEqual(
    all.jobs.filter((j) => j.ended).map((j) => j.peak),
    [45000, 180000],
  )
  fusion.host.ts -= 30000
  const partial = combine([tart, fusion], now)
  assert.equal(partial.fresh, false)
  assert.equal(partial.online, 1)
  assert.equal(partial.used, 1)
  assert.equal(partial.limit, 2)
  assert.deepEqual(
    partial.jobs.map((j) => j.id),
    [1, 2, 3],
  )
})
test('both machines and both queues render together', async () => {
  const now = Date.now()
  const hosts = ['tart', 'fusion'].map((driver, i) => ({
    driver,
    name: i ? 'Quasar' : 'Pulsar',
    host: {
      driver,
      ts: now,
      svc: true,
      capacity: { limit: 2, slots: {} },
      swap: 0,
      memory: 16,
      disk: 99,
      cpu: 3,
      pressure: 'Normal',
      vms: [
        {
          name: 'lucid-disposable-1',
          os: i ? 'Linux' : 'macOS',
          usage: i ? { cpu: 120, rss: 1024, swap: 1, psi: 2.5 } : null,
          peak: 1024,
          cpuLine: [10, 40],
          ramLine: [300, 1024],
          cpu: 3,
          memory: 8,
        },
      ],
    },
    github: {
      lumen: {
        ts: now,
        jobs: [
          {
            id: i + 1,
            name: 'job ' + i,
            status: 'queued',
            created: now,
            repo: 'lumen',
          },
        ],
      },
      browser: { ts: now, jobs: [] },
    },
  }))
  const ui = await mount(hosts)
  try {
    assert.match(
      ui.text(),
      /Pulsar.*Quasar.*Linux.*Guest CPU.*Job RAM.*Memory stall 2[.]5%/,
    )

    assert.match(ui.text(), /job 0.*Pulsar.*job 1.*Quasar/)
    assert.match(ui.text(), /2 waiting/)
  } finally {
    ui.window.close()
  }
})
test('planned host counts as neither a failure nor available capacity', () => {
  const planned = fleet(sources)[1]
  planned.pending = true
  const result = combine(response([planned], '/status').hosts, Date.now())
  assert.equal(result.fresh, true)
  assert.equal(result.limit, 0)
  assert.equal(result.online, 0)
})
