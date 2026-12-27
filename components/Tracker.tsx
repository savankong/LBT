'use client'
import { useEffect } from 'react'
import { usePathname } from 'next/navigation'
import { linkAction, type Action, type Step } from '@/lib/analytics/rules'

// Adds to the day's totals on /admin/analytics. A visit is remembered only in
// this browser, for 30 minutes after the last page, so each step counts once.
const VISIT_KEY = 'lbt_visit'
const VISIT_MS = 30 * 60_000

interface Visit { referrer: string; utmSource: string; campaign: string; steps: Step[]; last: number }
let memory: Visit | null = null

function isAdminBrowser() {
  try { return !!(localStorage.getItem('lbt_admin_pw') || localStorage.getItem('lbt_analytics_pw')) } catch { return false }
}

function currentVisit(): Visit {
  try { memory = JSON.parse(localStorage.getItem(VISIT_KEY) ?? 'null') ?? memory } catch { /* storage is blocked */ }
  if (!memory || !Array.isArray(memory.steps) || Date.now() - memory.last > VISIT_MS) {
    const q = new URLSearchParams(location.search)
    memory = {
      referrer: document.referrer, utmSource: q.get('utm_source') ?? '', campaign: q.get('utm_campaign') ?? '',
      steps: [], last: 0,
    }
  }
  return memory
}

function send(want: Step[], extra: Record<string, unknown>) {
  if (location.pathname.startsWith('/admin') || isAdminBrowser()) return
  const v = currentVisit()
  const steps = want.filter(s => !v.steps.includes(s))
  v.steps.push(...steps)
  v.last = Date.now()
  try { localStorage.setItem(VISIT_KEY, JSON.stringify(v)) } catch { /* storage is blocked */ }
  // Only the referring site's address goes along, never the page or search on it.
  let referrer = ''
  try { referrer = v.referrer ? `${new URL(v.referrer).origin}/` : '' } catch { /* not a link */ }
  fetch('/api/track', {
    method: 'POST', keepalive: true, headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ path: location.pathname, steps, referrer, utmSource: v.utmSource, campaign: v.campaign, ...extra }),
  }).catch(() => {})
}

/** Counts something the visitor did on this page. */
export function track(action: Action, label: string, placement = 'Page') {
  try { send([action], { action, label, placement }) } catch { /* counting never gets in the way */ }
}

function placementOf(el: Element) {
  if (el.closest('nav, .nav-mobile')) return 'Menu'
  if (el.closest('.nl-banner')) return 'Newsletter banner'
  if (el.closest('footer')) return 'Footer'
  return 'Page'
}

let lastView = ''

export default function Tracker() {
  const path = usePathname()

  useEffect(() => {
    if (path === lastView) return
    lastView = path
    try { send(/^\/shows\/./.test(path) ? ['visit', 'episode'] : ['visit'], { view: true }) } catch { /* as above */ }
  }, [path])

  useEffect(() => {
    const onClick = (e: MouseEvent) => {
      if (e.type === 'auxclick' && e.button !== 1) return
      const a = (e.target as Element | null)?.closest?.('a[href]') as HTMLAnchorElement | null
      const what = a && linkAction(a.href)
      if (a && what) track(what.action, what.label, placementOf(a))
    }
    document.addEventListener('click', onClick, true)
    document.addEventListener('auxclick', onClick, true)
    return () => {
      document.removeEventListener('click', onClick, true)
      document.removeEventListener('auxclick', onClick, true)
    }
  }, [])

  return null
}
