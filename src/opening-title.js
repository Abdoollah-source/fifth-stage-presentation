import * as THREE from 'three'
import cinzelSemiBoldUrl from './fonts/Cinzel-SemiBold.ttf'

const INTRO_LINES = [
  { text: 'Laparoscopic', gold: false },
  { text: 'and', gold: false },
  { text: 'Endoscopic Surgery', gold: false },
  { text: 'in', gold: false },
  { text: 'Gynecology', gold: false },
]

const OUTRO_LINES = [
  { text: 'Special thanks to', gold: false },
  { text: 'Dr. Nasreen', gold: true },
  { text: 'and', gold: false },
  { text: 'https://kaolti.github.io/monolith-terrain/', gold: false },
]

export function createOpeningTitle(scene, terrain) {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 1024
  const ctx = canvas.getContext('2d')
  let currentVariant = 'intro'

  function drawTitle() {
    const lines = currentVariant === 'outro' ? OUTRO_LINES : INTRO_LINES
    ctx.clearRect(0, 0, canvas.width, canvas.height)
    ctx.textAlign = 'center'
    ctx.textBaseline = 'middle'

    const baseFontSize = 124
    const maxLineWidth = canvas.width * 0.90
    const lineHeight = 176
    const firstY = (canvas.height - lineHeight * (lines.length - 1)) / 2

    for (let i = 0; i < lines.length; i++) {
      const { text, gold } = lines[i]
      const y = firstY + i * lineHeight

      ctx.font = `600 ${baseFontSize}px "Cinzel", Georgia, "Times New Roman", serif`
      const measured = ctx.measureText(text).width
      const fontSize = measured > maxLineWidth
        ? Math.max(42, Math.floor(baseFontSize * (maxLineWidth / measured)))
        : baseFontSize
      if (fontSize !== baseFontSize) {
        ctx.font = `600 ${fontSize}px "Cinzel", Georgia, "Times New Roman", serif`
      }

      if (gold) {
        const halfW = Math.min(maxLineWidth, ctx.measureText(text).width) * 0.5
        const grad = ctx.createLinearGradient(
          canvas.width / 2 - halfW,
          y - fontSize * 0.4,
          canvas.width / 2 + halfW,
          y + fontSize * 0.4,
        )
        grad.addColorStop(0, '#d4a22a')
        grad.addColorStop(0.5, '#e2b84b')
        grad.addColorStop(1, '#a67408')
        ctx.fillStyle = grad
      } else {
        ctx.fillStyle = '#17191b'
      }

      ctx.fillText(text, canvas.width / 2, y)
    }
  }

  drawTitle()

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter

  if (typeof FontFace !== 'undefined' && document.fonts) {
    const face = new FontFace('Cinzel', `url(${cinzelSemiBoldUrl})`, { weight: '600', style: 'normal' })
    face.load().then((loaded) => {
      document.fonts.add(loaded)
      drawTitle()
      texture.needsUpdate = true
    }).catch(() => {})
  }

  const width = 14
  const height = 7
  const geometry = new THREE.PlaneGeometry(width, height, 128, 64)
  geometry.rotateX(-Math.PI / 2)
  const positions = geometry.attributes.position
  let centerHeight = terrain.sample(0, 0)
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i)
    const z = positions.getZ(i)
    positions.setY(i, terrain.sample(x, z) - centerHeight + 0.045)
  }
  positions.needsUpdate = true
  geometry.computeVertexNormals()

  const material = new THREE.MeshBasicMaterial({
    map: texture,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  })
  const title = new THREE.Mesh(geometry, material)
  title.position.y = centerHeight
  title.renderOrder = 2
  scene.add(title)

  return {
    setVariant(variant) {
      const next = variant === 'outro' ? 'outro' : 'intro'
      if (next === currentVariant) return
      currentVariant = next
      drawTitle()
      texture.needsUpdate = true
    },
    reposition() {
      centerHeight = terrain.sample(0, 0)
      title.position.y = centerHeight
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i)
        const z = positions.getZ(i)
        positions.setY(i, terrain.sample(x, z) - centerHeight + 0.045)
      }
      positions.needsUpdate = true
      geometry.computeVertexNormals()
    },
    getFocusPoint(out) {
      return out.set(0, centerHeight + 0.045, 0)
    },
  }
}
