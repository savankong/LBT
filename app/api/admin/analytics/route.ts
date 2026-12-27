import { NextRequest } from 'next/server'
import { RANGES, buildReport } from '@/lib/analytics/report'
import { denied } from '@/lib/analytics/store'

export const dynamic = 'force-dynamic'

export async function GET(req: NextRequest) {
  const no = denied(req)
  if (no) return no
  const asked = Number(req.nextUrl.searchParams.get('days'))
  try {
    return Response.json(await buildReport(RANGES.find(r => r === asked) ?? 28), { headers: { 'Cache-Control': 'no-store' } })
  } catch (err) {
    console.error('/api/admin/analytics', err)
    return Response.json({ error: 'The numbers couldn’t be read from the database.' }, { status: 500 })
  }
}
