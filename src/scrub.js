let activeScrubber = null

if (typeof window !== 'undefined') {
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape' && activeScrubber) {
      e.preventDefault()
      e.stopImmediatePropagation()
      activeScrubber.cancel()
    }
  }, true)

  window.addEventListener('pointerdown', (e) => {
    if (e.button === 2 && activeScrubber) {
      e.preventDefault()
      e.stopImmediatePropagation()
      activeScrubber.cancel()
    }
  }, true)

  window.addEventListener('contextmenu', (e) => {
    if (activeScrubber) {
      e.preventDefault()
      e.stopImmediatePropagation()
      activeScrubber.cancel()
    }
  }, true)
}

/**
 * Enables Blender/Photoshop-style numeric scrubbing on a lil-gui NumberController.
 *
 * @param {import('lil-gui').Controller} controller
 * @param {object} [options]
 * @param {number} [options.sensitivity=0.02] - change per pixel dragged
 * @param {number} [options.min] - minimum allowed value (defaults to controller._min)
 * @param {number} [options.max] - maximum allowed value (defaults to controller._max)
 * @param {number} [options.decimals] - decimal places to display and round to
 * @returns {import('lil-gui').Controller}
 */
export function enableScrub(controller, options = {}) {
  if (!controller || !controller.$widget) return controller

  const sensitivity = options.sensitivity ?? 0.02
  const min = options.min ?? controller._min
  const max = options.max ?? controller._max
  const decimals = options.decimals ?? controller._decimals

  if (decimals !== undefined) {
    controller.decimals(decimals)
    // Align internal step resolution with decimals so typing isn't clamped to coarser steps
    const stepVal = 10 ** -decimals
    controller.step(stepVal)
  }

  const $name = controller.$name
  const $input = controller.$input

  if ($name) {
    $name.style.cursor = 'ew-resize'
    $name.style.userSelect = 'none'
  }
  if ($input) {
    $input.style.cursor = 'ew-resize'
  }

  let isDragging = false
  let isDown = false
  let downX = 0
  let downY = 0
  let prevX = 0
  let initialValue = 0
  let currentValue = 0
  let activeElem = null
  let activePointerId = null

  function clamp(v) {
    let res = v
    if (min !== undefined && res < min) res = min
    if (max !== undefined && res > max) res = max
    if (decimals !== undefined) {
      const factor = 10 ** decimals
      res = Math.round(res * factor) / factor
    }
    return res
  }

  function startDrag(e, elem) {
    isDown = true
    isDragging = false
    downX = e.clientX
    downY = e.clientY
    prevX = e.clientX
    activeElem = elem
    activePointerId = e.pointerId
    initialValue = controller.getValue()
    currentValue = initialValue

    try {
      elem.setPointerCapture(e.pointerId)
    } catch (_) {}
  }

  function onPointerMove(e) {
    if (!isDown) return

    const dist = Math.hypot(e.clientX - downX, e.clientY - downY)
    if (!isDragging) {
      if (dist > 3) {
        isDragging = true
        activeScrubber = { cancel: cancelDrag }
        if (document.activeElement === $input) {
          $input.blur()
        }
        document.body.style.cursor = 'ew-resize'
      } else {
        return
      }
    }

    const dx = e.clientX - prevX
    prevX = e.clientX

    let mult = 1.0
    if (e.shiftKey) {
      mult = 0.1 // fine
    } else if (e.ctrlKey || e.metaKey) {
      mult = 10.0 // coarse
    }

    currentValue += dx * sensitivity * mult

    if (min !== undefined && currentValue < min) currentValue = min
    if (max !== undefined && currentValue > max) currentValue = max

    const clamped = clamp(currentValue)
    controller.setValue(clamped)
  }

  function cancelDrag() {
    if (isDragging) {
      controller.setValue(initialValue)
    }
    endDrag()
  }

  function endDrag() {
    if (activeScrubber && activeScrubber.cancel === cancelDrag) {
      activeScrubber = null
    }
    if (isDragging) {
      document.body.style.cursor = ''
      controller._callOnFinishChange?.()
    }
    if (activeElem && activePointerId !== null) {
      try {
        if (activeElem.hasPointerCapture(activePointerId)) {
          activeElem.releasePointerCapture(activePointerId)
        }
      } catch (_) {}
    }
    isDown = false
    isDragging = false
    activeElem = null
    activePointerId = null
  }

  function onPointerUp(e) {
    if (!isDown) return

    const dist = Math.hypot(e.clientX - downX, e.clientY - downY)
    if (!isDragging && dist <= 3) {
      // Under 3 pixels: standard click behavior, focus input for typing
      if ($input) {
        $input.focus()
        $input.select()
      }
    }

    endDrag()
  }

  function onPointerDown(e) {
    if (e.button !== 0) {
      if (isDragging) {
        cancelDrag()
      }
      return
    }
    startDrag(e, e.currentTarget)
  }

  function onMousedownCapture(e) {
    if (e.button === 0) {
      // Stop lil-gui's vertical drag listener from intercepting horizontal scrub
      e.stopImmediatePropagation()
    }
  }

  if ($input) {
    $input.addEventListener('pointerdown', onPointerDown)
    $input.addEventListener('pointermove', onPointerMove)
    $input.addEventListener('pointerup', onPointerUp)
    $input.addEventListener('pointercancel', endDrag)
    $input.addEventListener('mousedown', onMousedownCapture, true)
  }

  if ($name) {
    $name.addEventListener('pointerdown', onPointerDown)
    $name.addEventListener('pointermove', onPointerMove)
    $name.addEventListener('pointerup', onPointerUp)
    $name.addEventListener('pointercancel', endDrag)
  }

  return controller
}
