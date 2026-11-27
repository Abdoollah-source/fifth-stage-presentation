import * as THREE from 'three'

const INTRO_SECONDS = 10
const OUTRO_SECONDS = 10
const SIDE_SWAY = THREE.MathUtils.degToRad(8)
const _curvePoint = new THREE.Vector3()
const _targetPoint = new THREE.Vector3()
const _syncPosition = new THREE.Vector3()
const _syncTarget = new THREE.Vector3()

export function createIntroCamera({ camera, controls, terrain, homePosition, homeTarget }) {
  const motion = {
    mode: 'idle',
    elapsed: 0,
    duration: INTRO_SECONDS,
    startPosition: new THREE.Vector3(),
    startTarget: new THREE.Vector3(),
    controlPosition: new THREE.Vector3(),
    endPosition: new THREE.Vector3(),
  }

  function startIntro() {
    motion.mode = 'intro'
    motion.elapsed = 0
    motion.duration = INTRO_SECONDS
    motion.startPosition.copy(camera.position)
    motion.startTarget.copy(controls.target)
    motion.endPosition.copy(motion.startPosition)
  }

  function startOutro() {
    motion.mode = 'outro'
    motion.elapsed = 0
    motion.duration = OUTRO_SECONDS
    motion.startPosition.copy(camera.position)
    motion.startTarget.copy(controls.target)
    motion.endPosition.copy(homePosition)

    const midX = (motion.startPosition.x + homePosition.x) * 0.5
    const midZ = (motion.startPosition.z + homePosition.z) * 0.5
    const groundY = terrain.sample(midX, midZ)
    motion.controlPosition.set(
      midX + (homePosition.z - motion.startPosition.z) * 0.12,
      Math.max(motion.startPosition.y, homePosition.y, groundY + 9),
      midZ - (homePosition.x - motion.startPosition.x) * 0.12,
    )
  }

  function syncControls(position, target) {
    _syncPosition.copy(position)
    _syncTarget.copy(target)
    const damping = controls.enableDamping
    controls.enableDamping = false
    controls.update()
    controls.enableDamping = damping
    camera.position.copy(_syncPosition)
    controls.target.copy(_syncTarget)
    camera.lookAt(controls.target)
  }

  function update(dt) {
    if (motion.mode === 'idle') return false

    if (motion.mode === 'intro') {
      motion.elapsed += dt
      const angle = SIDE_SWAY * Math.sin((motion.elapsed / INTRO_SECONDS) * Math.PI * 2)
      const dx = motion.startPosition.x - homeTarget.x
      const dz = motion.startPosition.z - homeTarget.z
      camera.position.set(
        homeTarget.x + dx * Math.cos(angle) + dz * Math.sin(angle),
        motion.startPosition.y,
        homeTarget.z - dx * Math.sin(angle) + dz * Math.cos(angle),
      )
      const targetT = Math.min(1, motion.elapsed)
      const targetBlend = targetT * targetT * (3 - 2 * targetT)
      _targetPoint.lerpVectors(motion.startTarget, homeTarget, targetBlend)
      controls.target.copy(_targetPoint)
      camera.lookAt(controls.target)
      return true
    }

    motion.elapsed = Math.min(motion.duration, motion.elapsed + dt)
    const t = motion.elapsed / motion.duration
    const eased = t * t * (3 - 2 * t)
    const u = 1 - eased
    _curvePoint.copy(motion.startPosition).multiplyScalar(u * u)
      .addScaledVector(motion.controlPosition, 2 * u * eased)
      .addScaledVector(motion.endPosition, eased * eased)
    camera.position.copy(_curvePoint)
    _targetPoint.lerpVectors(motion.startTarget, homeTarget, eased)
    controls.target.copy(_targetPoint)
    camera.lookAt(controls.target)

    if (t >= 1) {
      camera.position.copy(homePosition)
      controls.target.copy(homeTarget)
      camera.lookAt(controls.target)
      startIntro()
      return true
    }
    return true
  }

  return {
    startIntro,
    startOutro,
    cancel() {
      motion.mode = 'idle'
      syncControls(camera.position, controls.target)
    },
    update,
    get active() { return motion.mode !== 'idle' },
    get introActive() { return motion.mode === 'intro' },
  }
}
