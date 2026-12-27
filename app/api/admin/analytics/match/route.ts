import { NextRequest } from 'next/server'
import { sql } from '@/lib/db'
import { getEpisodes } from '@/lib/episodes-db'
import { denied, ensureTables } from '@/lib/analytics/store'

export const dynamic = 'force-dynamic'

/** Joins a Riverside episode to its page. '' says it has no page; null goes back to matching by title. */
export async function PUT(req: NextRequest) {
  const no = denied(req)
  if (no) return no
  const { key, slug } = await req.json().catch(() => ({})) as { key?: unknown; slug?: unknown }
  if (typeof key !== 'string' || (slug !== null && typeof slug !== 'string')) return Response.json({ error: 'Choose a page.' }, { status: 400 })
  try {
    if (slug && !(await getEpisodes()).some(e => e.slug === slug)) return Response.json({ error: 'That page no longer exists.' }, { status: 400 })
    await ensureTables()
    const r = await sql`UPDATE podcast_episodes SET page_slug = ${slug} WHERE key = ${key}`
    return r.count ? Response.json({ ok: true }) : Response.json({ error: 'That episode isn’t here any more.' }, { status: 404 })
  } catch (err) {
    console.error('/api/admin/analytics/match', err)
    return Response.json({ error: 'That couldn’t be saved.' }, { status: 500 })
  }
}
