export function initPresenter({
  panels,
  flyTo,
  controls,
  gui,
  hud2,
  labels,
  hud3,
  cone,
  params,
  getLabels,
  getHud3,
}) {
  let currentSlide = -1
  let isPresentMode = false
  let savedState = null

  const activeLabels = () => (getLabels ? getLabels() : labels)
  const activeHud3 = () => (getHud3 ? getHud3() : hud3)

  function goToSlide(index) {
    if (index < 0 || index >= panels.count) return
    currentSlide = index
    const pose = panels.getPose(index)
    if (pose) {
      flyTo(pose.position, pose.target)
    }
  }

  function nextSlide() {
    if (currentSlide === -1) {
      goToSlide(0)
    } else if (currentSlide < panels.count - 1) {
      goToSlide(currentSlide + 1)
    }
  }

  function prevSlide() {
    if (currentSlide > 0) {
      goToSlide(currentSlide - 1)
    }
  }

  function setPresentMode(enable) {
    if (isPresentMode === enable) return
    isPresentMode = enable
    const overlay = document.querySelector('.overlay')
    const currentL = activeLabels()
    const currentH3 = activeHud3()

    if (isPresentMode) {
      savedState = {
        gui: !gui._hidden,
        hud2: params.hud,
        labels: currentL ? currentL.visible : true,
        hud3Lines: currentH3?.lines ? currentH3.lines.visible : true,
        hud3Platform: currentH3?.platform ? currentH3.platform.visible : true,
        cone: cone.group.visible,
        overlay: overlay ? overlay.style.display : '',
        controls: controls.enabled,
      }

      gui.show(false)
      hud2.setVisible(false)
      if (currentL) currentL.visible = false
      if (currentH3?.lines) currentH3.lines.visible = false
      if (currentH3?.platform) currentH3.platform.visible = false
      cone.group.visible = false
      if (overlay) overlay.style.display = 'none'
      controls.enabled = false

      panels.setMode('present')
    } else {
      const currentL = activeLabels()
      const currentH3 = activeHud3()

      if (savedState) {
        gui.show(savedState.gui)
        hud2.setVisible(savedState.hud2)
        if (currentL) currentL.visible = savedState.labels
        if (currentH3?.lines) currentH3.lines.visible = savedState.hud3Lines
        if (currentH3?.platform) currentH3.platform.visible = savedState.hud3Platform
        cone.group.visible = savedState.cone
        if (overlay) overlay.style.display = savedState.overlay
        controls.enabled = savedState.controls
      } else {
        gui.show(true)
        hud2.setVisible(params.hud)
        if (currentL) currentL.visible = params.labels
        if (currentH3?.lines) currentH3.lines.visible = params.surveyLines
        controls.enabled = true
      }

      panels.setMode('edit')
    }
  }

  function togglePresentMode() {
    setPresentMode(!isPresentMode)
  }

  window.addEventListener('keydown', (e) => {
    // Ignore all of these keys while a lil-gui input, select, or textarea has focus
    const tag = document.activeElement?.tagName
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(tag)) return

    if (e.key === 'p' || e.key === 'P') {
      togglePresentMode()
      return
    }

    if (e.key === 'Enter') {
      goToSlide(0)
      return
    }

    if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ' || e.code === 'Space') {
      if (e.key === 'PageDown' || e.key === ' ' || e.code === 'Space') {
        e.preventDefault()
      }
      nextSlide()
      return
    }

    if (e.key === 'ArrowLeft' || e.key === 'PageUp' || e.key === 'Backspace') {
      if (e.key === 'PageUp' || e.key === 'Backspace') {
        e.preventDefault()
      }
      prevSlide()
      return
    }
  })

  // In present mode, a left mouse click anywhere: next slide
  window.addEventListener('click', (e) => {
    if (e.button !== 0) return
    if (!isPresentMode) return
    nextSlide()
  })

  return {
    getCurrentTarget: () => (currentSlide >= 0 ? panels.getCenter(currentSlide) : null),
    getCurrentIndex: () => currentSlide,
    getMode: () => (isPresentMode ? 'present' : 'edit'),
    setMode: setPresentMode,
    goToSlide,
    nextSlide,
    prevSlide,
  }
}
