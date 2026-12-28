import { describe, expect, it } from 'vitest'
import {
  buildSeasonWeeks,
  findWeekIndex,
  parseWeekQuery,
  weekLabel,
} from '@/lib/seasonWeeks'

// Trimmed copy of the calendar ESPN's scoreboard returns.
const calendar = [
  { label: 'Preseason', value: '1', entries: [] },
  {
    label: 'Regular Season',
    value: '2',
    entries: [
      { label: 'Week 1', value: '1' },
      { label: 'Week 2', value: '2' },
      { label: 'Week 15', value: '15' },
    ],
  },
  {
    label: 'Postseason',
    value: '3',
    entries: [
      { label: 'Bowls', value: '1' },
      { label: 'CFP', value: '999' },
    ],
  },
  { label: 'Off Season', value: '4', entries: [{ label: 'All-Star', value: '1' }] },
]

describe('buildSeasonWeeks', () => {
  it('lists regular-season weeks followed by the postseason', () => {
    expect(buildSeasonWeeks(calendar).map((w) => w.label)).toEqual([
      'Week 1',
      'Week 2',
      'Week 15',
      'Bowls',
      'CFP',
    ])
  })

  it('returns nothing for a missing calendar', () => {
    expect(buildSeasonWeeks(undefined)).toEqual([])
  })
})

describe('findWeekIndex / weekLabel', () => {
  const weeks = buildSeasonWeeks(calendar)

  it('does not confuse postseason week 1 (Bowls) with regular-season Week 1', () => {
    expect(weekLabel(weeks, 3, 1)).toBe('Bowls')
    expect(weekLabel(weeks, 2, 1)).toBe('Week 1')
    expect(findWeekIndex(weeks, 3, 1)).toBe(3)
  })

  it('lets the next arrow go from the last regular-season week into the bowls', () => {
    const i = findWeekIndex(weeks, 2, 15)
    expect(weeks[i + 1]).toEqual({ seasonType: 3, week: 1, label: 'Bowls' })
  })

  it('falls back to a sensible label without a calendar', () => {
    expect(weekLabel([], 3, 999)).toBe('CFP')
    expect(weekLabel([], 3, 1)).toBe('Bowls')
    expect(weekLabel([], 2, 4)).toBe('Week 4')
  })
})

describe('parseWeekQuery', () => {
  it('reads week and seasontype', () => {
    expect(parseWeekQuery(new URLSearchParams('week=999&seasontype=3'))).toEqual({
      week: 999,
      seasonType: 3,
    })
  })

  it('treats a bare week as regular season', () => {
    expect(parseWeekQuery(new URLSearchParams('week=5'))).toEqual({
      week: 5,
      seasonType: 2,
    })
  })

  it('ignores a missing or junk week', () => {
    expect(parseWeekQuery(new URLSearchParams(''))).toBeUndefined()
    expect(parseWeekQuery(new URLSearchParams('week=abc'))).toBeUndefined()
  })
})
