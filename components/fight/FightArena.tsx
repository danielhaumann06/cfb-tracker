'use client'

import Image from 'next/image'
import { useCallback, useEffect, useRef, useState } from 'react'
import type { FightScript, Side } from '@/lib/fightScript'
import type { PlayoffTeam } from '@/lib/playoffBracket'
import type { Arena, ClipName } from './arenaScene'
import styles from './FightArena.module.css'

type Mode = 'replay' | 'preview'

interface Banner {
  text: string
  kind: 'normal' | 'small' | 'ko'
  key: number
}

interface Popup {
  side: Side
  text: string
  key: number
}

// Cancelled when the replay restarts, is skipped, or the page unmounts.
interface RunToken {
  cancelled: boolean
}

function HealthBar({
  team,
  health,
  align,
}: {
  team: PlayoffTeam
  health: number
  align: 'left' | 'right'
}) {
  const pct = `${Math.round(health * 1000) / 10}%`
  return (
    <div className={`${styles[align]} ${health > 0 && health < 0.25 ? styles.low : ''}`}>
      <div
        className={`${styles.fighterTag} ${align === 'right' ? styles.fighterTagRight : ''}`}
      >
        {align === 'left' && team.logo && (
          <Image src={team.logo} alt="" width={18} height={18} unoptimized />
        )}
        {team.seed != null && <span className={styles.seed}>#{team.seed}</span>}
        <span>{team.abbreviation}</span>
        {align === 'right' && team.logo && (
          <Image src={team.logo} alt="" width={18} height={18} unoptimized />
        )}
      </div>
      <div
        className={styles.barFrame}
        role="meter"
        aria-label={`${team.name} health`}
        aria-valuenow={Math.round(health * 100)}
        aria-valuemin={0}
        aria-valuemax={100}
      >
        <div className={styles.ghost} style={{ width: pct }} />
        <div className={styles.fill} style={{ width: pct }} />
      </div>
    </div>
  )
}

export function FightArena({
  home,
  away,
  script,
  title,
  centerLabel,
}: {
  home: PlayoffTeam
  away: PlayoffTeam
  // null = preview mode (game not finished): fighters square off and idle.
  script: FightScript | null
  title: string
  // Shown in the VS badge in preview mode, e.g. kickoff or live score.
  centerLabel?: string
}) {
  const mode: Mode = script ? 'replay' : 'preview'
  const hostRef = useRef<HTMLDivElement>(null)
  const arenaRef = useRef<Arena | null>(null)
  const tokenRef = useRef<RunToken | null>(null)

  const [status, setStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [phase, setPhase] = useState<'idle' | 'running' | 'done'>('idle')
  const [health, setHealth] = useState<Record<Side, number>>({ home: 1, away: 1 })
  const [banner, setBanner] = useState<Banner | null>(null)
  const [popups, setPopups] = useState<Popup[]>([])
  const [caption, setCaption] = useState('')
  const [period, setPeriod] = useState('')
  const [whiteout, setWhiteout] = useState(0)

  const teams: Record<Side, PlayoffTeam> = { home, away }
  // Called once the 3D scene has loaded; kept in a ref so the scene isn't
  // rebuilt whenever the callbacks below change identity.
  const onReadyRef = useRef<() => void>(() => {})

  // --- Build the 3D scene once per matchup.
  useEffect(() => {
    let disposed = false
    let arena: Arena | null = null
    import('./arenaScene')
      .then(({ createArena }) =>
        createArena(hostRef.current!, {
          home: { color: home.color, altColor: home.altColor, logo: home.logo },
          away: { color: away.color, altColor: away.altColor, logo: away.logo },
        })
      )
      .then((a) => {
        if (disposed) {
          a.dispose()
          return
        }
        arena = a
        arenaRef.current = a
        setStatus('ready')
        onReadyRef.current()
      })
      .catch(() => {
        if (!disposed) setStatus('error')
      })
    return () => {
      disposed = true
      if (tokenRef.current) tokenRef.current.cancelled = true
      arena?.dispose()
      arenaRef.current = null
    }
  }, [home.color, home.altColor, home.logo, away.color, away.altColor, away.logo])

  const showBanner = useCallback((text: string, kind: Banner['kind'] = 'normal') => {
    setBanner({ text, kind, key: Math.random() })
  }, [])

  const finalState = useCallback(() => {
    const arena = arenaRef.current
    if (!arena || !script) return
    const loser: Side = script.winner === 'home' ? 'away' : 'home'
    const last = script.steps[script.steps.length - 1]
    arena.reset()
    arena.pose(loser, 'Death01')
    arena.play(script.winner, 'Dance_Loop')
    arena.focus(script.winner, 0.8)
    setHealth({ home: last.homeHealth, away: last.awayHealth })
    setCaption(finalCaption())
    setPeriod('FINAL')
    showBanner(`${teams[script.winner].abbreviation} wins`, 'small')
    setPhase('done')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script, showBanner])

  function finalCaption() {
    return `Final: ${away.abbreviation} ${away.score ?? 0}, ${home.abbreviation} ${home.score ?? 0}`
  }

  const run = useCallback(async () => {
    const arena = arenaRef.current
    if (!arena || !script) return
    if (tokenRef.current) tokenRef.current.cancelled = true
    const token: RunToken = { cancelled: false }
    tokenRef.current = token
    const wait = (ms: number) =>
      new Promise<void>((resolve) => setTimeout(resolve, ms))
    const alive = () => !token.cancelled

    setPhase('running')
    setHealth({ home: 1, away: 1 })
    setPopups([])
    setCaption('')
    setPeriod('')
    arena.reset()

    showBanner(title, 'small')
    await wait(1500)
    if (!alive()) return
    showBanner('Fight!')
    await wait(900)
    if (!alive()) return
    setBanner(null)

    let jabNext = true
    for (const step of script.steps) {
      if (!alive()) return
      const defender: Side = step.attacker === 'home' ? 'away' : 'home'

      if (step.ko) {
        // Finishing blow: slow motion, close-up, white flash, K.O.
        setCaption(finalCaption())
        setPeriod('FINAL')
        arena.focus(defender, 0.9)
        await wait(500)
        if (!alive()) return
        arena.setSlowMo(0.3)
        arena.lunge(step.attacker, 0.2, 0.5)
        const dur = arena.play(step.attacker, 'Punch_Cross', { once: true })
        await wait(dur * 1000 * 0.42)
        if (!alive()) return
        arena.impact(defender, 1.4)
        arena.flash()
        setWhiteout((n) => n + 1)
        arena.play(defender, 'Death01', { once: true, fade: 0.05 })
        setHealth({ home: step.homeHealth, away: step.awayHealth })
        showBanner('K.O.', 'ko')
        await wait(1700)
        if (!alive()) return
        arena.setSlowMo(1)
        arena.lunge(step.attacker, 0, 0.6)
        await wait(1600)
        if (!alive()) return
        arena.play(step.attacker, 'Dance_Loop', { fade: 0.4 })
        arena.focus(step.attacker, 1.2)
        showBanner(`${teams[step.attacker].abbreviation} wins`, 'small')
        setPhase('done')
        return
      }

      setCaption(step.text)
      setPeriod(step.text.split(' · ')[0]?.match(/^(Q\d|\d?OT)/)?.[0] ?? '')

      // Touchdowns land a two-punch combo; everything else a single shot.
      const punches: ClipName[] =
        step.points >= 6 ? ['Punch_Jab', 'Punch_Cross'] : [jabNext ? 'Punch_Jab' : 'Punch_Cross']
      jabNext = !jabNext

      arena.lunge(step.attacker, 0.16, 0.18)
      for (let i = 0; i < punches.length; i++) {
        const last = i === punches.length - 1
        const dur = arena.play(step.attacker, punches[i], { once: true, fade: 0.08 })
        await wait(dur * 1000 * 0.4)
        if (!alive()) return
        arena.play(defender, punches[i] === 'Punch_Jab' ? 'Hit_Head' : 'Hit_Chest', {
          once: true,
          fade: 0.05,
        })
        arena.impact(defender, Math.min(1, 0.35 + step.points / 10))
        if (last) {
          setHealth({ home: step.homeHealth, away: step.awayHealth })
          setPopups((p) => [
            ...p.slice(-3),
            { side: defender, text: step.label, key: Math.random() },
          ])
        }
        await wait(dur * 1000 * (last ? 0.55 : 0.35))
        if (!alive()) return
      }
      arena.lunge(step.attacker, 0, 0.35)
      arena.play(step.attacker, 'Idle_Loop', { fade: 0.25 })
      arena.play(defender, 'Idle_Loop', { fade: 0.3 })
      await wait(650)
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [script, title, showBanner])

  const skip = useCallback(() => {
    if (tokenRef.current) tokenRef.current.cancelled = true
    setBanner(null)
    setPopups([])
    finalState()
  }, [finalState])

  // --- Autoplay once the scene is ready (unless the viewer prefers reduced
  // motion, in which case show the result and offer a Play button).
  useEffect(() => {
    onReadyRef.current = () => {
      if (mode === 'preview') return
      const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches
      if (reduce) {
        finalState()
        setBanner(null)
        setPhase('idle')
      } else {
        void run()
      }
    }
  }, [mode, run, finalState])

  const loser: Side | null = script ? (script.winner === 'home' ? 'away' : 'home') : null

  return (
    <div
      className={styles.stage}
      aria-label={
        script && loser
          ? `Fight replay: ${teams[script.winner].name} knocks out ${teams[loser].name}`
          : `${away.name} vs ${home.name}`
      }
    >
      <div ref={hostRef} className={styles.canvasHost} />

      {status === 'loading' && <div className={styles.loading}>Loading arena…</div>}
      {status === 'error' && (
        <div className={styles.loading}>
          3D isn&rsquo;t available on this device.
          {script ? ` ${finalCaption()}` : ''}
        </div>
      )}

      <div className={styles.hud}>
        <div className={styles.bars}>
          <HealthBar team={away} health={health.away} align="left" />
          <div className={styles.vs}>
            {mode === 'preview' ? centerLabel || 'VS' : period || 'VS'}
          </div>
          <HealthBar team={home} health={health.home} align="right" />
        </div>

        <div className={styles.center}>
          {banner && (
            <div
              key={banner.key}
              className={`${styles.banner} ${
                banner.kind === 'ko' ? styles.ko : banner.kind === 'small' ? styles.bannerSmall : ''
              }`}
            >
              {banner.text}
            </div>
          )}
          {popups.map((p) => (
            <div
              key={p.key}
              className={`${styles.popup} ${p.side === 'away' ? styles.popupLeft : styles.popupRight}`}
            >
              {p.text}
            </div>
          ))}
        </div>

        <div className={styles.caption} aria-live="polite">
          {caption}
        </div>
      </div>

      {whiteout > 0 && <div key={whiteout} className={styles.whiteout} />}

      {status === 'ready' && mode === 'replay' && (
        <>
          {phase === 'idle' && (
            <div className={styles.playBig}>
              <button type="button" className={styles.button} onClick={() => void run()}>
                ▶ Play fight
              </button>
            </div>
          )}
          <div className={styles.controls}>
            {phase === 'running' && (
              <button type="button" className={styles.button} onClick={skip}>
                Skip ⏭
              </button>
            )}
            {phase === 'done' && (
              <button type="button" className={styles.button} onClick={() => void run()}>
                ↻ Replay
              </button>
            )}
          </div>
        </>
      )}
    </div>
  )
}
