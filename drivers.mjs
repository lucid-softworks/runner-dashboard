import { readFile } from 'node:fs/promises'
import { join, resolve } from 'node:path'
import { homedir } from 'node:os'
import { measure, fusionUsage } from './memory.mjs'

export function settings(env) {
  const driver = env.DRIVER || 'tart'
  if (!['tart', 'fusion'].includes(driver)) throw Error('Invalid DRIVER')
  const labels = (
    env.RUNNER_LABELS ||
    (driver === 'fusion'
      ? 'lucid-macos-x64,lucid-linux-x64,quasar-macos,intel-macos,intel-linux'
      : 'lucid-macos-arm64,pulsar-macos')
  )
    .split(',')
    .map((x) => x.trim())
  if (labels.some((l) => !/^[\w.-]+$/.test(l)))
    throw Error('Invalid runner label')
  return {
    driver,
    labels,
    controller:
      env.CONTROLLER_LABEL ||
      'com.lucid-softworks.' +
        (driver === 'fusion' ? 'intel' : 'pulsar') +
        '-ci',
  }
}

export function fusionInfo(text) {
  const value = (key) =>
    new RegExp('^\\s*' + key + '\\s*=\\s*"([^"]+)"\\s*$', 'im').exec(text)?.[1]
  const CPU = Number(value('numvcpus') || 1),
    Memory = Number(value('memsize'))
  if (
    !Number.isSafeInteger(CPU) ||
    CPU < 1 ||
    !Number.isSafeInteger(Memory) ||
    Memory < 1
  )
    throw Error('Invalid VM allocation')
  const guest = value('guestOS') || ''
  return {
    CPU,
    Memory,
    os: /^darwin/i.test(guest)
      ? 'macOS'
      : /linux|ubuntu|debian|fedora|centos|rhel/i.test(guest)
        ? 'Linux'
        : 'Unknown',
  }
}

export async function inventory(
  driver,
  command,
  env = process.env,
  read = readFile,
  usageFor = fusionUsage,
) {
  if (driver === 'tart') {
    const rows = JSON.parse(
      await command('../tart', 'list', '--source', 'local', '--format', 'json'),
    )
    return Promise.all(
      rows
        .filter((v) => v.Running && /^lucid-disposable-[12]$/.test(v.Name))
        .map(async ({ Name }) => {
          const info = JSON.parse(
            await command('../tart', 'get', Name, '--format', 'json'),
          )
          return {
            Name,
            info,
            usage: await measure(Name),
            identity: info.MACAddress,
            os: 'macOS',
          }
        }),
    )
  }
  const root = resolve(
    env.FUSION_ROOT || join(homedir(), 'Virtual Machines.localized', 'ci'),
  )
  const vmrun =
    env.VMRUN || '/Applications/VMware Fusion.app/Contents/Public/vmrun'
  const output = await command(vmrun, '-T', 'fusion', 'list')
  if (!/^Total running VMs: *[0-9]+/i.test(output.trim()))
    throw Error('Invalid Fusion inventory')
  const paths = new Set(output.trim().split(/\r?\n/).slice(1))
  return Promise.all(
    [1, 2].flatMap((slot) => {
      const Name = 'lucid-disposable-' + slot
      const path = join(root, Name + '.vmwarevm', Name + '.vmx')
      if (!paths.has(path)) return []
      return [
        read(path, 'utf8').then(async (text) => {
          const info = fusionInfo(text)
          return {
            Name,
            info,
            os: info.os,
            usage: await usageFor(vmrun, path, info.os),
            identity: path,
          }
        }),
      ]
    }),
  )
}
