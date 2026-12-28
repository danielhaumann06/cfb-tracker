// Turns a finished game's scoring plays into the beat-by-beat script for
// the playoff fight replay: every score is a hit landed by the team that
// scored, and the game always ends with the winner's finishing blow KO'ing
// the loser.

export type Side = 'home' | 'away'

export interface ScoringPlay {
  teamId: string
  homeScore: number
  awayScore: number
  text: string
  // "TD", "FG", "SF" ...
  type: string
  period: number
  clock: string
}

export interface FightStep {
  attacker: Side
  points: number
  label: string
  text: string
  // Health (0-1) of each fighter after this hit lands.
  homeHealth: number
  awayHealth: number
  // The finishing blow.
  ko: boolean
}

export interface FightScript {
  winner: Side
  steps: FightStep[]
}

// Scores only take the loser down to this much health - the last sliver is
// saved for the finishing blow, so the KO always closes the show even when
// the loser scored last.
const KO_RESERVE = 0.15

function periodLabel(period: number): string {
  return period <= 4 ? `Q${period}` : period === 5 ? 'OT' : `${period - 4}OT`
}

// When ESPN's scoring plays are missing or don't add up to the final, fake
// a plausible sequence from the final score: touchdowns first, then field
// goals, then whatever is left, alternating sides.
function synthesizePlays(
  homeId: string,
  awayId: string,
  homeFinal: number,
  awayFinal: number
): ScoringPlay[] {
  const chunks = (total: number): number[] => {
    const out: number[] = []
    let left = total
    while (left >= 7) {
      out.push(7)
      left -= 7
    }
    while (left >= 3) {
      out.push(3)
      left -= 3
    }
    if (left > 0) out.push(left)
    return out
  }
  const homeChunks = chunks(homeFinal)
  const awayChunks = chunks(awayFinal)
  const plays: ScoringPlay[] = []
  let home = 0
  let away = 0
  while (homeChunks.length || awayChunks.length) {
    for (const side of ['away', 'home'] as const) {
      const pts = (side === 'home' ? homeChunks : awayChunks).shift()
      if (pts == null) continue
      if (side === 'home') home += pts
      else away += pts
      plays.push({
        teamId: side === 'home' ? homeId : awayId,
        homeScore: home,
        awayScore: away,
        text: '',
        type: pts === 7 ? 'TD' : pts === 3 ? 'FG' : '',
        period: 0,
        clock: '',
      })
    }
  }
  return plays
}

export function buildFightScript({
  homeId,
  awayId,
  homeScore,
  awayScore,
  plays,
}: {
  homeId: string
  awayId: string
  homeScore: number
  awayScore: number
  plays: ScoringPlay[]
}): FightScript | null {
  if (homeScore === awayScore) return null
  const winner: Side = homeScore > awayScore ? 'home' : 'away'
  const winnerFinal = Math.max(homeScore, awayScore)

  const last = plays[plays.length - 1]
  const usable =
    plays.length > 0 &&
    last.homeScore === homeScore &&
    last.awayScore === awayScore
  const source = usable
    ? plays
    : synthesizePlays(homeId, awayId, homeScore, awayScore)

  // Damage per point is the same for both fighters, scaled so the winner's
  // full score drains the loser down to the KO reserve. The winner keeps
  // more health the more lopsided the game was.
  const perPoint = (1 - KO_RESERVE) / winnerFinal
  const health = (opponentPoints: number) =>
    Math.max(0, 1 - opponentPoints * perPoint)

  const steps: FightStep[] = []
  let prevHome = 0
  let prevAway = 0
  for (const play of source) {
    const homePts = play.homeScore - prevHome
    const awayPts = play.awayScore - prevAway
    prevHome = play.homeScore
    prevAway = play.awayScore
    // Normally exactly one side scores per play; tolerate the odd ESPN row
    // where neither (or both) changed.
    const attacker: Side | null =
      homePts > 0 && homePts >= awayPts
        ? 'home'
        : awayPts > 0
          ? 'away'
          : null
    if (!attacker) continue
    const points = attacker === 'home' ? homePts : awayPts
    const when = play.period ? `${periodLabel(play.period)} ${play.clock}`.trim() : ''
    steps.push({
      attacker,
      points,
      label: `${play.type ? `${play.type} ` : ''}+${points}`,
      text: [when, play.text.trim()].filter(Boolean).join(' · '),
      homeHealth: health(play.awayScore),
      awayHealth: health(play.homeScore),
      ko: false,
    })
  }

  steps.push({
    attacker: winner,
    points: 0,
    label: 'K.O.',
    text: `Final: ${awayScore}-${homeScore}`,
    homeHealth: winner === 'home' ? health(awayScore) : 0,
    awayHealth: winner === 'away' ? health(homeScore) : 0,
    ko: true,
  })

  return { winner, steps }
}
