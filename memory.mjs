import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const exec = promisify(execFile)
export const macSample = `
/bin/ps -axo pid=,ppid=,rss=,%cpu=,comm= | /usr/bin/awk '
{cpu+=$4;parent[$1]=$2; rss[$1]=$3; if ($5 ~ "/Runner[.]Worker$") root=$1}
END {
 if(!root)exit 1
 for (pid in rss) {
  p=pid
  for(i=0;i<64 && p>1;i++){
   if(p==root){sum+=rss[pid];break}
   p=parent[p]
  }
 }
 print int(sum/1024);print int(cpu)
}' || exit 1
/usr/sbin/sysctl -n vm.swapusage | /usr/bin/awk '{print int($6)}'
/usr/sbin/sysctl -n kern.memorystatus_vm_pressure_level
`
export async function measure(name) {
  if (!/^lucid-disposable-[12]$/.test(name)) return null
  try {
    const { stdout } = await exec(
      '../tart',
      ['exec', name, '/bin/bash', '-c', macSample],
      { timeout: 3000, maxBuffer: 1024 },
    )
    if (!/^\d{1,6}\n\d{1,6}\n\d{1,6}\n[124]\n?$/.test(stdout)) return null
    const [rss, cpu, swap, level] = stdout.trim().split('\n').map(Number)
    return { rss, cpu, swap, level }
  } catch {
    return null
  }
}

// GuestInfo is writable from untrusted guests. Accept only fresh numeric samples.
export function parseGuest(value, os, now = Date.now()) {
  if (!/^\d{10}(:\d{1,6}){3}:(?:-|\d{1,5})\r?\n?$/.test(value)) return null
  const [ts, rss, cpu, swap, pressure] = value.trim().split(':').map(Number)
  if (Math.abs(now - ts * 1000) > 15000) return null
  if (os === 'macOS' && [1, 2, 4].includes(pressure))
    return { rss, cpu, swap, level: pressure }
  if (os === 'Linux' && (!Number.isFinite(pressure) || pressure <= 10000))
    return {
      rss,
      cpu,
      swap,
      psi: Number.isFinite(pressure) ? pressure / 100 : null,
    }
  return null
}

export async function fusionUsage(vmrun, path, os, run = exec) {
  try {
    const { stdout } = await run(
      vmrun,
      ['-T', 'fusion', 'readVariable', path, 'guestVar', 'runnerMetrics'],
      { timeout: 3000, maxBuffer: 1024 },
    )
    return parseGuest(stdout, os)
  } catch {
    return null
  }
}
