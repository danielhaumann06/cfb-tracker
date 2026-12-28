// Turns the plain CC0 mannequin into a martial-arts fighter in a team's
// colors: a shader paints the outfit (sleeveless gi top with a V-neck, belt,
// gi pants, forearm wraps, fingerless gloves, ankle wraps, bare skin) onto
// the body by bind-pose position, and small meshes riding the skeleton add
// a headband with flowing tails, hair, a belt knot and the chest logo.
//
// All coordinates below are the model's bind (T-) pose in meters: it stands
// on y=0, faces +z, is ~1.83m tall, with arms straight out along x and its
// right hand at -x.

import * as THREE from 'three'

export interface TeamLook {
  id: string
  color: string // hex without '#', as ESPN sends it
  altColor: string
  logo: string
}

// Per-frame animation hooks for cloth (headband tails, belt ends).
export type Animator = (time: number) => void

export interface DressedFighter {
  material: THREE.MeshStandardMaterial
  animators: Animator[]
}

const hex = (h: string, fallback: string) =>
  new THREE.Color(`#${/^[0-9a-f]{6}$/i.test(h) ? h : fallback}`)

// Trim color for the gi edges, gloves and headband. ESPN's alternate color
// is often white, black, or nearly the primary - fall back to a contrasting
// shade of the primary.
export function trimColor(look: Pick<TeamLook, 'color' | 'altColor'>): THREE.Color {
  const main = hex(look.color, '555555')
  const alt = hex(look.altColor, 'dddddd')
  const diff =
    Math.abs(main.r - alt.r) + Math.abs(main.g - alt.g) + Math.abs(main.b - alt.b)
  if (diff > 0.35) return alt
  const hsl = { h: 0, s: 0, l: 0 }
  main.getHSL(hsl)
  return new THREE.Color().setHSL(hsl.h, hsl.s * 0.6, hsl.l > 0.5 ? 0.15 : 0.88)
}

// Stable per-team choices (skin tone, hair) so a team's fighter looks the
// same every time.
function hashId(id: string): number {
  let h = 2166136261
  for (const ch of id) h = Math.imul(h ^ ch.charCodeAt(0), 16777619)
  return h >>> 0
}

const SKIN_TONES = ['#f2c9a0', '#e0ac69', '#c68642', '#a86b3c', '#8d5524', '#f5d6b8', '#6b4226']
const HAIR_COLORS = ['#141010', '#2b1b10', '#4a2c17', '#151515', '#c9a14a', '#7a2e12']
type HairStyle = 'spiky' | 'ponytail' | 'topknot' | 'mohawk' | 'bald'
const HAIR_STYLES: HairStyle[] = ['spiky', 'ponytail', 'topknot', 'mohawk', 'spiky', 'bald']

const COSTUME_GLSL = /* glsl */ `
varying vec3 vBind;
uniform vec3 uGi;
uniform vec3 uPants;
uniform vec3 uTrim;
uniform vec3 uSkin;
uniform vec3 uBelt;
uniform vec3 uWrap;
uniform vec3 uGlove;
float costumeRoughness;

vec3 tape(vec3 base, vec3 p) {
  // Diagonal bands so wraps read as tape wound around the limb.
  float band = step(0.5, fract((abs(p.x) + p.y * 0.6) * 38.0));
  return mix(base, base * 0.78, band);
}

vec3 costume(vec3 p) {
  float ax = abs(p.x);
  costumeRoughness = 0.92;

  // Arms (straight out in the bind pose).
  if (ax > 0.29 && p.y > 1.3) {
    if (ax > 0.86) { costumeRoughness = 0.6; return uSkin; }      // fingers
    if (ax > 0.70) { costumeRoughness = 0.42; return uGlove; }    // glove
    if (ax > 0.55) { return tape(uWrap, p); }                     // wraps
    costumeRoughness = 0.58;
    return uSkin;                                                 // bare arm
  }
  // Head and neck.
  if (p.y > 1.535) { costumeRoughness = 0.58; return uSkin; }

  // Gi top: sleeveless, V-neck with a trim edge, trim on the torn sleeves.
  if (p.y > 1.10) {
    if (p.z > 0.0 && p.y > 1.25) {
      float halfWidth = (p.y - 1.25) * 0.5;
      if (ax < halfWidth) { costumeRoughness = 0.58; return uSkin; }
      if (ax < halfWidth + 0.016) return uTrim;
    }
    if (ax > 0.255) return uTrim;
    // A little fold shading so the cloth isn't flat.
    float fold = 0.92 + 0.08 * sin(p.y * 60.0 + p.x * 25.0);
    return uGi * fold;
  }
  // Belt.
  if (p.y > 1.02) { costumeRoughness = 0.7; return uBelt; }
  // Pants, ankle wraps, bare feet.
  if (p.y > 0.145) {
    float fold = 0.93 + 0.07 * sin(p.y * 45.0 + p.x * 30.0);
    return uPants * fold;
  }
  if (p.y > 0.09) return tape(uWrap, p);
  costumeRoughness = 0.6;
  return uSkin;
}
`

function costumeMaterial(colors: {
  gi: THREE.Color
  pants: THREE.Color
  trim: THREE.Color
  skin: THREE.Color
  belt: THREE.Color
  wrap: THREE.Color
  glove: THREE.Color
}): THREE.MeshStandardMaterial {
  const material = new THREE.MeshStandardMaterial({ roughness: 0.9, metalness: 0 })
  const uniforms = {
    uGi: { value: colors.gi },
    uPants: { value: colors.pants },
    uTrim: { value: colors.trim },
    uSkin: { value: colors.skin },
    uBelt: { value: colors.belt },
    uWrap: { value: colors.wrap },
    uGlove: { value: colors.glove },
  }
  material.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, uniforms)
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vBind;')
      // `position` is the bind pose, before skinning moves it.
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvBind = position;')
    shader.fragmentShader = shader.fragmentShader
      .replace('#include <common>', `#include <common>\n${COSTUME_GLSL}`)
      .replace(
        'vec4 diffuseColor = vec4( diffuse, opacity );',
        'vec4 diffuseColor = vec4( costume(vBind), opacity );'
      )
      .replace(
        '#include <roughnessmap_fragment>',
        '#include <roughnessmap_fragment>\nroughnessFactor = costumeRoughness;'
      )
  }
  material.customProgramCacheKey = () => 'fighter-costume'
  return material
}

function findBone(root: THREE.Object3D, name: string): THREE.Object3D | null {
  // GLTFLoader strips '.' from node names ("DEF-spine.003" -> "DEF-spine003").
  return root.getObjectByName(name) ?? root.getObjectByName(name.replace(/\./g, '')) ?? null
}

// Parent `obj` to a bone, given where it should sit in the bind pose (world
// meters, model at the origin).
function attachAt(
  root: THREE.Object3D,
  boneName: string,
  obj: THREE.Object3D,
  position: THREE.Vector3,
  rotation = new THREE.Euler()
): boolean {
  const bone = findBone(root, boneName)
  if (!bone) return false
  bone.updateWorldMatrix(true, false)
  const inv = bone.matrixWorld.clone().invert()
  const world = new THREE.Matrix4().compose(
    position,
    new THREE.Quaternion().setFromEuler(rotation),
    new THREE.Vector3(1, 1, 1)
  )
  const local = inv.multiply(world)
  local.decompose(obj.position, obj.quaternion, obj.scale)
  bone.add(obj)
  return true
}

function addHair(
  root: THREE.Object3D,
  style: HairStyle,
  color: THREE.Color
) {
  if (style === 'bald') return
  const material = new THREE.MeshStandardMaterial({ color, roughness: 0.75 })
  const group = new THREE.Group()

  // Close-cropped cap over the crown and back of the head.
  const cap = new THREE.Mesh(
    new THREE.SphereGeometry(1, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
    material
  )
  cap.scale.set(0.1, 0.118, 0.126)
  cap.position.set(0, 1.712, -0.01)
  cap.rotation.x = -0.42
  group.add(cap)

  const spike = (x: number, y: number, z: number, rx: number, rz: number, len = 0.13, r = 0.032) => {
    const cone = new THREE.Mesh(new THREE.ConeGeometry(r, len, 7), material)
    cone.position.set(x, y, z)
    cone.rotation.set(rx, 0, rz)
    group.add(cone)
  }

  if (style === 'spiky') {
    for (let i = 0; i < 9; i++) {
      const a = (i / 9) * Math.PI * 2
      spike(Math.sin(a) * 0.06, 1.815, Math.cos(a) * 0.06 - 0.025, Math.cos(a) * 0.85 - 0.35, -Math.sin(a) * 0.85, 0.16, 0.04)
    }
    spike(0, 1.86, -0.02, -0.25, 0, 0.18, 0.045)
  } else if (style === 'mohawk') {
    for (let i = 0; i < 6; i++) {
      const t = i / 5
      spike(0, 1.83 - t * t * 0.12, 0.07 - t * 0.19, -0.3 - t * 1.0, 0, 0.12, 0.026)
    }
  } else if (style === 'ponytail') {
    const tail = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.012, 0.24, 10), material)
    tail.position.set(0, 1.69, -0.15)
    tail.rotation.x = 0.35
    group.add(tail)
    const tie = new THREE.Mesh(new THREE.SphereGeometry(0.034, 10, 8), material)
    tie.position.set(0, 1.79, -0.115)
    group.add(tie)
  } else if (style === 'topknot') {
    const bun = new THREE.Mesh(new THREE.SphereGeometry(0.048, 12, 10), material)
    bun.position.set(0, 1.875, -0.03)
    group.add(bun)
    const tie = new THREE.Mesh(new THREE.CylinderGeometry(0.02, 0.02, 0.02, 10), material)
    tie.position.set(0, 1.84, -0.03)
    group.add(tie)
  }

  attachAt(root, 'DEF-head', group, new THREE.Vector3(0, 0, 0))
}

// A flat strip hinged at its top edge, waving in the "wind".
function clothTail(
  material: THREE.Material,
  width: number,
  length: number,
  phase: number,
  baseAngle: THREE.Euler,
  animators: Animator[]
): THREE.Object3D {
  const geometry = new THREE.PlaneGeometry(width, length, 1, 4)
  geometry.translate(0, -length / 2, 0)
  const tail = new THREE.Mesh(geometry, material)
  tail.castShadow = true
  const hinge = new THREE.Group()
  hinge.rotation.copy(baseAngle)
  hinge.add(tail)
  animators.push((t) => {
    tail.rotation.x = Math.sin(t * 7 + phase) * 0.22
    tail.rotation.z = Math.sin(t * 4.3 + phase * 1.7) * 0.18
  })
  return hinge
}

export function dressFighter(
  root: THREE.Object3D,
  look: TeamLook,
  // Which side of the chest faces the camera (+1 = the fighter's left).
  logoSide: 1 | -1,
  textureLoader: THREE.TextureLoader,
  // The right-hand fighter is a mirror image (scale.x = -1), like a 2D
  // fighting game; flip the logo back so it doesn't read backwards.
  mirrored = false
): DressedFighter {
  const seed = hashId(look.id || look.color)
  const gi = hex(look.color, '777777')
  const trim = trimColor(look)
  const material = costumeMaterial({
    gi,
    pants: gi.clone().multiplyScalar(0.82),
    trim,
    skin: new THREE.Color(SKIN_TONES[seed % SKIN_TONES.length]),
    belt: new THREE.Color('#161616'),
    wrap: new THREE.Color('#ece7dc'),
    glove: trim,
  })

  root.traverse((obj) => {
    const mesh = obj as THREE.SkinnedMesh
    if (!mesh.isMesh) return
    mesh.castShadow = true
    mesh.frustumCulled = false
    mesh.material = material
  })

  root.updateMatrixWorld(true)
  const animators: Animator[] = []

  // Hair.
  addHair(
    root,
    HAIR_STYLES[(seed >>> 3) % HAIR_STYLES.length],
    new THREE.Color(HAIR_COLORS[(seed >>> 7) % HAIR_COLORS.length])
  )

  // Headband in the trim color, knotted at the back with two long tails.
  const bandMaterial = new THREE.MeshStandardMaterial({
    color: trim,
    roughness: 0.85,
    side: THREE.DoubleSide,
  })
  const band = new THREE.Mesh(new THREE.CylinderGeometry(1, 1, 0.038, 32, 1, true), bandMaterial)
  band.scale.set(0.088, 1, 0.112)
  const headband = new THREE.Group()
  headband.add(band)
  const knot = new THREE.Mesh(new THREE.SphereGeometry(0.022, 10, 8), bandMaterial)
  knot.position.set(0, 0, -0.112)
  headband.add(knot)
  for (const [i, x] of [-0.012, 0.014].entries()) {
    const tail = clothTail(
      bandMaterial,
      0.03,
      i === 0 ? 0.26 : 0.21,
      i * 1.9,
      new THREE.Euler(-1.05 - i * 0.15, 0, x * 12),
      animators
    )
    tail.position.set(x, 0, -0.116)
    headband.add(tail)
  }
  // Forehead height, tilted down at the back like a tied band.
  attachAt(root, 'DEF-head', headband, new THREE.Vector3(0, 1.785, 0.004), new THREE.Euler(-0.2, 0, 0))

  // Belt knot with two hanging ends.
  const beltMaterial = new THREE.MeshStandardMaterial({
    color: '#161616',
    roughness: 0.7,
    side: THREE.DoubleSide,
  })
  const beltKnot = new THREE.Group()
  const knotBox = new THREE.Mesh(new THREE.BoxGeometry(0.06, 0.05, 0.03), beltMaterial)
  beltKnot.add(knotBox)
  for (const [i, x] of [-0.02, 0.022].entries()) {
    const end = clothTail(beltMaterial, 0.038, 0.17, 3 + i * 2.3, new THREE.Euler(0.12, 0, x * 8), animators)
    end.position.set(x, -0.01, 0.012)
    beltKnot.add(end)
  }
  attachAt(root, 'DEF-hips', beltKnot, new THREE.Vector3(0.025, 1.06, 0.125))

  // Team logo on the gi's stomach (below the guard, where raised fists
  // don't hide it), turned a little toward the camera, on a white patch
  // with a trim-colored ring so it reads on any gi color.
  if (look.logo) {
    const logoMaterial = new THREE.MeshStandardMaterial({
      transparent: true,
      alphaTest: 0.1,
      roughness: 0.6,
      polygonOffset: true,
      polygonOffsetFactor: -4,
    })
    textureLoader.load(look.logo, (tex) => {
      tex.colorSpace = THREE.SRGBColorSpace
      logoMaterial.map = tex
      logoMaterial.needsUpdate = true
    })
    const patch = new THREE.Group()
    const ring = new THREE.Mesh(
      new THREE.CircleGeometry(0.098, 32),
      new THREE.MeshStandardMaterial({ color: trim, roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -2 })
    )
    const disc = new THREE.Mesh(
      new THREE.CircleGeometry(0.087, 32),
      new THREE.MeshStandardMaterial({ color: '#f4f4f2', roughness: 0.6, polygonOffset: true, polygonOffsetFactor: -3 })
    )
    disc.position.z = 0.001
    const logo = new THREE.Mesh(new THREE.PlaneGeometry(0.145, 0.145), logoMaterial)
    logo.position.z = 0.002
    if (mirrored) logo.scale.x = -1
    patch.add(ring, disc, logo)
    attachAt(
      root,
      'DEF-spine.001',
      patch,
      new THREE.Vector3(logoSide * 0.02, 1.15, 0.135),
      new THREE.Euler(-0.1, logoSide * 0.3, 0)
    )
  }

  return { material, animators }
}
