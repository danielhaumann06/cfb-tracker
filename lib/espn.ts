import {
  buildSeasonWeeks,
  REGULAR_SEASON,
  type SeasonWeekOption,
} from './seasonWeeks'

/* eslint-disable @typescript-eslint/no-explicit-any -- boundary parsing of ESPN's untyped JSON */

const SITE_BASE =
  'https://site.api.espn.com/apis/site/v2/sports/football/college-football'
const CORE_BASE =
  'https://sports.core.api.espn.com/v2/sports/football/leagues/college-football'
const STANDINGS_BASE =
  'https://site.api.espn.com/apis/v2/sports/football/college-football/standings'
const ATHLETE_BASE =
  'https://site.api.espn.com/apis/common/v3/sports/football/college-football/athletes'
const ATHLETE_STATS_BASE =
  'https://site.web.api.espn.com/apis/common/v3/sports/football/college-football/athletes'

export interface TeamSummary {
  id: string
  name: string
  location: string
  nickname: string
  abbreviation: string
  record: string
  standingSummary: string
  conferenceId: string
  color: string
  logo: string
  wins: number
  losses: number
  pointsForPerGame: number
  pointsAgainstPerGame: number
  streak: number
}

export type GameState = 'pre' | 'in' | 'post'

export interface GameTeam {
  id: string
  name: string
  nickname: string
  abbreviation: string
  logo: string
  score: string | null
  rank: number | null
}

export interface GameSummary {
  id: string
  date: string
  name: string
  shortName: string
  week: number | null
  state: GameState
  completed: boolean
  statusDetail: string
  network: string | null
  home: GameTeam
  away: GameTeam
}

export interface GameOdds {
  details: string | null
  spread: number | null
  overUnder: number | null
  homeMoneyLine: number | null
  awayMoneyLine: number | null
  provider: string | null
  providerLogoLight: string | null
  providerLogoDark: string | null
}

export interface FpiSummary {
  fpi: number | null
  fpiRank: number | null
  projectedWins: number | null
  projectedLosses: number | null
  strengthOfScheduleRank: number | null
  probMakePlayoffs: number | null
  probWinTitle: number | null
  probWinConference: number | null
}

function currentSeasonYear(date = new Date()): number {
  const year = date.getUTCFullYear()
  return date.getUTCMonth() < 6 ? year - 1 : year
}

function parseStatus(status: any): {
  state: GameState
  completed: boolean
  statusDetail: string
} {
  return {
    state: status.type.state,
    completed: Boolean(status.type.completed),
    statusDetail: status.type.shortDetail ?? status.type.detail,
  }
}

function pickDefaultLogo(logos: any[] | undefined): string {
  return (
    logos?.find((l: any) => l.rel?.includes('default'))?.href ??
    logos?.[0]?.href ??
    ''
  )
}

function mapCompetitor(competitor: any): GameTeam {
  const rawScore = competitor.score
  const score =
    rawScore == null
      ? null
      : typeof rawScore === 'object'
        ? (rawScore.displayValue ?? null)
        : String(rawScore)

  // Different endpoints expose the current AP rank under different shapes:
  // the schedule endpoint uses curatedRank.current (99 = unranked), the
  // game summary endpoint uses a plain rank field that's simply absent
  // when unranked.
  const curatedRank = competitor.curatedRank?.current
  const rank =
    curatedRank != null && curatedRank < 99
      ? curatedRank
      : (competitor.rank ?? null)

  return {
    id: competitor.team.id,
    name: competitor.team.displayName,
    nickname:
      competitor.team.name ??
      competitor.team.shortDisplayName ??
      competitor.team.displayName,
    abbreviation: competitor.team.abbreviation,
    logo: pickDefaultLogo(competitor.team.logos),
    score,
    rank,
  }
}

// ACC, Big 12, Big Ten, SEC, Pac-12 - the "Power Five" conference group ids.
const POWER_FIVE_GROUPS = ['1', '4', '5', '8', '9']

export interface TickerTeam {
  name: string
  abbreviation: string
  logo: string
  score: string | null
  rank: number | null
}

export interface LiveTickerGame {
  id: string
  statusDetail: string
  network: string | null
  home: TickerTeam
  away: TickerTeam
}

function mapTickerTeam(competitor: any): TickerTeam {
  // ESPN's scoreboard embeds each competitor's current AP rank directly -
  // 99 is their sentinel for "unranked", not a real rank.
  const curatedRank = competitor.curatedRank?.current
  return {
    name:
      competitor.team.shortDisplayName ??
      competitor.team.displayName ??
      competitor.team.abbreviation,
    abbreviation: competitor.team.abbreviation,
    logo: competitor.team.logo ?? '',
    score: competitor.score ?? null,
    rank: curatedRank != null && curatedRank < 99 ? curatedRank : null,
  }
}

export async function getLivePowerFiveGames(): Promise<LiveTickerGame[]> {
  const results = await Promise.all(
    POWER_FIVE_GROUPS.map(async (group) => {
      const res = await fetch(`${SITE_BASE}/scoreboard?groups=${group}`, {
        next: { revalidate: 30 },
      })
      if (!res.ok) return []
      const data = await res.json()
      return data.events ?? []
    })
  )

  const seen = new Set<string>()
  const games: LiveTickerGame[] = []

  for (const events of results) {
    for (const event of events as any[]) {
      const competition = event.competitions[0]
      if (competition.status.type.state !== 'in') continue
      if (seen.has(event.id)) continue
      seen.add(event.id)

      const home = competition.competitors.find(
        (c: any) => c.homeAway === 'home'
      )
      const away = competition.competitors.find(
        (c: any) => c.homeAway === 'away'
      )

      games.push({
        id: event.id,
        statusDetail:
          competition.status.type.shortDetail ?? competition.status.type.detail,
        network: competition.broadcasts?.[0]?.names?.[0] ?? null,
        home: mapTickerTeam(home),
        away: mapTickerTeam(away),
      })
    }
  }

  return games
}

// Used to fill the dashboard's Live Ticker when nothing is currently live -
// each currently-ranked team's most recently completed game, so it reads
// as a scoreboard recap rather than going blank between game windows.
// Previously this picked each ranked team's most recent COMPLETED game from
// their full season schedule - which meant that as soon as this week's
// slate kicked off, the ticker kept showing last week's final scores for
// every ranked team until each one's own game individually finished,
// instead of reflecting the week actually in progress. Sourcing from the
// current week's scoreboard directly (the same data the Scores tab's Top 25
// filter uses) shows this week's ranked games as soon as they exist -
// upcoming, live, or final - not just the last ones that finished.
export async function getTop25Scores(): Promise<LiveTickerGame[]> {
  const { games } = await getWeekScoreboard()

  return games
    .filter((g) => g.home.rank != null || g.away.rank != null)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())
    .map((g) => ({
      id: g.id,
      statusDetail: g.statusDetail,
      network: g.network,
      home: {
        name: g.home.abbreviation,
        abbreviation: g.home.abbreviation,
        logo: g.home.logo,
        score: g.home.score,
        rank: g.home.rank,
      },
      away: {
        name: g.away.abbreviation,
        abbreviation: g.away.abbreviation,
        logo: g.away.logo,
        score: g.away.score,
        rank: g.away.rank,
      },
    }))
}

export interface ConferenceGame {
  id: string
  state: GameState
  statusDetail: string
  date: string
  home: TickerTeam
  away: TickerTeam
}

export async function getConferenceScoreboard(
  groupId: string
): Promise<ConferenceGame[]> {
  const res = await fetch(`${SITE_BASE}/scoreboard?groups=${groupId}`, {
    next: { revalidate: 30 },
  })
  if (!res.ok) return []
  const data = await res.json()
  const events = data.events ?? []

  return (events as any[]).map((event) => {
    const competition = event.competitions[0]
    const home = competition.competitors.find(
      (c: any) => c.homeAway === 'home'
    )
    const away = competition.competitors.find(
      (c: any) => c.homeAway === 'away'
    )

    return {
      id: event.id,
      date: event.date,
      home: mapTickerTeam(home),
      away: mapTickerTeam(away),
      ...parseStatus(competition.status),
    }
  })
}

export interface ScheduleTeam {
  id: string
  name: string
  abbreviation: string
  logo: string
  slug: string
  score: string | null
  rank: number | null
}

export interface ScheduleGame {
  id: string
  state: GameState
  statusDetail: string
  date: string
  network: string | null
  home: ScheduleTeam
  away: ScheduleTeam
}

export type ConferenceWeekOption = SeasonWeekOption

export interface ConferenceSchedule {
  seasonType: number
  weekNumber: number
  weeks: ConferenceWeekOption[]
  games: ScheduleGame[]
}

export async function getConferenceSchedule(
  groupId: string,
  week?: number,
  seasonType: number = REGULAR_SEASON
): Promise<ConferenceSchedule> {
  const params = new URLSearchParams({ groups: groupId })
  if (week != null) {
    params.set('week', String(week))
    params.set('seasontype', String(seasonType))
  }

  const [res, allTeams] = await Promise.all([
    fetch(`${SITE_BASE}/scoreboard?${params.toString()}`, {
      next: { revalidate: 30 },
    }),
    getAllTeams(),
  ])
  if (!res.ok) return { seasonType, weekNumber: week ?? 1, weeks: [], games: [] }
  const data = await res.json()
  const slugById = new Map(allTeams.map((t) => [t.id, t.slug]))

  // The scoreboard's own calendar lists every week of the season (regular
  // season + postseason) regardless of which week was requested - use it to
  // build the week picker rather than hardcoding a week count.
  const weeks = buildSeasonWeeks(data.leagues?.[0]?.calendar)

  const mapScheduleTeam = (competitor: any): ScheduleTeam => {
    const curatedRank = competitor.curatedRank?.current
    return {
      id: competitor.team.id,
      name: competitor.team.shortDisplayName ?? competitor.team.displayName,
      abbreviation: competitor.team.abbreviation,
      logo: competitor.team.logo ?? '',
      slug: slugById.get(competitor.team.id) ?? '',
      score: competitor.score ?? null,
      rank: curatedRank != null && curatedRank < 99 ? curatedRank : null,
    }
  }

  const games: ScheduleGame[] = (data.events ?? []).map((event: any) => {
    const competition = event.competitions[0]
    const home = competition.competitors.find(
      (c: any) => c.homeAway === 'home'
    )
    const away = competition.competitors.find(
      (c: any) => c.homeAway === 'away'
    )

    return {
      id: event.id,
      date: event.date,
      network: competition.broadcasts?.[0]?.names?.[0] ?? null,
      home: mapScheduleTeam(home),
      away: mapScheduleTeam(away),
      ...parseStatus(competition.status),
    }
  })

  return {
    seasonType: data.season?.type ?? seasonType,
    weekNumber: data.week?.number ?? week ?? 1,
    weeks,
    games,
  }
}

export interface ScoreboardTeam {
  id: string
  name: string
  abbreviation: string
  logo: string
  color: string
  slug: string
  score: string | null
  rank: number | null
  record: string | null
  conferenceId: string | null
}

export interface ScoreboardGame {
  id: string
  date: string
  venue: string | null
  network: string | null
  home: ScoreboardTeam
  away: ScoreboardTeam
  state: GameState
  completed: boolean
  statusDetail: string
}

export interface ScoreboardWeek {
  seasonType: number
  weekNumber: number
  weeks: ConferenceWeekOption[]
  games: ScoreboardGame[]
}

// Same 11 groupIds as lib/conferences.ts's FBS_CONFERENCES (kept as a local
// literal here rather than importing across lib/ files, same as
// POWER_FIVE_GROUPS above).
const ALL_FBS_CONFERENCE_GROUPS = [
  '1',
  '151',
  '4',
  '5',
  '12',
  '18',
  '15',
  '17',
  '9',
  '8',
  '37',
]

// A single groups=80 ("all FBS") request comes back well over 2MB, which
// Next's fetch cache silently refuses to store (same ceiling getAllTeams's
// pagination above works around) - fetching per-conference instead keeps
// each request small. Cross-conference games appear in both participating
// conferences' responses, so results are deduped by event id below. Each
// competitor already carries curatedRank (AP rank, 99 = unranked) and
// conferenceId, so Top 25 / All FBS / by-conference are all just filters
// over this one merged fetch, not separate per-filter requests.
export async function getWeekScoreboard(
  week?: number,
  seasonType: number = REGULAR_SEASON
): Promise<ScoreboardWeek> {
  const params = new URLSearchParams()
  if (week != null) {
    params.set('week', String(week))
    params.set('seasontype', String(seasonType))
  }
  const query = params.toString()

  const [responses, allTeams] = await Promise.all([
    Promise.all(
      ALL_FBS_CONFERENCE_GROUPS.map((groupId) =>
        fetch(
          `${SITE_BASE}/scoreboard?groups=${groupId}${query ? `&${query}` : ''}`,
          { next: { revalidate: 30 } }
        )
          .then((r) => (r.ok ? r.json() : null))
          .catch(() => null)
      )
    ),
    getAllTeams(),
  ])
  const teamById = new Map(allTeams.map((t) => [t.id, t]))

  const eventById = new Map<string, any>()
  let weekNumber = week ?? 1
  let resolvedSeasonType = seasonType
  let weeks: ConferenceWeekOption[] = []
  for (const data of responses) {
    if (!data) continue
    weekNumber = data.week?.number ?? weekNumber
    resolvedSeasonType = data.season?.type ?? resolvedSeasonType
    if (weeks.length === 0) {
      // Every conference's response carries the same full-season calendar -
      // grab it from whichever response happens to come back first.
      weeks = buildSeasonWeeks(data.leagues?.[0]?.calendar)
    }
    for (const event of data.events ?? []) {
      eventById.set(event.id, event)
    }
  }

  const mapScoreboardTeam = (competitor: any): ScoreboardTeam => {
    const curatedRank = competitor.curatedRank?.current
    const team = teamById.get(competitor.team.id)
    return {
      id: competitor.team.id,
      name: competitor.team.shortDisplayName ?? competitor.team.displayName,
      abbreviation: competitor.team.abbreviation,
      logo: team?.logo ?? pickDefaultLogo(competitor.team.logos),
      color: team?.color ?? competitor.team.color ?? '',
      slug: team?.slug ?? '',
      score: competitor.score ?? null,
      rank: curatedRank != null && curatedRank < 99 ? curatedRank : null,
      record:
        competitor.records?.find((r: any) => r.type === 'total')?.summary ??
        null,
      conferenceId:
        competitor.team.conferenceId != null
          ? String(competitor.team.conferenceId)
          : null,
    }
  }

  const games: ScoreboardGame[] = [...eventById.values()].map((event: any) => {
    const competition = event.competitions[0]
    const home = competition.competitors.find(
      (c: any) => c.homeAway === 'home'
    )
    const away = competition.competitors.find(
      (c: any) => c.homeAway === 'away'
    )

    return {
      id: event.id,
      date: event.date,
      venue: competition.venue?.fullName ?? null,
      network: competition.broadcasts?.[0]?.names?.[0] ?? null,
      home: mapScoreboardTeam(home),
      away: mapScoreboardTeam(away),
      ...parseStatus(competition.status),
    }
  })

  return {
    seasonType: resolvedSeasonType,
    weekNumber,
    weeks,
    games,
  }
}

export interface TeamListEntry {
  id: string
  name: string
  abbreviation: string
  slug: string
  logo: string
  color: string
}

export async function getAllTeams(): Promise<TeamListEntry[]> {
  // ESPN's full team list (FBS/FCS/D2/D3 combined) is ~760 teams - asking
  // for them all in one request worked, but that response is over 2MB and
  // Next.js silently refuses to cache anything that large, which would
  // make every call hit ESPN fresh. Page through in 500-team chunks (each
  // comfortably cacheable) instead, stopping at the first short page.
  // A lower limit than the true total is also why teams like Missouri
  // State, Southern Miss, Troy, TCU, and South Carolina were missing from
  // search/lookups before this paginated.
  const PAGE_SIZE = 500
  const teams: any[] = []

  for (let page = 1; ; page++) {
    const res = await fetch(
      `${SITE_BASE}/teams?limit=${PAGE_SIZE}&page=${page}`,
      { next: { revalidate: 86400 } }
    )
    if (!res.ok) break
    const data = await res.json()
    const pageTeams = data.sports?.[0]?.leagues?.[0]?.teams ?? []
    teams.push(...pageTeams)
    if (pageTeams.length < PAGE_SIZE) break
  }

  return teams.map((entry: any) => ({
    id: entry.team.id,
    name: entry.team.displayName,
    abbreviation: entry.team.abbreviation,
    slug: entry.team.slug,
    logo: pickDefaultLogo(entry.team.logos),
    color: entry.team.color ?? '',
  }))
}

export async function getTeamSummary(espnId: string): Promise<TeamSummary> {
  const res = await fetch(`${SITE_BASE}/teams/${espnId}`, {
    next: { revalidate: 30 },
  })
  const data = await res.json()
  const team = data.team
  const record = team.record?.items?.[0]
  const statValue = (name: string) =>
    record?.stats?.find((s: any) => s.name === name)?.value ?? 0

  return {
    id: team.id,
    name: team.displayName,
    location: team.location ?? team.displayName,
    nickname: team.name ?? team.displayName,
    abbreviation: team.abbreviation,
    record: record?.summary ?? '0-0',
    standingSummary: team.standingSummary ?? '',
    // Most teams' own group IS the conference (isConference: true). A
    // divisional conference (e.g. Sun Belt's East/West) instead reports
    // the division's own non-conference group here, with the real
    // conference one level up as its parent - climb to it in that case.
    conferenceId: team.groups?.isConference
      ? team.groups.id
      : (team.groups?.parent?.id ?? team.groups?.id ?? ''),
    color: team.color ?? '000000',
    logo: pickDefaultLogo(team.logos),
    wins: statValue('wins'),
    losses: statValue('losses'),
    pointsForPerGame: statValue('avgPointsFor'),
    pointsAgainstPerGame: statValue('avgPointsAgainst'),
    streak: statValue('streak'),
  }
}

export async function getTeamSchedule(espnId: string): Promise<GameSummary[]> {
  const res = await fetch(`${SITE_BASE}/teams/${espnId}/schedule`, {
    next: { revalidate: 30 },
  })
  const data = await res.json()
  const events = data.events ?? []

  return events.map((event: any) => {
    const competition = event.competitions[0]
    const home = competition.competitors.find(
      (c: any) => c.homeAway === 'home'
    )
    const away = competition.competitors.find(
      (c: any) => c.homeAway === 'away'
    )

    return {
      id: event.id,
      date: event.date,
      name: event.name,
      shortName: event.shortName,
      week: event.week?.number ?? null,
      network: competition.broadcasts?.[0]?.media?.shortName ?? null,
      home: mapCompetitor(home),
      away: mapCompetitor(away),
      ...parseStatus(competition.status),
    }
  })
}

export async function getGameOdds(eventId: string): Promise<GameOdds | null> {
  const res = await fetch(`${SITE_BASE}/summary?event=${eventId}`, {
    next: { revalidate: 20 },
  })
  const data = await res.json()
  const pick = data.pickcenter?.[0]
  if (!pick) return null

  const providerLogos: Array<{ href: string; rel: string[] }> = pick.provider?.logos ?? []

  return {
    details: pick.details ?? null,
    spread: pick.spread ?? null,
    overUnder: pick.overUnder ?? null,
    homeMoneyLine: pick.homeTeamOdds?.moneyLine ?? null,
    awayMoneyLine: pick.awayTeamOdds?.moneyLine ?? null,
    provider: pick.provider?.name ?? null,
    providerLogoLight: providerLogos.find((l) => l.rel?.includes('light'))?.href ?? null,
    providerLogoDark: providerLogos.find((l) => l.rel?.includes('dark'))?.href ?? null,
  }
}

export interface GamePredictor {
  homeTeamId: string
  awayTeamId: string
  homeWinPct: number
  awayWinPct: number
}

export async function getGamePredictor(
  eventId: string
): Promise<GamePredictor | null> {
  const res = await fetch(`${SITE_BASE}/summary?event=${eventId}`, {
    next: { revalidate: 20 },
  })
  const data = await res.json()
  const predictor = data.predictor
  if (!predictor?.homeTeam || !predictor?.awayTeam) return null

  const homeWinPct = Number(predictor.homeTeam.gameProjection)
  const awayWinPct = Number(predictor.awayTeam.gameProjection)
  if (!Number.isFinite(homeWinPct) || !Number.isFinite(awayWinPct)) return null

  return {
    homeTeamId: predictor.homeTeam.id,
    awayTeamId: predictor.awayTeam.id,
    homeWinPct,
    awayWinPct,
  }
}

export interface WinProbabilityPoint {
  playId: string
  homeWinPct: number
  quarter: number | null
  clock: string | null
  homeScore: number | null
  awayScore: number | null
}

// ESPN recomputes this after every play once a game has kicked off - an
// empty array just means the game hasn't started yet, not an error.
export async function getGameWinProbabilityHistory(
  eventId: string
): Promise<WinProbabilityPoint[]> {
  const res = await fetch(`${SITE_BASE}/summary?event=${eventId}`, {
    next: { revalidate: 20 },
  })
  const data = await res.json()
  const points = data.winprobability ?? []

  // Win probability points only carry a playId - join back to the play-by-play
  // (same response) to label each point with when it happened in the game.
  const drives = [
    ...(data.drives?.previous ?? []),
    ...(data.drives?.current ? [data.drives.current] : []),
  ]
  const playsById = new Map<string, any>()
  for (const drive of drives) {
    for (const play of drive.plays ?? []) {
      playsById.set(String(play.id), play)
    }
  }

  return (points as any[]).map((p) => {
    const play = playsById.get(String(p.playId))
    return {
      playId: String(p.playId),
      homeWinPct: Math.round((p.homeWinPercentage ?? 0) * 1000) / 10,
      quarter: play?.period?.number ?? null,
      clock: play?.clock?.displayValue ?? null,
      homeScore: play?.homeScore ?? null,
      awayScore: play?.awayScore ?? null,
    }
  })
}

export async function getGameLiveStatus(eventId: string): Promise<{
  home: GameTeam
  away: GameTeam
  state: GameState
  completed: boolean
  statusDetail: string
  date: string
  network: string | null
  venue: string | null
  homeTimeouts: number | null
  awayTimeouts: number | null
}> {
  const [res, situationRes] = await Promise.all([
    fetch(`${SITE_BASE}/summary?event=${eventId}`, { next: { revalidate: 20 } }),
    // Timeouts remaining aren't in the summary response - this dedicated
    // "situation" sub-resource is small and only meaningful while a game
    // is live (it comes back with no homeTimeouts/awayTimeouts otherwise).
    fetch(
      `${CORE_BASE}/events/${eventId}/competitions/${eventId}/situation?lang=en&region=us`,
      { next: { revalidate: 20 } }
    ).catch(() => null),
  ])
  const data = await res.json()
  const situation = situationRes && situationRes.ok ? await situationRes.json().catch(() => null) : null
  const competition = data.header.competitions[0]
  const home = competition.competitors.find((c: any) => c.homeAway === 'home')
  const away = competition.competitors.find((c: any) => c.homeAway === 'away')

  return {
    home: mapCompetitor(home),
    away: mapCompetitor(away),
    ...parseStatus(competition.status),
    date: competition.date,
    network: competition.broadcasts?.[0]?.media?.shortName ?? null,
    venue: data.gameInfo?.venue?.fullName ?? null,
    homeTimeouts: situation?.homeTimeouts ?? null,
    awayTimeouts: situation?.awayTimeouts ?? null,
  }
}

export async function getFpiSummary(espnId: string): Promise<FpiSummary | null> {
  const season = currentSeasonYear()
  const res = await fetch(
    `${CORE_BASE}/seasons/${season}/powerindex/${espnId}`,
    { next: { revalidate: 30 } }
  )
  if (!res.ok) return null
  const data = await res.json()
  const predictives = data.predictives as Array<{ name: string; value?: number }>
  const value = (name: string) =>
    predictives?.find((p) => p.name === name)?.value ?? null

  return {
    fpi: value('fpi'),
    fpiRank: value('fpirank'),
    projectedWins: value('projectedw'),
    projectedLosses: value('projectedl'),
    strengthOfScheduleRank: value('sosremainingrank'),
    probMakePlayoffs: value('probmakeplayoffs'),
    probWinTitle: value('probwintitle'),
    probWinConference: value('probwinconf'),
  }
}

async function getApPoll(): Promise<any> {
  const res = await fetch(`${SITE_BASE}/rankings`, {
    next: { revalidate: 30 },
  })
  if (!res.ok) return null
  const data = await res.json()
  return (
    data.rankings?.find((p: any) => p.name === 'AP Top 25') ??
    data.rankings?.[0] ??
    null
  )
}

export async function getNationalRank(espnId: string): Promise<number | null> {
  const apPoll = await getApPoll()
  const entry = apPoll?.ranks?.find((r: any) => r.team?.id === espnId)
  return entry?.current ?? null
}

export interface RankedTeam {
  rank: number
  id: string
  name: string
  logo: string
  record: string
}

export async function getNationalRankings(): Promise<{
  pollName: string
  teams: RankedTeam[]
}> {
  const apPoll = await getApPoll()
  const teams: RankedTeam[] = (apPoll?.ranks ?? []).map((r: any) => ({
    rank: r.current,
    id: r.team.id,
    name: r.team.displayName ?? `${r.team.location} ${r.team.name}`,
    logo: pickDefaultLogo(r.team.logos),
    record: r.recordSummary ?? '',
  }))
  return { pollName: apPoll?.name ?? 'Rankings', teams }
}

const RANKINGS_CORE_BASE =
  'https://sports.core.api.espn.com/v2/sports/football/leagues/college-football/seasons'

export const POLL_IDS = {
  ap: '1',
  coaches: '2',
  cfp: '21',
} as const

function teamIdFromRef(ref: string | undefined): string {
  return ref?.match(/\/teams\/(\d+)/)?.[1] ?? ''
}

interface RawPollWeek {
  pollName: string
  weekLabel: string
  ranks: { teamId: string; rank: number; record: string; trend: string }[]
  others: { teamId: string; points: number }[]
  droppedOut: { teamId: string; previousRank: number }[]
}

async function fetchPollWeek(
  pollId: string,
  season: number,
  seasonType: number,
  week: number
): Promise<RawPollWeek | null> {
  const res = await fetch(
    `${RANKINGS_CORE_BASE}/${season}/types/${seasonType}/weeks/${week}/rankings/${pollId}?lang=en&region=us`,
    { next: { revalidate: 30 } }
  )
  if (!res.ok) return null
  const data = await res.json()
  if (!data.ranks?.length) return null

  return {
    pollName: data.name ?? data.shortName ?? 'Poll',
    weekLabel: data.occurrence?.displayValue ?? `Week ${week}`,
    ranks: data.ranks.map((r: any) => ({
      teamId: teamIdFromRef(r.team?.$ref),
      rank: r.current,
      record: r.record?.summary ?? '',
      trend: r.trend ?? '-',
    })),
    others: (data.others ?? []).map((r: any) => ({
      teamId: teamIdFromRef(r.team?.$ref),
      points: r.points,
    })),
    droppedOut: (data.droppedOut ?? []).map((r: any) => ({
      teamId: teamIdFromRef(r.team?.$ref),
      previousRank: r.previous,
    })),
  }
}

export interface PollTimelineTeam {
  id: string
  name: string
  abbreviation: string
  logo: string
  slug: string
  color: string
  record: string
  trend: string
}

export interface PollBubbleTeam {
  id: string
  name: string
  logo: string
  slug: string
  points: number
}

export interface PollDroppedTeam {
  id: string
  name: string
  logo: string
  slug: string
  previousRank: number
}

export interface PollTimeline {
  pollName: string
  weekLabels: string[]
  teams: PollTimelineTeam[]
  ranks: Record<string, (number | null)[]>
  droppedOut: PollDroppedTeam[]
  others: PollBubbleTeam[]
}

async function resolveTeamBasics(id: string): Promise<TeamListEntry | null> {
  const res = await fetch(`${SITE_BASE}/teams/${id}`, {
    next: { revalidate: 86400 },
  })
  if (!res.ok) return null
  const data = await res.json()
  const team = data.team
  if (!team) return null

  return {
    id,
    name: team.displayName ?? '',
    abbreviation: team.abbreviation ?? '',
    slug: team.slug ?? '',
    logo: pickDefaultLogo(team.logos),
    color: team.color ?? '',
  }
}

const MAX_REGULAR_SEASON_WEEKS = 20

export async function getPollTimeline(pollId: string): Promise<PollTimeline> {
  const season = currentSeasonYear()

  const [preseason, ...regularSeasonWeeks] = await Promise.all([
    fetchPollWeek(pollId, season, 1, 1),
    ...Array.from({ length: MAX_REGULAR_SEASON_WEEKS }, (_, i) =>
      fetchPollWeek(pollId, season, 2, i + 1)
    ),
  ])

  // ESPN doesn't index a "week 1" regular-season poll at all - the first
  // real release of the season lands on "week 2" - so a genuine permanent
  // gap can appear before real data resumes. Keep every week that has
  // data rather than stopping at the first miss, in chronological order.
  const weeks: RawPollWeek[] = []
  if (preseason) weeks.push(preseason)
  for (const week of regularSeasonWeeks) {
    if (week) weeks.push(week)
  }

  const latest = weeks.at(-1)
  if (!latest) {
    return {
      pollName: '',
      weekLabels: [],
      teams: [],
      ranks: {},
      droppedOut: [],
      others: [],
    }
  }

  const allTeams = await getAllTeams()
  const infoById = new Map<string, TeamListEntry>(
    allTeams.map((t) => [t.id, t])
  )
  const currentTeamIds = latest.ranks.map((r) => r.teamId)

  // A handful of real teams (a known ESPN data gap - TCU and South
  // Carolina, at time of writing) don't show up in the bulk teams list at
  // all. Resolve those few directly instead of showing a bare numeric id.
  const referencedIds = new Set([
    ...currentTeamIds,
    ...latest.droppedOut.map((d) => d.teamId),
    ...latest.others.map((o) => o.teamId),
  ])
  const missingIds = [...referencedIds].filter((id) => !infoById.has(id))
  if (missingIds.length > 0) {
    const resolved = await Promise.all(
      missingIds.map((id) => resolveTeamBasics(id))
    )
    missingIds.forEach((id, i) => {
      const info = resolved[i]
      if (info) infoById.set(id, info)
    })
  }

  const ranks: Record<string, (number | null)[]> = {}
  for (const teamId of currentTeamIds) {
    ranks[teamId] = weeks.map(
      (w) => w.ranks.find((r) => r.teamId === teamId)?.rank ?? null
    )
  }

  const teams: PollTimelineTeam[] = currentTeamIds.map((id) => {
    const info = infoById.get(id)
    const rankEntry = latest.ranks.find((r) => r.teamId === id)
    return {
      id,
      name: info?.name ?? id,
      abbreviation: info?.abbreviation ?? id,
      logo: info?.logo ?? '',
      slug: info?.slug ?? '',
      color: info?.color ?? '',
      record: rankEntry?.record ?? '',
      trend: rankEntry?.trend ?? '-',
    }
  })

  const droppedOut: PollDroppedTeam[] = latest.droppedOut.map((d) => {
    const info = infoById.get(d.teamId)
    return {
      id: d.teamId,
      name: info?.name ?? d.teamId,
      logo: info?.logo ?? '',
      slug: info?.slug ?? '',
      previousRank: d.previousRank,
    }
  })

  const others: PollBubbleTeam[] = latest.others
    .map((o) => {
      const info = infoById.get(o.teamId)
      return {
        id: o.teamId,
        name: info?.name ?? o.teamId,
        logo: info?.logo ?? '',
        slug: info?.slug ?? '',
        points: o.points,
      }
    })
    .sort((a, b) => b.points - a.points)

  return {
    pollName: latest.pollName,
    weekLabels: weeks.map((w) => w.weekLabel),
    teams,
    ranks,
    droppedOut,
    others,
  }
}

// Most conferences return a flat standings.entries list, but a few (e.g.
// Sun Belt) split into standings-less East/West children instead - fall
// back to flattening those when the top-level list is empty.
function extractStandingsEntries(data: any): any[] {
  const topLevel = data.standings?.entries
  if (topLevel?.length) return topLevel
  const children = data.children ?? []
  return children.flatMap((c: any) => c.standings?.entries ?? [])
}

export async function getConferenceStandings(groupId: string): Promise<{
  conferenceName: string
  teams: RankedTeam[]
}> {
  const res = await fetch(`${STANDINGS_BASE}?group=${groupId}`, {
    next: { revalidate: 30 },
  })
  if (!res.ok) return { conferenceName: 'Conference', teams: [] }
  const data = await res.json()
  const entries = extractStandingsEntries(data)

  const unranked = entries.map((entry: any) => {
    const overall = entry.stats?.find((s: any) => s.name === 'overall')
    const winPct = entry.stats?.find(
      (s: any) => s.name === 'leagueWinPercent'
    )
    return {
      id: entry.team.id,
      name: entry.team.displayName,
      logo: pickDefaultLogo(entry.team.logos),
      record: overall?.displayValue ?? '',
      winPct: winPct?.value ?? 0,
    }
  })

  // Re-sorting by conference win percentage (rather than trusting entry
  // order) keeps ranks correct once divisions above have been flattened
  // together into one list.
  unranked.sort((a: { winPct: number }, b: { winPct: number }) => b.winPct - a.winPct)

  const teams: RankedTeam[] = unranked.map((t, i) => ({
    rank: i + 1,
    id: t.id,
    name: t.name,
    logo: t.logo,
    record: t.record,
  }))

  return { conferenceName: data.shortName ?? data.name ?? 'Conference', teams }
}

export interface ConferenceTimelineTeam {
  id: string
  name: string
  abbreviation: string
  logo: string
  slug: string
  color: string
}

export interface ConferenceTimeline {
  teams: ConferenceTimelineTeam[]
  weeks: number[]
  wins: Record<string, number[]>
}

export async function getConferenceWinLossTimeline(
  groupId: string
): Promise<ConferenceTimeline> {
  const [{ teams: standings }, allTeams] = await Promise.all([
    getConferenceStandings(groupId),
    getAllTeams(),
  ])
  if (standings.length === 0) return { teams: [], weeks: [], wins: {} }

  const infoById = new Map(allTeams.map((t) => [t.id, t]))
  const schedules = await Promise.all(
    standings.map((t) =>
      getTeamSchedule(t.id).catch(() => [] as GameSummary[])
    )
  )

  let maxWeek = 0
  const weekWinByTeam = standings.map((team, i) => {
    const weekWin = new Map<number, boolean>()
    for (const game of schedules[i]) {
      if (game.week === null || game.state !== 'post') continue
      const isHome = game.home.id === team.id
      const self = isHome ? game.home : game.away
      const opponent = isHome ? game.away : game.home
      const selfScore = Number(self.score)
      const oppScore = Number(opponent.score)
      if (Number.isNaN(selfScore) || Number.isNaN(oppScore)) continue
      weekWin.set(game.week, selfScore > oppScore)
      maxWeek = Math.max(maxWeek, game.week)
    }
    return weekWin
  })

  const weeks = Array.from({ length: maxWeek }, (_, i) => i + 1)
  const wins: Record<string, number[]> = {}

  standings.forEach((team, i) => {
    const weekWin = weekWinByTeam[i]
    let cumulative = 0
    wins[team.id] = weeks.map((week) => {
      if (weekWin.get(week)) cumulative += 1
      return cumulative
    })
  })

  const teams: ConferenceTimelineTeam[] = standings.map((team) => ({
    id: team.id,
    name: team.name,
    // A handful of teams (a known ESPN data gap) don't show up in the
    // teams list this looks up abbreviation/slug/color from - fall back to
    // a short label derived from the name rather than the full name.
    abbreviation:
      infoById.get(team.id)?.abbreviation ??
      team.name.slice(0, 4).toUpperCase(),
    logo: team.logo,
    slug: infoById.get(team.id)?.slug ?? '',
    color: infoById.get(team.id)?.color ?? '',
  }))

  return { teams, weeks, wins }
}

export interface Headline {
  headline: string
  url: string
  published: string
}

export async function getTeamNews(
  espnId: string,
  matchTerms: string[]
): Promise<Headline[]> {
  const res = await fetch(`${SITE_BASE}/news?team=${espnId}`, {
    next: { revalidate: 900 },
  })
  if (!res.ok) return []
  const data = await res.json()
  const articles = data.articles ?? []
  const terms = matchTerms.filter(Boolean).map((t) => t.toLowerCase())

  return articles
    .map((a: any) => ({
      headline: a.headline as string,
      url: (a.links?.web?.href ?? '') as string,
      published: a.published as string,
    }))
    .filter(
      (h: Headline) =>
        h.headline &&
        h.url &&
        terms.some((t) => h.headline.toLowerCase().includes(t))
    )
    .slice(0, 2)
}

export async function getTopHeadlines(limit = 20): Promise<Headline[]> {
  const res = await fetch(`${SITE_BASE}/news?limit=${limit}`, {
    next: { revalidate: 300 },
  })
  if (!res.ok) return []
  const data = await res.json()
  const articles = data.articles ?? []

  return articles
    // "Media" articles are video highlight clips ("X vs Y: Full
    // Highlights"), not written headlines - keep this a text news ticker.
    .filter((a: any) => a.type !== 'Media')
    .map((a: any) => ({
      headline: a.headline as string,
      url: (a.links?.web?.href ?? '') as string,
      published: a.published as string,
    }))
    .filter((h: Headline) => h.headline && h.url)
}

export async function getConferenceNews(groupId: string): Promise<Headline[]> {
  const { teams } = await getConferenceStandings(groupId)
  if (teams.length === 0) return []

  // ESPN's news endpoint ignores a `groups` (conference) filter entirely
  // (confirmed: an invalid group id returns the same general feed as a
  // valid one), so build conference-relevant news by fetching each
  // team's own filtered feed - which does work - and merging them.
  const results = await Promise.all(
    teams.map((t) =>
      fetch(`${SITE_BASE}/news?team=${t.id}&limit=5`, {
        next: { revalidate: 900 },
      })
        .then((res) => (res.ok ? res.json() : null))
        .catch(() => null)
    )
  )

  const seen = new Set<string>()
  const articles: (Headline & { published: string })[] = []

  for (const data of results) {
    for (const a of data?.articles ?? []) {
      if (a.type === 'Media') continue
      const url = a.links?.web?.href
      const headline = a.headline
      if (!url || !headline || seen.has(url)) continue
      seen.add(url)
      articles.push({ headline, url, published: a.published ?? '' })
    }
  }

  return articles
    .sort(
      (a, b) => new Date(b.published).getTime() - new Date(a.published).getTime()
    )
    .slice(0, 20)
}

export interface StatLeader {
  playerId: string
  playerName: string
  headshot: string
  teamAbbreviation: string
  teamLogo: string
  teamSlug: string
  value: string
}

export type StatLeaderGroup = 'offense' | 'defense'

export interface StatLeaderCategory {
  name: string
  displayName: string
  group: StatLeaderGroup
  leaders: StatLeader[]
}

export const STAT_LEADER_CATEGORIES: {
  key: string
  label: string
  group: StatLeaderGroup
}[] = [
  { key: 'passingYards', label: 'Passing', group: 'offense' },
  { key: 'rushingYards', label: 'Rushing', group: 'offense' },
  { key: 'receivingYards', label: 'Receiving', group: 'offense' },
  { key: 'sacks', label: 'Sacks', group: 'defense' },
  { key: 'totalTackles', label: 'Tackles', group: 'defense' },
  { key: 'interceptions', label: 'Interceptions', group: 'defense' },
]

function idFromRef(ref: string | undefined): string {
  return ref?.match(/\/(?:athletes|teams)\/(\d+)/)?.[1] ?? ''
}

async function getPowerFiveTeamIds(): Promise<Set<string>> {
  const results = await Promise.all(
    POWER_FIVE_GROUPS.map((g) =>
      getConferenceStandings(g).catch(() => ({ teams: [] as RankedTeam[] }))
    )
  )
  const ids = new Set<string>()
  for (const { teams } of results) {
    for (const t of teams) ids.add(t.id)
  }
  return ids
}

async function resolvePlayerBasics(
  playerId: string
): Promise<{ name: string; headshot: string } | null> {
  const res = await fetch(`${ATHLETE_BASE}/${playerId}`, {
    next: { revalidate: 3600 },
  })
  if (!res.ok) return null
  const data = await res.json()
  const athlete = data.athlete
  if (!athlete) return null
  return {
    name: athlete.displayName ?? athlete.fullName ?? '',
    headshot: athlete.headshot?.href ?? '',
  }
}

// Maps a stat-leader category key to where that same stat lives in a
// player's own stats page (ATHLETE_STATS_BASE), so we can re-fetch just
// that value from a source ESPN refreshes far more often (see the comment
// on getAthleteCurrentSeasonStatValue below).
const ATHLETE_STAT_LOOKUP: Record<string, { category: string; field: string }> = {
  passingYards: { category: 'passing', field: 'passingYards' },
  rushingYards: { category: 'rushing', field: 'rushingYards' },
  receivingYards: { category: 'receiving', field: 'receivingYards' },
  sacks: { category: 'defensive', field: 'sacks' },
  totalTackles: { category: 'defensive', field: 'totalTackles' },
  interceptions: { category: 'defensive', field: 'interceptions' },
}

// getLeaderPool's national leaderboard is cached by ESPN's own CDN for up
// to 15 minutes (stale-while-revalidate up to 2 hours on top of that) -
// no amount of polling on our end makes it faster, which is why a team's
// leaders can look frozen mid-game. A player's own stats page is cached
// by ESPN for only 5 minutes, so once getLeaderPool has told us *who* the
// top players are, we re-fetch each one's current number from here for
// a materially fresher displayed value.
//
// Gotcha found while wiring this up: that page's `totals` field is a
// CAREER total across every season the player has stats for, not this
// season alone (e.g. it silently added a player's 2025 and 2026 tackle
// counts together). We have to pick out the entry for the current season
// specifically, not just grab `totals`.
async function getAthleteCurrentSeasonStatValue(
  playerId: string,
  categoryKey: string
): Promise<string | null> {
  const lookup = ATHLETE_STAT_LOOKUP[categoryKey]
  if (!lookup) return null

  const res = await fetch(`${ATHLETE_STATS_BASE}/${playerId}/stats`, {
    next: { revalidate: 30 },
  })
  if (!res.ok) return null
  const data = await res.json()
  const category = (data.categories ?? []).find(
    (c: any) => c.name === lookup.category
  )
  if (!category) return null

  const fieldIndex = category.names?.indexOf(lookup.field) ?? -1
  if (fieldIndex < 0) return null

  const season = currentSeasonYear()
  const seasonStint = (category.statistics ?? []).find(
    (s: any) => s.season?.year === season
  )
  const raw = seasonStint?.stats?.[fieldIndex]
  if (raw === undefined) return null

  const numeric = Number(String(raw).replace(/,/g, ''))
  return Number.isFinite(numeric) ? numeric.toLocaleString() : String(raw)
}

// ESPN's season leaders endpoint spans all of college football (FBS and
// below), with no way to ask it to scope to a conference - so both the
// Power Five card and each per-conference card pull from this same
// national top-300 pool and filter down to the teams they care about.
// limit=300 is as high as this can go and stay under Next.js's 2MB
// fetch-cache ceiling (limit=400 already comes in over 2MB); some
// categories (e.g. Tackles) still run thin for smaller conferences since
// their leaders don't crack the national top 300 this early in the
// season - that's a real data gap, not a bug, and those categories just
// show fewer than 5 (or don't show at all).
async function getLeaderPool(): Promise<any[]> {
  const season = currentSeasonYear()
  const res = await fetch(
    `${CORE_BASE}/seasons/${season}/types/2/leaders?limit=300`,
    { next: { revalidate: 30 } }
  )
  if (!res.ok) return []
  const data = await res.json()
  return data.categories ?? []
}

async function resolveCategoryLeaders(
  category: any,
  teamIds: Set<string>,
  teamById: Map<string, TeamListEntry>
): Promise<StatLeader[]> {
  const candidates = (category.leaders ?? [])
    .map((l: any) => ({
      athleteId: idFromRef(l.athlete?.$ref),
      teamId: idFromRef(l.team?.$ref),
      value: l.displayValue as string,
    }))
    .filter((c: any) => c.athleteId && teamIds.has(c.teamId))
    .slice(0, 5)

  const [resolvedPlayers, freshValues] = await Promise.all([
    Promise.all(candidates.map((c: any) => resolvePlayerBasics(c.athleteId))),
    Promise.all(
      candidates.map((c: any) =>
        getAthleteCurrentSeasonStatValue(c.athleteId, category.name).catch(
          () => null
        )
      )
    ),
  ])

  return candidates.map((c: any, i: number) => {
    const team = teamById.get(c.teamId)
    const player = resolvedPlayers[i]
    return {
      playerId: c.athleteId,
      playerName: player?.name ?? '',
      headshot: player?.headshot ?? '',
      teamAbbreviation: team?.abbreviation ?? '',
      teamLogo: team?.logo ?? '',
      teamSlug: team?.slug ?? '',
      value: freshValues[i] ?? c.value,
    }
  })
}

async function getStatLeadersForTeams(
  teamIds: Set<string>
): Promise<StatLeaderCategory[]> {
  const [pool, allTeams] = await Promise.all([getLeaderPool(), getAllTeams()])
  const teamById = new Map(allTeams.map((t) => [t.id, t]))

  const resolved = await Promise.all(
    STAT_LEADER_CATEGORIES.map(async (wanted) => {
      const category = pool.find((c: any) => c.name === wanted.key)
      if (!category) return null
      const leaders = await resolveCategoryLeaders(category, teamIds, teamById)
      if (leaders.length === 0) return null
      return {
        name: wanted.key,
        displayName: wanted.label,
        group: wanted.group,
        leaders,
      }
    })
  )

  return resolved.filter((c): c is StatLeaderCategory => c !== null)
}

export async function getPowerFiveStatLeaders(): Promise<StatLeaderCategory[]> {
  const p5TeamIds = await getPowerFiveTeamIds()
  return getStatLeadersForTeams(p5TeamIds)
}

export async function getConferenceStatLeaders(
  groupId: string
): Promise<StatLeaderCategory[]> {
  const { teams } = await getConferenceStandings(groupId)
  return getStatLeadersForTeams(new Set(teams.map((t) => t.id)))
}

// Unlike getStatLeadersForTeams (which filters a national top-300 pool down
// to a set of teams, so a team's own leader can be missing entirely if they
// don't crack that pool), this hits ESPN's per-team leaders endpoint
// directly - every category always reflects this specific team's actual
// leader, regardless of national ranking. Each category comes back with at
// most one leader (this team's #1), not a top-5 list.
export async function getTeamStatLeaders(
  teamId: string
): Promise<StatLeaderCategory[]> {
  const season = currentSeasonYear()
  const res = await fetch(
    `${CORE_BASE}/seasons/${season}/types/2/teams/${teamId}/leaders`,
    { next: { revalidate: 30 } }
  )
  if (!res.ok) return []
  const data = await res.json()
  const categories: any[] = data.categories ?? []

  const resolved = await Promise.all(
    STAT_LEADER_CATEGORIES.map(async (wanted) => {
      const category = categories.find((c: any) => c.name === wanted.key)
      const top = category?.leaders?.[0]
      const athleteId = idFromRef(top?.athlete?.$ref)
      if (!athleteId) return null

      const [player, freshValue] = await Promise.all([
        resolvePlayerBasics(athleteId),
        getAthleteCurrentSeasonStatValue(athleteId, wanted.key).catch(
          () => null
        ),
      ])

      const leader: StatLeader = {
        playerId: athleteId,
        playerName: player?.name ?? '',
        headshot: player?.headshot ?? '',
        teamAbbreviation: '',
        teamLogo: '',
        teamSlug: '',
        value: freshValue ?? (top?.displayValue as string) ?? '',
      }

      return {
        name: wanted.key,
        displayName: wanted.label,
        group: wanted.group,
        leaders: [leader],
      }
    })
  )

  return resolved.filter((c): c is StatLeaderCategory => c !== null)
}

export interface TeamBoxscore {
  teamId: string
  teamName: string
  teamNickname: string
  teamLogo: string
  stats: { name: string; label: string; displayValue: string }[]
}

export interface PlayerCategory {
  name: string
  labels: string[]
  rows: { playerId: string; name: string; headshot: string; values: string[] }[]
}

export interface TeamPlayerStats {
  teamId: string
  teamName: string
  teamNickname: string
  teamLogo: string
  categories: PlayerCategory[]
}

export interface GameBoxscore {
  teams: TeamBoxscore[]
  players: TeamPlayerStats[]
}

export const STAT_CATEGORY_LABELS: Record<string, string> = {
  passing: 'Passing',
  rushing: 'Rushing',
  receiving: 'Receiving',
  fumbles: 'Fumbles',
  defensive: 'Defense',
  interceptions: 'Interceptions',
  kicking: 'Kicking',
  punting: 'Punting',
  kickReturns: 'Kick Returns',
  puntReturns: 'Punt Returns',
  scoring: 'Scoring',
}

const OFFENSE_CATEGORIES = ['passing', 'rushing', 'receiving', 'fumbles']
const DEFENSE_CATEGORIES = ['defensive', 'interceptions']
const SPECIAL_TEAMS_CATEGORIES = ['kicking', 'punting', 'kickReturns', 'puntReturns']

export function groupPlayerCategories(categories: PlayerCategory[]) {
  return {
    offense: categories.filter((c) => OFFENSE_CATEGORIES.includes(c.name)),
    defense: categories.filter((c) => DEFENSE_CATEGORIES.includes(c.name)),
    specialTeams: categories.filter((c) =>
      SPECIAL_TEAMS_CATEGORIES.includes(c.name)
    ),
  }
}

export interface GameArticleSection {
  heading: string | null
  paragraphs: string[]
}

export interface GameArticle {
  headline: string
  sections: GameArticleSection[]
}

// ESPN's article.story is a wire-service recap: plain text with embedded
// <a> links, ad-hoc <hl2>Heading</hl2> subheadings, and a "----" divider
// before AP syndication boilerplate we don't want to show.
function parseStory(raw: string): GameArticleSection[] {
  const withoutFooter = raw.split(/\n\s*-{4,}\s*\n/)[0]
  const withoutLinks = withoutFooter.replace(
    /<a\b[^>]*>([\s\S]*?)<\/a>/gi,
    '$1'
  )
  const withoutEmptyHeadings = withoutLinks.replace(/<hl2\s*\/>/gi, '')
  const parts = withoutEmptyHeadings.split(/<hl2>(.*?)<\/hl2>/gi)

  const toParagraphs = (text: string) =>
    text
      .split(/\r?\n\s*\r?\n/)
      .map((p) => p.replace(/\s+/g, ' ').trim())
      .filter(Boolean)

  const sections: GameArticleSection[] = [
    { heading: null, paragraphs: toParagraphs(parts[0]) },
  ]
  for (let i = 1; i < parts.length; i += 2) {
    sections.push({
      heading: parts[i].trim(),
      paragraphs: toParagraphs(parts[i + 1] ?? ''),
    })
  }

  return sections.filter((s) => s.paragraphs.length > 0)
}

export async function getGameArticle(
  eventId: string
): Promise<GameArticle | null> {
  const res = await fetch(`${SITE_BASE}/summary?event=${eventId}`, {
    next: { revalidate: 60 },
  })
  if (!res.ok) return null
  const data = await res.json()
  const article = data.article
  if (!article?.description) return null

  const sections = article.story
    ? parseStory(article.story)
    : [{ heading: null, paragraphs: [article.description] }]

  return {
    headline: article.headline ?? '',
    sections,
  }
}

export interface GameHighlight {
  id: number
  headline: string
  duration: number
  thumbnail: string
  hlsUrl: string
}

export async function getGameHighlights(
  eventId: string
): Promise<GameHighlight[]> {
  const res = await fetch(`${SITE_BASE}/summary?event=${eventId}`, {
    next: { revalidate: 300 },
  })
  if (!res.ok) return []
  const data = await res.json()
  const videos = data.videos ?? []

  return videos
    .map((v: any) => ({
      id: v.id,
      headline: v.headline ?? '',
      duration: v.duration ?? 0,
      thumbnail: v.thumbnail ?? '',
      hlsUrl: v.links?.source?.HLS?.href ?? '',
    }))
    .filter((v: GameHighlight) => v.headline && v.hlsUrl)
}

export async function getGameBoxscore(
  eventId: string
): Promise<GameBoxscore | null> {
  const res = await fetch(`${SITE_BASE}/summary?event=${eventId}`, {
    next: { revalidate: 30 },
  })
  const data = await res.json()
  const boxscore = data.boxscore
  if (!boxscore?.teams?.length) return null

  const teams: TeamBoxscore[] = boxscore.teams.map((entry: any) => ({
    teamId: entry.team.id,
    teamName: entry.team.displayName,
    teamNickname: entry.team.name ?? entry.team.displayName,
    teamLogo: entry.team.logo ?? '',
    stats: entry.statistics.map((s: any) => ({
      name: s.name,
      label: s.label,
      displayValue: s.displayValue,
    })),
  }))

  const players: TeamPlayerStats[] = (boxscore.players ?? []).map(
    (entry: any) => ({
      teamId: entry.team.id,
      teamName: entry.team.displayName,
      teamNickname: entry.team.name ?? entry.team.displayName,
      teamLogo: entry.team.logo ?? '',
      categories: entry.statistics.map((cat: any) => ({
        name: cat.name,
        labels: cat.labels,
        rows: (cat.athletes ?? []).map((a: any) => ({
          playerId: a.athlete.id,
          name: a.athlete.displayName,
          headshot: a.athlete.headshot?.href ?? '',
          values: a.stats,
        })),
      })),
    })
  )

  return { teams, players }
}

export interface GamePlay {
  id: string
  text: string
  quarter: number
  clock: string
  awayScore: number
  homeScore: number
  scoringPlay: boolean
  // ESPN's play type text, e.g. "Rush", "Pass Reception", "Pass Incompletion" -
  // used to decide how to draw the play on the field graphic.
  typeText: string
  // Line of scrimmage the play started/ended at, in the same "yards to the
  // driving team's endzone" units as GameDriveState.yardsToEndzone - lets
  // the field graphic draw each play's own trajectory rather than just the
  // most recent one.
  startYardsToEndzone: number | null
  startTeamId: string | null
  endYardsToEndzone: number | null
  endTeamId: string | null
}

export interface GameDriveState {
  possessionTeamId: string | null
  downDistanceText: string | null
  // Yards the team in possession needs to reach the end zone they're
  // driving toward - 100 is their own goal line, 0 is a touchdown. Used to
  // place the ball marker on the field graphic.
  yardsToEndzone: number | null
  plays: GamePlay[]
  // Every play of the drive currently in progress, oldest first - lets the
  // field graphic draw the whole drive (each run/pass so far), not just the
  // most recent play. Empty once the game isn't live (no drive in progress).
  currentDrivePlays: GamePlay[]
}

function mapPlay(p: any): GamePlay {
  return {
    id: p.id,
    text: p.text ?? '',
    quarter: p.period?.number ?? 0,
    clock: p.clock?.displayValue ?? '',
    awayScore: p.awayScore ?? 0,
    homeScore: p.homeScore ?? 0,
    scoringPlay: Boolean(p.scoringPlay),
    typeText: p.type?.text ?? '',
    startYardsToEndzone: p.start?.yardsToEndzone ?? null,
    startTeamId: p.start?.team?.id ?? null,
    endYardsToEndzone: p.end?.yardsToEndzone ?? null,
    endTeamId: p.end?.team?.id ?? null,
  }
}

// data.drives.current only exists while a drive is still in progress (a
// completed game only has .previous) - checking both means this same
// function naturally works for a live game's current drive and, after it
// ends, its last completed one.
export async function getGameDrivePlays(eventId: string): Promise<GameDriveState> {
  const res = await fetch(`${SITE_BASE}/summary?event=${eventId}`, {
    next: { revalidate: 20 },
  })
  if (!res.ok) {
    return {
      possessionTeamId: null,
      downDistanceText: null,
      yardsToEndzone: null,
      plays: [],
      currentDrivePlays: [],
    }
  }
  const data = await res.json()

  const currentDrive = data.drives?.current
  const drives = [
    ...(data.drives?.previous ?? []),
    ...(currentDrive ? [currentDrive] : []),
  ]
  const allPlays: any[] = drives.flatMap((d: any) => d.plays ?? [])
  const lastPlay = allPlays[allPlays.length - 1]

  const plays: GamePlay[] = allPlays.slice(-15).reverse().map(mapPlay)
  const currentDrivePlays: GamePlay[] = (currentDrive?.plays ?? []).map(mapPlay)

  return {
    possessionTeamId: lastPlay?.end?.team?.id ?? null,
    downDistanceText: lastPlay?.end?.downDistanceText ?? null,
    yardsToEndzone: lastPlay?.end?.yardsToEndzone ?? null,
    plays,
    currentDrivePlays,
  }
}

export interface PlayerSeasonStat {
  season: string
  values: string[]
}

export interface PlayerStatCategory {
  name: string
  labels: string[]
  displayNames: string[]
  seasons: PlayerSeasonStat[]
}

export interface PlayerProfile {
  id: string
  name: string
  jersey: string | null
  position: string | null
  headshot: string | null
  height: string | null
  weight: string | null
  team: { id: string; name: string; logo: string } | null
  statCategories: PlayerStatCategory[]
}

export async function getPlayerProfile(
  playerId: string
): Promise<PlayerProfile | null> {
  const [bioRes, statsRes] = await Promise.all([
    fetch(`${ATHLETE_BASE}/${playerId}`, { next: { revalidate: 3600 } }),
    fetch(`${ATHLETE_STATS_BASE}/${playerId}/stats`, {
      next: { revalidate: 3600 },
    }),
  ])
  if (!bioRes.ok) return null

  const bioData = await bioRes.json()
  const athlete = bioData.athlete
  if (!athlete) return null

  const statCategories: PlayerStatCategory[] = []
  if (statsRes.ok) {
    const statsData = await statsRes.json()
    for (const cat of statsData.categories ?? []) {
      const seasons: PlayerSeasonStat[] = (cat.statistics ?? [])
        .map((s: any) => ({
          season: s.season?.displayName ?? String(s.season?.year ?? ''),
          values: s.stats ?? [],
        }))
        .filter((s: PlayerSeasonStat) => s.season)
        .reverse()
      if (seasons.length > 0) {
        statCategories.push({
          name: cat.name,
          labels: cat.labels ?? [],
          displayNames: cat.displayNames ?? [],
          seasons,
        })
      }
    }
  }

  return {
    id: athlete.id,
    name: athlete.displayName ?? athlete.fullName ?? '',
    jersey: athlete.jersey ?? null,
    position: athlete.position?.displayName ?? null,
    headshot: athlete.headshot?.href ?? null,
    height: athlete.displayHeight ?? null,
    weight: athlete.displayWeight ?? null,
    team: athlete.team
      ? {
          id: athlete.team.id,
          name: athlete.team.displayName,
          logo: pickDefaultLogo(athlete.team.logos),
        }
      : null,
    statCategories,
  }
}

export function nextGame(schedule: GameSummary[]): GameSummary | null {
  const now = Date.now()
  const inProgress = schedule.find((g) => g.state === 'in')
  if (inProgress) return inProgress

  const upcoming = schedule
    .filter((g) => g.state === 'pre' && new Date(g.date).getTime() >= now)
    .sort((a, b) => new Date(a.date).getTime() - new Date(b.date).getTime())

  return upcoming[0] ?? null
}
