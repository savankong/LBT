import test from 'node:test'
import assert from 'node:assert/strict'
import { addDays, botOf, cleanPath, linkAction, looksAutomated, siteDay, sourceOf } from '../lib/analytics/rules'
import { matchEpisode, parseRiverside } from '../lib/analytics/riverside'

test('only pages of the site are counted', () => {
  assert.equal(cleanPath('/shows/'), '/shows')
  assert.equal(cleanPath('/shows/jen-tran?x=1'), '/shows/jen-tran')
  for (const bad of ['/wp-login.php', '/admin', '/shows/a/b', '/__proto__', 'x', null, `/shows/${'a'.repeat(300)}`]) assert.equal(cleanPath(bad), null)
})

test('a day is a day on the west coast', () => {
  assert.equal(siteDay(new Date('2026-12-27T07:30:00Z')), '2026-12-26')
  assert.equal(addDays('2026-02-28', 1), '2026-03-01')
})

test('sources get short names and never keep the link', () => {
  assert.equal(sourceOf('https://www.google.co.uk/search?q=me', ''), 'Google')
  assert.equal(sourceOf('https://chatgpt.com/', ''), 'ChatGPT')
  assert.equal(sourceOf('https://t.co/abc', ''), 'X')
  assert.equal(sourceOf('https://www.lifebetweentitles.com/shows', ''), 'Direct')
  assert.equal(sourceOf('', ''), 'Direct')
  assert.equal(sourceOf('https://google.com/', 'linkedin'), 'LinkedIn')
  assert.equal(sourceOf('https://blog.example.org/private/page?token=1', ''), 'blog.example.org')
})

test('links out', () => {
  assert.deepEqual(linkAction('https://open.spotify.com/show/1'), { action: 'listen', label: 'Spotify' })
  assert.deepEqual(linkAction('https://lifebetweentitles.substack.com/p/two-mics'), { action: 'essay', label: 'Substack essay' })
  assert.deepEqual(linkAction('https://lifebetweentitles.substack.com/subscribe'), { action: 'subscribe', label: 'Substack link' })
  assert.equal(linkAction('https://notyoutube.com/x'), null)
  assert.equal(linkAction('mailto:a@b.c'), null)
})

test('robots', () => {
  assert.equal(botOf('Mozilla/5.0 (compatible; ClaudeBot/1.0)'), 'Anthropic')
  assert.equal(botOf('Mozilla/5.0 (Macintosh) Chrome/130 Safari/537.36'), null)
  assert.ok(looksAutomated('curl/8'))
  assert.ok(!looksAutomated('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Safari/604.1'))
})

const HEAD = '"Episode","Published","Season","Episode Number","2026-03-01","2026-03-02"'
test('reads a Riverside export', () => {
  const [a, b] = parseRiverside(`\uFEFF${HEAD}\r\n"Hello, ""you""","2026-03-01","1","24","3","4"\r\n"Other","2026-02-01","1","24","0",""\r\n`)
  assert.equal(a.title, 'Hello, "you"')
  assert.equal(a.key, '2026-03-01/s1/e24')
  assert.deepEqual(a.days, [{ day: '2026-03-01', n: 3 }, { day: '2026-03-02', n: 4 }])
  assert.equal(b.days[1].n, 0)
})

test('refuses files it does not understand', () => {
  assert.throws(() => parseRiverside('name,total\na,1'), /isn’t a Riverside/)
  assert.throws(() => parseRiverside(`${HEAD}\n"a","","","","1.5","2"`), /isn’t a number/)
  assert.throws(() => parseRiverside(HEAD), /no episodes/)
})

test('matches titles to pages and leaves doubtful ones open', () => {
  const pages = [
    { slug: 'jen-tran-ux', guest: 'Jen Tran', title: 'x' }, { slug: 'tre-wright', guest: 'Tré Wright', title: 'y' },
    { slug: 'savan-kong-amazon-government-layoffs-rif', guest: 'Savan Kong', title: 'z' },
    { slug: 'mike-lee-therapy', guest: 'Mike Lee', title: 'w' },
  ]
  assert.equal(matchEpisode('Betting on Yourself with Jen Tran', pages), 'jen-tran-ux')
  assert.equal(matchEpisode('Feedback with Tre Wright', pages), 'tre-wright')
  assert.equal(matchEpisode('Amazon Layoffs. Government RIFs. Nobody’s Job is Safe', pages), 'savan-kong-amazon-government-layoffs-rif')
  assert.equal(matchEpisode('Fatherhood with Michael Lee', pages), null)
  assert.equal(matchEpisode('Jen Tran and Tré Wright', pages), null)
})
