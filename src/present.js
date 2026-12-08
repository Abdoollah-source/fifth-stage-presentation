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
  onStartIntro = () => {},
  onStartOutro = () => {},
  onReturnToIntro = () => {},
  onModeSwitch = () => {},
  onCancelCameraMotion = () => {},
}) {
  let currentSlide = -1
  let isPresentMode = false
  let afterPresentation = false
  let savedState = null

  const activeLabels = () => (getLabels ? getLabels() : labels)
  const activeHud3 = () => (getHud3 ? getHud3() : hud3)

  function goToSlide(index) {
    if (index < 0 || index >= panels.count) return
    const prevSlideIndex = currentSlide
    currentSlide = index
    afterPresentation = false
    panels.collapseAllVisuals?.({ instant: Math.abs(index - prevSlideIndex) > 1 })
    const pose = panels.getPose(index)
    if (pose) {
      flyTo(pose.position, pose.target)
    }
  }

  function nextSlide() {
    if (currentSlide === -1) {
      goToSlide(0)
    } else if (
      isPresentMode
      && !afterPresentation
      && panels.hasSlideVisuals?.(currentSlide)
      && !panels.isSlideVisualsExpanded?.(currentSlide)
    ) {
      panels.expandSlideVisuals?.(currentSlide)
    } else if (currentSlide < panels.count - 1) {
      goToSlide(currentSlide + 1)
    } else if (isPresentMode && !afterPresentation) {
      afterPresentation = true
      onStartOutro()
    }
  }

  function prevSlide() {
    if (afterPresentation) {
      afterPresentation = false
      goToSlide(currentSlide)
      return
    }
    if (
      isPresentMode
      && currentSlide >= 0
      && panels.hasSlideVisuals?.(currentSlide)
      && panels.isSlideVisualsExpanded?.(currentSlide)
    ) {
      panels.collapseSlideVisuals?.(currentSlide)
      return
    }
    if (currentSlide > 0) {
      goToSlide(currentSlide - 1)
    } else if (currentSlide === 0) {
      currentSlide = -1
      afterPresentation = false
      panels.collapseAllVisuals?.({ instant: true })
      onReturnToIntro()
    }
  }

  function setPresentMode(enable) {
    if (isPresentMode === enable) return
    isPresentMode = enable
    onModeSwitch()
    const overlay = document.querySelector('.overlay')
    const loading = document.getElementById('loading')
    const currentL = activeLabels()
    const currentH3 = activeHud3()

    if (isPresentMode) {
      currentSlide = -1
      afterPresentation = false
      savedState = {
        gui: !gui._hidden,
        hud2: params.hud,
        labels: currentL ? currentL.visible : true,
        hud3Lines: currentH3?.lines ? currentH3.lines.visible : true,
        hud3Platform: currentH3?.platform ? currentH3.platform.visible : true,
        cone: cone.group.visible,
        overlay: overlay ? overlay.style.display : '',
        loadingHidden: loading ? loading.classList.contains('hidden') : true,
        controls: controls.enabled,
      }

      gui.show(false)
      hud2.setVisible(false)
      if (currentL) currentL.visible = false
      if (currentH3?.lines) currentH3.lines.visible = false
      if (currentH3?.platform) currentH3.platform.visible = true
      cone.group.visible = false
      if (overlay) overlay.style.display = 'none'
      if (loading) loading.classList.add('hidden')
      controls.enabled = false

      panels.setMode('present')
      onStartIntro()
    } else {
      onCancelCameraMotion()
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
        if (loading) loading.classList.toggle('hidden', savedState.loadingHidden)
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

    if (e.key === 'Escape' && isPresentMode && currentSlide >= 0 && panels.isSlideVisualsExpanded?.(currentSlide)) {
      e.preventDefault()
      panels.collapseSlideVisuals?.(currentSlide)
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
    isOutro: () => isPresentMode && afterPresentation,
    getMode: () => (isPresentMode ? 'present' : 'edit'),
    setMode: setPresentMode,
    goToSlide,
    nextSlide,
    prevSlide,
  }
}
