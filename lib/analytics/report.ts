import { sql } from '@/lib/db'
import { getEpisodes } from '@/lib/episodes-db'
import { ACTION_LABELS, PAGES, addDays, botKind, channelOf, daysBetween, isEpisodePath, siteDay, type Channel, type Step } from './rules'
import { matchEpisode } from './riverside'
import { ensureTables } from './store'

// Whole weeks, so a period always holds the same weekdays as the one before it.
export const RANGES = [7, 28, 91, 364] as const

export interface Point { from: string; to: string; n: number }
export interface Series { key: 'downloads' | 'visits' | 'listens' | 'subscribes'; total: number; prev: number | null; from: string; to: string; points: Point[] }
export interface EpisodeRow {
  key: string; riverside: boolean; slug: string | null; title: string; guest: string; show: string; published: string | null
  downloads: number; all: number; first30: number | null; views: number; listens: number
}
export interface SourceRow { name: string; channel: Channel; visits: number; episodes: number; listens: number; subscribes: number }
export interface Todo { text: string; detail?: string; href?: string; go?: string; act?: 'import' | 'match' }
export interface Report {
  days: number; from: string; to: string; weekly: boolean
  headline: string[]; todo: Todo[]
  series: Series[]
  since: string | null
  imported: { from: string; to: string; at: string; missing: number } | null
  steps: { visit: number; episode: number; listen: number; subscribe: number }
  episodes: EpisodeRow[]
  shows: { show: string; episodes: number; downloads: number; all: number; views: number; listens: number }[]
  platforms: { label: string; n: number }[]
  sources: SourceRow[]; campaigns: SourceRow[]
  signups: { label: string; n: number }[]; inquiries: { label: string; n: number }[]; support: number; essays: number
  pages: { path: string; name: string; n: number }[]
  robots: { bot: string; kind: string; n: number; last: string }[]
  unmatched: { key: string; title: string }[]
  choices: { slug: string; label: string }[]
  ownPassword: boolean
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0)
export const niceDay = (d: string, year = false) =>
  new Date(`${d}T00:00:00Z`).toLocaleDateString('en-US', { timeZone: 'UTC', month: 'short', day: 'numeric', ...(year ? { year: 'numeric' } : {}) })
/** The period in words: weeks once it is longer than a month. */
export const periodName = (days: number) => days > 28 ? `${days / 7} weeks` : `${days} days`
const count = (n: number, one: string, many = `${one}s`) => `${n.toLocaleString('en-US')} ${n === 1 ? one : many}`

function against(n: number, prev: number | null, days: number): string {
  if (prev === null) return ''
  if (n === prev) return `, the same as the ${periodName(days)} before`
  return `, ${n > prev ? 'up' : 'down'} from ${prev.toLocaleString('en-US')} in the ${periodName(days)} before`
}

function buckets(byDay: Map<string, number>, from: string, days: number): Point[] {
  const step = days > 28 ? 7 : 1
  const out: Point[] = []
  for (let i = 0; i < days; i += step) {
    const a = addDays(from, i)
    out.push({ from: a, to: addDays(a, step - 1), n: sum(Array.from({ length: step }, (_, k) => byDay.get(addDays(a, k)) ?? 0)) })
  }
  return out
}

export async function buildReport(days: number): Promise<Report> {
  await ensureTables()
  const to = siteDay(), from = addDays(to, 1 - days), prevFrom = addDays(from, -days)

  const [site, stepRows, actionRows, viewRows, robotRows, [first], podEps, dl, [cover]] = await Promise.all([
    getEpisodes(),
    sql`SELECT day::text, step, source, campaign, n FROM analytics_steps WHERE day BETWEEN ${prevFrom} AND ${to}`,
    sql`SELECT day::text, action, label, path, n FROM analytics_actions WHERE day BETWEEN ${prevFrom} AND ${to}`,
    sql`SELECT path, sum(n)::int AS n FROM analytics_views WHERE day BETWEEN ${from} AND ${to} GROUP BY path ORDER BY 2 DESC`,
    sql`SELECT bot, sum(n)::int AS n, max(day)::text AS last FROM analytics_robots WHERE day BETWEEN ${from} AND ${to} GROUP BY bot ORDER BY 2 DESC`,
    sql`SELECT min(day)::text AS day FROM analytics_views`,
    sql`SELECT key, title, published::text, page_slug, updated_at FROM podcast_episodes`,
    sql`SELECT day::text, episode_key AS key, n FROM podcast_downloads WHERE n > 0`,
    sql`SELECT min(day)::text AS a, max(day)::text AS b, count(DISTINCT day)::int AS n FROM podcast_downloads`,
  ])

  const since = (first?.day as string | null) ?? null
  const siteHasPrev = !!since && since <= prevFrom
  const imported = cover?.a ? {
    from: cover.a as string, to: cover.b as string,
    at: podEps.map(e => (e.updated_at as Date).toISOString()).sort().at(-1)!,
    missing: daysBetween(cover.a, cover.b) + 1 - cover.n,
  } : null

  // Downloads end on the last imported day, so days not imported yet never read as zero.
  const dTo = imported && imported.to < to ? imported.to : to
  const dFrom = addDays(dTo, 1 - days), dPrev = addDays(dFrom, -days)
  const dlDay = new Map<string, number>()
  const perEp = new Map<string, { range: number; all: number; first30: number }>()
  const pub = new Map(podEps.map(e => [e.key as string, e.published as string | null]))
  for (const r of dl) {
    dlDay.set(r.day, (dlDay.get(r.day) ?? 0) + r.n)
    const e = perEp.get(r.key) ?? { range: 0, all: 0, first30: 0 }
    e.all += r.n
    if (r.day >= dFrom && r.day <= dTo) e.range += r.n
    const p = pub.get(r.key)
    if (p && r.day >= p && r.day < addDays(p, 30)) e.first30 += r.n
    perEp.set(r.key, e)
  }

  const stepDays = (step: Step) => {
    const m = new Map<string, number>()
    for (const r of stepRows) if (r.step === step) m.set(r.day, (m.get(r.day) ?? 0) + r.n)
    return m
  }
  const actionDays = (action: string) => {
    const m = new Map<string, number>()
    for (const r of actionRows) if (r.action === action) m.set(r.day, (m.get(r.day) ?? 0) + r.n)
    return m
  }
  const between = (m: Map<string, number>, a: string, b: string) => sum([...m].filter(([d]) => d >= a && d <= b).map(([, n]) => n))
  const siteSeries = (key: Series['key'], m: Map<string, number>): Series => ({
    key, from, to, total: between(m, from, to), prev: siteHasPrev ? between(m, prevFrom, addDays(from, -1)) : null, points: buckets(m, from, days),
  })
  const downloads: Series = {
    key: 'downloads', from: dFrom, to: dTo, total: between(dlDay, dFrom, dTo),
    prev: imported && imported.from <= dPrev ? between(dlDay, dPrev, addDays(dFrom, -1)) : null, points: buckets(dlDay, dFrom, days),
  }
  const visits = siteSeries('visits', stepDays('visit'))
  const listens = siteSeries('listens', actionDays('listen'))
  const subscribes = siteSeries('subscribes', actionDays('subscribe'))

  const stepsNow = stepRows.filter(r => r.day >= from), actionsNow = actionRows.filter(r => r.day >= from)
  const stepTotal = (s: Step) => sum(stepsNow.filter(r => r.step === s).map(r => r.n))

  const rowsBy = (field: 'source' | 'campaign'): SourceRow[] => {
    const m = new Map<string, SourceRow>()
    for (const r of stepsNow) {
      const name = r[field] as string
      if (!name) continue
      const row = m.get(name) ?? { name, channel: channelOf(field === 'source' ? name : r.source), visits: 0, episodes: 0, listens: 0, subscribes: 0 }
      if (r.step === 'visit') row.visits += r.n
      if (r.step === 'episode') row.episodes += r.n
      if (r.step === 'listen') row.listens += r.n
      if (r.step === 'subscribe') row.subscribes += r.n
      m.set(name, row)
    }
    return [...m.values()].sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name))
  }
  const labels = (action: keyof typeof ACTION_LABELS) => ACTION_LABELS[action]
    .map(label => ({ label, n: sum(actionsNow.filter(r => r.action === action && r.label === label).map(r => r.n)) }))
    .sort((a, b) => b.n - a.n)

  // Episodes: every one on Riverside, joined to its page, then published pages without downloads.
  const live = (s: string) => s.toLowerCase() === 'published'
  const bySlug = new Map(site.map(e => [e.slug, e]))
  const asPages = site.map(e => ({ slug: e.slug, guest: e.guest, title: e.youtubeTitle }))
  const viewsAt = new Map(viewRows.map(r => [r.path as string, r.n as number]))
  const listensAt = new Map<string, number>()
  for (const r of actionsNow) if (r.action === 'listen') listensAt.set(r.path, (listensAt.get(r.path) ?? 0) + r.n)
  const taken = new Set<string>()
  const episodes: EpisodeRow[] = podEps.map(p => {
    // '' means someone said this one has no page.
    const slug = p.page_slug !== null ? (bySlug.has(p.page_slug) ? p.page_slug as string : null) : matchEpisode(p.title, asPages)
    const page = slug ? bySlug.get(slug) : undefined
    const d = perEp.get(p.key) ?? { range: 0, all: 0, first30: 0 }
    const covered = p.published && imported && imported.from <= p.published && imported.to >= addDays(p.published, 29)
    const first = !!slug && !taken.has(slug)
    if (slug) taken.add(slug)
    return {
      key: p.key, riverside: true, slug, title: p.title, guest: page?.guest ?? '', show: page?.show ?? '', published: p.published,
      downloads: d.range, all: d.all, first30: covered ? d.first30 : null,
      views: first ? viewsAt.get(`/shows/${slug}`) ?? 0 : 0, listens: first ? listensAt.get(`/shows/${slug}`) ?? 0 : 0,
    }
  })
  for (const e of site) {
    if (taken.has(e.slug)) continue
    const views = viewsAt.get(`/shows/${e.slug}`) ?? 0
    if (!live(e.status) && !views) continue
    episodes.push({
      key: `page:${e.slug}`, riverside: false, slug: e.slug, title: e.youtubeTitle || e.guest, guest: e.guest, show: e.show, published: null,
      downloads: 0, all: 0, first30: null, views, listens: listensAt.get(`/shows/${e.slug}`) ?? 0,
    })
  }
  episodes.sort((a, b) => b.downloads - a.downloads || b.all - a.all || b.views - a.views || a.title.localeCompare(b.title))

  const shows = ['Life Between Titles', 'Work Unscripted', 'Office Hours', ''].map(show => {
    const es = episodes.filter(e => e.show === show)
    return {
      show: show || 'Not matched to a page', episodes: es.length, downloads: sum(es.map(e => e.downloads)), all: sum(es.map(e => e.all)),
      views: sum(es.map(e => e.views)), listens: sum(es.map(e => e.listens)),
    }
  }).filter(s => s.episodes)

  const unmatched = podEps.filter(p => p.page_slug === null && !matchEpisode(p.title, asPages)).map(p => ({ key: p.key as string, title: p.title as string }))

  // ── The brief ──
  const headline: string[] = []
  if (imported) {
    headline.push(`${count(downloads.total, 'download')} in the ${periodName(days)} to ${niceDay(dTo)}${against(downloads.total, downloads.prev, days)}.`)
    const top = episodes[0]
    if (top && top.downloads >= 5) headline.push(`Most downloaded: “${top.title}” with ${top.downloads.toLocaleString('en-US')}.`)
  } else headline.push('No downloads have been imported yet.')
  if (since) headline.push(`The site had ${count(visits.total, 'visit')}${against(visits.total, visits.prev, days)}, and ${count(stepTotal('listen'), 'of them', 'of them')} went on to a listening app.`)
  else headline.push('No visits have been counted yet.')

  const todo: Todo[] = []
  if (!imported) todo.push({ text: 'Import your downloads from Riverside', detail: 'Export the CSV from your podcast’s analytics there, up to 90 days at a time, then add the files here.', act: 'import' })
  else {
    const behind = daysBetween(imported.to, to)
    if (behind > 7) todo.push({ text: `Import the latest downloads from Riverside`, detail: `The last day here is ${niceDay(imported.to, true)}, ${behind} days ago.`, act: 'import' })
    if (imported.missing) todo.push({ text: `Fill in ${count(imported.missing, 'missing day')} of downloads`, detail: `Between ${niceDay(imported.from, true)} and ${niceDay(imported.to, true)}.`, act: 'import' })
  }
  const lastPub = podEps.map(e => e.published as string | null).filter((d): d is string => !!d).sort().at(-1)
  const waiting = site.filter(e => e.status.toLowerCase() === 'recorded')
  if (lastPub && imported && daysBetween(lastPub, imported.to) > 30) {
    todo.push({
      text: waiting.length ? `Publish a recorded episode (${waiting.length} waiting)` : 'Publish a new episode',
      detail: `The newest one on Riverside is from ${niceDay(lastPub, true)}.${waiting.length ? ` Recorded: ${waiting.slice(0, 4).map(e => e.guest).join(', ')}${waiting.length > 4 ? ` and ${waiting.length - 4} more` : ''}.` : ''}`,
      href: '/admin', go: 'Open Episodes',
    })
  }
  const published = site.filter(e => live(e.status))
  const noLink = new Set(published.filter(e => !e.youtubeUrl && !e.spotifyUrl && !e.appleUrl && !e.amazonUrl).map(e => e.slug))
  if (noLink.size) {
    const best = [...episodes].filter(e => e.slug && noLink.has(e.slug)).sort((a, b) => b.all - a.all || b.views - a.views).slice(0, 3)
    todo.push({
      text: `Add listening links to ${count(noLink.size, 'published episode')}`,
      detail: `Their Spotify button opens the show, and there is no Apple Podcasts or YouTube button. Start with ${best.map(e => e.guest === 'Savan Kong' ? `“${bySlug.get(e.slug!)!.youtubeTitle}”` : e.guest).join(', ')}.`,
      href: '/admin', go: 'Open Episodes',
    })
  }
  if (unmatched.length) todo.push({ text: `Say which page ${unmatched.length === 1 ? 'one Riverside episode belongs' : `${unmatched.length} Riverside episodes belong`} to`, detail: 'Their titles differ from the site’s, so views and listens can’t be put beside their downloads yet.', act: 'match' })

  return {
    days, from, to, weekly: days > 28, headline, todo, since, imported,
    series: [downloads, visits, listens, subscribes],
    steps: { visit: stepTotal('visit'), episode: stepTotal('episode'), listen: stepTotal('listen'), subscribe: stepTotal('subscribe') },
    episodes, shows, platforms: labels('listen'),
    sources: rowsBy('source'), campaigns: rowsBy('campaign'),
    signups: labels('subscribe'), inquiries: labels('inquiry'), support: labels('support')[0].n, essays: labels('essay')[0].n,
    pages: viewRows.map(r => {
      const e = isEpisodePath(r.path) ? bySlug.get(r.path.slice('/shows/'.length)) : undefined
      return { path: r.path, name: PAGES[r.path] ?? (e ? (e.guest === 'Savan Kong' ? e.youtubeTitle : e.guest) : r.path), n: r.n }
    }),
    robots: robotRows.map(r => ({ bot: r.bot, kind: botKind(r.bot), n: r.n, last: r.last })),
    unmatched,
    choices: site.map(e => ({ slug: e.slug, label: `${e.guest}: ${e.youtubeTitle || e.show}` })).sort((a, b) => a.label.localeCompare(b.label)),
    ownPassword: !!process.env.ANALYTICS_PASSWORD,
  }
}
