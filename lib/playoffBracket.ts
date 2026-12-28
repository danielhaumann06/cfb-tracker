// Pure bracket logic for the College Football Playoff tab - no fetching, so
// it can be unit tested against fixture data. lib/playoff.ts does the ESPN
// fetch and hands the parsed games to buildBracket().

export type PlayoffRound = 'first' | 'quarter' | 'semi' | 'final'

export interface PlayoffTeam {
  id: string
  name: string
  abbreviation: string
  logo: string
  color: string
  altColor: string
  seed: number | null
  score: number | null
  winner: boolean
}

export interface PlayoffGame {
  id: string
  round: PlayoffRound
  // Bowl name for bowl-hosted rounds ("Vrbo Fiesta Bowl"), otherwise the
  // round's own name ("First Round", "National Championship").
  title: string
  date: string
  venue: string | null
  network: string | null
  state: 'pre' | 'in' | 'post'
  statusDetail: string
  // null while ESPN still lists the slot as TBD.
  home: PlayoffTeam | null
  away: PlayoffTeam | null
}

export interface BracketSlot {
  game: PlayoffGame
  // Games in the previous round whose winners land in this game, so a TBD
  // side can read "Winner of Fiesta Bowl".
  feeders: PlayoffGame[]
}

export interface BracketRound {
  round: PlayoffRound
  label: string
  slots: BracketSlot[]
}

export const ROUND_LABELS: Record<PlayoffRound, string> = {
  first: 'First Round',
  quarter: 'Quarterfinals',
  semi: 'Semifinals',
  final: 'Championship',
}

const ROUND_ORDER: PlayoffRound[] = ['first', 'quarter', 'semi', 'final']

// ESPN puts the round in each CFP game's note headline, e.g. "College
// Football Playoff Quarterfinal at the Vrbo Fiesta Bowl".
export function parsePlayoffHeadline(
  headline: string | null | undefined
): { round: PlayoffRound; title: string } | null {
  if (!headline || !/college football playoff/i.test(headline)) return null
  let round: PlayoffRound
  if (/national championship/i.test(headline)) round = 'final'
  else if (/semifinal/i.test(headline)) round = 'semi'
  else if (/quarterfinal/i.test(headline)) round = 'quarter'
  else if (/first round/i.test(headline)) round = 'first'
  else return null

  const bowl = headline.match(/ at the (.+)$/i)?.[1]?.trim()
  const title =
    round === 'final' ? 'National Championship' : bowl || ROUND_LABELS[round]
  return { round, title }
}

const byDate = (a: PlayoffGame, b: PlayoffGame) =>
  new Date(a.date).getTime() - new Date(b.date).getTime()

function seeds(game: PlayoffGame): number[] {
  return [game.home?.seed, game.away?.seed].filter(
    (s): s is number => s != null
  )
}

function teamIds(game: PlayoffGame): string[] {
  return [game.home?.id, game.away?.id].filter((id): id is string => !!id)
}

// Put `games` into `count` ordered slots. `keyOf` returns the slot a game
// belongs in (or null if it can't tell yet); games it can't place fill the
// remaining slots in kickoff order.
function placeInSlots(
  games: PlayoffGame[],
  count: number,
  keyOf: (game: PlayoffGame) => number | null
): PlayoffGame[] {
  const slots: (PlayoffGame | undefined)[] = new Array(count).fill(undefined)
  const leftovers: PlayoffGame[] = []
  for (const game of [...games].sort(byDate)) {
    const key = keyOf(game)
    if (key != null && key >= 0 && key < count && !slots[key]) slots[key] = game
    else leftovers.push(game)
  }
  for (let i = 0; i < count; i++) {
    if (!slots[i]) slots[i] = leftovers.shift()
  }
  return slots.filter((g): g is PlayoffGame => g != null)
}

// 12-team format: seeds 1-4 get byes. Quarterfinals are listed so that each
// adjacent pair meets in a semifinal (1 & 4 on top, 2 & 3 below), and each
// first-round game sits beside the quarterfinal its winner advances to
// (8/9 plays 1, 5/12 plays 4, 7/10 plays 2, 6/11 plays 3).
const QUARTER_TOP_SEEDS = [1, 4, 2, 3]

export function buildBracket(games: PlayoffGame[]): BracketRound[] {
  const inRound = (round: PlayoffRound) => games.filter((g) => g.round === round)

  const first = inRound('first')
  const quarter = inRound('quarter')
  const semi = inRound('semi')
  const final = inRound('final')

  const fits12 =
    first.length === 4 &&
    quarter.length === 4 &&
    semi.length <= 2 &&
    final.length <= 1

  if (!fits12) {
    // Unknown format - still show every game, by round and kickoff time.
    return ROUND_ORDER.map((round) => ({
      round,
      label: ROUND_LABELS[round],
      slots: inRound(round)
        .sort(byDate)
        .map((game) => ({ game, feeders: [] })),
    })).filter((r) => r.slots.length > 0)
  }

  const quarters = placeInSlots(quarter, 4, (g) => {
    const top = Math.min(...seeds(g))
    const i = QUARTER_TOP_SEEDS.indexOf(top)
    return i === -1 ? null : i
  })

  const firsts = placeInSlots(first, 4, (g) => {
    const s = seeds(g)
    if (s.length === 0) return null
    // The first-round pairing a vs 17-a feeds the quarterfinal hosted by
    // seed 9-a (8/9 -> 1, 7/10 -> 2, 6/11 -> 3, 5/12 -> 4).
    const host = 9 - Math.min(...s)
    const i = QUARTER_TOP_SEEDS.indexOf(host)
    return i === -1 ? null : i
  })

  const semis = placeInSlots(semi, 2, (g) => {
    const ids = teamIds(g)
    for (let i = 0; i < 2; i++) {
      const feeders = [quarters[2 * i], quarters[2 * i + 1]]
      if (feeders.some((q) => q && teamIds(q).some((id) => ids.includes(id)))) {
        return i
      }
    }
    return null
  })

  const rounds: BracketRound[] = [
    {
      round: 'first',
      label: ROUND_LABELS.first,
      slots: firsts.map((game) => ({ game, feeders: [] })),
    },
    {
      round: 'quarter',
      label: ROUND_LABELS.quarter,
      slots: quarters.map((game, i) => ({
        game,
        feeders: firsts[i] ? [firsts[i]] : [],
      })),
    },
  ]
  if (semis.length > 0) {
    rounds.push({
      round: 'semi',
      label: ROUND_LABELS.semi,
      slots: semis.map((game, i) => ({
        game,
        feeders: [quarters[2 * i], quarters[2 * i + 1]].filter(Boolean),
      })),
    })
  }
  if (final.length > 0) {
    rounds.push({
      round: 'final',
      label: ROUND_LABELS.final,
      slots: [{ game: final[0], feeders: semis }],
    })
  }
  return rounds
}

const DAY = 24 * 60 * 60 * 1000

// The Playoff tab shows from a week before the first CFP kickoff until a few
// days after the championship. ESPN's postseason scoreboard always returns
// the current season's games, so in September they're months away and the
// tab stays hidden.
export function isPlayoffWindow(games: PlayoffGame[], now = new Date()): boolean {
  if (games.length === 0) return false
  const times = games.map((g) => new Date(g.date).getTime())
  const start = Math.min(...times) - 7 * DAY
  const end = Math.max(...times) + 4 * DAY
  return now.getTime() >= start && now.getTime() <= end
}

export function champion(rounds: BracketRound[]): PlayoffTeam | null {
  const final = rounds.find((r) => r.round === 'final')?.slots[0]?.game
  if (!final || final.state !== 'post') return null
  return [final.home, final.away].find((t) => t?.winner) ?? null
}

// "Chick-fil-A Peach Bowl" -> "Peach Bowl", "Goodyear Cotton Bowl Classic"
// -> "Cotton Bowl": sponsor names don't fit on a bracket card.
export function shortBowlName(title: string): string {
  return title.match(/([A-Z][\w'.]*) Bowl\b/)?.[0] ?? title
}

// "Dec 31" in Eastern time, for bracket cards.
export function shortGameDate(dateIso: string): string {
  return new Date(dateIso).toLocaleDateString('en-US', {
    timeZone: 'America/New_York',
    month: 'short',
    day: 'numeric',
  })
}
