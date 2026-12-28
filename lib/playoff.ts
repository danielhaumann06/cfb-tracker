/* eslint-disable @typescript-eslint/no-explicit-any -- boundary parsing of ESPN's untyped JSON */
import type { ScoringPlay } from './fightScript'
import {
  isPlayoffWindow,
  parsePlayoffHeadline,
  type PlayoffGame,
  type PlayoffTeam,
} from './playoffBracket'

const SITE_BASE =
  'https://site.api.espn.com/apis/site/v2/sports/football/college-football'

// ESPN files every CFP game (first round through the title game) under
// postseason (seasontype 3) week 999; bowls outside the playoff live in
// week 1 and are skipped. Without a season param ESPN serves the current
// season's postseason.
const CFP_SCOREBOARD = `${SITE_BASE}/scoreboard?seasontype=3&week=999`

function mapTeam(competitor: any): PlayoffTeam | null {
  const team = competitor?.team
  if (!team || team.id === '-1' || team.abbreviation === 'TBD') return null
  const rank = competitor.curatedRank?.current
  const score = Number(competitor.score)
  return {
    id: String(team.id),
    name: team.shortDisplayName ?? team.displayName ?? team.abbreviation,
    abbreviation: team.abbreviation ?? '',
    logo: team.logo ?? team.logos?.[0]?.href ?? '',
    color: team.color ?? '444444',
    altColor: team.alternateColor ?? 'dddddd',
    // For playoff games ESPN's curatedRank is the CFP seed.
    seed: rank != null && rank < 99 ? rank : null,
    score: Number.isFinite(score) ? score : null,
    winner: competitor.winner === true,
  }
}

function mapGame(event: any): PlayoffGame | null {
  const competition = event.competitions?.[0]
  if (!competition) return null
  const parsed = parsePlayoffHeadline(competition.notes?.[0]?.headline)
  if (!parsed) return null
  const home = competition.competitors?.find((c: any) => c.homeAway === 'home')
  const away = competition.competitors?.find((c: any) => c.homeAway === 'away')
  const status = competition.status?.type ?? event.status?.type ?? {}
  return {
    id: String(event.id),
    round: parsed.round,
    title: parsed.title,
    date: event.date,
    venue: competition.venue?.fullName ?? null,
    network: competition.broadcasts?.[0]?.names?.[0] ?? null,
    state: status.state ?? 'pre',
    statusDetail: status.shortDetail ?? status.detail ?? '',
    home: mapTeam(home),
    away: mapTeam(away),
  }
}

export async function getPlayoffGames(): Promise<PlayoffGame[]> {
  try {
    const res = await fetch(CFP_SCOREBOARD, { next: { revalidate: 60 } })
    if (!res.ok) return []
    const data = await res.json()
    return (data.events ?? [])
      .map(mapGame)
      .filter((g: PlayoffGame | null): g is PlayoffGame => g != null)
  } catch {
    return []
  }
}

// Used by the root layout to decide whether to show the Playoff tab, so it
// must never throw.
export async function isPlayoffActive(): Promise<boolean> {
  return isPlayoffWindow(await getPlayoffGames())
}

export async function getScoringPlays(eventId: string): Promise<ScoringPlay[]> {
  try {
    const res = await fetch(`${SITE_BASE}/summary?event=${eventId}`, {
      next: { revalidate: 60 },
    })
    if (!res.ok) return []
    const data = await res.json()
    return (data.scoringPlays ?? []).map((p: any) => ({
      teamId: String(p.team?.id ?? ''),
      homeScore: Number(p.homeScore) || 0,
      awayScore: Number(p.awayScore) || 0,
      text: String(p.text ?? '').replace(/\s+/g, ' '),
      type: p.scoringType?.abbreviation ?? '',
      period: Number(p.period?.number) || 0,
      clock: p.clock?.displayValue ?? '',
    }))
  } catch {
    return []
  }
}
