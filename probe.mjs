import { events, read } from './observations.mjs'
import { settings, inventory } from './drivers.mjs'
const { driver, controller: label } = settings(process.env)
import { statfsSync } from 'node:fs'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { cpus, totalmem } from 'node:os'
const exec = promisify(execFile)
const command = async (file, ...args) =>
  (await exec(file, args, { timeout: 4000 })).stdout
const sample = () =>
  cpus().reduce(
    ([sum, idle], { times }) => [
      sum + Object.values(times).reduce((a, b) => a + b, 0),
      idle + times.idle,
    ],
    [0, 0],
  )
let last = sample(),
  snapshot = null
const history = []
const traces = new Map()
const getGithub = () => read('jobs.json', {})

async function refresh() {
  try {
    const [list, pressure, swap, controller] = await Promise.all([
      inventory(driver, command),
      command('/usr/sbin/sysctl', '-n', 'kern.memorystatus_vm_pressure_level'),
      command('/usr/sbin/sysctl', '-n', 'vm.swapusage'),
      command(
        '/bin/launchctl',
        'print',
        'gui/' + process.getuid() + '/' + label,
      ).catch(() => ''),
    ])
    const status = read('../slots.json', {})
    const capacity = Date.now() - status.ts < 90000 ? status : null
    const vms = await Promise.all(
      list.map(async (v) => {
        const { info, usage } = v
        const reg = capacity?.slots?.[v.Name.split('-').at(-1)]
        const key =
          v.Name +
          ':' +
          v.identity +
          (driver === 'fusion' ? ':' + reg?.runner : '')
        const trace = traces.get(key) || { cpu: [], ram: [], peak: 0 }
        if (usage) {
          trace.cpu.push(Math.min(100, Math.round(usage.cpu / info.CPU)))
          trace.ram.push(usage.rss)
          trace.peak = Math.max(trace.peak, usage.rss)
          if (trace.cpu.length > 60) {
            trace.cpu.shift()
            trace.ram.shift()
          }
        }
        traces.set(key, trace)
        if (traces.size > 16) traces.delete(traces.keys().next().value)
        if (reg?.runner) {
          const id = reg.repo + '-' + reg.runner
          if (
            ![...traces.values()].some(
              (other) => other !== trace && other.registration === id,
            )
          )
            trace.registration = id
        }
        return {
          os: v.os,
          name: v.Name,
          cpu: info.CPU,
          memory: info.Memory / 1024,
          usage,
          peak: trace.peak,
          cpuLine: trace.cpu,
          ramLine: trace.ram,
          registration: trace.registration,
        }
      }),
    )
    const [sum, idle] = sample()
    const cpu = Math.max(
      0,
      Math.round(100 * (1 - (idle - last[1]) / Math.max(1, sum - last[0]))),
    )
    last = [sum, idle]
    const disk = statfsSync('/')
    history.push(cpu)
    if (history.length > 60) history.shift()
    snapshot = {
      driver,
      events: events(Date.now(), driver === 'fusion' ? 'intel' : 'pulsar'),
      ts: Date.now(),
      capacity,
      vms,
      cpu,
      history,
      memory: totalmem() / 2 ** 30,
      cores: cpus().length,
      pressure:
        { 1: 'Normal', 2: 'Warning', 4: 'Critical' }[pressure.trim()] ||
        'Unknown',
      swap: Number(swap.match(/used =\s*([\d.]+)/)[1]) / 1024,
      disk: Math.floor((disk.bavail * disk.bsize) / 2 ** 30),
      svc: /state = running/.test(controller),
    }
    const github = getGithub()
    const seed = first ? read('telemetry.json', null) : null
    console.log(JSON.stringify({ host: snapshot, github, seed }))
    first = false
  } catch (e) {
    console.error(e.message)
  }
  setTimeout(refresh, 5000)
}
let first = true
process.stdout.on('error', () => process.exit(0))
refresh()
