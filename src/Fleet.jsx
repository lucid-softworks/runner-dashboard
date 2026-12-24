import { cap, fmt, gib, Job } from './common.jsx'
import * as stylex from '@stylexjs/stylex'
const s = stylex.create({
  errors: {
    marginTop: 12,
    width: '100%',
    textAlign: 'left',
    padding: 10,
    backgroundColor: 'color-mix(in srgb,var(--gold) 9%,transparent)',
    color: 'var(--gold)',
    display: 'flex',
    justifyContent: 'space-between',
    alignItems: 'center',
  },
})
function Spark({ values, max, color }) {
  if (!values?.length) return null
  const points = values
    .map((v, i) =>
      [
        (i * 200) / Math.max(1, values.length - 1),
        34 - 32 * Math.min(v / max, 1),
      ].join(','),
    )
    .join(' ')
  return (
    <svg viewBox="0 0 200 36" preserveAspectRatio="none" aria-hidden="true">
      <polygon
        fill={color}
        opacity=".1"
        points={'0,36 ' + points + ' 200,36'}
      />
      <polyline fill="none" stroke={color} strokeWidth="2" points={points} />
    </svg>
  )
}
function Slot({ slot, h, active, now }) {
  const vm = h.vms.find((v) => v.name === 'lucid-disposable-' + slot),
    r = h.capacity?.slots?.[slot]
  const key = vm?.registration || (r && r.repo + '-' + r.runner)
  const j = active.find((a) => a.repo + '-' + a.runner === key)
  const ready = h.svc && h.capacity?.limit >= slot,
    u = vm?.usage
  return (
    <article className={vm ? 'on' : ''}>
      <div className="bar">
        <b>
          Slot 0{slot}
          {vm?.os && ' · ' + vm.os}
        </b>
        <span className={'badge ' + (vm ? 'good' : ready ? 'blue' : 'warn')}>
          {j
            ? 'Running'
            : vm || r
              ? 'Preparing / cleanup'
              : ready
                ? 'Ready'
                : 'Paused'}
        </span>
      </div>
      {j ? (
        <>
          <div className="mainjob">
            <Job j={j} />
          </div>
          <div className="clip">
            {fmt(now - j.started)} · {j.step || 'In progress'}
          </div>
        </>
      ) : (
        <div className="idle">
          <b>
            {vm || r
              ? 'Waiting for runner updates'
              : ready
                ? 'Available'
                : 'Standby'}
          </b>
          <small>
            {vm?.name ||
              (r
                ? cap(r.repo)
                : ready
                  ? 'A fresh VM starts on demand.'
                  : 'See host health for capacity.')}
          </small>
        </div>
      )}
      {vm && (
        <>
          <div className="meters">
            <div>
              <small>Guest CPU</small>
              <b>
                {u && Number.isFinite(u.cpu)
                  ? Math.min(100, Math.round(u.cpu / vm.cpu)) + '%'
                  : '—'}
              </b>
              <Spark values={vm.cpuLine} max={100} color="#8dbbff" />
            </div>
            <div>
              <small>Job RAM</small>
              <b>{gib(u?.rss)}</b>
              <Spark
                values={vm.ramLine}
                max={vm.memory * 1024}
                color="#62dfc1"
              />
            </div>
          </div>
          <small>
            {vm.cpu} vCPU · {vm.memory} GiB allocated · Peak{' '}
            {gib(vm.peak || null)} · Swap {gib(u?.swap)} ·{' '}
            {vm.os === 'Linux'
              ? u?.psi != null
                ? 'Memory stall ' + u.psi + '% (10s)'
                : 'No stall data'
              : 'Pressure ' +
                ({ 1: 'Normal', 2: 'Warning', 4: 'Critical' }[u?.level] || '—')}
          </small>
        </>
      )}
    </article>
  )
}
function reason(h, now) {
  const c = h.capacity
  if (!c || now - c.ts > 90000) return 'Awaiting scheduler'
  if (!c.limit) return h.disk < 35 ? 'Low disk · paused' : 'Scheduling paused'
  if (c.limit === 2) return ''
  if (h.disk < 55) return 'Low disk · one slot'
  if (h.pressure !== 'Normal') return 'Memory pressure · one slot'
  if (c.blockedUntil > now)
    return 'Second slot cooldown · ' + fmt(c.blockedUntil - now)
  return 'One slot enabled'
}
function Host({ source, events, now, showErrors }) {
  const { name, driver, host: h, github: g = {} } = source
  const fresh = ['browser', 'lumen'].every((k) => now - g[k]?.ts < 120000)
  const active = fresh
    ? Object.values(g)
        .flatMap((r) => r.jobs)
        .filter((j) => !j.ended && j.status === 'in_progress')
    : []
  const latest = events[0]
  return (
    <section>
      <div className="bar">
        <h2>{name}</h2>
        <span className="badge blue">
          {driver === 'fusion' ? 'Fusion · Intel' : 'Tart · Apple Silicon'}
        </span>
      </div>
      {source.pending ? (
        <p className="empty">Awaiting setup</p>
      ) : !h || now - h.ts >= 20000 ? (
        <p className="empty warn">
          Offline ·{' '}
          {h ? 'Last update ' + fmt(now - h.ts) + ' ago' : 'Awaiting telemetry'}
        </p>
      ) : (
        <>
          <div className="host">
            {[
              [
                'VMs / limit',
                h.vms.length + ' / ' + (h.capacity?.limit ?? '—'),
              ],
              ['Host CPU', h.cpu + '%'],
              [
                'Allocated',
                h.vms.reduce((a, v) => a + v.memory, 0) +
                  ' / ' +
                  h.memory +
                  ' GiB',
              ],
              ['Swap', h.swap.toFixed(2) + ' GiB'],
              ['Free disk', h.disk + ' GiB'],
            ].map(([label, v]) => (
              <div key={label}>
                <small>{label}</small>
                <b>{v}</b>
              </div>
            ))}
          </div>
          <div className="health">
            <span className={h.svc ? 'good' : 'bad'}>
              ● Controller {h.svc ? 'online' : 'offline'}
            </span>
            <span className={fresh ? 'good' : 'warn'}>
              GitHub {fresh ? 'synced' : 'stale'}
            </span>
            <span>Pressure {h.pressure}</span>
            {h.svc && <span className="warn">{reason(h, now)}</span>}
          </div>
          <div className="slots">
            {[1, 2].map((slot) => (
              <Slot key={slot} {...{ slot, h, active, now }} />
            ))}
          </div>
        </>
      )}
      {latest && (
        <button {...stylex.props(s.errors)} onClick={() => showErrors(name)}>
          <span>
            {events.length} {events.length === 1 ? 'error' : 'errors'} in 24h ·{' '}
            {cap(latest.type === 'api' ? 'API' : latest.type)}{' '}
            {fmt(now - latest.ts)} ago
          </span>
          <span>Details →</span>
        </button>
      )}
    </section>
  )
}
export default function Fleet({ hosts, events, ...props }) {
  return (
    <div className="fleetGrid">
      {hosts.map((source) => (
        <Host
          key={source.name}
          {...props}
          source={source}
          events={events.filter((e) => e.name === source.name)}
        />
      ))}
    </div>
  )
}
