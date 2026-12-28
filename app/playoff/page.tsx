import Image from 'next/image'
import { AutoRefresh } from '@/components/AutoRefresh'
import { PlayoffBracket } from '@/components/PlayoffBracket'
import { getPlayoffGames } from '@/lib/playoff'
import { buildBracket, champion } from '@/lib/playoffBracket'

export const metadata = { title: 'Playoff · Saturday Slate' }

export default async function PlayoffPage() {
  const games = await getPlayoffGames()
  const rounds = buildBracket(games)
  const winner = champion(rounds)

  return (
    <main className="mx-auto w-full min-w-0 max-w-5xl px-4 py-8 sm:px-6">
      <AutoRefresh intervalMs={60_000} />
      <h1 className="text-2xl font-semibold">College Football Playoff</h1>
      <p className="mt-1 text-sm text-[var(--text-muted)]">
        Tap a game for its fight replay or matchup preview.
      </p>

      {winner && (
        <div className="mt-5 flex items-center gap-3 rounded-xl border border-[var(--border-hairline)] bg-[var(--surface-1)] p-4 shadow-[var(--shadow-card)]">
          <span className="text-2xl" aria-hidden>
            🏆
          </span>
          {winner.logo && (
            <Image src={winner.logo} alt="" width={36} height={36} unoptimized />
          )}
          <div>
            <div className="text-xs uppercase tracking-wide text-[var(--text-muted)]">
              National Champion
            </div>
            <div className="font-semibold">{winner.name}</div>
          </div>
        </div>
      )}

      <div className="mt-6">
        {rounds.length === 0 ? (
          <p className="text-[var(--text-muted)]">
            The playoff bracket shows up here once ESPN posts it.
          </p>
        ) : (
          <PlayoffBracket rounds={rounds} />
        )}
      </div>
    </main>
  )
}
