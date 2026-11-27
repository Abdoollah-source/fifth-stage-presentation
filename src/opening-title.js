import * as THREE from 'three'

const TITLE_LINES = [
  'Laparoscopic',
  'and',
  'hysteroscopic surgery',
  'in',
  'gynecology',
]

export function createOpeningTitle(scene, terrain) {
  const canvas = document.createElement('canvas')
  canvas.width = 2048
  canvas.height = 1024
  const ctx = canvas.getContext('2d')
  ctx.clearRect(0, 0, canvas.width, canvas.height)
  ctx.fillStyle = '#17191b'
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.font = '600 124px Georgia, "Times New Roman", serif'

  const lineHeight = 176
  const firstY = (canvas.height - lineHeight * (TITLE_LINES.length - 1)) / 2
  for (let i = 0; i < TITLE_LINES.length; i++) {
    ctx.fillText(TITLE_LINES[i], canvas.width / 2, firstY + i * lineHeight)
  }

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  texture.generateMipmaps = true
  texture.minFilter = THREE.LinearMipmapLinearFilter
  texture.magFilter = THREE.LinearFilter

  const width = 14
  const height = 7
  const geometry = new THREE.PlaneGeometry(width, height, 128, 64)
  geometry.rotateX(-Math.PI / 2)
  const positions = geometry.attributes.position
  const centerHeight = terrain.sample(0, 0)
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
    reposition() {
      const heightAtCenter = terrain.sample(0, 0)
      title.position.y = heightAtCenter
      for (let i = 0; i < positions.count; i++) {
        const x = positions.getX(i)
        const z = positions.getZ(i)
        positions.setY(i, terrain.sample(x, z) - heightAtCenter + 0.045)
      }
      positions.needsUpdate = true
      geometry.computeVertexNormals()
    },
  }
}
