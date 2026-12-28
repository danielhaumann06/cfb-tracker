import { describe, expect, it } from 'vitest'
import {
  buildBracket,
  champion,
  isPlayoffWindow,
  parsePlayoffHeadline,
  shortBowlName,
  type PlayoffGame,
  type PlayoffRound,
  type PlayoffTeam,
} from '@/lib/playoffBracket'

const team = (abbreviation: string, seed: number, score: number | null = null, winner = false): PlayoffTeam => ({
  id: abbreviation,
  name: abbreviation,
  abbreviation,
  logo: '',
  color: '000000',
  altColor: 'ffffff',
  seed,
  score,
  winner,
})

let n = 0
const game = (
  round: PlayoffRound,
  title: string,
  date: string,
  away: PlayoffTeam | null,
  home: PlayoffTeam | null,
  state: PlayoffGame['state'] = 'pre'
): PlayoffGame => ({
  id: String(++n),
  round,
  title,
  date,
  venue: null,
  network: null,
  state,
  statusDetail: '',
  home,
  away,
})

// Modeled on ESPN's real 2026 bracket, deliberately listed out of order.
const games: PlayoffGame[] = [
  game('quarter', 'Cotton Bowl', '2027-01-01T17:00Z', team('IOWA', 11), team('ND', 3)),
  game('first', 'First Round', '2026-12-19T20:30Z', team('BOIS', 12, 18), team('TEX', 5, 44, true), 'post'),
  game('first', 'First Round', '2026-12-19T01:00Z', team('IU', 9, 21), team('BYU', 8, 31, true), 'post'),
  game('quarter', 'Fiesta Bowl', '2026-12-31T00:30Z', team('MIA', 7), team('UTAH', 2)),
  game('first', 'First Round', '2026-12-20T00:30Z', team('TTU', 10, 33), team('MIA', 7, 35, true), 'post'),
  game('first', 'First Round', '2026-12-19T17:00Z', team('IOWA', 11, 25, true), team('TENN', 6, 24), 'post'),
  game('quarter', 'Peach Bowl', '2027-01-01T21:00Z', team('BYU', 8), team('UGA', 1)),
  game('quarter', 'Rose Bowl', '2027-01-02T01:00Z', team('TEX', 5), team('WAKE', 4)),
  game('semi', 'Orange Bowl', '2027-01-15T00:30Z', null, null),
  game('semi', 'Sugar Bowl', '2027-01-16T00:30Z', null, null),
  game('final', 'National Championship', '2027-01-26T00:30Z', null, null),
]

describe('parsePlayoffHeadline', () => {
  it('reads the round and bowl from ESPN notes', () => {
    expect(
      parsePlayoffHeadline('College Football Playoff Quarterfinal at the Vrbo Fiesta Bowl')
    ).toEqual({ round: 'quarter', title: 'Vrbo Fiesta Bowl' })
    expect(parsePlayoffHeadline('College Football Playoff First Round Game')).toEqual({
      round: 'first',
      title: 'First Round',
    })
    expect(
      parsePlayoffHeadline('College Football Playoff National Championship Presented by AT&T')
    ).toEqual({ round: 'final', title: 'National Championship' })
  })

  it('ignores non-playoff bowls', () => {
    expect(parsePlayoffHeadline('Duke\'s Mayo Bowl')).toBeNull()
    expect(parsePlayoffHeadline(undefined)).toBeNull()
  })
})

describe('shortBowlName', () => {
  it('drops sponsor names', () => {
    expect(shortBowlName('Chick-fil-A Peach Bowl')).toBe('Peach Bowl')
    expect(shortBowlName('Goodyear Cotton Bowl Classic')).toBe('Cotton Bowl')
    expect(shortBowlName('Rose Bowl Game Pres. by Prudential')).toBe('Rose Bowl')
    expect(shortBowlName('First Round')).toBe('First Round')
  })
})

describe('buildBracket', () => {
  const rounds = buildBracket(games)
  const tops = (i: number) =>
    rounds[i].slots.map((s) => [s.game.away?.abbreviation, s.game.home?.abbreviation].join('-'))

  it('orders quarterfinals so neighbors meet in a semifinal (1/4 and 2/3)', () => {
    expect(tops(1)).toEqual(['BYU-UGA', 'TEX-WAKE', 'MIA-UTAH', 'IOWA-ND'])
  })

  it('puts each first-round game beside the quarterfinal it feeds', () => {
    expect(tops(0)).toEqual(['IU-BYU', 'BOIS-TEX', 'TTU-MIA', 'IOWA-TENN'])
    rounds[1].slots.forEach((slot, i) => {
      expect(slot.feeders).toEqual([rounds[0].slots[i].game])
    })
  })

  it('feeds semifinals from quarterfinal pairs and the final from the semis', () => {
    expect(rounds[2].slots[0].feeders.map((f) => f.title)).toEqual(['Peach Bowl', 'Rose Bowl'])
    expect(rounds[2].slots[1].feeders.map((f) => f.title)).toEqual(['Fiesta Bowl', 'Cotton Bowl'])
    expect(rounds[3].slots[0].feeders).toHaveLength(2)
  })

  it('places a semifinal by its teams once they are known', () => {
    const later = games.map((g) =>
      g.title === 'Orange Bowl' ? { ...g, home: team('UTAH', 2) } : g
    )
    const semis = buildBracket(later)[2].slots
    expect(semis[1].game.title).toBe('Orange Bowl')
    expect(semis[0].game.title).toBe('Sugar Bowl')
  })

  it('falls back to rounds in kickoff order for an unfamiliar format', () => {
    const odd = buildBracket(games.filter((g) => g.round !== 'first'))
    expect(odd.map((r) => r.round)).toEqual(['quarter', 'semi', 'final'])
    expect(odd[0].slots[0].game.title).toBe('Fiesta Bowl')
  })

  it('names the champion once the final is over', () => {
    expect(champion(rounds)).toBeNull()
    const done = games.map((g) =>
      g.round === 'final'
        ? { ...g, state: 'post' as const, home: team('UGA', 1, 30, true), away: team('UTAH', 2, 20) }
        : g
    )
    expect(champion(buildBracket(done))?.abbreviation).toBe('UGA')
  })
})

describe('isPlayoffWindow', () => {
  it('is on from a week before the first game until a few days after the final', () => {
    expect(isPlayoffWindow(games, new Date('2026-12-28T12:00Z'))).toBe(true)
    expect(isPlayoffWindow(games, new Date('2026-12-13T12:00Z'))).toBe(true)
    expect(isPlayoffWindow(games, new Date('2026-12-05T12:00Z'))).toBe(false)
    expect(isPlayoffWindow(games, new Date('2026-09-05T12:00Z'))).toBe(false)
    expect(isPlayoffWindow(games, new Date('2027-01-28T12:00Z'))).toBe(true)
    expect(isPlayoffWindow(games, new Date('2027-02-05T12:00Z'))).toBe(false)
  })

  it('is off with no games', () => {
    expect(isPlayoffWindow([])).toBe(false)
  })
})
