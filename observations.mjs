import { readFileSync, writeFileSync, renameSync } from 'node:fs'
import { homedir } from 'node:os'
export function read(file, fallback) {
  try {
    return JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    return fallback
  }
}
export function save(file, obj) {
  writeFileSync(file + '.new', JSON.stringify(obj), { mode: 0o600 })
  renameSync(file + '.new', file)
}
export function events(now, prefix = 'pulsar') {
  const out = []
  for (const source of ['ci', 'collector']) {
    try {
      const lines = readFileSync(
        homedir() + '/Library/Logs/' + prefix + '-' + source + '.log',
        'utf8',
      ).split('\n')
      for (const line of lines) {
        const ts = Date.parse(line.slice(0, 24))
        if (!Number.isFinite(ts) || ts < now - 86400000) continue
        let type
        if (/VM boot failed/.test(line)) type = 'boot'
        else if (
          /returned [45]\d\d|fetch failed|timed out|TimeoutError|aborted due to timeout|GitHub API error/.test(
            line,
          )
        )
          type = 'api'
        else if (/VM worker exited/.test(line)) type = 'worker'
        if (type)
          out.push({
            ts,
            type,
            source,
            code: line.match(/returned ([45]\d\d)/)?.[1],
          })
      }
    } catch {}
  }
  return out.sort((a, b) => b.ts - a.ts)
}
export function record(db, host, github) {
  const now = host.ts,
    minute = Math.floor(now / 60000)
  const rows = Object.values(github)
  const q =
    rows.length === 2 && rows.every((r) => now - r.ts < 120000)
      ? rows.flatMap((r) => r.jobs).filter((j) => j.status === 'queued').length
      : null
  let point = db.series.at(-1)
  if (!point || point[0] !== minute) {
    point = [minute, 0, 0, null, 0]
    db.series.push(point)
  }
  point[1] += host.vms.filter((v) =>
    /^lucid-disposable-[12]$/.test(v.name),
  ).length
  point[2]++
  if (q != null) point[3] = Math.max(point[3] ?? 0, q)
  point[4] = Math.max(
    point[4],
    { Normal: 1, Warning: 2, Critical: 3 }[host.pressure] || 0,
  )
  while (db.series[0]?.[0] < minute - 1439) db.series.shift()
  for (const vm of host.vms) {
    const key = vm.registration
    if (!key || !vm.peak) continue
    const prior = db.peaks[key]?.[0] || 0
    db.peaks[key] = [Math.max(prior, vm.peak), now]
  }
  for (const [k, v] of Object.entries(db.peaks))
    if (v[1] < now - 7 * 86400000) delete db.peaks[k]
}
