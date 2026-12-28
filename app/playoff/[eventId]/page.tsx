import Image from 'next/image'
import Link from 'next/link'
import { notFound } from 'next/navigation'
import { AutoRefresh } from '@/components/AutoRefresh'
import { FightArena } from '@/components/fight/FightArena'
import { buildFightScript } from '@/lib/fightScript'
import { formatKickoff } from '@/lib/formatKickoff'
import { getPlayoffGames, getScoringPlays } from '@/lib/playoff'
import {
  buildBracket,
  ROUND_LABELS,
  shortBowlName,
  type PlayoffTeam,
} from '@/lib/playoffBracket'

function ScoreLine({
  team,
  finished,
  started,
}: {
  team: PlayoffTeam
  finished: boolean
  started: boolean
}) {
  return (
    <div
      className={`flex items-center gap-2 ${finished && !team.winner ? 'opacity-50' : ''}`}
    >
      {team.logo && <Image src={team.logo} alt="" width={28} height={28} unoptimized />}
      {team.seed != null && (
        <span className="text-xs text-[var(--text-muted)]">#{team.seed}</span>
      )}
      <span className={`truncate ${team.winner ? 'font-semibold' : 'font-medium'}`}>
        {team.name}
      </span>
      {started && team.score != null && (
        <span className="ml-auto text-lg font-semibold tabular-nums">{team.score}</span>
      )}
    </div>
  )
}

export default async function PlayoffGamePage({
  params,
}: PageProps<'/playoff/[eventId]'>) {
  const { eventId } = await params
  const games = await getPlayoffGames()
  const game = games.find((g) => g.id === eventId)
  if (!game) notFound()

  const { home, away } = game
  const finished = game.state === 'post'
  const live = game.state === 'in'
  const roundLabel =
    game.round === 'final' ? 'National Championship' : ROUND_LABELS[game.round]
  const bowl = game.round === 'final' ? null : shortBowlName(game.title)

  const script =
    finished && home && away && home.score != null && away.score != null
      ? buildFightScript({
          homeId: home.id,
          awayId: away.id,
          homeScore: home.score,
          awayScore: away.score,
          plays: await getScoringPlays(game.id),
        })
      : null

  // For a TBD side, name the game that decides it.
  const slot = buildBracket(games)
    .flatMap((r) => r.slots)
    .find((s) => s.game.id === game.id)
  // Until a semifinal has a team, ESPN doesn't say which quarterfinals feed
  // which semifinal bowl - don't guess.
  const feedersKnown = !(game.round === 'semi' && !home && !away)
  const waitingOn = feedersKnown
    ? (slot?.feeders ?? []).map((f) => shortBowlName(f.title))
    : []

  const centerLabel = live
    ? `${away?.score ?? 0}-${home?.score ?? 0}`
    : finished
      ? 'FINAL'
      : new Date(game.date).toLocaleDateString('en-US', {
          timeZone: 'America/New_York',
          month: 'short',
          day: 'numeric',
        })

  return (
    <main className="mx-auto w-full min-w-0 max-w-3xl px-4 py-6 sm:px-6">
      {!finished && <AutoRefresh intervalMs={live ? 20_000 : 60_000} />}
      <Link
        href="/playoff"
        className="text-sm text-[var(--text-muted)] hover:text-[var(--foreground)]"
      >
        &larr; Bracket
      </Link>

      <div className="mt-2">
        <div className="text-xs font-semibold uppercase tracking-wide text-[var(--text-muted)]">
          {roundLabel}
          {bowl && bowl !== roundLabel ? ` · ${bowl}` : ''}
        </div>
        <h1 className="mt-0.5 text-2xl font-semibold">
          {away?.name ?? 'TBD'} vs {home?.name ?? 'TBD'}
        </h1>
      </div>

      <div className="mt-4">
        {home && away ? (
          <FightArena
            home={home}
            away={away}
            script={script}
            title={bowl ?? roundLabel}
            centerLabel={centerLabel}
          />
        ) : (
          <div className="rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-6 text-center shadow-[var(--shadow-card)]">
            <div className="text-lg font-semibold">Matchup to be decided</div>
            {waitingOn.length > 0 && (
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                Waiting on the {waitingOn.join(' and ')}.
              </p>
            )}
            <p className="mt-3 text-sm text-[var(--text-muted)]">
              The fighters enter the arena once both teams are set.
            </p>
          </div>
        )}
      </div>

      <div className="mt-4 space-y-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 shadow-[var(--shadow-card)]">
        {away && <ScoreLine team={away} finished={finished} started={finished || live} />}
        {home && <ScoreLine team={home} finished={finished} started={finished || live} />}
        <div className="flex flex-wrap gap-x-2 gap-y-1 border-t border-[var(--gridline)] pt-3 text-xs text-[var(--text-muted)]">
          <span>{finished || live ? game.statusDetail : formatKickoff(game.date)}</span>
          {game.network && <span>&middot; {game.network}</span>}
          {game.venue && <span>&middot; {game.venue}</span>}
        </div>
        {(finished || live) && home && away && (
          <Link
            href={`/scores/${game.id}`}
            className="inline-block text-sm font-medium text-[var(--seq-fill)] hover:underline"
          >
            {live ? 'Follow it live' : 'Full game stats'} &rarr;
          </Link>
        )}
        {!finished && !live && home && away && (
          <p className="text-sm text-[var(--text-muted)]">
            Fight replay unlocks when the game goes final.
          </p>
        )}
      </div>
    </main>
  )
}
