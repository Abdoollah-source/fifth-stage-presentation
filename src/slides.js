import * as THREE from 'three'

function createPanelTexture(number, w, h) {
  const maxDim = 1024
  let cw, ch
  if (w >= h) {
    cw = maxDim
    ch = Math.max(128, Math.round(maxDim * (h / w)))
  } else {
    ch = maxDim
    cw = Math.max(128, Math.round(maxDim * (w / h)))
  }

  const canvas = document.createElement('canvas')
  canvas.width = cw
  canvas.height = ch
  const ctx = canvas.getContext('2d')

  // Dark card background matching FUI theme
  ctx.fillStyle = '#17191b'
  ctx.fillRect(0, 0, cw, ch)

  // Large centered number using project's CSS system font stack
  const fontSize = Math.round(Math.min(cw, ch) * 0.45)
  ctx.font = `bold ${fontSize}px "SF Mono", "Fira Code", ui-monospace, monospace`
  ctx.textAlign = 'center'
  ctx.textBaseline = 'middle'
  ctx.fillStyle = '#f0f0f0'
  ctx.fillText(String(number), cw / 2, ch / 2)

  const texture = new THREE.CanvasTexture(canvas)
  texture.colorSpace = THREE.SRGBColorSpace
  return texture
}

export function createSlidePanels({ slides, terrain, camera, homePos, scene }) {
  const group = new THREE.Group()
  const panels = []

  function updateFacing(mesh, entry, index) {
    if (entry.yaw !== undefined && entry.yaw !== null) {
      mesh.rotation.set(0, THREE.MathUtils.degToRad(entry.yaw), 0)
    } else {
      let targetX, targetZ
      if (index === 0) {
        targetX = homePos ? homePos.x : 0
        targetZ = homePos ? homePos.z : 19
      } else {
        targetX = slides[index - 1].x
        targetZ = slides[index - 1].z
      }
      mesh.lookAt(targetX, mesh.position.y, targetZ)
    }
  }

  slides.forEach((entry, index) => {
    const geo = new THREE.PlaneGeometry(entry.w, entry.h)
    const texture = createPanelTexture(entry.n, entry.w, entry.h)

    // Edit mode default: semi-transparent fill, fog disabled, double-sided
    const mat = new THREE.MeshBasicMaterial({
      map: texture,
      side: THREE.DoubleSide,
      fog: false,
      transparent: true,
      opacity: 0.65,
    })

    const mesh = new THREE.Mesh(geo, mat)

    // Bright outline for edit mode (project accent color)
    const edges = new THREE.EdgesGeometry(geo)
    const outlineMat = new THREE.LineBasicMaterial({
      color: 0xff4d00,
      linewidth: 2,
      fog: false,
      transparent: true,
      opacity: 0.95,
    })
    const outline = new THREE.LineSegments(edges, outlineMat)
    mesh.add(outline)

    // Position panel height = terrain.sample(x, z) + lift
    const groundH = terrain.sample(entry.x, entry.z)
    mesh.position.set(entry.x, groundH + entry.lift, entry.z)

    updateFacing(mesh, entry, index)

    group.add(mesh)
    panels.push({
      entry,
      index,
      mesh,
      material: mat,
      outline,
    })
  })

  if (scene) {
    scene.add(group)
  }

  function getPose(index) {
    if (index < 0 || index >= panels.length) return null
    const p = panels[index]
    const entry = p.entry
    const mesh = p.mesh

    const vFovRad = THREE.MathUtils.degToRad(camera.fov)
    const aspect = window.innerWidth / window.innerHeight

    // Distance so panel fills about 80% of viewport in whichever axis is tighter
    const dH = entry.h / (2 * Math.tan(vFovRad / 2) * 0.8)
    const dW = entry.w / (2 * Math.tan(vFovRad / 2) * aspect * 0.8)
    const d = Math.max(dH, dW)

    const normal = new THREE.Vector3(0, 0, 1).applyQuaternion(mesh.quaternion)
    const position = mesh.position.clone().addScaledVector(normal, d)
    const target = mesh.position.clone()

    return { position, target }
  }

  function setMode(mode) {
    const isPresent = mode === 'present'
    panels.forEach((p) => {
      p.outline.visible = !isPresent
      p.material.transparent = !isPresent
      p.material.opacity = isPresent ? 1.0 : 0.65
      p.material.needsUpdate = true
    })
  }

  function reposition() {
    panels.forEach((p, index) => {
      const groundH = terrain.sample(p.entry.x, p.entry.z)
      p.mesh.position.set(p.entry.x, groundH + p.entry.lift, p.entry.z)
      updateFacing(p.mesh, p.entry, index)
    })
  }

  function getCenter(index) {
    if (index < 0 || index >= panels.length) return null
    return panels[index].mesh.position.clone()
  }

  return {
    group,
    count: panels.length,
    getPose,
    getCenter,
    setMode,
    reposition,
  }
}
