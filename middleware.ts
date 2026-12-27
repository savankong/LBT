import { NextResponse, type NextFetchEvent, type NextRequest } from 'next/server'
import { botOf, cleanPath } from '@/lib/analytics/rules'
import { addRobot } from '@/lib/analytics/store'

// Counts search and AI robots, which don't run the page's own counter.
// People pass straight through.
export function middleware(req: NextRequest, event: NextFetchEvent) {
  const bot = botOf(req.headers.get('user-agent') ?? '')
  const path = bot && req.method === 'GET' ? cleanPath(req.nextUrl.pathname) : null
  if (bot && path && process.env.DATABASE_URL) {
    event.waitUntil(addRobot(bot, path).catch(err => console.error('robot count', err instanceof Error ? err.message : err)))
  }
  return NextResponse.next()
}

export const config = {
  runtime: 'nodejs',
  matcher: ['/((?!api|admin|_next|.*\\..*).*)'],
}
