// Reads the CSV that Riverside exports from Analytics: one row per episode,
// then one column per day.

export interface RiversideEpisode {
  key: string
  title: string
  published: string | null
  season: string
  number: string
  days: { day: string; n: number }[]
}

export function parseCsv(text: string): string[][] {
  const rows: string[][] = []
  let row: string[] = [], cell = '', quoted = false
  const src = text.replace(/^\uFEFF/, '')
  for (let i = 0; i < src.length; i++) {
    const c = src[i]
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') { cell += '"'; i++ }
      else if (c === '"') quoted = false
      else cell += c
    } else if (c === '"') quoted = true
    else if (c === ',') { row.push(cell); cell = '' }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && src[i + 1] === '\n') i++
      row.push(cell); cell = ''
      if (row.some(x => x.trim())) rows.push(row)
      row = []
    } else cell += c
  }
  row.push(cell)
  if (row.some(x => x.trim())) rows.push(row)
  return rows
}

const DAY = /^\d{4}-\d{2}-\d{2}$/
const isDay = (s: string) => DAY.test(s) && !Number.isNaN(Date.parse(`${s}T00:00:00Z`))

/** An episode keeps its key when its title is edited, so a later export updates the same rows. */
export function episodeKey(title: string, published: string | null, season: string, number: string): string {
  return published && number ? `${published}/s${season || '0'}/e${number}` : `title:${normalise(title)}`
}

export function parseRiverside(text: string): RiversideEpisode[] {
  const rows = parseCsv(text)
  const head = (rows[0] ?? []).map(h => h.trim())
  const at = (name: string) => head.findIndex(h => h.toLowerCase() === name)
  const iTitle = at('episode')
  const dayCols = head.map((h, i) => ({ day: h, i })).filter(c => isDay(c.day))
  if (iTitle < 0 || !dayCols.length) {
    throw new Error('This isn’t a Riverside downloads export. It needs an Episode column and one column per day.')
  }
  const iPub = at('published'), iSeason = at('season'), iNum = at('episode number')
  const out: RiversideEpisode[] = []
  const used = new Set<string>()
  rows.slice(1).forEach((r, idx) => {
    const title = (r[iTitle] ?? '').trim().slice(0, 300)
    if (!title || /^total$/i.test(title)) return
    const pub = (r[iPub] ?? '').trim().slice(0, 10)
    const published = isDay(pub) ? pub : null
    const season = (r[iSeason] ?? '').trim().slice(0, 10), number = (r[iNum] ?? '').trim().slice(0, 10)
    const days = dayCols.map(c => {
      const v = (r[c.i] ?? '').trim()
      if (v && !/^\d{1,9}$/.test(v)) throw new Error(`Row ${idx + 2}, ${c.day}: “${v.slice(0, 20)}” isn’t a number of downloads.`)
      return { day: c.day, n: v ? Number(v) : 0 }
    })
    let key = episodeKey(title, published, season, number)
    if (used.has(key)) key = `title:${normalise(title)}`
    if (used.has(key)) throw new Error(`“${title}” is in this export twice.`)
    used.add(key)
    out.push({ key, title, published, season, number, days })
  })
  if (!out.length) throw new Error('This export has no episodes in it.')
  return out
}

export function normalise(s: string): string {
  return s.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[’'`]/g, '').replace(/[^a-z0-9]+/g, ' ').trim()
}

export interface SiteEpisode { slug: string; guest: string; title: string }

/**
 * Finds the site page for a Riverside title: the same title, then the guest's
 * name in the title, then (host-only episodes) every word of the page's address.
 * Two candidates count as none, since a wrong match is worse than an open one.
 */
export function matchEpisode(title: string, pages: SiteEpisode[], host = 'Savan Kong'): string | null {
  const t = normalise(title), words = new Set(t.split(' ').map(w => w.replace(/s$/, '')))
  const only = (found: SiteEpisode[]) => (found.length === 1 ? found[0].slug : null)
  const same = only(pages.filter(p => normalise(p.title) === t))
  if (same) return same
  const guest = only(pages.filter(p => p.guest && p.guest !== host && ` ${t} `.includes(` ${normalise(p.guest)} `)))
  if (guest) return guest
  const hostSlug = normalise(host).replace(/ /g, '-') + '-'
  return only(pages.filter(p => {
    if (p.guest !== host || !p.slug.startsWith(hostSlug)) return false
    const w = p.slug.slice(hostSlug.length).split('-').map(x => x.replace(/s$/, ''))
    return w.length >= 4 && w.every(x => words.has(x))
  }))
}
