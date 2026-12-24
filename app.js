const $ = (id) => document.getElementById(id)
let data,
  page = 0,
  offline = false
const opts = { filter: 'all', range: '24h', span: '1h' }
const esc = (v) =>
  String(v ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
const cap = (s) => esc(s?.[0]?.toUpperCase() + s?.slice(1))
const gib = (m) =>
  m > 0 ? (m / 1024).toFixed(2) + ' GiB' : m === 0 ? '0 GiB' : '—'
function fmt(ms) {
  if (!Number.isFinite(ms) || ms < 0) return '—'
  const n = Math.round(ms / 1000)
  return n >= 3600
    ? Math.floor(n / 3600) + 'h ' + Math.floor((n % 3600) / 60) + 'm'
    : n >= 60
      ? Math.floor(n / 60) + 'm ' + (n % 60) + 's'
      : n + 's'
}
const clock = (t) =>
  new Date(t).toLocaleTimeString([], {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  })
const table = (heads, rows) =>
  '<div class="scroll"><table><thead><tr>' +
  heads.map((x) => '<th>' + x + '</th>').join('') +
  '</tr></thead><tbody>' +
  rows
    .map(
      (row) => '<tr>' + row.map((x) => '<td>' + x + '</td>').join('') + '</tr>',
    )
    .join('') +
  '</tbody></table></div>'
function job(j) {
  const url =
    'https://github.com/lucid-softworks/' +
    (j.repo === 'lumen' ? 'lumen' : 'browser')
  const link = (path, label) =>
    '<a target="_blank" rel="noopener noreferrer" href="' +
    url +
    path +
    '">' +
    esc(label) +
    ' ↗</a>'
  return (
    '<div class="clip">' +
    cap(j.repo) +
    ' · ' +
    link('/actions/runs/' + Number(j.run) + '/job/' + Number(j.id), j.name) +
    '</div><small class="clip" title="' +
    esc([j.branch, j.title].join(' · ')) +
    '">' +
    (j.pr ? link('/pull/' + Number(j.pr), '#' + j.pr) + ' · ' : '') +
    (j.platform ? esc(j.platform) + ' · ' : '') +
    esc(j.branch) +
    ' · <code>' +
    esc(j.sha) +
    '</code> ' +
    esc(j.title) +
    '</small>'
  )
}
function line(values, max, color) {
  if (!values?.length) return ''
  const points = values
    .map((v, i) =>
      [
        (i * 200) / Math.max(1, values.length - 1),
        34 - 32 * Math.min(v / max, 1),
      ].join(','),
    )
    .join(' ')
  return (
    '<svg viewBox="0 0 200 36" preserveAspectRatio="none" aria-hidden="true"><polygon fill="' +
    color +
    '" opacity=".1" points="0,36 ' +
    points +
    ' 200,36"/><polyline fill="none" stroke="' +
    color +
    '" stroke-width="2" points="' +
    points +
    '"/></svg>'
  )
}
function machine(slot, h, active, now) {
  const vm = h.vms.find((v) => v.name === 'lucid-disposable-' + slot),
    r = h.capacity?.slots?.[slot]
  const key = vm?.registration || (r && r.repo + '-' + r.runner)
  const j = active.find((a) => a.repo + '-' + a.runner === key)
  const ready = h.svc && h.capacity?.limit >= slot
  const status = j
    ? 'Running'
    : vm || r
      ? 'Preparing / cleanup'
      : ready
        ? 'Ready'
        : 'Paused'
  const u = vm?.usage
  const meter = (title, value, graph) =>
    '<div><small>' + title + '</small><b>' + value + '</b>' + graph + '</div>'
  return (
    '<article class="' +
    (vm ? 'on' : '') +
    '"><div class="bar"><h2>Slot 0' +
    slot +
    (vm?.os ? ' · ' + esc(vm.os) : '') +
    '</h2><span class="badge ' +
    (vm ? 'good' : ready ? 'blue' : 'warn') +
    '">' +
    status +
    '</span></div>' +
    (j
      ? '<div class="mainjob">' +
        job(j) +
        '</div><div class="clip">' +
        fmt(now - j.started) +
        ' · ' +
        esc(j.step || 'In progress') +
        '</div>'
      : '<div class="idle"><b>' +
        (vm || r
          ? 'Waiting for runner updates'
          : ready
            ? 'Available'
            : 'Standby') +
        '</b><small>' +
        (vm
          ? esc(vm.name)
          : r
            ? cap(r.repo)
            : ready
              ? 'A fresh VM starts on demand.'
              : 'See host health for capacity.') +
        '</small></div>') +
    (vm && h.driver === 'fusion'
      ? '<small>' +
        Number(vm.cpu) +
        ' vCPU · ' +
        Number(vm.memory) +
        ' GiB allocated · Guest metrics unavailable</small>'
      : vm
        ? '<div class="meters">' +
          meter(
            'Guest CPU',
            u ? Math.min(100, Math.round(u.cpu / vm.cpu)) + '%' : '—',
            line(vm.cpuLine, 100, '#8dbbff'),
          ) +
          meter(
            'Job RAM',
            gib(u?.rss),
            line(vm.ramLine, vm.memory * 1024, '#62dfc1'),
          ) +
          '</div><small>' +
          Number(vm.cpu) +
          ' vCPU · ' +
          Number(vm.memory) +
          ' GiB allocated · Peak ' +
          gib(vm.peak || null) +
          ' · Swap ' +
          gib(u?.swap) +
          ' · ' +
          ({ 1: 'Normal', 2: 'Elevated', 4: 'Critical' }[u?.level] ||
            'Pending') +
          '</small>'
        : '') +
    '</article>'
  )
}
function drawActivity(series, now) {
  const bins = activity(series, now, parseInt(opts.span)),
    max = Math.max(1, ...bins.map((b) => b.depth))
  const row = (label, k, unit, scale, color) =>
    '<small>' +
    label +
    '</small><div class="track">' +
    bins
      .map((b) => {
        const v = b[k],
          missing = v == null || (k === 'pressure' && !v)
        const value = missing
          ? 'No data'
          : k === 'pressure'
            ? ['', 'Normal', 'Warning', 'Critical'][v]
            : v + unit
        return (
          '<i title="' +
          clock(b.time) +
          ' · ' +
          label +
          ' · ' +
          value +
          '" style="height:' +
          (missing ? 100 : Math.max(7, (100 * v) / scale)) +
          '%;background:' +
          (missing ? '#202a37' : color(v)) +
          '"></i>'
        )
      })
      .join('') +
    '</div>'
  return (
    '<div class="tracks">' +
    row('Slots', 'util', '%', 100, () => '#62dfc1') +
    row('Queue', 'depth', ' waiting', max, () => '#8dbbff') +
    row(
      'Pressure',
      'pressure',
      '',
      3,
      (v) => ['', '#7292ac', '#ffcc75', '#ff9095'][v],
    ) +
    '<span></span><small class="axis">' +
    [0, 0.25, 0.5, 0.75]
      .map((f) => '<span>' + clock(bins[bins.length * f].time) + '</span>')
      .join('') +
    '<span>Now</span></small></div><small>Average use of two slots · Peak queue ' +
    (bins.some((b) => b.depth != null)
      ? Math.max(0, ...bins.map((b) => b.depth))
      : '—') +
    ' · Worst pressure per ' +
    (bins.length === 60 ? 'minute' : '10 min') +
    ' · Slate normal / <span class="warn">amber warning</span> / <span class="bad">red critical</span> · Dark gaps indicate missing data.</small>'
  )
}
function heartbeat() {
  if (!data) return
  const t = Date.now()
  const enabled = data.hosts.filter((x) => !x.pending)
  const online = enabled.filter((x) => x.host && t - x.host.ts < 20000)
  $('live').className =
    offline || online.length !== enabled.length ? 'warn' : 'good'
  $('live').textContent = offline
    ? 'Disconnected · last known state'
    : online.length + ' / ' + enabled.length + ' hosts online'
  data.hosts.forEach(({ host: h }, i) => {
    if (!h || !$('reason' + i)) return
    const c = h.capacity
    const why = !h.svc
      ? 'Controller offline'
      : !c || t - c.ts > 90000
        ? 'Awaiting scheduler'
        : c.limit === 0
          ? 'Low disk · paused'
          : c.limit === 2
            ? ''
            : h.disk < 55
              ? 'Low disk · one slot'
              : h.pressure !== 'Normal'
                ? 'Memory pressure ' + esc(h.pressure) + ' · one slot'
                : c.blockedUntil > t
                  ? 'Second slot cooldown · ' + fmt(c.blockedUntil - t)
                  : 'Awaiting capacity recheck'
    $('reason' + i).textContent =
      t - h.ts >= 20000 ? 'Last update ' + fmt(t - h.ts) + ' ago' : why
  })
}
function card(source, i, now) {
  const { host: h, driver, name, github: g } = source
  const title =
    '<h2>' +
    esc(name) +
    ' <span class="badge blue">' +
    (driver === 'fusion' ? 'Fusion · Intel' : 'Tart · Apple Silicon') +
    '</span></h2>'
  if (source.pending)
    return (
      '<section>' +
      title +
      '<p class="empty">Awaiting setup</p><small>This host will appear in capacity and queue totals once connected.</small></section>'
    )
  if (!h || now - h.ts >= 20000)
    return (
      '<section>' +
      title +
      '<p class="empty warn">Offline · <span id="reason' +
      i +
      '">Awaiting telemetry</span></p></section>'
    )
  const c = h.capacity
  const jobs = Object.values(g).flatMap((r) => r.jobs)
  const fresh = ['browser', 'lumen'].every((k) => now - g[k]?.ts < 120000)
  const active = jobs.filter((j) => !j.ended && j.status === 'in_progress')
  const events = h.events || []
  const stats = [
    ['VMs / limit', h.vms.length + ' / ' + (c?.limit ?? '—')],
    ['Host CPU', h.cpu + '%'],
    [
      'Allocated',
      h.vms.reduce((a, v) => a + v.memory, 0) + ' / ' + h.memory + ' GiB',
    ],
    ['Swap', h.swap.toFixed(2) + ' GiB'],
    ['Free disk', h.disk + ' GiB'],
  ]
    .map(
      ([label, v]) =>
        '<div><small>' + label + '</small><b>' + esc(v) + '</b></div>',
    )
    .join('')
  const health =
    '<span class="' +
    (h.svc ? 'good' : 'bad') +
    '">● Controller ' +
    (h.svc ? 'online' : 'offline') +
    '</span><span class="' +
    (fresh ? 'good' : 'warn') +
    '">GitHub ' +
    (fresh ? 'synced' : 'stale') +
    '</span><span>Pressure ' +
    esc(h.pressure) +
    '</span><span class="warn" id="reason' +
    i +
    '"></span>' +
    [
      ['boot', 'boot failures'],
      ['api', 'API errors'],
      ['worker', 'worker errors'],
    ]
      .map(([k, label]) => {
        const a = events.filter((e) => e.type === k)
        return (
          '<span class="' +
          (a.length ? 'warn' : 'note') +
          '">' +
          a.length +
          ' ' +
          label +
          ' / 24h' +
          (a.length
            ? ' · last ' +
              clock(a[0].ts) +
              (a[0].code ? ' · HTTP ' + esc(a[0].code) : '')
            : '') +
          '</span>'
        )
      })
      .join('')
  return (
    '<section>' +
    title +
    '<div class="host">' +
    stats +
    '</div><div class="health">' +
    health +
    '</div><div class="slots">' +
    [1, 2].map((s) => machine(s, h, fresh ? active : [], now)).join('') +
    '</div></section>'
  )
}
function render() {
  const offsets = new Map(
    Array.from(document.querySelectorAll('.scroll'), (e) => [
      e.parentElement.id,
      e.scrollLeft,
    ]),
  )
  const now = Date.now(),
    { hosts } = data
  const { jobs, online, used, limit, fresh } = combine(hosts, now)
  $('driver').textContent = 'Fleet overview'
  $('overview').textContent =
    used +
    (used === 1 ? ' VM running · ' : ' VMs running · ') +
    limit +
    (limit === 1 ? ' slot enabled on ' : ' slots enabled on ') +
    online +
    (online === 1 ? ' online host' : ' online hosts')
  $('machines').innerHTML = hosts
    .map((source, i) => card(source, i, now))
    .join('')
  heartbeat()
  $('activity').innerHTML = hosts
    .filter((x) => !x.pending)
    .map(
      (s) =>
        '<h3>' +
        esc(s.name) +
        '</h3>' +
        drawActivity(s.metrics?.series || [], now),
    )
    .join('')
  const q = jobs
    .filter((j) => !j.ended && j.status === 'queued')
    .sort((a, b) => a.created - b.created || a.id - b.id)
  $('waiting').textContent = q.length + ' waiting' + (fresh ? '' : ' · partial')
  $('queue').innerHTML = q.length
    ? table(
        ['Job', 'Host', 'Waiting', 'Est. start', 'Est. finish'],
        q.map((j) => [
          job(j),
          esc(j.source),
          fmt(now - j.created),
          ...['start', 'finish'].map((k) =>
            j.eta?.[k] != null
              ? '~' + clock(Math.max(now, j.base + j.eta[k]))
              : '—',
          ),
        ]),
      ) +
      '<small>Local times assume oldest first, 30s setup and seven-day median runtime by project and workload, falling back to the project median. GitHub can change the order.</small>'
    : '<div class="empty">' +
      (fresh ? 'Queue clear' : 'No known waiting jobs · incomplete coverage') +
      '</div>'
  const done = jobs
    .filter(
      (j) =>
        j.ended >= now - { '1h': 1, '24h': 24, '7d': 168 }[opts.range] * hour &&
        (opts.filter === 'all' || j.repo === opts.filter),
    )
    .sort((a, b) => b.ended - a.ended)
  const all = summarize(done)
  const rows = ['All jobs', ...new Set(done.map(category))].map((name, i) => {
    const s = i ? summarize(done.filter((j) => category(j) === name)) : all
    return [
      name + ' · ' + s.n,
      ...[s.wait, s.run, s.total].map(
        (t) => fmt(t.mean) + '<small>' + fmt(t.median) + '</small>',
      ),
      s.known
        ? '<span class="blue">' +
          s.rate +
          '%</span><small>' +
          s.hits +
          ' / ' +
          s.known +
          '</small>'
        : '—',
    ]
  })
  $('timings').innerHTML = table(
    ['Workload', 'Wait', 'Runtime', 'Total', 'Cache hits'],
    rows,
  )
  $('sample').textContent =
    'Mean on top, median below · ' +
    all.n +
    ' of ' +
    done.length +
    ' completed jobs with valid success or failure timings · Cache rate uses reported hits and misses on successful and failed jobs.'
  const pages = Math.max(1, Math.ceil(done.length / 8))
  page = Math.min(page, pages - 1)
  $('prev').disabled = !page
  $('next').disabled = page === pages - 1
  $('page').textContent = page + 1 + ' / ' + pages
  $('jobs').innerHTML = done.length
    ? table(
        ['Job', 'Host', 'Ended', 'Wait', 'Run', 'Peak RAM', 'Cache', 'Result'],
        done
          .slice(page * 8, page * 8 + 8)
          .map((j) => [
            job(j),
            esc(j.source),
            fmt(Math.max(0, now - j.ended)) + ' ago',
            fmt(j.started - j.created),
            fmt(j.started ? j.ended - j.started : null),
            gib(j.peak),
            ['hit', 'miss'].includes(j.cache) ? cap(j.cache) : '—',
            '<span class="' +
              (j.status === 'success'
                ? 'good'
                : j.status === 'failure'
                  ? 'bad'
                  : 'note') +
              '">' +
              cap(j.status) +
              '</span>',
          ]),
      )
    : '<div class="empty">No completed jobs in this window</div>'
  document
    .querySelectorAll('.scroll')
    .forEach((e) => (e.scrollLeft = offsets.get(e.parentElement.id) || 0))
}
function controls() {
  document.querySelectorAll('nav button').forEach((b) => {
    const key = b.parentElement.dataset.key,
      value = b.textContent.toLowerCase()
    b.setAttribute('aria-pressed', opts[key] === value)
    b.onclick = () => {
      opts[key] = value
      if (key !== 'span') page = 0
      controls()
      if (data) render()
    }
  })
}
$('prev').onclick = () => {
  if (data && page) {
    page--
    render()
  }
}
$('next').onclick = () => {
  if (data) {
    page++
    render()
  }
}
controls()
const prefix = location.pathname.startsWith('/pulsar-ci') ? '/pulsar-ci/' : '/'
async function update() {
  try {
    const res = await fetch(prefix + 'status', {
      signal: AbortSignal.timeout(7000),
    })
    if (!res.ok) throw Error()
    const next = await res.json()
    if (!Array.isArray(next.hosts)) throw Error()
    data = next
    offline = false
    render()
    $('details').hidden = false
  } catch {
    offline = true
    if (data) heartbeat()
    else $('live').textContent = 'Disconnected · retrying'
  }
  setTimeout(update, 5000)
}
setInterval(heartbeat, 1000)
update()
