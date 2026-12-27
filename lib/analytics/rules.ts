// What the counters accept and how they name things. Nothing here touches the
// database, so it can be tested by itself (tests/analytics.test.ts).

export const SITE_TZ = 'America/Los_Angeles'

/** YYYY-MM-DD in the show's own time zone. */
export function siteDay(at: Date = new Date()): string {
  return new Intl.DateTimeFormat('en-CA', { timeZone: SITE_TZ, year: 'numeric', month: '2-digit', day: '2-digit' }).format(at)
}

export function addDays(day: string, n: number): string {
  const d = new Date(`${day}T00:00:00Z`)
  d.setUTCDate(d.getUTCDate() + n)
  return d.toISOString().slice(0, 10)
}

export function daysBetween(a: string, b: string): number {
  return Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86400000)
}

// ── Pages ────────────────────────────────────────────────────────────────────

export const PAGES: Record<string, string> = {
  '/': 'Home', '/shows': 'All episodes', '/guests': 'Guests', '/about': 'About',
  '/newsletter': 'Newsletter', '/book': 'The Book', '/tools': 'Toolkit', '/sponsor': 'Sponsor',
  '/become-a-sponsor': 'Become a Sponsor', '/build': 'Build Your Own Show', '/contact': 'Contact',
  '/faq': 'FAQ', '/guest-submission': 'Guest Submission',
}

/** The path as it is stored, or null for anything that is not a page of the site. */
export function cleanPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length > 200) return null
  let p = raw.split(/[?#]/)[0].toLowerCase()
  if (p.length > 1) p = p.replace(/\/+$/, '')
  if (p in PAGES) return p
  return /^\/shows\/[a-z0-9-]{1,140}$/.test(p) ? p : null
}

export const isEpisodePath = (p: string) => p.startsWith('/shows/')

// ── Where a visit came from ──────────────────────────────────────────────────

export type Channel = 'AI' | 'Search' | 'Social' | 'Podcast app' | 'Newsletter' | 'Other'

const SOURCES: [RegExp, string, Channel][] = [
  [/(^|\.)(chatgpt|openai)\.com$|^chatgpt$/, 'ChatGPT', 'AI'],
  [/(^|\.)claude\.ai$|^claude$/, 'Claude', 'AI'],
  [/(^|\.)perplexity\.ai$|^perplexity$/, 'Perplexity', 'AI'],
  [/^(gemini|bard)\.google\.com$|^gemini$/, 'Gemini', 'AI'],
  [/^copilot\.microsoft\.com$|^copilot$/, 'Copilot', 'AI'],
  [/^podcasts\.google\./, 'Google Podcasts', 'Podcast app'],
  [/^(mail|inbox)\.google\.com$|^gmail$/, 'Gmail', 'Other'],
  [/(^|\.)google\.[a-z.]+$|^google$|^com\.google\.android\.googlequicksearchbox$/, 'Google', 'Search'],
  [/(^|\.)bing\.com$|^bing$/, 'Bing', 'Search'],
  [/(^|\.)duckduckgo\.com$|^duckduckgo$/, 'DuckDuckGo', 'Search'],
  [/(^|\.)yahoo\.[a-z.]+$|^yahoo$/, 'Yahoo', 'Search'],
  [/(^|\.)ecosia\.org$/, 'Ecosia', 'Search'],
  [/^search\.brave\.com$/, 'Brave', 'Search'],
  [/(^|\.)substack\.com$|^substack$|^newsletter$/, 'Substack', 'Newsletter'],
  [/(^|\.)linkedin\.com$|^lnkd\.in$|^linkedin$|^com\.linkedin\.android$/, 'LinkedIn', 'Social'],
  [/(^|\.)instagram\.com$|^instagram$|^ig$/, 'Instagram', 'Social'],
  [/(^|\.)facebook\.com$|^fb\.(com|me)$|^facebook$|^fb$/, 'Facebook', 'Social'],
  [/(^|\.)threads\.(net|com)$|^threads$/, 'Threads', 'Social'],
  [/(^|\.)tiktok\.com$|^tiktok$/, 'TikTok', 'Social'],
  [/^t\.co$|(^|\.)(twitter|x)\.com$|^twitter$|^x$/, 'X', 'Social'],
  [/(^|\.)bsky\.app$|^bluesky$/, 'Bluesky', 'Social'],
  [/(^|\.)reddit\.com$|^reddit$/, 'Reddit', 'Social'],
  [/(^|\.)youtube\.com$|^youtu\.be$|^youtube$/, 'YouTube', 'Podcast app'],
  [/(^|\.)spotify\.com$|^spotify$/, 'Spotify', 'Podcast app'],
  [/^podcasts\.apple\.com$|^apple(-?podcasts)?$/, 'Apple Podcasts', 'Podcast app'],
  [/(^|\.)riverside\.(fm|com)$|^riverside$/, 'Riverside', 'Podcast app'],
  [/(^|\.)buymeacoffee\.com$/, 'Buy Me a Coffee', 'Other'],
]

const OWN_HOST = /(^|\.)lifebetweentitles\.com$/

/** A short name for where a visit came from. Only the site's name is kept, never the full link. */
export function sourceOf(referrer: unknown, utmSource: unknown): string {
  const tag = tidy(utmSource, 40).toLowerCase()
  let host = ''
  if (typeof referrer === 'string' && referrer) {
    try { host = new URL(referrer).hostname.toLowerCase().replace(/^www\./, '') } catch { /* not a link */ }
  }
  for (const s of [tag, host]) {
    if (!s) continue
    const known = SOURCES.find(([re]) => re.test(s))
    if (known) return known[1]
  }
  if (tag) return tag
  if (!host || OWN_HOST.test(host)) return 'Direct'
  return host.slice(0, 60)
}

export const channelOf = (source: string): Channel =>
  SOURCES.find(s => s[1] === source)?.[2] ?? 'Other'

export function tidy(v: unknown, max: number): string {
  return typeof v === 'string' ? v.replace(/[^\p{L}\p{N} ._+:/&-]/gu, '').trim().slice(0, max) : ''
}

// ── Links out ────────────────────────────────────────────────────────────────

export type Action = 'listen' | 'essay' | 'subscribe' | 'support' | 'inquiry'
export type Step = 'visit' | 'episode' | Action

/** What a click on an outside link means for the show, or null when it isn't counted. */
export function linkAction(href: string): { action: Action; label: string } | null {
  let u: URL
  try { u = new URL(href) } catch { return null }
  const h = u.hostname.toLowerCase().replace(/^www\./, '')
  if (/(^|\.)spotify\.com$/.test(h)) return { action: 'listen', label: 'Spotify' }
  if (h === 'podcasts.apple.com') return { action: 'listen', label: 'Apple Podcasts' }
  if (/(^|\.)youtube\.com$/.test(h) || h === 'youtu.be') return { action: 'listen', label: 'YouTube' }
  if (h === 'music.amazon.com' || h === 'podcasts.amazon.com') return { action: 'listen', label: 'Amazon Music' }
  if (h === 'lifebetweentitles.substack.com') {
    return u.pathname.startsWith('/p/') ? { action: 'essay', label: 'Substack essay' } : { action: 'subscribe', label: 'Substack link' }
  }
  if (h === 'buymeacoffee.com') return { action: 'support', label: 'Buy Me a Coffee' }
  return null
}

export const ACTION_LABELS: Record<Action, string[]> = {
  listen: ['Spotify', 'Apple Podcasts', 'YouTube', 'Amazon Music'],
  essay: ['Substack essay'],
  subscribe: ['Substack link', 'Newsletter form'],
  support: ['Buy Me a Coffee'],
  inquiry: ['Sponsor Inquiry', 'Guest Submission', 'Contact Form', 'Build Your Own Show', 'Book Early Access'],
}
export const PLACEMENTS = ['Menu', 'Newsletter banner', 'Page', 'Footer']

// ── Robots ───────────────────────────────────────────────────────────────────

export type BotKind = 'AI answers' | 'AI training' | 'Search'

const BOTS: [RegExp, string, BotKind][] = [
  [/ChatGPT-User/i, 'ChatGPT (reading for someone)', 'AI answers'],
  [/OAI-SearchBot/i, 'ChatGPT search', 'AI answers'],
  [/Claude-(User|SearchBot)|Claude-Web/i, 'Claude (reading for someone)', 'AI answers'],
  [/Perplexity(Bot|-User)/i, 'Perplexity', 'AI answers'],
  [/DuckAssistBot/i, 'DuckDuckGo answers', 'AI answers'],
  [/GPTBot/i, 'OpenAI', 'AI training'],
  [/ClaudeBot|anthropic-ai/i, 'Anthropic', 'AI training'],
  [/CCBot/i, 'Common Crawl', 'AI training'],
  [/meta-externalagent/i, 'Meta', 'AI training'],
  [/Bytespider/i, 'ByteDance', 'AI training'],
  [/Amazonbot/i, 'Amazon', 'AI training'],
  [/Googlebot|Google-InspectionTool/i, 'Google', 'Search'],
  [/bingbot/i, 'Bing', 'Search'],
  [/Applebot/i, 'Apple', 'Search'],
  [/DuckDuckBot/i, 'DuckDuckGo', 'Search'],
  [/YandexBot/i, 'Yandex', 'Search'],
]
export const botOf = (ua: string): string | null => BOTS.find(([re]) => re.test(ua))?.[1] ?? null
export const botKind = (name: string): BotKind => BOTS.find(b => b[1] === name)?.[2] ?? 'Search'
export const looksAutomated = (ua: string) =>
  !ua || /bot|crawl|spider|slurp|headless|lighthouse|preview|facebookexternalhit|curl|wget|python|axios|node-fetch|monitor/i.test(ua)
