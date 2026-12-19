import '../styles/image-lightbox.css'
import {
  MAX_SCALE,
  MIN_SCALE,
  type StageMetrics,
  type Transform,
  clampTranslation,
  identityTransform,
  scaleFromPinch,
  scaleFromWheel,
  transformForDoubleClick,
  transformForPinch,
  transformForStep,
  zoomAtPoint,
} from '../lib/image-lightbox'

const SWIPE_DISTANCE = 70
const TAP_DISTANCE = 36
const DOUBLE_TAP_MS = 300

interface PointerPoint {
  id: number
  x: number
  y: number
}

interface DragState {
  pointerId: number
  startX: number
  startY: number
  originX: number
  originY: number
  lastX: number
  lastY: number
  moved: boolean
}

interface PinchState {
  startDistance: number
  startTransform: Transform
  startX: number
  startY: number
}

const required = <T extends Element>(root: ParentNode, selector: string): T => {
  const element = root.querySelector(selector)
  if (!element) {
    throw new Error(`image lightbox: missing ${selector}`)
  }
  return element as T
}

export function initImageLightbox(): void {
  if (typeof document === 'undefined') return
  if (document.documentElement.dataset.imageLightboxReady === 'true') return
  document.documentElement.dataset.imageLightboxReady = 'true'

  let root: HTMLDivElement | null = null
  let stage: HTMLDivElement | null = null
  let imageEl: HTMLImageElement | null = null
  let counter: HTMLElement | null = null
  let scaleReadout: HTMLElement | null = null
  let closeButton: HTMLButtonElement | null = null
  let prevButton: HTMLButtonElement | null = null
  let nextButton: HTMLButtonElement | null = null
  let zoomInButton: HTMLButtonElement | null = null
  let zoomOutButton: HTMLButtonElement | null = null
  let resetButton: HTMLButtonElement | null = null

  let anchors: HTMLAnchorElement[] = []
  let index = 0
  let transform: Transform = identityTransform()
  let isOpen = false
  let returnFocus: HTMLElement | null = null
  let lockedScrollY = 0
  let suppressClick = false
  let suppressClickTimer = 0
  let ignoreDblClickUntil = 0
  let lastTapTime = 0
  let lastTapX = 0
  let lastTapY = 0
  const pointers = new Map<number, PointerPoint>()
  let drag: DragState | null = null
  let pinch: PinchState | null = null
  let gestureOnImage = false

  const readMetrics = (): StageMetrics => {
    if (!stage || !imageEl) {
      return {
        centerX: 0,
        centerY: 0,
        stageLeft: 0,
        stageTop: 0,
        stageWidth: 0,
        stageHeight: 0,
        imageWidth: 0,
        imageHeight: 0,
      }
    }
    const stageRect = stage.getBoundingClientRect()
    const parent = imageEl.offsetParent
    let centerX = stageRect.left + stageRect.width / 2
    let centerY = stageRect.top + stageRect.height / 2
    if (parent instanceof HTMLElement) {
      const parentRect = parent.getBoundingClientRect()
      centerX =
        parentRect.left +
        parent.clientLeft +
        imageEl.offsetLeft +
        imageEl.offsetWidth / 2
      centerY =
        parentRect.top +
        parent.clientTop +
        imageEl.offsetTop +
        imageEl.offsetHeight / 2
    }
    return {
      centerX,
      centerY,
      stageLeft: stageRect.left,
      stageTop: stageRect.top,
      stageWidth: stageRect.width,
      stageHeight: stageRect.height,
      imageWidth: imageEl.offsetWidth,
      imageHeight: imageEl.offsetHeight,
    }
  }

  const render = () => {
    if (
      !imageEl ||
      !stage ||
      !scaleReadout ||
      !resetButton ||
      !zoomInButton ||
      !zoomOutButton
    ) {
      return
    }
    imageEl.style.transform = `translate(${transform.x}px, ${transform.y}px) scale(${transform.scale})`
    const zoomed = transform.scale > MIN_SCALE + 0.001
    stage.classList.toggle('is-zoomed', zoomed)
    stage.classList.toggle(
      'is-dragging',
      Boolean(drag) && zoomed && Boolean(drag?.moved)
    )
    const percent = Math.round(transform.scale * 100)
    scaleReadout.textContent = `${percent}%`
    resetButton.disabled = !zoomed
    zoomOutButton.disabled = !zoomed
    zoomInButton.disabled = transform.scale >= MAX_SCALE - 0.001
    resetButton.setAttribute('aria-label', `100%に戻す。現在${percent}%`)
  }

  const show = (nextIndex: number) => {
    if (!imageEl || !counter || !prevButton || !nextButton || !root) return
    const count = anchors.length
    if (count === 0) return
    index = ((nextIndex % count) + count) % count
    const anchor = anchors[index]
    const thumb = anchor.querySelector('img')
    imageEl.alt = thumb?.alt || '画像'
    transform = identityTransform()
    pointers.clear()
    drag = null
    pinch = null
    render()
    if (imageEl.src !== anchor.href) {
      imageEl.src = anchor.href
    }
    const multiple = count > 1
    counter.hidden = !multiple
    counter.textContent = multiple ? `${index + 1} / ${count}` : ''
    prevButton.hidden = !multiple
    nextButton.hidden = !multiple
    root.setAttribute(
      'aria-label',
      multiple ? `画像ビューア ${index + 1} / ${count}` : '画像ビューア'
    )
  }

  const lockScroll = () => {
    lockedScrollY = window.scrollY
    document.documentElement.classList.add('image-lightbox-open')
    document.body.style.position = 'fixed'
    document.body.style.top = `-${lockedScrollY}px`
    document.body.style.left = '0'
    document.body.style.right = '0'
    document.body.style.width = '100%'
  }

  const unlockScroll = () => {
    document.documentElement.classList.remove('image-lightbox-open')
    document.body.style.position = ''
    document.body.style.top = ''
    document.body.style.left = ''
    document.body.style.right = ''
    document.body.style.width = ''
    window.scrollTo(0, lockedScrollY)
  }

  const onKeydown = (event: KeyboardEvent) => {
    if (!isOpen || !root) return
    if (event.key === 'Escape') {
      event.preventDefault()
      close()
      return
    }
    if (event.key === 'ArrowRight') {
      event.preventDefault()
      if (anchors.length > 1) show(index + 1)
      return
    }
    if (event.key === 'ArrowLeft') {
      event.preventDefault()
      if (anchors.length > 1) show(index - 1)
      return
    }
    if (event.key === '+' || event.key === '=') {
      event.preventDefault()
      transform = transformForStep(transform, 1, readMetrics())
      render()
      return
    }
    if (event.key === '-' || event.key === '_') {
      event.preventDefault()
      transform = transformForStep(transform, -1, readMetrics())
      render()
      return
    }
    if (event.key === '0') {
      event.preventDefault()
      transform = identityTransform()
      render()
      return
    }
    if (event.key !== 'Tab') return
    const focusable = [
      ...root.querySelectorAll<HTMLButtonElement>(
        'button:not([disabled]):not([hidden])'
      ),
    ]
    if (focusable.length === 0) return
    const current = document.activeElement
    const position = focusable.indexOf(current as HTMLButtonElement)
    event.preventDefault()
    if (position === -1) {
      focusable[event.shiftKey ? focusable.length - 1 : 0]?.focus()
      return
    }
    const offset = event.shiftKey ? -1 : 1
    const next =
      focusable[(position + offset + focusable.length) % focusable.length]
    next?.focus()
  }

  const holdClickSuppression = () => {
    suppressClick = true
    window.clearTimeout(suppressClickTimer)
    suppressClickTimer = window.setTimeout(() => {
      suppressClick = false
    }, 400)
  }

  const close = () => {
    if (!isOpen || !root) return
    isOpen = false
    root.classList.remove('is-open')
    root.hidden = true
    pointers.clear()
    drag = null
    pinch = null
    gestureOnImage = false
    suppressClick = false
    window.clearTimeout(suppressClickTimer)
    unlockScroll()
    document.removeEventListener('keydown', onKeydown)
    returnFocus?.focus()
  }

  const open = (anchor: HTMLAnchorElement) => {
    ensureDom()
    if (!root || !closeButton) return
    const group = anchor.getAttribute('data-image-lightbox') ?? ''
    anchors = [
      ...document.querySelectorAll<HTMLAnchorElement>('a[data-image-lightbox]'),
    ].filter(
      (candidate) =>
        (candidate.getAttribute('data-image-lightbox') ?? '') === group
    )
    const start = Math.max(0, anchors.indexOf(anchor))
    returnFocus = anchor
    gestureOnImage = false
    suppressClick = false
    window.clearTimeout(suppressClickTimer)
    isOpen = true
    root.hidden = false
    root.classList.add('is-open')
    lockScroll()
    show(start)
    document.addEventListener('keydown', onKeydown)
    closeButton.focus()
  }

  const onWheel = (event: WheelEvent) => {
    if (!isOpen) return
    event.preventDefault()
    const nextScale = scaleFromWheel(
      transform.scale,
      event.deltaY,
      event.deltaMode,
      window.innerHeight
    )
    transform = zoomAtPoint(
      transform,
      nextScale,
      event.clientX,
      event.clientY,
      readMetrics()
    )
    render()
  }

  const onPointerDown = (event: PointerEvent) => {
    if (!stage) return
    if (event.pointerType === 'mouse' && event.button !== 0) return
    if (event.target instanceof Element && event.target.closest('button'))
      return
    gestureOnImage =
      event.target === imageEl ||
      (event.target instanceof Element &&
        Boolean(event.target.closest('.image-lightbox-image')))
    pointers.set(event.pointerId, {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    })
    try {
      stage.setPointerCapture(event.pointerId)
    } catch {
      // Untrusted events and some browsers reject capture. The stage listener still receives the gesture.
    }
    if (pointers.size === 1) {
      drag = {
        pointerId: event.pointerId,
        startX: event.clientX,
        startY: event.clientY,
        originX: transform.x,
        originY: transform.y,
        lastX: event.clientX,
        lastY: event.clientY,
        moved: false,
      }
      pinch = null
      return
    }
    if (pointers.size >= 2) {
      const [first, second] = [...pointers.values()]
      pinch = {
        startDistance: Math.hypot(first.x - second.x, first.y - second.y) || 1,
        startTransform: { ...transform },
        startX: (first.x + second.x) / 2,
        startY: (first.y + second.y) / 2,
      }
      drag = null
    }
  }

  const onPointerMove = (event: PointerEvent) => {
    if (!pointers.has(event.pointerId)) return
    pointers.set(event.pointerId, {
      id: event.pointerId,
      x: event.clientX,
      y: event.clientY,
    })
    if (pointers.size >= 2 && pinch) {
      const [first, second] = [...pointers.values()]
      const distance = Math.hypot(first.x - second.x, first.y - second.y) || 1
      const nextScale = scaleFromPinch(
        pinch.startTransform.scale,
        pinch.startDistance,
        distance
      )
      transform = transformForPinch(
        pinch.startTransform,
        nextScale,
        pinch.startX,
        pinch.startY,
        (first.x + second.x) / 2,
        (first.y + second.y) / 2,
        readMetrics()
      )
      render()
      return
    }
    if (!drag || drag.pointerId !== event.pointerId) return
    const dx = event.clientX - drag.startX
    const dy = event.clientY - drag.startY
    drag.lastX = event.clientX
    drag.lastY = event.clientY
    if (!drag.moved && Math.hypot(dx, dy) > 4) drag.moved = true
    if (transform.scale <= MIN_SCALE) return
    transform = clampTranslation(
      {
        x: drag.originX + dx,
        y: drag.originY + dy,
        scale: transform.scale,
      },
      readMetrics()
    )
    render()
  }

  const onPointerUp = (event: PointerEvent) => {
    if (!pointers.has(event.pointerId) && !drag) return
    pointers.delete(event.pointerId)
    try {
      if (stage?.hasPointerCapture(event.pointerId)) {
        stage.releasePointerCapture(event.pointerId)
      }
    } catch {
      // Capture was never taken for this pointer.
    }

    if (pointers.size === 1) {
      const remaining = [...pointers.values()][0]
      pinch = null
      drag = {
        pointerId: remaining.id,
        startX: remaining.x,
        startY: remaining.y,
        originX: transform.x,
        originY: transform.y,
        lastX: remaining.x,
        lastY: remaining.y,
        moved: true,
      }
      return
    }
    if (pointers.size > 1) return

    const finishedDrag = drag
    const finishedPinch = pinch
    drag = null
    pinch = null
    render()

    if (finishedPinch) {
      holdClickSuppression()
      return
    }
    if (!finishedDrag) return
    if (finishedDrag.moved) {
      holdClickSuppression()
      if (transform.scale <= MIN_SCALE + 0.001 && anchors.length > 1) {
        const dx = finishedDrag.lastX - finishedDrag.startX
        const dy = finishedDrag.lastY - finishedDrag.startY
        if (
          Math.abs(dx) > SWIPE_DISTANCE &&
          Math.abs(dx) > Math.abs(dy) * 1.2
        ) {
          show(index + (dx < 0 ? 1 : -1))
        }
      }
      return
    }

    // Pointer capture retargets pointerup, so remember where the gesture began.
    if (gestureOnImage) {
      const now = performance.now()
      const distance = Math.hypot(
        event.clientX - lastTapX,
        event.clientY - lastTapY
      )
      if (now - lastTapTime < DOUBLE_TAP_MS && distance < TAP_DISTANCE) {
        transform = transformForDoubleClick(
          transform,
          event.clientX,
          event.clientY,
          readMetrics()
        )
        render()
        lastTapTime = 0
        ignoreDblClickUntil = now + 500
        holdClickSuppression()
        return
      }
      lastTapTime = now
      lastTapX = event.clientX
      lastTapY = event.clientY
    }
  }

  const onStageClick = (event: MouseEvent) => {
    if (suppressClick) {
      suppressClick = false
      event.preventDefault()
      event.stopPropagation()
      return
    }
    if (gestureOnImage || event.target === imageEl) return
    if (event.target instanceof Element && event.target.closest('button'))
      return
    close()
  }

  const onDoubleClick = (event: MouseEvent) => {
    if (performance.now() < ignoreDblClickUntil) return
    if (event.target !== imageEl) return
    event.preventDefault()
    transform = transformForDoubleClick(
      transform,
      event.clientX,
      event.clientY,
      readMetrics()
    )
    render()
  }

  function ensureDom() {
    if (root) return
    root = document.createElement('div')
    root.className = 'image-lightbox'
    root.hidden = true
    root.setAttribute('role', 'dialog')
    root.setAttribute('aria-modal', 'true')
    root.setAttribute('aria-label', '画像ビューア')
    root.innerHTML = `
      <div class="image-lightbox-backdrop"></div>
      <div class="image-lightbox-stage">
        <img class="image-lightbox-image" alt="" draggable="false" />
      </div>
      <p class="image-lightbox-hint">マウスホイールで拡大縮小、ドラッグで移動、Escキーで閉じます。</p>
      <div class="image-lightbox-counter" hidden></div>
      <button type="button" class="image-lightbox-close" aria-label="閉じる">×</button>
      <button type="button" class="image-lightbox-nav image-lightbox-prev" aria-label="前の画像" hidden>‹</button>
      <button type="button" class="image-lightbox-nav image-lightbox-next" aria-label="次の画像" hidden>›</button>
      <div class="image-lightbox-toolbar">
        <button type="button" class="image-lightbox-zoom-out" aria-label="縮小">−</button>
        <span class="image-lightbox-scale">100%</span>
        <button type="button" class="image-lightbox-zoom-in" aria-label="拡大">+</button>
        <button type="button" class="image-lightbox-reset" aria-label="100%に戻す">リセット</button>
      </div>
    `
    document.body.append(root)
    stage = required<HTMLDivElement>(root, '.image-lightbox-stage')
    imageEl = required<HTMLImageElement>(root, '.image-lightbox-image')
    counter = required<HTMLElement>(root, '.image-lightbox-counter')
    scaleReadout = required<HTMLElement>(root, '.image-lightbox-scale')
    closeButton = required<HTMLButtonElement>(root, '.image-lightbox-close')
    prevButton = required<HTMLButtonElement>(root, '.image-lightbox-prev')
    nextButton = required<HTMLButtonElement>(root, '.image-lightbox-next')
    zoomOutButton = required<HTMLButtonElement>(
      root,
      '.image-lightbox-zoom-out'
    )
    zoomInButton = required<HTMLButtonElement>(root, '.image-lightbox-zoom-in')
    resetButton = required<HTMLButtonElement>(root, '.image-lightbox-reset')

    closeButton.addEventListener('click', (event) => {
      event.stopPropagation()
      close()
    })
    prevButton.addEventListener('click', (event) => {
      event.stopPropagation()
      show(index - 1)
    })
    nextButton.addEventListener('click', (event) => {
      event.stopPropagation()
      show(index + 1)
    })
    zoomInButton.addEventListener('click', (event) => {
      event.stopPropagation()
      transform = transformForStep(transform, 1, readMetrics())
      render()
    })
    zoomOutButton.addEventListener('click', (event) => {
      event.stopPropagation()
      transform = transformForStep(transform, -1, readMetrics())
      render()
    })
    resetButton.addEventListener('click', (event) => {
      event.stopPropagation()
      transform = identityTransform()
      render()
    })
    stage.addEventListener('pointerdown', onPointerDown)
    stage.addEventListener('pointermove', onPointerMove)
    stage.addEventListener('pointerup', onPointerUp)
    stage.addEventListener('pointercancel', onPointerUp)
    stage.addEventListener('click', onStageClick)
    stage.addEventListener('dblclick', onDoubleClick)
    imageEl.addEventListener('dragstart', (event) => event.preventDefault())
    imageEl.addEventListener('load', () => {
      if (!isOpen) return
      transform = clampTranslation(transform, readMetrics())
      render()
    })
    root.addEventListener('wheel', onWheel, { passive: false })
    root.addEventListener('gesturestart', (event) => event.preventDefault())
    window.addEventListener('resize', () => {
      if (!isOpen) return
      transform = clampTranslation(transform, readMetrics())
      render()
    })
  }

  document.addEventListener('click', (event) => {
    if (event.defaultPrevented) return
    if (
      event.button !== 0 ||
      event.metaKey ||
      event.ctrlKey ||
      event.shiftKey ||
      event.altKey
    ) {
      return
    }
    if (!(event.target instanceof Element)) return
    const anchor = event.target.closest('a[data-image-lightbox]')
    if (!(anchor instanceof HTMLAnchorElement) || !anchor.href) return
    event.preventDefault()
    open(anchor)
  })
}
