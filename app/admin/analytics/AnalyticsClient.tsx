'use client'
import { useCallback, useEffect, useRef, useState } from 'react'
import Link from 'next/link'
import { AdminShell, LoginScreen, SAVED_PW_KEY } from '../AdminShell'
import type { EpisodeRow, Report, Series, SourceRow } from '@/lib/analytics/report'
import Chart from './Chart'
import s from './analytics.module.css'

const PW_KEY = 'lbt_analytics_pw'
const RANGES: [number, string][] = [[7, '7 days'], [28, '28 days'], [91, '13 weeks'], [364, '52 weeks']]
const MEASURES: Record<Series['key'], { name: string; unit: [string, string] }> = {
  downloads: { name: 'Downloads', unit: ['download', 'downloads'] },
  visits: { name: 'Site visits', unit: ['visit', 'visits'] },
  listens: { name: 'Listening clicks', unit: ['click', 'clicks'] },
  subscribes: { name: 'Newsletter clicks', unit: ['click', 'clicks'] },
}
const num = (n: number) => n.toLocaleString('en-US')
const share = (n: number, of: number) => of ? `${Math.round(n / of * 100)}%` : '–'
const period = (d: number) => RANGES.find(r => r[0] === d)?.[1] ?? `${d} days`
const day = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', year: 'numeric' })

function savedPassword() {
  try { return localStorage.getItem(PW_KEY) || localStorage.getItem(SAVED_PW_KEY) || '' } catch { return '' }
}

export default function AnalyticsClient() {
  const pw = useRef('')
  const [state, setState] = useState<'loading' | 'login' | 'ready' | 'error'>('loading')
  const [problem, setProblem] = useState('')
  const [days, setDays] = useState(28)
  const [report, setReport] = useState<Report | null>(null)
  const [busy, setBusy] = useState(false)
  const [toast, setToast] = useState<{ msg: string; type: 'ok' | 'err' } | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const asked = useRef(0)

  const call = useCallback((path: string, init: RequestInit = {}) =>
    fetch(`/api/admin/analytics${path}`, { ...init, headers: { ...init.headers, 'x-admin-password': encodeURIComponent(pw.current) } }), [])

  const load = useCallback(async (d: number): Promise<string | null> => {
    const mine = ++asked.current
    setBusy(true)
    try {
      const r = await call(`?days=${d}`)
      const body = await r.json()
      if (mine !== asked.current) return null
      if (r.status === 401) { setState('login'); return 'Wrong password' }
      if (!r.ok) { setProblem(body.error); setState('error'); return body.error }
      setReport(body); setState('ready')
      return null
    } catch {
      if (mine !== asked.current) return null
      setProblem('The server didn’t answer.'); setState('error')
      return 'The server didn’t answer.'
    } finally { if (mine === asked.current) setBusy(false) }
  }, [call])

  useEffect(() => {
    pw.current = savedPassword()
    if (pw.current) load(28)
    else setState('login')
  }, [load])

  useEffect(() => {
    if (!toast) return
    const t = setTimeout(() => setToast(null), 5000)
    return () => clearTimeout(t)
  }, [toast])

  const verify = async (given: string, remember: boolean) => {
    pw.current = given
    const wrong = await load(days)
    if (!wrong && remember) try { localStorage.setItem(PW_KEY, given) } catch { /* storage is blocked */ }
    return wrong
  }

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    const form = new FormData()
    for (const f of files) form.append('file', f)
    try {
      const r = await call('/import', { method: 'POST', body: form })
      const b = await r.json()
      if (r.ok) {
        setToast({ msg: `Imported ${b.days} days for ${b.episodes} episodes, ${day(b.from)} to ${day(b.to)}`, type: 'ok' })
        await load(days)
      } else setToast({ msg: b.error, type: 'err' })
    } catch { setToast({ msg: 'The import didn’t reach the server. Try again.', type: 'err' }) }
    if (file.current) file.current.value = ''
    setBusy(false)
  }

  const match = async (key: string, slug: string | null) => {
    try {
      const r = await call('/match', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key, slug }) })
      if (r.ok) await load(days)
      else setToast({ msg: (await r.json()).error, type: 'err' })
    } catch { setToast({ msg: 'That didn’t reach the server. Try again.', type: 'err' }) }
  }

  if (state === 'login') return <LoginScreen verify={verify} onLogin={() => {}} />

  return (
    <AdminShell toast={toast}>
      <div className={s.page} aria-busy={busy}>
        <header className={s.head}>
          <h1>Analytics</h1>
          <div className={s.controls}>
            <div className={s.ranges} role="group" aria-label="Period">
              {RANGES.map(([d, name]) => (
                <button key={d} type="button" aria-pressed={days === d} onClick={() => { setDays(d); load(d) }}>{name}</button>
              ))}
            </div>
            <button type="button" className={s.action} disabled={busy} onClick={() => file.current?.click()}>Import downloads</button>
            <input ref={file} type="file" accept=".csv,text/csv" multiple hidden onChange={e => upload(e.target.files)} />
          </div>
        </header>

        {state === 'loading' && <Skeleton />}
        {state === 'error' && (
          <section className={s.panel}>
            <h2>The numbers didn’t load</h2>
            <p>{problem}</p>
            <button type="button" className={s.action} onClick={() => { setState('loading'); load(days) }}>Try again</button>
          </section>
        )}
        {state === 'ready' && report && (
          <div className={busy ? s.stale : undefined}><Numbers r={report} onImport={() => file.current?.click()} onMatch={match} /></div>
        )}
      </div>
    </AdminShell>
  )
}

function Skeleton() {
  return <div role="status" aria-label="Loading the numbers">{[132, 340, 420].map(h => <div key={h} className={s.skeleton} style={{ height: h }} />)}</div>
}

function Numbers({ r, onImport, onMatch }: { r: Report; onImport: () => void; onMatch: (key: string, slug: string | null) => void }) {
  const [shown, setShown] = useState<Series['key']>('downloads')
  const series = r.series.find(x => x.key === shown)!
  const visits = r.steps.visit

  return (
    <>
      <section className={`${s.panel} ${s.brief}`}>
        <div>
          <h2>Where things stand</h2>
          {r.headline.map(t => <p key={t}>{t}</p>)}
        </div>
        <div>
          <h2>To do</h2>
          {r.todo.length ? (
            <ol className={s.todo}>
              {r.todo.map(t => (
                <li key={t.text}>
                  <strong>{t.text}</strong>
                  {t.detail && <p>{t.detail}</p>}
                  {t.href && <Link href={t.href} className={s.link}>{t.go}</Link>}
                  {t.act === 'import' && <button type="button" className={s.quiet} onClick={onImport}>Choose files</button>}
                  {t.act === 'match' && <a href="#match" className={s.link}>Choose pages</a>}
                </li>
              ))}
            </ol>
          ) : <p>Nothing needs you right now.</p>}
        </div>
      </section>

      <section className={`${s.panel} ${s.flush}`} aria-label="Totals">
        <div className={s.kpis} role="group" aria-label="Choose what the chart shows">
          {r.series.map(x => (
            <button key={x.key} type="button" aria-pressed={shown === x.key} onClick={() => setShown(x.key)}>
              <span>{MEASURES[x.key].name}</span>
              <b>{num(x.total)}</b>
              <Change x={x} days={r.days} />
            </button>
          ))}
        </div>
        <div className={s.chartWrap}>
          <Chart key={shown} points={series.points} unit={MEASURES[shown].unit} label={`${MEASURES[shown].name} per ${r.weekly ? 'week' : 'day'}, ${day(series.from)} to ${day(series.to)}`} />
          {shown === 'downloads' && <p className={s.note}>As Riverside counts them, YouTube plays included. {r.imported ? `Imported through ${day(r.imported.to)}.` : 'Nothing is imported yet.'}</p>}
          {shown !== 'downloads' && !r.since && <p className={s.note}>Counting starts with the first visit after this page goes live.</p>}
          {shown === 'subscribes' && <p className={s.note}>People who went on to Substack to sign up. Substack has the number who confirmed.</p>}
        </div>
      </section>

      <Episodes rows={r.episodes} days={r.days} />

      {(r.unmatched.length > 0) && (
        <section className={s.panel} id="match">
          <h2>Match episodes to pages</h2>
          <p>These Riverside titles don’t name their page on the site. Choose it once and it stays.</p>
          <ul className={s.match}>
            {r.unmatched.map(u => (
              <li key={u.key}>
                <label htmlFor={`m-${u.key}`}>{u.title}</label>
                <select id={`m-${u.key}`} defaultValue="?" onChange={e => onMatch(u.key, e.target.value)}>
                  <option value="?" disabled>Choose a page</option>
                  <option value="">It has no page</option>
                  {r.choices.map(c => <option key={c.slug} value={c.slug}>{c.label}</option>)}
                </select>
              </li>
            ))}
          </ul>
        </section>
      )}

      <div className={s.two}>
        <section className={s.panel}>
          <h2>From visit to listening</h2>
          <Bars empty="No visits in this period." of={visits} rows={[
            { label: 'Visited the site', n: visits }, { label: 'Opened an episode', n: r.steps.episode },
            { label: 'Went to a listening app', n: r.steps.listen }, { label: 'Went to the newsletter sign-up', n: r.steps.subscribe },
          ]} percent />
          <p className={s.note}>Each step counts once per visit.</p>
        </section>
        <section className={s.panel}>
          <h2>Where people go to listen</h2>
          <Bars empty="No listening clicks in this period." rows={r.platforms} />
          <p className={s.note}>Clicks from the site. Plays inside each app are in Riverside.</p>
        </section>
        <section className={s.panel}>
          <h2>By show</h2>
          <div className={s.scroll} tabIndex={0} role="region" aria-label="By show">
            <table className={s.table}>
              <thead><tr><th scope="col">Show</th><th scope="col" className={s.num}>Downloads</th><th scope="col" className={s.num}>All time</th><th scope="col" className={s.num}>Page views</th></tr></thead>
              <tbody>{r.shows.map(x => <tr key={x.show}><td>{x.show}<small>{x.episodes} {x.episodes === 1 ? 'episode' : 'episodes'}</small></td><td className={s.num}>{num(x.downloads)}</td><td className={s.num}>{num(x.all)}</td><td className={s.num}>{num(x.views)}</td></tr>)}</tbody>
            </table>
          </div>
        </section>
        <section className={s.panel}>
          <h2>Newsletter, support and inquiries</h2>
          <Bars rows={[...r.signups, { label: 'Substack essays opened', n: r.essays }, { label: 'Buy Me a Coffee', n: r.support }, ...r.inquiries]} empty="Nothing in this period." />
          <p className={s.note}>The last five are forms people sent.</p>
        </section>
      </div>

      <section className={s.panel}>
        <h2>Where visits come from</h2>
        {r.sources.length ? <Sources rows={r.sources} first="Source" tag /> : <p>Sources show up here with the first visits: LinkedIn, Substack, Google, ChatGPT and so on.</p>}
      </section>

      <section className={s.panel}>
        <h2>Campaigns</h2>
        {r.campaigns.length ? <Sources rows={r.campaigns} first="Campaign" /> : (
          <p>To see what one post or email brings in, end its link with <code>?utm_source=linkedin&amp;utm_campaign=layoffs-episode</code>. It gets its own row here.</p>
        )}
      </section>

      <div className={s.two}>
        <section className={s.panel}>
          <h2>Pages</h2>
          <Bars rows={r.pages.slice(0, 15).map(p => ({ label: p.name, n: p.n, href: p.path, id: p.path }))} empty="No page views in this period." />
        </section>
        <section className={s.panel}>
          <h2>Search and AI robots</h2>
          {r.robots.length ? (
            <table className={s.table}>
              <thead><tr><th scope="col">Robot</th><th scope="col">Last here</th><th scope="col" className={s.num}>Pages read</th></tr></thead>
              <tbody>{r.robots.map(b => <tr key={b.bot}><td>{b.bot}<small>{b.kind}</small></td><td>{day(b.last)}</td><td className={s.num}>{num(b.n)}</td></tr>)}</tbody>
            </table>
          ) : <p>Google, ChatGPT, Claude and other robots are listed here when they read the site.</p>}
          <p className={s.note}>Robots aren’t in any other number on this page.</p>
        </section>
      </div>

      <section className={s.panel}>
        <h2>How this is counted</h2>
        <dl className={s.setup}>
          <div><dt>Downloads</dt><dd>{r.imported ? `Imported from Riverside for ${day(r.imported.from)} to ${day(r.imported.to)}. Importing the same days again updates them.` : 'Waiting for the first Riverside export.'}</dd></div>
          <div><dt>Site</dt><dd>{r.since ? `Counted since ${day(r.since)}` : 'Waiting for the first visit'}. Only daily totals are kept, with no cookies and nothing about who visited. Browsers signed in to this admin aren’t counted.</dd></div>
          <div><dt>Password</dt><dd>{r.ownPassword ? 'This page has its own password, kept on the server.' : 'This page uses the shared admin password, which anyone can find in the site’s code. Set ANALYTICS_PASSWORD in the app’s settings to give it a private one.'}</dd></div>
        </dl>
      </section>
    </>
  )
}

function Change({ x, days }: { x: Series; days: number }) {
  if (x.prev === null) return <small>No earlier period yet</small>
  const d = x.total - x.prev
  return <small>{d === 0 ? 'Same as' : `${num(Math.abs(d))} ${d > 0 ? 'more' : 'fewer'} than`} the {period(days)} before</small>
}

function Bars({ rows, empty, percent, of }: { rows: { label: string; n: number; href?: string; id?: string }[]; empty: string; percent?: boolean; of?: number }) {
  const max = Math.max(0, ...rows.map(x => x.n))
  if (!max) return <p>{empty}</p>
  return (
    <ul className={s.bars}>
      {rows.map(x => (
        <li key={x.id ?? x.label}>
          <span className={s.barLabel}>{x.href ? <a href={x.href}>{x.label}</a> : x.label}</span>
          <span className={s.barValue}>{num(x.n)}{percent && <small>{share(x.n, of ?? 0)}</small>}</span>
          <span className={s.track} aria-hidden="true"><span style={{ width: `${x.n / max * 100}%` }} /></span>
        </li>
      ))}
    </ul>
  )
}

function Sources({ rows, first, tag }: { rows: SourceRow[]; first: string; tag?: boolean }) {
  return (
    <div className={s.scroll} tabIndex={0} role="region" aria-label={first === 'Source' ? 'Where visits come from' : 'Campaigns'}>
      <table className={s.table}>
        <thead><tr><th scope="col">{first}</th><th scope="col" className={s.num}>Visits</th><th scope="col" className={s.num}>Opened an episode</th><th scope="col" className={s.num}>Went to listen</th><th scope="col" className={s.num}>Newsletter</th><th scope="col" className={s.num}>Listen rate</th></tr></thead>
        <tbody>{rows.slice(0, 25).map(x => (
          <tr key={x.name}><td>{x.name}{tag && x.channel !== 'Other' && <small>{x.channel}</small>}</td><td className={s.num}>{num(x.visits)}</td><td className={s.num}>{num(x.episodes)}</td><td className={s.num}>{num(x.listens)}</td><td className={s.num}>{num(x.subscribes)}</td><td className={s.num}>{share(x.listens, x.visits)}</td></tr>
        ))}</tbody>
      </table>
    </div>
  )
}

type Col = 'downloads' | 'first30' | 'all' | 'views' | 'listens'
const COLS: [Col, string][] = [['downloads', 'Downloads'], ['first30', 'First 30 days'], ['all', 'All time'], ['views', 'Page views'], ['listens', 'Listening clicks']]

function Episodes({ rows, days }: { rows: EpisodeRow[]; days: number }) {
  const [by, setBy] = useState<Col>('downloads')
  const [up, setUp] = useState(false)
  const [all, setAll] = useState(false)
  const sorted = [...rows].sort((a, b) => ((b[by] ?? -1) - (a[by] ?? -1)) * (up ? -1 : 1))
  const list = all ? sorted : sorted.slice(0, 10)
  if (!rows.length) return <section className={s.panel}><h2>Episodes</h2><p>Episodes show up here with your first import or page view.</p></section>
  return (
    <section className={s.panel}>
      <h2>Episodes</h2>
      <p className={s.note}>Downloads, page views and clicks are for the last {period(days)}. The first 30 days after release are the fairest way to compare two episodes.</p>
      <div className={s.scroll} tabIndex={0} role="region" aria-label="Episodes">
        <table className={`${s.table} ${s.wide}`}>
          <thead><tr>
            <th scope="col">Episode</th>
            {COLS.map(([c, name]) => (
              <th key={c} scope="col" className={s.num} aria-sort={by === c ? (up ? 'ascending' : 'descending') : 'none'}>
                <button type="button" onClick={() => { setUp(by === c ? !up : false); setBy(c) }}>
                  <svg width="8" height="8" viewBox="0 0 8 8" aria-hidden="true" style={{ opacity: by === c ? 1 : 0, transform: up ? 'rotate(180deg)' : undefined }}><path d="M0 2h8L4 7z" fill="currentColor" /></svg>
                  {name}
                </button>
              </th>
            ))}
          </tr></thead>
          <tbody>{list.map(e => (
            <tr key={e.key}>
              <td>{e.slug ? <a href={`/shows/${e.slug}`}>{e.title}</a> : e.title}<small>{[e.show || 'Not matched to a page', e.published ? day(e.published) : e.riverside ? '' : 'Not on Riverside'].filter(Boolean).join(' · ')}</small></td>
              {COLS.map(([c]) => <td key={c} className={s.num}>{!e.riverside && (c === 'downloads' || c === 'all' || c === 'first30') ? '–' : e[c] === null ? '–' : num(e[c]!)}</td>)}
            </tr>
          ))}</tbody>
        </table>
      </div>
      {rows.length > 10 && <button type="button" className={s.quiet} onClick={() => setAll(a => !a)}>{all ? 'Show the top 10' : `Show all ${rows.length}`}</button>}
    </section>
  )
}
