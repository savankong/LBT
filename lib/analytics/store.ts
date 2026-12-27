import { createHash, timingSafeEqual } from 'crypto'
import { sql } from '@/lib/db'
import { siteDay, type Action, type Step } from './rules'
import type { RiversideEpisode } from './riverside'

// Daily totals only. No cookie, IP address, browser or visitor id is ever saved.
let ready: Promise<void> | undefined

export function ensureTables(): Promise<void> {
  if (!ready) {
    ready = createTables().catch(e => { ready = undefined; throw e })
  }
  return ready
}

async function createTables() {
  await sql.begin(async tx => {
    await tx`SET LOCAL client_min_messages = warning`
    await tx`CREATE TABLE IF NOT EXISTS analytics_views (
    day DATE NOT NULL, path TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, path))`
    await tx`CREATE TABLE IF NOT EXISTS analytics_steps (
    day DATE NOT NULL, step TEXT NOT NULL, source TEXT NOT NULL, campaign TEXT NOT NULL DEFAULT '',
    n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, step, source, campaign))`
    await tx`CREATE TABLE IF NOT EXISTS analytics_actions (
    day DATE NOT NULL, action TEXT NOT NULL, label TEXT NOT NULL, path TEXT NOT NULL, placement TEXT NOT NULL,
    n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, action, label, path, placement))`
    await tx`CREATE TABLE IF NOT EXISTS analytics_robots (
    day DATE NOT NULL, bot TEXT NOT NULL, path TEXT NOT NULL, n INTEGER NOT NULL DEFAULT 0, PRIMARY KEY (day, bot, path))`
    await tx`CREATE TABLE IF NOT EXISTS podcast_episodes (
    key TEXT PRIMARY KEY, title TEXT NOT NULL, published DATE, season TEXT NOT NULL DEFAULT '', number TEXT NOT NULL DEFAULT '',
    page_slug TEXT, updated_at TIMESTAMPTZ NOT NULL DEFAULT now())`
    await tx`CREATE TABLE IF NOT EXISTS podcast_downloads (
    day DATE NOT NULL, episode_key TEXT NOT NULL REFERENCES podcast_episodes(key) ON DELETE CASCADE,
    n INTEGER NOT NULL, PRIMARY KEY (day, episode_key))`
  })
}

export async function addView(path: string) {
  await sql`INSERT INTO analytics_views (day, path, n) VALUES (${siteDay()}, ${path}, 1)
    ON CONFLICT (day, path) DO UPDATE SET n = analytics_views.n + 1`
}

export async function addSteps(steps: Step[], source: string, campaign: string) {
  for (const step of steps) {
    await sql`INSERT INTO analytics_steps (day, step, source, campaign, n) VALUES (${siteDay()}, ${step}, ${source}, ${campaign}, 1)
      ON CONFLICT (day, step, source, campaign) DO UPDATE SET n = analytics_steps.n + 1`
  }
}

export async function addAction(action: Action, label: string, path: string, placement: string) {
  await sql`INSERT INTO analytics_actions (day, action, label, path, placement, n) VALUES (${siteDay()}, ${action}, ${label}, ${path}, ${placement}, 1)
    ON CONFLICT (day, action, label, path, placement) DO UPDATE SET n = analytics_actions.n + 1`
}

export async function addRobot(bot: string, path: string) {
  await ensureTables()
  await sql`INSERT INTO analytics_robots (day, bot, path, n) VALUES (${siteDay()}, ${bot}, ${path}, 1)
    ON CONFLICT (day, bot, path) DO UPDATE SET n = analytics_robots.n + 1`
}

/** Saves an export. Importing the same or an overlapping file again updates the same days. */
export async function saveDownloads(files: RiversideEpisode[][]) {
  await ensureTables()
  return sql.begin(async tx => {
    let days = 0
    const seen = new Set<string>()
    for (const file of files) {
      for (const ep of file) {
        // An episode that was renumbered keeps the row it already has.
        const [old] = await tx`SELECT key FROM podcast_episodes WHERE key = ${ep.key}
          OR (title = ${ep.title} AND published IS NOT DISTINCT FROM ${ep.published}::date)
          ORDER BY (key = ${ep.key}) DESC LIMIT 1`
        const key = (old?.key as string | undefined) ?? ep.key
        await tx`INSERT INTO podcast_episodes (key, title, published, season, number)
          VALUES (${key}, ${ep.title}, ${ep.published}, ${ep.season}, ${ep.number})
          ON CONFLICT (key) DO UPDATE SET title = EXCLUDED.title, published = EXCLUDED.published,
            season = EXCLUDED.season, number = EXCLUDED.number, updated_at = now()`
        const rows = ep.days.map(d => ({ day: d.day, episode_key: key, n: d.n }))
        await tx`INSERT INTO podcast_downloads ${tx(rows, 'day', 'episode_key', 'n')}
          ON CONFLICT (day, episode_key) DO UPDATE SET n = EXCLUDED.n`
        for (const d of ep.days) seen.add(d.day)
        days += ep.days.length
      }
    }
    const all = [...seen].sort()
    return { episodes: new Set(files.flat().map(e => e.key)).size, days: all.length, from: all[0], to: all[all.length - 1], rows: days }
  })
}

// ── Who may read this ────────────────────────────────────────────────────────

/** ANALYTICS_PASSWORD stays on the server; without it the shared admin password is used. */
export function checkPassword(given: string | null): 'ok' | 'no' | 'unset' {
  const want = process.env.ANALYTICS_PASSWORD || process.env.NEXT_PUBLIC_ADMIN_PASSWORD
  if (!want) return 'unset'
  const h = (s: string) => createHash('sha256').update(s).digest()
  return given && timingSafeEqual(h(given), h(want)) ? 'ok' : 'no'
}

export function denied(req: Request): Response | null {
  let given = req.headers.get('x-admin-password')
  try { given = given && decodeURIComponent(given) } catch { given = null }
  const r = checkPassword(given)
  if (r === 'ok') return null
  return r === 'unset'
    ? Response.json({ error: 'No admin password is set on the server. Add ANALYTICS_PASSWORD to the app’s settings.' }, { status: 503 })
    : Response.json({ error: 'Wrong password' }, { status: 401 })
}
