// Never forward a log line. Worker commands can contain credentials or PR content.
export function parseEvents(lines, now, source) {
  const out = [],
    slots = new Map(),
    commands = new Map()
  for (const line of lines) {
    const failed = line.match(
      /^subprocess\.CalledProcessError: Command .*?'\.\/tart', '(exec|run|clone|stop|delete)', .*?'lucid-disposable-([12])'.*returned non-zero exit status (\d{1,3})\.$/,
    )
    if (failed) {
      commands.set(failed[2], {
        command: failed[1],
        commandExit: Number(failed[3]),
      })
      continue
    }
    const ts = Date.parse(line.slice(0, 24))
    if (!Number.isFinite(ts) || ts < now - 86400000 || ts > now) continue
    const msg = line.slice(25)
    const start = msg.match(
      /^slot ([12]) (browser|lumen) (?:queued job (\d+)|intel-(?:linux|macos)) runner (\d+)$/,
    )
    if (start) {
      slots.set(start[1], {
        repo: start[2],
        requested: start[3] ? Number(start[3]) : undefined,
        runner: Number(start[4]),
        since: ts,
      })
      commands.delete(start[1])
      continue
    }
    const worker = msg.match(
      /^(?:slot ([12]) VM worker exited (\d{1,3}|null)|VM worker exited ([12]) (setup error|[A-Z_]+|\d{1,3}))$/,
    )
    const slot = worker?.[1] || worker?.[3] || msg.match(/^slot ([12]) /)?.[1]
    const type = /VM boot failed/.test(msg)
      ? 'boot'
      : worker
        ? 'worker'
        : /returned [45]\d\d|fetch failed|timed out|TimeoutError|aborted due to timeout|GitHub API error/.test(
              msg,
            )
          ? 'api'
          : null
    if (!type) continue
    const detail = worker?.[2] || worker?.[4]
    const reason = /timed out|TimeoutError|aborted due to timeout/.test(msg)
      ? 'timeout'
      : /fetch failed/.test(msg)
        ? 'fetch'
        : detail === 'setup error'
          ? 'setup'
          : detail === 'FUSION_START'
            ? 'launch'
            : detail === 'null'
              ? 'signal'
              : undefined
    const reg = slots.get(slot)
    out.push({
      ts,
      type,
      source,
      slot: slot ? Number(slot) : undefined,
      code: msg.match(/returned ([45]\d\d)/)?.[1],
      reason,
      exit: /^\d+$/.test(detail) ? Number(detail) : undefined,
      ...(type === 'api'
        ? { repo: msg.match(/^(browser|lumen) /)?.[1] }
        : { ...reg, ...commands.get(slot) }),
    })
    if (worker) {
      slots.delete(slot)
      commands.delete(slot)
    }
  }
  return out
}
