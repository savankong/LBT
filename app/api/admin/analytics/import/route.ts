import { NextRequest } from 'next/server'
import { parseRiverside, type RiversideEpisode } from '@/lib/analytics/riverside'
import { denied, saveDownloads } from '@/lib/analytics/store'

export const dynamic = 'force-dynamic'
const MAX = 5_000_000

export async function POST(req: NextRequest) {
  const no = denied(req)
  if (no) return no
  let files: File[]
  try {
    files = (await req.formData()).getAll('file').filter((f): f is File => typeof f !== 'string')
  } catch {
    return Response.json({ error: 'No file arrived. Try again.' }, { status: 400 })
  }
  if (!files.length || files.length > 20) return Response.json({ error: 'Choose between 1 and 20 CSV files.' }, { status: 400 })

  // Every file is read before anything is saved, so one bad file leaves the numbers as they were.
  const parsed: RiversideEpisode[][] = []
  for (const f of files) {
    if (f.size > MAX) return Response.json({ error: `${f.name}: this file is over 5 MB.` }, { status: 400 })
    try { parsed.push(parseRiverside(await f.text())) } catch (e) {
      return Response.json({ error: `${f.name}: ${e instanceof Error ? e.message : 'it couldn’t be read.'} Nothing was imported.` }, { status: 400 })
    }
  }
  try {
    return Response.json(await saveDownloads(parsed))
  } catch (err) {
    console.error('/api/admin/analytics/import', err)
    return Response.json({ error: 'The downloads couldn’t be saved. Nothing was imported.' }, { status: 500 })
  }
}
