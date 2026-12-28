import { describe, expect, it } from 'vitest'
import { buildFightScript, type ScoringPlay } from '@/lib/fightScript'

const play = (teamId: string, homeScore: number, awayScore: number, type = 'TD'): ScoringPlay => ({
  teamId,
  homeScore,
  awayScore,
  text: 'play',
  type,
  period: 1,
  clock: '10:00',
})

describe('buildFightScript', () => {
  it('turns each score into a hit and ends with the winner KO-ing the loser', () => {
    const script = buildFightScript({
      homeId: 'H',
      awayId: 'A',
      homeScore: 10,
      awayScore: 7,
      plays: [play('A', 0, 7), play('H', 7, 7), play('H', 10, 7, 'FG')],
    })!
    expect(script.winner).toBe('home')
    expect(script.steps.map((s) => [s.attacker, s.points])).toEqual([
      ['away', 7],
      ['home', 7],
      ['home', 3],
      ['home', 0],
    ])
    const ko = script.steps[script.steps.length - 1]
    expect(ko.ko).toBe(true)
    expect(ko.awayHealth).toBe(0)
    expect(ko.homeHealth).toBeGreaterThan(0)
    expect(script.steps[2].label).toBe('FG +3')
  })

  it('keeps the loser standing until the final blow, even if the loser scored last', () => {
    // Iowa 25, Tennessee 24 style: winner scores, then loser answers.
    const script = buildFightScript({
      homeId: 'H',
      awayId: 'A',
      homeScore: 24,
      awayScore: 25,
      plays: [play('A', 0, 25), play('H', 24, 25)],
    })!
    expect(script.winner).toBe('away')
    for (const step of script.steps.slice(0, -1)) {
      expect(step.homeHealth).toBeGreaterThan(0)
      expect(step.awayHealth).toBeGreaterThan(0)
    }
    expect(script.steps.at(-1)!.homeHealth).toBe(0)
  })

  it('gives a blowout winner more health left than a squeaker', () => {
    const blowout = buildFightScript({ homeId: 'H', awayId: 'A', homeScore: 44, awayScore: 18, plays: [] })!
    const close = buildFightScript({ homeId: 'H', awayId: 'A', homeScore: 25, awayScore: 24, plays: [] })!
    expect(blowout.steps.at(-1)!.homeHealth).toBeGreaterThan(close.steps.at(-1)!.homeHealth)
  })

  it('synthesizes hits from the final score when scoring plays are missing or wrong', () => {
    const script = buildFightScript({
      homeId: 'H',
      awayId: 'A',
      homeScore: 17,
      awayScore: 3,
      plays: [play('H', 7, 0)], // doesn't add up to the final
    })!
    const hits = script.steps.filter((s) => !s.ko)
    expect(hits.filter((s) => s.attacker === 'home').reduce((t, s) => t + s.points, 0)).toBe(17)
    expect(hits.filter((s) => s.attacker === 'away').reduce((t, s) => t + s.points, 0)).toBe(3)
  })

  it('returns null for a tie', () => {
    expect(buildFightScript({ homeId: 'H', awayId: 'A', homeScore: 7, awayScore: 7, plays: [] })).toBeNull()
  })
})

describe('classifyMove', () => {
  it('acts out each kind of score differently', async () => {
    const { classifyMove } = await import('@/lib/fightScript')
    const p = (text: string) => ({ text, type: 'TD' })
    expect(classifyMove(p('Ryan Wingo 26 Yd pass from Arch Manning (Kick)'), 7)).toBe('special')
    expect(classifyMove(p('L.J. Phillips Jr. 15 Yd Run (PAT failed)'), 6)).toBe('combo')
    expect(classifyMove(p('Jane Doe 45 Yd Interception Return (Kick)'), 7)).toBe('leap')
    expect(classifyMove(p('John Doe 88 Yd Punt Return (Kick)'), 7)).toBe('leap')
    expect(classifyMove({ text: 'Caden Buhr 31 Yd Field Goal', type: 'FG' }, 3)).toBe('strike')
  })
})
