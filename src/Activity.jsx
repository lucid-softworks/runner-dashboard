import { useState, useId } from 'react'
import * as stylex from '@stylexjs/stylex'
import { activity } from './model.js'
import { clock, Options } from './common.jsx'
const s = stylex.create({
  frame: { position: 'relative', marginTop: 22, marginBottom: 26 },
  plot: {
    position: 'relative',
    display: 'grid',
    gap: 7,
    cursor: 'crosshair',
    touchAction: 'pan-y',
  },
  row: {
    height: 42,
    display: 'flex',
    backgroundColor: '#0d1520',
    borderRadius: 5,
    overflow: 'hidden',
  },
  bar: {
    flexGrow: 1,
    flexBasis: 0,
    minWidth: 0,
    alignSelf: 'end',
    boxShadow: {
      default: 'inset -1px 0 #101826',
      '@media (max-width: 740px)': 'none',
    },
  },
  highlight: {
    position: 'absolute',
    top: 0,
    bottom: 0,
    width: 2,
    backgroundColor: 'white',
    pointerEvents: 'none',
    boxShadow: '0 0 0 3px #ffffff20',
  },
  tip: {
    position: 'absolute',
    pointerEvents: 'none',
    zIndex: 2,
    width: 212,
    maxWidth: '100%',
    padding: 12,
    borderRadius: 10,
    color: '#eef6ff',
    backgroundColor: '#182436',
    borderWidth: 1,
    borderStyle: 'solid',
    borderColor: '#49627d',
    boxShadow: '0 10px 32px #0006',
    fontSize: 12,
    lineHeight: 1.9,
  },
  pair: { display: 'flex', justifyContent: 'space-between', gap: 5 },
  grid: {
    display: 'grid',
    gridTemplateColumns: 'min(20%, 88px) minmax(0,1fr)',
    alignItems: 'stretch',
  },
  labels: {
    display: 'grid',
    alignItems: 'center',
    gridTemplateRows: 'repeat(3, 42px)',
    gap: 7,
  },
  axis: { display: 'flex', justifyContent: 'space-between', marginTop: 6 },
})
const pressure = ['No data', 'Normal', 'Warning', 'Critical']
function Chart({ name, series, now, span }) {
  const bins = activity(series, now, span),
    n = bins.length
  const [below, setBelow] = useState(false)
  const [selected, set] = useState(null),
    id = useId()
  const i = selected ?? n - 1,
    b = bins[i],
    step = span === 1 ? 60000 : 600000
  const peak = Math.max(1, ...bins.map((x) => x.depth))
  const rows = [
    ['Slots', 'util', 100, () => '#62dfc1'],
    ['Queue', 'depth', peak, () => '#8dbbff'],
    [
      'Pressure',
      'pressure',
      3,
      (x) => ['', '#7292ac', '#ffcc75', '#ff9095'][x],
    ],
  ]
  const details = [
    ['Slot use', b.n ? b.util + '%' : 'No data'],
    ['Peak queue', b.depth == null ? 'No data' : b.depth + ' waiting'],
    ['Memory', pressure[b.pressure]],
    ['Samples', b.n],
  ]
  const time =
    new Date(b.time).toLocaleDateString([], {
      day: 'numeric',
      month: 'short',
    }) +
    ' · ' +
    clock(b.time) +
    '–' +
    clock(Math.min(now, b.time + step))
  const point = (e) => {
    const r = e.currentTarget.getBoundingClientRect()
    setBelow(r.top < 160)
    set(
      Math.max(
        0,
        Math.min(n - 1, Math.floor((n * (e.clientX - r.left)) / r.width)),
      ),
    )
  }
  const key = (e) => {
    const next = { ArrowRight: i + 1, ArrowLeft: i - 1, Home: 0, End: n - 1 }[
      e.key
    ]
    if (e.key === 'Escape') set(null)
    if (next != null) {
      e.preventDefault()
      set(Math.max(0, Math.min(n - 1, next)))
    }
  }
  const x = (100 * (i + 0.5)) / n
  return (
    <div {...stylex.props(s.frame)}>
      <h3>{name}</h3>
      <div {...stylex.props(s.grid)}>
        <div {...stylex.props(s.labels)}>
          {rows.map(([label]) => (
            <small key={label}>{label}</small>
          ))}
        </div>
        <div>
          <div
            {...stylex.props(s.plot)}
            role="slider"
            tabIndex={0}
            aria-label={name + ' activity'}
            aria-valuemin={0}
            aria-valuemax={n - 1}
            aria-valuenow={i}
            aria-valuetext={
              time + ' ' + details.map((r) => r.join(' ')).join(', ')
            }
            aria-describedby={selected == null ? undefined : id}
            onPointerDown={point}
            onPointerMove={point}
            onPointerLeave={(e) => {
              if (e.pointerType !== 'touch') set(null)
            }}
            onBlur={() => set(null)}
            onFocus={(e) => {
              setBelow(e.currentTarget.getBoundingClientRect().top < 160)
              set((v) => v ?? n - 1)
            }}
            onKeyDown={key}
          >
            {rows.map(([label, k, max, color]) => (
              <div {...stylex.props(s.row)} key={k} aria-hidden="true">
                {bins.map((d) => {
                  const v = d[k],
                    gap = v == null || (k === 'pressure' && !v)
                  return (
                    <i
                      {...stylex.props(s.bar)}
                      key={d.time}
                      style={{
                        height:
                          (gap ? 100 : Math.max(6, (100 * v) / max)) + '%',
                        background: gap ? '#263343' : color(v),
                      }}
                    />
                  )
                })}
              </div>
            ))}
            {selected != null && (
              <>
                <div {...stylex.props(s.highlight)} style={{ left: x + '%' }} />
                <div
                  role="tooltip"
                  id={id}
                  {...stylex.props(s.tip)}
                  style={{
                    left:
                      'clamp(0px, calc(' +
                      x +
                      '% - 106px), max(0px, 100% - 212px))',
                    [below ? 'top' : 'bottom']: 'calc(100% + 9px)',
                  }}
                >
                  <strong>{time}</strong>
                  {details.map(([k, v]) => (
                    <div {...stylex.props(s.pair)} key={k}>
                      <span>{k}</span>
                      <b>{v}</b>
                    </div>
                  ))}
                </div>
              </>
            )}
          </div>
          <small {...stylex.props(s.axis)}>
            {[0, 0.25, 0.5, 0.75].map((f) => (
              <span key={f}>{clock(bins[n * f].time)}</span>
            ))}
            <span>Now</span>
          </small>
        </div>
      </div>
    </div>
  )
}
export default function Activity({ hosts, now }) {
  const [span, set] = useState('1h')
  return (
    <section>
      <div className="bar">
        <h2>Host activity</h2>
        <Options
          name="Activity range"
          values={['1h', '24h']}
          value={span}
          onChange={set}
        />
      </div>
      <small>
        Hover, tap or use the arrow keys to inspect{' '}
        {span === '1h' ? 'one minute' : 'ten minutes'} at a time.
      </small>
      {hosts
        .filter((h) => !h.pending)
        .map((h) => (
          <Chart
            key={h.name + span}
            name={h.name}
            series={h.metrics?.series || []}
            span={parseInt(span)}
            now={now}
          />
        ))}
      <small>
        Average use of two slots · Peak queue · Highest memory pressure · Slate
        normal / <span className="warn">amber warning</span> /{' '}
        <span className="bad">red critical</span> · Dark gaps indicate missing
        data.
      </small>
    </section>
  )
}
