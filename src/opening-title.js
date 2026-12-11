import * as THREE from 'three'
import { TTFLoader } from 'three/addons/loaders/TTFLoader.js'
import { Font } from 'three/addons/loaders/FontLoader.js'
import { TextGeometry } from 'three/addons/geometries/TextGeometry.js'
import cinzelSemiBoldUrl from './fonts/Cinzel-SemiBold.ttf'

const INTRO_LINES = [
  { text: 'Laparoscopic', gold: false },
  { text: 'and', gold: false },
  { text: 'Endoscopic Surgery', gold: false },
  { text: 'in', gold: false },
  { text: 'Gynecology', gold: false },
]

const OUTRO_LINES = [
  { text: 'Special thanks to', color: 'ivory' },
  { text: 'Dr. Nasreen', color: 'gold' },
  { text: 'and our fellow students', color: 'ivory' },
  { text: 'Monolith Terrain', color: 'gray' },
  { text: 'https://kaolti.github.io/monolith-terrain/', color: 'gray' },
]

export function createOpeningTitle(scene, terrain, { onGeometryChange = () => {} } = {}) {
  const root = new THREE.Group()
  let centerHeight = terrain.sample(0, 0)
  root.position.y = centerHeight
  scene.add(root)

  const darkMaterial = new THREE.MeshStandardMaterial({
    color: 0x1c1e22,
    roughness: 0.46,
    metalness: 0.18,
  })

  const goldMaterial = new THREE.MeshStandardMaterial({
    color: 0xc99545,
    roughness: 0.26,
    metalness: 0.84,
  })

  const ivoryMaterial = new THREE.MeshStandardMaterial({
    color: 0xf3ebdd,
    roughness: 0.54,
    metalness: 0.08,
  })

  const grayMaterial = new THREE.MeshStandardMaterial({
    color: 0xbdb6aa,
    roughness: 0.58,
    metalness: 0.08,
  })

  let loadedFont = null
  let currentVariant = 'intro'
  const variantGroups = {
    intro: null,
    outro: null,
  }

  function drapeLineGeometry(geometry, lineZ) {
    geometry.computeBoundingBox()
    const box = geometry.boundingBox
    const centerX = (box.min.x + box.max.x) * 0.5
    const centerZ = (box.min.z + box.max.z) * 0.5
    const minY = box.min.y

    const positions = geometry.attributes.position
    for (let i = 0; i < positions.count; i++) {
      const vx = positions.getX(i) - centerX
      const vy = positions.getY(i) - minY
      const vz = positions.getZ(i) - centerZ
      const worldZ = lineZ + vz
      const groundOffset = terrain.sample(vx, worldZ) - centerHeight - 0.015
      positions.setXYZ(i, vx, vy + groundOffset, vz)
    }
    positions.needsUpdate = true
    geometry.computeVertexNormals()
    geometry.computeBoundingBox()
    geometry.computeBoundingSphere()
  }

  function buildVariantGroup(variant) {
    if (!loadedFont) return null
    const lines = variant === 'outro' ? OUTRO_LINES : INTRO_LINES
    const group = new THREE.Group()

    const baseSize = 0.64
    const maxLineWidth = 12.6
    const lineStepZ = 1.22
    const firstZ = -((lines.length - 1) * lineStepZ) * 0.5

    for (let i = 0; i < lines.length; i++) {
      const { text, gold, color } = lines[i]
      const lineZ = firstZ + i * lineStepZ

      // Measure at baseSize first so long lines (e.g. URL) scale cleanly to fit
      let size = baseSize
      let geom = new TextGeometry(text, {
        font: loadedFont,
        size,
        depth: 0.055,
        curveSegments: 6,
        bevelEnabled: true,
        bevelThickness: 0.018,
        bevelSize: 0.012,
        bevelOffset: 0,
        bevelSegments: 1,
      })
      geom.computeBoundingBox()
      const width = geom.boundingBox.max.x - geom.boundingBox.min.x

      if (width > maxLineWidth && width > 0) {
        const scale = Math.max(0.32, maxLineWidth / width)
        geom.dispose()
        size = baseSize * scale
        geom = new TextGeometry(text, {
          font: loadedFont,
          size,
          depth: 0.055 * Math.max(0.65, scale),
          curveSegments: 6,
          bevelEnabled: true,
          bevelThickness: 0.018 * Math.max(0.65, scale),
          bevelSize: 0.012 * Math.max(0.65, scale),
          bevelOffset: 0,
          bevelSegments: 1,
        })
      }

      // Lay flat on the ground: +Y (letter height) -> -Z, +Z (extrusion) -> +Y (up)
      geom.rotateX(-Math.PI / 2)
      drapeLineGeometry(geom, lineZ)

      const material = color === 'ivory'
        ? ivoryMaterial
        : color === 'gray'
          ? grayMaterial
          : gold || color === 'gold'
            ? goldMaterial
            : darkMaterial

      const mesh = new THREE.Mesh(geom, material)
      mesh.position.z = lineZ
      mesh.castShadow = true
      mesh.receiveShadow = true
      mesh.userData.baseGeometry = geom
      mesh.userData.lineZ = lineZ
      group.add(mesh)
    }

    group.visible = variant === currentVariant
    return group
  }

  function disposeGroup(group) {
    if (!group) return
    root.remove(group)
    for (const child of group.children) {
      if (child.geometry) child.geometry.dispose()
    }
  }

  function rebuildAll() {
    if (!loadedFont) return
    centerHeight = terrain.sample(0, 0)
    root.position.y = centerHeight
    disposeGroup(variantGroups.intro)
    disposeGroup(variantGroups.outro)
    variantGroups.intro = buildVariantGroup('intro')
    variantGroups.outro = buildVariantGroup('outro')
    if (variantGroups.intro) root.add(variantGroups.intro)
    if (variantGroups.outro) root.add(variantGroups.outro)
    onGeometryChange()
  }

  const ttfLoader = new TTFLoader()
  ttfLoader.load(
    cinzelSemiBoldUrl,
    (json) => {
      loadedFont = new Font(json)
      rebuildAll()
    },
    undefined,
    (err) => {
      console.error('Failed to load 3D title font:', err)
    },
  )

  return {
    setVariant(variant) {
      const next = variant === 'outro' ? 'outro' : 'intro'
      if (next === currentVariant) return
      currentVariant = next
      if (variantGroups.intro) variantGroups.intro.visible = next === 'intro'
      if (variantGroups.outro) variantGroups.outro.visible = next === 'outro'
      onGeometryChange()
    },
    reposition() {
      rebuildAll()
    },
    getFocusPoint(out) {
      return out.set(0, centerHeight + 0.12, 0)
    },
  }
}
