// One-time episode update, run by scripts/deploy-seed.mjs. It records itself in
// site_settings, so later edits made in the admin are never overwritten.
//
// Numbers come from Section 5 of the wiki's Canonical Episode Registry: one
// running count per season, in release order, across all three shows.
const KEY = 'data_update:release-numbers-2026-12'

// Release order. The position in the list is the episode number.
const SEASON_1 = [
  'savan-kong-i-am-not-my-job',
  'howie-cohen-relationships-career-cx',
  'wes-averkamp-military-transition-peace',
  'sarah-johnson-design-tech-to-purpose',
  'phil-reiman-pentagon-dod-lawyer',
  'mike-lee-unemployment-therapy-identity',
  'katie-spector-veterans-advocacy-va-failure',
  'anne-gore-usaid-humanitarian-dismantled',
  'savan-kong-title-identity',
  'reet-german-23-countries-spiritual-homecoming',
  'savan-kong-amazon-government-layoffs-rif',
  'vanessa-okoro-ey-faa-reinvention',
  'vanny-whitchelo-khmer-voices-cambodian-podcaster',
  'savan-kong-new-project-announcement',
  'ringo-nishioka-bad-managers-leadership',
  'pamela-davis-single-mom-resilience',
  'cheryl-dillon-career-coach-hard-things',
  'savan-kong-starting-over',
  'jason-briefel-federal-senior-executives',
  'tre-wright-feedback-culture-leadership',
  'jen-tran-ux-bootcamp-career-change',
  'savan-kong-new-year-2026-reinvention',
  'andrew-merchant-history-friendship-career',
  'vance-cooper-philadelphia-leadership',
  'tim-salazar-creative-career-immigrant-parents',
  'matt-kelly-enterprise-sales-burnout-reset',
  'savan-kong-career-change-pattern',
  'danielle-luhmann-therapy-practice-adhd',
  'savan-kong-22-people-job-loss',
  'aaron-brooks-federal-prison-food-supervisor',
  'andy-alvarado-booking-com-content-creator',
  'david-mazzeo-emcee-odea',
  'savan-kong-one-year-leaving-dod',
]

const SEASON_2 = [
  'nate-sexton-pro-disc-golfer',
  'jordan-swanson-pediatric-craniofacial-surgeon',
  'jerry-glavy-marine-general-cyber-command',
  'danielle-frank-wine-spirits-author-reinvention',
  'ann-dunkin-federal-cio-technology-leadership',
  'gladdys-uribe-immigration-attorney',
  'john-sherman-dod-kindness-leadership',
  'anthony-dyer-tito-basketball-book',
  'brett-cohen-viral-radio-times-square',
  'aaron-dossey-insect-protein-scientist',
  'alan-levy-entrepreneur-block-talk-radio',
  'leslie-barber-fuck-yes-philosophy',
  'kelli-martin-book-editor-publishing',
  'katie-savage-cio-maryland',
  'kathleen-hicks-first-woman-pentagon',
  'liz-sherman-25-years-in-intelligence',
]

// On YouTube only, so it has no release number. It keeps its place (video 36)
// between Jordan Swanson and Jerry Glavy.
const YOUTUBE_ONLY = 'savan-kong-grace-helping-others'

// Not released yet. Season 3 starts with the year-end 2026 solo episode, and
// each of these gets its number when it comes out.
const UNRELEASED = [
  'brett-luartes-pentagon-early-retirement-mexico',
  'rory-martin-ai-hustle-50-sobriety',
  'david-aviles-tech-sales-fired-startup',
  'cat-gaa-expat-spain-saudi-arabia-home',
  'angela-kerek-tennis-lawyer-coach-winning-inside',
  'lorie-eber-attorney-to-health-coach',
  'eric-robinson-pastor-fbi-scrabble',
  'wayne-wallis-physician-biotech-semi-retirement',
  'billy-mitchell-fedscoop-editorial-government-media',
  'shane-jewel-oregon-ballet-theater',
  'david-murphy-actor-commercial-bali',
  'loung-ung-work-unscripted',
]

const NEW_COMING_SOON = [
  {
    slug: 'paul-robinson-ethereum-foundation-job-search',
    show: 'Life Between Titles',
    guest: 'Paul Robinson',
    title: 'Laid Off From the Ethereum Foundation. A Structured Job Search Got Him Hired in 14 Weeks.',
  },
  {
    slug: 'marieke-baker-coaching-through-chaos',
    show: 'Life Between Titles',
    guest: 'Marieke Baker',
    title: 'She Left a Cult, Then Beat Cancer. Now She Coaches People Through Chaos.',
  },
  {
    slug: 'jeff-trussler-naval-intelligence',
    show: 'Work Unscripted',
    guest: 'VADM Jeff Trussler, USN (Ret.)',
    title: 'He Ran Naval Intelligence for the Whole Navy. Then His Heart Stopped for 60 Seconds.',
  },
  {
    slug: 'kevin-stepp-marine-spacex-fellowship',
    show: 'Work Unscripted',
    guest: 'Kevin J. Stepp',
    title: 'A Marine Went to SpaceX on a Fellowship. Here\'s What Didn\'t Transfer.',
  },
  {
    slug: 'leslie-beavers-air-force-nbc-universal',
    show: 'Work Unscripted',
    guest: 'Leslie Beavers',
    title: 'From the Air Force to NBC Universal: What Leadership Actually Transfers',
  },
]

export async function applyReleaseNumbers(sql) {
  await sql.begin(async tx => {
    const claimed = await tx`
      INSERT INTO site_settings (key, value) VALUES (${KEY}, ${new Date().toISOString()})
      ON CONFLICT (key) DO NOTHING
      RETURNING key
    `
    if (claimed.length === 0) {
      console.log(`${KEY} already applied, skipping`)
      return
    }

    const missing = []
    const release = async (slug, season, episode, videoNumber) => {
      const rows = await tx`
        UPDATE episodes SET
          season = ${season}, episode_number = ${episode}, video_number = ${videoNumber},
          status = 'Published', updated_at = NOW()
        WHERE slug = ${slug}
        RETURNING slug
      `
      if (rows.length === 0) missing.push(slug)
    }

    for (const [i, slug] of SEASON_1.entries()) await release(slug, 1, i + 1, i + 1)
    // video_number counts every release; YOUTUBE_ONLY takes 36.
    for (const [i, slug] of SEASON_2.entries()) await release(slug, 2, i + 1, i < 2 ? 34 + i : 35 + i)
    await release(YOUTUBE_ONLY, 2, null, 36)

    const waiting = await tx`
      UPDATE episodes SET season = 3, episode_number = NULL, video_number = NULL, updated_at = NOW()
      WHERE slug IN ${tx(UNRELEASED)} AND lower(status) <> 'published'
      RETURNING slug
    `
    missing.push(...UNRELEASED.filter(slug => !waiting.some(r => r.slug === slug)))

    await tx`
      UPDATE episodes SET youtube_url = COALESCE(NULLIF(youtube_url, ''), 'https://www.youtube.com/watch?v=B0V-DcLJzmQ')
      WHERE slug = 'brett-cohen-viral-radio-times-square'
    `
    await tx`
      UPDATE episodes SET youtube_title = 'She Survived the Khmer Rouge. Angelina Jolie Made the Movie. This Is What Came After.'
      WHERE slug = 'loung-ung-work-unscripted' AND youtube_title = guest
    `
    await tx`
      UPDATE episodes SET
        guest = 'Shane Jewell',
        youtube_title = replace(youtube_title, 'Oregon Ballet Theater', 'Oregon Ballet Theatre'),
        description = regexp_replace(replace(description, 'Oregon Ballet Theater', 'Oregon Ballet Theatre'), 'Jewel\\M', 'Jewell', 'g'),
        guest_bio = regexp_replace(replace(guest_bio, 'Oregon Ballet Theater', 'Oregon Ballet Theatre'), 'Jewel\\M', 'Jewell', 'g')
      WHERE slug = 'shane-jewel-oregon-ballet-theater'
    `
    await tx`
      UPDATE episodes SET
        youtube_title = replace(youtube_title, 'Block Talk Radio', 'Blog Talk Radio'),
        description = replace(description, 'Block Talk Radio', 'Blog Talk Radio'),
        guest_bio = replace(guest_bio, 'Block Talk Radio', 'Blog Talk Radio')
      WHERE slug = 'alan-levy-entrepreneur-block-talk-radio'
    `
    await tx`UPDATE episodes SET youtube_title = trim(youtube_title) WHERE slug = 'liz-sherman-25-years-in-intelligence'`

    for (const ep of NEW_COMING_SOON) {
      await tx`
        INSERT INTO episodes (slug, show_name, season, guest, youtube_title, status)
        VALUES (${ep.slug}, ${ep.show}, 3, ${ep.guest}, ${ep.title}, 'Recorded')
        ON CONFLICT (slug) DO NOTHING
      `
    }

    console.log(`✓ ${KEY} applied`)
    if (missing.length) console.warn(`Not found or already published, so not updated: ${missing.join(', ')}`)
  })
}
