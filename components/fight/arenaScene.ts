// Imperative three.js scene for the playoff fight replay. FightArena.tsx
// owns the React side (HUD, timeline, buttons) and drives this through the
// small controller API returned by createArena().
//
// Fighter model + animations: Quaternius "Universal Animation Library"
// (CC0), trimmed to the clips used here - see public/models/README.md.

import * as THREE from 'three'
import { GLTFLoader, type GLTF } from 'three/addons/loaders/GLTFLoader.js'
import { clone as cloneSkinned } from 'three/addons/utils/SkeletonUtils.js'
import { dressFighter, type Animator } from './fighterLook'

export type Side = 'home' | 'away'

export type ClipName =
  | 'Idle_Loop'
  | 'Punch_Jab'
  | 'Punch_Cross'
  | 'Hit_Chest'
  | 'Hit_Head'
  | 'Death01'
  | 'Dance_Loop'
  | 'Punch_Enter'
  | 'Spell_Simple_Enter'
  | 'Spell_Simple_Shoot'
  | 'Jump_Start'
  | 'Jump_Loop'
  | 'Jump_Land'

export interface FighterLook {
  id: string
  color: string // hex without '#', as ESPN sends it
  altColor: string
  logo: string
}

export interface Arena {
  // Crossfade a fighter into a clip; resolves the clip's length in
  // real-time seconds (accounting for slow motion).
  play(side: Side, clip: ClipName, opts?: { once?: boolean; fade?: number }): number
  // Freeze a fighter on one frame of a clip (default: its last frame).
  pose(side: Side, clip: ClipName, at?: number): void
  // Fists-up fighting stance, bouncing on the balls of the feet.
  stance(side: Side, fade?: number): void
  // Jump in an arc (for leaping attacks).
  hop(side: Side, height: number, seconds: number): void
  // Energy blast from one fighter at the other, in the attacker's team
  // color; resolves when it hits.
  blast(from: Side): Promise<void>
  // Slide a fighter toward (+) or away from (-) the other fighter.
  lunge(side: Side, amount: number, seconds: number): void
  // Sparks, flash and camera shake on the fighter taking the hit.
  impact(side: Side, strength: number): void
  setSlowMo(scale: number): void
  // Camera target: both fighters, or close on one.
  focus(target: 'both' | Side, seconds: number): void
  flash(): void
  reset(): void
  dispose(): void
}

const MODEL_URL = '/models/fighter.glb'
// Fighters' resting distance from center, in meters (model is ~1.8m tall).
const STANCE_X = 0.52
const TURN = 0.44

let gltfPromise: Promise<GLTF> | null = null
function loadModel(): Promise<GLTF> {
  gltfPromise ??= new GLTFLoader().loadAsync(MODEL_URL).catch((err) => {
    gltfPromise = null
    throw err
  })
  return gltfPromise
}

const hex = (h: string, fallback: string) =>
  new THREE.Color(`#${/^[0-9a-f]{6}$/i.test(h) ? h : fallback}`)

function canvasTexture(
  w: number,
  h: number,
  draw: (ctx: CanvasRenderingContext2D) => void
): THREE.CanvasTexture {
  const canvas = document.createElement('canvas')
  canvas.width = w
  canvas.height = h
  draw(canvas.getContext('2d')!)
  const tex = new THREE.CanvasTexture(canvas)
  tex.colorSpace = THREE.SRGBColorSpace
  tex.anisotropy = 4
  return tex
}

function turfTexture(): THREE.CanvasTexture {
  return canvasTexture(1024, 512, (ctx) => {
    for (let i = 0; i < 10; i++) {
      ctx.fillStyle = i % 2 ? '#2f6b32' : '#347538'
      ctx.fillRect((i * 1024) / 10, 0, 1024 / 10, 512)
    }
    ctx.strokeStyle = 'rgba(255,255,255,0.85)'
    ctx.lineWidth = 5
    for (let i = 0; i <= 10; i++) {
      const x = (i * 1024) / 10
      ctx.beginPath()
      ctx.moveTo(x, 0)
      ctx.lineTo(x, 512)
      ctx.stroke()
      // hash marks
      for (let j = 1; j < 5; j++) {
        const hx = x + (j * 1024) / 50
        ctx.lineWidth = 3
        ctx.beginPath()
        ctx.moveTo(hx, 200)
        ctx.lineTo(hx, 222)
        ctx.moveTo(hx, 290)
        ctx.lineTo(hx, 312)
        ctx.stroke()
        ctx.lineWidth = 5
      }
    }
    // subtle grain
    for (let i = 0; i < 9000; i++) {
      ctx.fillStyle = `rgba(0,0,0,${Math.random() * 0.12})`
      ctx.fillRect(Math.random() * 1024, Math.random() * 512, 2, 2)
    }
  })
}

function crowdTexture(colors: THREE.Color[]): THREE.CanvasTexture {
  return canvasTexture(2048, 512, (ctx) => {
    const g = ctx.createLinearGradient(0, 0, 0, 512)
    g.addColorStop(0, '#05070d')
    g.addColorStop(1, '#151a26')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 2048, 512)
    const palette = [
      ...colors.map((c) => `#${c.getHexString()}`),
      '#d9d9d9',
      '#6b6b6b',
      '#30343f',
    ]
    // Rows of fans, getting larger toward the bottom (closer seats).
    for (let row = 0; row < 26; row++) {
      const y = 90 + row * 16
      const size = 3 + row * 0.22
      for (let x = Math.random() * 6; x < 2048; x += size * 2.1) {
        ctx.globalAlpha = 0.35 + Math.random() * 0.45
        ctx.fillStyle = palette[Math.floor(Math.random() * palette.length)]
        ctx.beginPath()
        ctx.arc(x, y + Math.random() * 4, size, 0, Math.PI * 2)
        ctx.fill()
      }
    }
    ctx.globalAlpha = 1
  })
}

function glowTexture(): THREE.CanvasTexture {
  return canvasTexture(128, 128, (ctx) => {
    const g = ctx.createRadialGradient(64, 64, 0, 64, 64, 64)
    g.addColorStop(0, 'rgba(255,255,255,1)')
    g.addColorStop(0.25, 'rgba(255,240,200,0.8)')
    g.addColorStop(1, 'rgba(255,200,120,0)')
    ctx.fillStyle = g
    ctx.fillRect(0, 0, 128, 128)
  })
}

interface Fighter {
  root: THREE.Group
  mixer: THREE.AnimationMixer
  actions: Map<string, THREE.AnimationAction>
  current: THREE.AnimationAction | null
  mainMaterial: THREE.MeshStandardMaterial
  animators: Animator[]
  bouncing: boolean
  bouncePhase: number
  hopHeight: number
  hopT: number
  hopDur: number
  baseX: number
  lungeFrom: number
  lungeTo: number
  lungeT: number
  lungeDur: number
  flash: number
}

interface Particle {
  sprite: THREE.Sprite
  velocity: THREE.Vector3
  life: number
}

export async function createArena(
  container: HTMLElement,
  looks: Record<Side, FighterLook>
): Promise<Arena> {
  const gltf = await loadModel()

  const renderer = new THREE.WebGLRenderer({ antialias: true })
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
  renderer.toneMapping = THREE.ACESFilmicToneMapping
  renderer.toneMappingExposure = 1.05
  renderer.shadowMap.enabled = true
  renderer.shadowMap.type = THREE.PCFShadowMap
  renderer.domElement.style.display = 'block'
  renderer.domElement.style.width = '100%'
  renderer.domElement.style.height = '100%'
  container.appendChild(renderer.domElement)

  const scene = new THREE.Scene()
  scene.background = new THREE.Color('#070910')
  scene.fog = new THREE.Fog('#070910', 7, 16)

  const camera = new THREE.PerspectiveCamera(30, 16 / 10, 0.1, 50)

  // --- Lighting: dim fill, a hard key from above, and a rim light in each
  // team's color behind its fighter.
  scene.add(new THREE.HemisphereLight('#a9b8ff', '#1b2a12', 0.55))
  const key = new THREE.DirectionalLight('#fff4e0', 2.4)
  key.position.set(1.5, 6, 4)
  key.castShadow = true
  key.shadow.mapSize.set(1024, 1024)
  key.shadow.camera.left = -3
  key.shadow.camera.right = 3
  key.shadow.camera.top = 3
  key.shadow.camera.bottom = -1
  key.shadow.bias = -0.0005
  scene.add(key)

  const homeColor = hex(looks.home.color, '888888')
  const awayColor = hex(looks.away.color, '888888')
  for (const [color, x] of [
    [awayColor, -2.2],
    [homeColor, 2.2],
  ] as const) {
    const rim = new THREE.SpotLight(color, 28, 9, Math.PI / 6, 0.6, 1.2)
    rim.position.set(x, 3.2, -2.5)
    rim.target.position.set(x * 0.25, 1, 0)
    scene.add(rim, rim.target)
  }

  // --- Field and stands
  const floor = new THREE.Mesh(
    new THREE.PlaneGeometry(14, 7),
    new THREE.MeshStandardMaterial({ map: turfTexture(), roughness: 0.95 })
  )
  floor.rotation.x = -Math.PI / 2
  floor.receiveShadow = true
  scene.add(floor)

  const stands = new THREE.Mesh(
    new THREE.CylinderGeometry(9, 9, 6, 48, 1, true, Math.PI * 0.62, Math.PI * 0.76),
    new THREE.MeshBasicMaterial({
      map: crowdTexture([homeColor, awayColor]),
      side: THREE.BackSide,
      fog: true,
    })
  )
  stands.position.set(0, 2.6, 2)
  scene.add(stands)

  const glow = glowTexture()
  for (let i = 0; i < 7; i++) {
    const light = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        color: '#fff1d6',
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        fog: false,
      })
    )
    const angle = Math.PI * (0.18 + i * 0.106)
    light.position.set(Math.cos(angle) * 8.5, 5.4, 2 - Math.sin(angle) * 8.5)
    light.scale.setScalar(1.3)
    scene.add(light)
  }

  // --- Fighters
  const textureLoader = new THREE.TextureLoader()
  textureLoader.setCrossOrigin('anonymous')

  function buildFighter(side: Side): Fighter {
    const look = looks[side]
    const root = cloneSkinned(gltf.scene) as THREE.Group
    // The home fighter is the away fighter's mirror image (as in 2D
    // fighting games), so both show the camera the same side of the chest
    // in their stance.
    const mirrored = side === 'home'
    const { material: mainMaterial, animators } = dressFighter(
      root,
      look,
      -1,
      textureLoader,
      mirrored
    )

    const baseX = side === 'away' ? -STANCE_X : STANCE_X
    root.position.x = baseX
    // Squared up to each other but turned ~25 degrees toward the camera,
    // so the chest logos read.
    root.rotation.y = side === 'away' ? Math.PI / 2 - TURN : -Math.PI / 2 + TURN
    if (mirrored) root.scale.x = -1
    scene.add(root)

    const mixer = new THREE.AnimationMixer(root)
    const actions = new Map<string, THREE.AnimationAction>()
    for (const clip of gltf.animations) actions.set(clip.name, mixer.clipAction(clip))

    return {
      root,
      mixer,
      actions,
      current: null,
      mainMaterial,
      animators,
      bouncing: false,
      bouncePhase: side === 'away' ? 0 : 1.3,
      hopHeight: 0,
      hopT: 1,
      hopDur: 1,
      baseX,
      lungeFrom: baseX,
      lungeTo: baseX,
      lungeT: 1,
      lungeDur: 1,
      flash: 0,
    }
  }

  const fighters: Record<Side, Fighter> = {
    away: buildFighter('away'),
    home: buildFighter('home'),
  }

  // --- Hit sparks
  const particles: Particle[] = []
  for (let i = 0; i < 36; i++) {
    const sprite = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: glow,
        color: '#ffd27a',
        blending: THREE.AdditiveBlending,
        depthWrite: false,
        transparent: true,
      })
    )
    sprite.visible = false
    scene.add(sprite)
    particles.push({ sprite, velocity: new THREE.Vector3(), life: 0 })
  }

  // --- Energy blast (passing touchdowns): a glowing orb in the
  // attacker's color with a spray of trailing sparks.
  const blastColor = (side: Side) => {
    const c = hex(looks[side].color, '66ccff')
    const hsl = { h: 0, s: 0, l: 0 }
    c.getHSL(hsl)
    return new THREE.Color().setHSL(hsl.h, Math.max(hsl.s, 0.75), Math.max(hsl.l, 0.58))
  }
  const blastCore = new THREE.Mesh(
    new THREE.SphereGeometry(0.075, 16, 12),
    new THREE.MeshBasicMaterial({ color: '#ffffff' })
  )
  const blastGlow = new THREE.Sprite(
    new THREE.SpriteMaterial({ map: glow, blending: THREE.AdditiveBlending, depthWrite: false })
  )
  blastGlow.scale.setScalar(0.7)
  const blastHalo = new THREE.Sprite(
    new THREE.SpriteMaterial({
      map: glow,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      opacity: 0.55,
    })
  )
  blastHalo.scale.setScalar(1.05)
  const blastLight = new THREE.PointLight('#ffffff', 0, 3, 1.5)
  const blastGroup = new THREE.Group()
  blastGroup.add(blastCore, blastGlow, blastHalo, blastLight)
  blastGroup.visible = false
  scene.add(blastGroup)
  let blast: {
    from: Side
    dir: number
    targetX: number
    color: THREE.Color
    resolve: () => void
  } | null = null

  function emitSpark(at: THREE.Vector3, color: THREE.Color | string, velocity: THREE.Vector3, life: number) {
    const p = particles.find((q) => q.life <= 0)
    if (!p) return
    p.life = life
    p.sprite.visible = true
    p.sprite.position.copy(at)
    p.sprite.material.color.set(color)
    p.velocity.copy(velocity)
  }

  // --- Camera rig
  const camTarget = new THREE.Vector3(0, 1.05, 0)
  const camGoal = new THREE.Vector3(0, 1.05, 0)
  let camDistance = 4.4
  let camDistanceGoal = 4.4
  let focusSpeed = 2
  let shake = 0
  let timeScale = 1
  let elapsed = 0

  function baseDistance(): number {
    const halfFov = THREE.MathUtils.degToRad(camera.fov / 2)
    const tan = Math.tan(halfFov)
    // Fit ~2.4m of height and ~3.3m of width (both fighters, arms out).
    return Math.max(2.4 / (2 * tan), 3.3 / (2 * tan * camera.aspect))
  }

  function resize() {
    const w = container.clientWidth
    const h = container.clientHeight
    if (!w || !h) return
    renderer.setSize(w, h, false)
    camera.aspect = w / h
    camera.updateProjectionMatrix()
    if (focusTarget === 'both') camDistanceGoal = baseDistance()
  }
  let focusTarget: 'both' | Side = 'both'
  const resizeObserver = new ResizeObserver(resize)
  resizeObserver.observe(container)
  resize()
  camDistance = camDistanceGoal

  const timer = new THREE.Timer()
  let frame = 0
  function tick(timestamp?: number) {
    frame = requestAnimationFrame(tick)
    timer.update(timestamp)
    // The first rAF timestamp can predate the Timer's own start, giving a
    // negative delta - which makes a LoopOnce clip "finish" at frame 0
    // (the stance would freeze arms-down). Never step backward.
    const realDt = THREE.MathUtils.clamp(timer.getDelta(), 0, 0.05)
    const dt = realDt * timeScale
    elapsed += realDt

    for (const f of Object.values(fighters)) {
      f.mixer.update(dt)
      for (const animate of f.animators) animate(elapsed)
      // Fighting-game bounce in the stance, plus any jump arc.
      let y = f.bouncing ? 0.03 * (0.5 - 0.5 * Math.cos(elapsed * 12 + f.bouncePhase)) : 0
      if (f.hopT < 1) {
        f.hopT = Math.min(1, f.hopT + dt / f.hopDur)
        y += 4 * f.hopHeight * f.hopT * (1 - f.hopT)
      }
      f.root.position.y = y
      if (f.lungeT < 1) {
        f.lungeT = Math.min(1, f.lungeT + realDt / f.lungeDur)
        const e = 1 - Math.pow(1 - f.lungeT, 3)
        f.root.position.x = f.lungeFrom + (f.lungeTo - f.lungeFrom) * e
      }
      if (f.flash > 0) {
        f.flash = Math.max(0, f.flash - realDt * 4)
        f.mainMaterial.emissive.setRGB(f.flash, f.flash, f.flash)
      }
    }

    if (blast) {
      const step = 1.9 * dt * blast.dir
      blastGroup.position.x += step
      const pulse = 1 + Math.sin(elapsed * 40) * 0.12
      blastGlow.scale.setScalar(0.7 * pulse)
      blastHalo.scale.setScalar(1.25 / pulse)
      emitSpark(
        blastGroup.position,
        Math.random() < 0.5 ? blast.color : '#ffffff',
        new THREE.Vector3(-blast.dir * (0.4 + Math.random()), (Math.random() - 0.5) * 0.8, (Math.random() - 0.5) * 0.8),
        0.45
      )
      if ((blastGroup.position.x - blast.targetX) * blast.dir >= 0) {
        const done = blast
        blast = null
        blastGroup.visible = false
        blastLight.intensity = 0
        // Burst of team-colored sparks where it lands.
        for (let i = 0; i < 26; i++) {
          emitSpark(
            blastGroup.position,
            i % 3 === 0 ? '#ffffff' : done.color,
            new THREE.Vector3(
              done.dir * (Math.random() * 2.6),
              (Math.random() - 0.35) * 3,
              (Math.random() - 0.5) * 2.6
            ),
            0.9 + Math.random() * 0.3
          )
        }
        done.resolve()
      }
    }

    for (const p of particles) {
      if (p.life <= 0) continue
      p.life -= realDt * 1.8
      p.velocity.y -= 4 * dt
      p.sprite.position.addScaledVector(p.velocity, dt)
      p.sprite.material.opacity = Math.max(0, p.life)
      p.sprite.scale.setScalar(0.04 + p.life * 0.12)
      if (p.life <= 0) p.sprite.visible = false
    }

    // Ease the camera toward its goal, with a gentle idle sway and shake.
    const k = 1 - Math.exp(-focusSpeed * realDt)
    camTarget.lerp(camGoal, k)
    camDistance += (camDistanceGoal - camDistance) * k
    shake = Math.max(0, shake - realDt * 2.5)
    const sway = Math.sin(elapsed * 0.35) * 0.18
    camera.position.set(
      camTarget.x + sway + (Math.random() - 0.5) * shake * 0.12,
      camTarget.y + 0.2 + (Math.random() - 0.5) * shake * 0.12,
      camTarget.z + camDistance
    )
    camera.lookAt(camTarget)
    renderer.render(scene, camera)
  }
  tick()

  const arena: Arena = {
    play(side, clip, { once = false, fade = 0.12 } = {}) {
      const f = fighters[side]
      const action = f.actions.get(clip)
      if (!action) return 0
      action.reset()
      action.enabled = true
      action.setEffectiveTimeScale(1)
      action.setEffectiveWeight(1)
      if (once) {
        action.setLoop(THREE.LoopOnce, 1)
        action.clampWhenFinished = true
      } else {
        action.setLoop(THREE.LoopRepeat, Infinity)
        action.clampWhenFinished = false
      }
      if (f.current && f.current !== action) {
        action.crossFadeFrom(f.current, fade, false)
      }
      action.play()
      f.current = action
      f.bouncing = false
      return action.getClip().duration / timeScale
    },
    stance(side, fade = 0.2) {
      arena.play(side, 'Punch_Enter', { once: true, fade })
      fighters[side].bouncing = true
    },
    hop(side, height, seconds) {
      const f = fighters[side]
      f.hopHeight = height
      f.hopT = 0
      f.hopDur = Math.max(0.05, seconds)
    },
    blast(from) {
      const f = fighters[from]
      const dir = from === 'away' ? 1 : -1
      const target = fighters[from === 'away' ? 'home' : 'away']
      const color = blastColor(from)
      blastGlow.material.color.copy(color)
      blastHalo.material.color.copy(color)
      blastLight.color.copy(color)
      blastLight.intensity = 6
      blastGroup.position.set(f.root.position.x + dir * 0.42, 1.36, 0.06)
      blastGroup.visible = true
      return new Promise<void>((resolve) => {
        blast = { from, dir, targetX: target.root.position.x - dir * 0.12, color, resolve }
      })
    },
    pose(side, clip, at) {
      arena.play(side, clip, { once: true, fade: 0 })
      const action = fighters[side].actions.get(clip)
      if (action) {
        action.time = at ?? action.getClip().duration
        action.paused = true
      }
    },
    lunge(side, amount, seconds) {
      const f = fighters[side]
      const dir = side === 'away' ? 1 : -1
      f.lungeFrom = f.root.position.x
      f.lungeTo = f.baseX + dir * amount
      f.lungeT = 0
      f.lungeDur = Math.max(0.01, seconds)
    },
    impact(side, strength) {
      const f = fighters[side]
      f.flash = Math.min(1, 0.6 + strength * 0.4)
      shake = Math.min(1.5, shake + strength)
      // Sparks fly from the point of contact, between the fighters at head
      // height, spraying away from the attacker.
      const dir = side === 'away' ? -1 : 1
      const origin = new THREE.Vector3(
        f.root.position.x - dir * 0.22,
        1.45,
        0.05
      )
      const count = Math.round(10 + strength * 18)
      let used = 0
      for (const p of particles) {
        if (used >= count) break
        if (p.life > 0) continue
        used++
        p.life = 0.7 + Math.random() * 0.3
        p.sprite.visible = true
        p.sprite.position.copy(origin)
        p.sprite.material.color.set(Math.random() < 0.5 ? '#fff2c4' : '#ff9d3a')
        p.velocity.set(
          dir * (0.8 + Math.random() * 2.4),
          (Math.random() - 0.3) * 2.6,
          (Math.random() - 0.5) * 2.2
        )
      }
    },
    setSlowMo(scale) {
      timeScale = scale
    },
    focus(target, seconds) {
      focusTarget = target
      focusSpeed = 3 / Math.max(0.1, seconds)
      if (target === 'both') {
        camGoal.set(0, 1.05, 0)
        camDistanceGoal = baseDistance()
      } else {
        const x = fighters[target].root.position.x
        camGoal.set(x * 0.8, 1.0, 0)
        camDistanceGoal = baseDistance() * 0.8
      }
    },
    flash() {
      for (const f of Object.values(fighters)) f.flash = 1
    },
    reset() {
      timeScale = 1
      shake = 0
      for (const side of ['home', 'away'] as const) {
        const f = fighters[side]
        f.root.position.x = f.baseX
        f.lungeT = 1
        f.flash = 0
        f.mainMaterial.emissive.setRGB(0, 0, 0)
        f.mixer.stopAllAction()
        f.current = null
        f.hopT = 1
        arena.stance(side, 0)
      }
      if (blast) {
        blast.resolve()
        blast = null
      }
      blastGroup.visible = false
      blastLight.intensity = 0
      for (const p of particles) {
        p.life = 0
        p.sprite.visible = false
      }
      arena.focus('both', 0.4)
    },
    dispose() {
      cancelAnimationFrame(frame)
      resizeObserver.disconnect()
      scene.traverse((obj) => {
        const mesh = obj as THREE.Mesh
        mesh.geometry?.dispose()
        const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material]
        for (const m of mats) {
          if (!m) continue
          for (const v of Object.values(m)) {
            if (v instanceof THREE.Texture) v.dispose()
          }
          m.dispose()
        }
      })
      renderer.dispose()
      renderer.domElement.remove()
    },
  }

  arena.reset()

  return arena
}
