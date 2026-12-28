import Image from 'next/image'
import Link from 'next/link'
import {
  shortBowlName,
  shortGameDate,
  type BracketRound,
  type BracketSlot,
  type PlayoffTeam,
} from '@/lib/playoffBracket'

function TeamLine({
  team,
  placeholder,
  finished,
  started,
}: {
  team: PlayoffTeam | null
  placeholder: string
  finished: boolean
  started: boolean
}) {
  if (!team) {
    return (
      <div className="flex h-7 items-center truncate text-xs italic text-[var(--text-muted)]">
        {placeholder}
      </div>
    )
  }
  const lost = finished && !team.winner
  return (
    <div
      className={`flex h-7 min-w-0 items-center gap-1.5 text-sm ${
        lost ? 'opacity-45' : ''
      } ${team.winner ? 'font-semibold' : 'font-medium'}`}
    >
      <span className="w-4 shrink-0 text-right text-[11px] font-normal text-[var(--text-muted)]">
        {team.seed ?? ''}
      </span>
      {team.logo && (
        <Image
          src={team.logo}
          alt=""
          width={20}
          height={20}
          unoptimized
          className="shrink-0"
        />
      )}
      <span className="truncate">{team.name}</span>
      {started && team.score != null && (
        <span className="ml-auto shrink-0 tabular-nums">{team.score}</span>
      )}
    </div>
  )
}

// ESPN doesn't say which quarterfinal winners meet in which semifinal bowl
// until a team is set, so an all-TBD semifinal is labeled just "Semifinal"
// rather than guessing the bowl.
function cardTitle({ game }: BracketSlot): string {
  if (game.round === 'semi' && !game.home && !game.away) return 'Semifinal'
  return shortBowlName(game.title)
}

function GameCard({ slot }: { slot: BracketSlot }) {
  const { game, feeders } = slot
  const finished = game.state === 'post'
  const started = game.state !== 'pre'
  // A TBD side waits on one of the feeder games. With two feeders (semis,
  // final) away comes from the first, home from the second; a quarterfinal
  // has one feeder and only one TBD side.
  const waiting = feeders.map((f) => `Winner of ${shortBowlName(f.title)}`)
  const awayPlaceholder = waiting[0] ?? 'TBD'
  const homePlaceholder = waiting[1] ?? waiting[0] ?? 'TBD'

  const status = finished ? (
    'Final'
  ) : started ? (
    <span className="flex items-center gap-1 text-red-500">
      <span className="h-1.5 w-1.5 animate-pulse rounded-full bg-red-500" />
      {game.statusDetail}
    </span>
  ) : (
    shortGameDate(game.date)
  )

  return (
    <Link
      href={`/playoff/${game.id}`}
      className="block w-48 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-1)] px-2.5 pb-1.5 pt-1 shadow-[var(--shadow-card)] transition duration-200 hover:-translate-y-0.5 hover:border-[var(--seq-fill)] hover:shadow-[var(--shadow-card-hover)]"
    >
      <TeamLine
        team={game.away}
        placeholder={awayPlaceholder}
        finished={finished}
        started={started}
      />
      <TeamLine
        team={game.home}
        placeholder={homePlaceholder}
        finished={finished}
        started={started}
      />
      <div className="mt-1 flex items-center justify-between gap-2 border-t border-[var(--gridline)] pt-1 text-[11px] text-[var(--text-muted)]">
        <span className="truncate">{cardTitle(slot)}</span>
        <span className="shrink-0">{status}</span>
      </div>
    </Link>
  )
}

// Rounds are columns; each column spreads its games evenly over the same
// height, so a semifinal lines up between the two quarterfinals feeding it.
export function PlayoffBracket({ rounds }: { rounds: BracketRound[] }) {
  const tallest = Math.max(...rounds.map((r) => r.slots.length), 1)
  return (
    <div className="-mx-4 overflow-x-auto px-4 pb-2 sm:-mx-6 sm:px-6">
      <div className="flex w-max gap-4">
        {rounds.map((round) => (
          <section key={round.round} className="flex flex-col">
            <h2 className="mb-2 text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
              {round.label}
            </h2>
            <div
              className="flex flex-1 flex-col justify-around gap-3"
              style={{ minHeight: `${tallest * 7.5}rem` }}
            >
              {round.slots.map((slot) => (
                <GameCard key={slot.game.id} slot={slot} />
              ))}
            </div>
          </section>
        ))}
      </div>
    </div>
  )
}
