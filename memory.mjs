import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
const exec = promisify(execFile)
const script = `
/bin/ps -axo pid=,ppid=,rss=,%cpu=,comm= | /usr/bin/awk '
{cpu+=$4;parent[$1]=$2; rss[$1]=$3; if ($5=="/Users/admin/actions-runner/bin/Runner.Worker") root=$1}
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
      ['exec', name, '/bin/bash', '-c', script],
      { timeout: 3000, maxBuffer: 1024 },
    )
    if (!/^\d{1,6}\n\d{1,6}\n\d{1,6}\n[124]\n?$/.test(stdout)) return null
    const [rss, cpu, swap, level] = stdout.trim().split('\n').map(Number)
    return { rss, cpu, swap, level }
  } catch {
    return null
  }
}
