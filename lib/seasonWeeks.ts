// ESPN splits the season into types: 2 = regular season (Week 1 ... Week 15)
// and 3 = postseason (Bowls = week 1, CFP = week 999). Week numbers repeat
// across types - postseason "week 1" is the bowls, not regular-season
// Week 1 - so every week option carries its seasonType and lookups match on
// both.
export const REGULAR_SEASON = 2
export const POSTSEASON = 3

export interface SeasonWeekOption {
  seasonType: number
  week: number
  label: string
}

interface CalendarSection {
  value?: string
  entries?: { label?: string; value?: string }[]
}

// Builds the week picker from the scoreboard's own calendar (present on
// every response regardless of which week was requested): every
// regular-season week followed by the postseason entries.
export function buildSeasonWeeks(calendar: unknown): SeasonWeekOption[] {
  if (!Array.isArray(calendar)) return []
  const sections = calendar as CalendarSection[]
  const weeks: SeasonWeekOption[] = []
  for (const seasonType of [REGULAR_SEASON, POSTSEASON]) {
    const section = sections.find((c) => c?.value === String(seasonType))
    for (const e of section?.entries ?? []) {
      const week = Number(e?.value)
      if (!Number.isFinite(week)) continue
      weeks.push({ seasonType, week, label: e.label ?? `Week ${week}` })
    }
  }
  return weeks
}

export function findWeekIndex(
  weeks: SeasonWeekOption[],
  seasonType: number,
  week: number
): number {
  return weeks.findIndex((w) => w.seasonType === seasonType && w.week === week)
}

// Label for the week being shown, falling back sensibly if ESPN's calendar
// didn't come back.
export function weekLabel(
  weeks: SeasonWeekOption[],
  seasonType: number,
  week: number
): string {
  const match = weeks[findWeekIndex(weeks, seasonType, week)]
  if (match) return match.label
  if (seasonType === POSTSEASON) return week === 999 ? 'CFP' : 'Bowls'
  return `Week ${week}`
}

// Reads ?week=&seasontype= from an API route's query string. A week without
// a seasontype is treated as regular season (the old behavior).
export function parseWeekQuery(
  searchParams: URLSearchParams
): { week: number; seasonType: number } | undefined {
  const week = Number(searchParams.get('week'))
  if (!searchParams.get('week') || !Number.isFinite(week)) return undefined
  const seasonType = Number(searchParams.get('seasontype'))
  return {
    week,
    seasonType:
      seasonType === POSTSEASON || seasonType === REGULAR_SEASON
        ? seasonType
        : REGULAR_SEASON,
  }
}
