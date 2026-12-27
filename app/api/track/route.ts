import { NextRequest } from 'next/server'
import { getEpisodes } from '@/lib/episodes-db'
import { ACTION_LABELS, PLACEMENTS, cleanPath, isEpisodePath, looksAutomated, sourceOf, tidy, type Action, type Step } from '@/lib/analytics/rules'
import { addAction, addSteps, addView, ensureTables } from '@/lib/analytics/store'

export const dynamic = 'force-dynamic'
export const runtime = 'nodejs'

const STEPS: Step[] = ['visit', 'episode', 'listen', 'essay', 'subscribe', 'support', 'inquiry']
const done = () => new Response(null, { status: 204 })

let slugs = new Set<string>(), slugsAt = 0
async function isEpisode(slug: string) {
  if (Date.now() - slugsAt > 5 * 60_000) {
    slugs = new Set((await getEpisodes()).map(e => e.slug))
    slugsAt = Date.now()
  }
  return slugs.has(slug)
}

// A ceiling on how fast the totals can be pushed up. Held in memory for a
// minute and never saved.
const LIMIT = 90
let minute = 0
const counts = new Map<string, number>()
function tooMany(req: NextRequest) {
  const now = Math.floor(Date.now() / 60_000)
  if (now !== minute) { minute = now; counts.clear() }
  const who = req.headers.get('cf-connecting-ip') || req.headers.get('x-forwarded-for')?.split(',')[0] || 'unknown'
  const n = (counts.get(who) ?? 0) + 1
  counts.set(who, n)
  return n > LIMIT
}

export async function POST(req: NextRequest) {
  if (!process.env.DATABASE_URL) return done()
  const site = req.headers.get('sec-fetch-site')
  if (site !== 'same-origin') return done()
  if (looksAutomated(req.headers.get('user-agent') ?? '') || tooMany(req)) return done()

  try {
    const text = await req.text()
    if (text.length > 2000) return done()
    const b = JSON.parse(text) as Record<string, unknown>
    const path = cleanPath(b.path)
    if (!path) return done()
    if (isEpisodePath(path) && !(await isEpisode(path.slice('/shows/'.length)))) return done()

    await ensureTables()
    if (b.view === true) await addView(path)
    const steps = Array.isArray(b.steps) ? STEPS.filter(s => (b.steps as unknown[]).includes(s)) : []
    if (steps.length) await addSteps(steps, sourceOf(b.referrer, b.utmSource), tidy(b.campaign, 60))
    const action = b.action as Action
    const label = String(b.label ?? ''), placement = String(b.placement ?? '')
    if (typeof action === 'string' && Object.hasOwn(ACTION_LABELS, action) && ACTION_LABELS[action].includes(label)) {
      await addAction(action, label, path, PLACEMENTS.includes(placement) ? placement : 'Page')
    }
  } catch (err) {
    console.error('/api/track', err instanceof Error ? err.message : err)
  }
  return done()
}
