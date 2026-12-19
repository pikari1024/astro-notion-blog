/** Viewport geometry for a fitted image inside the lightbox stage. */
export interface StageMetrics {
  /** Viewport X of the image center before translate. */
  centerX: number
  /** Viewport Y of the image center before translate. */
  centerY: number
  stageLeft: number
  stageTop: number
  stageWidth: number
  stageHeight: number
  /** Layout width of the image at scale 1 (CSS pixels, transform ignored). */
  imageWidth: number
  /** Layout height of the image at scale 1 (CSS pixels, transform ignored). */
  imageHeight: number
}

/** Screen-pixel translate plus scale. Scale is applied around the image center first. */
export interface Transform {
  x: number
  y: number
  scale: number
}

export const MIN_SCALE = 1
export const MAX_SCALE = 6
export const DOUBLE_CLICK_SCALE = 2.5
export const BUTTON_ZOOM_FACTOR = 1.25
/** Exponent base for wheel deltas in pixels. Larger values zoom faster. */
export const WHEEL_ZOOM_SENSITIVITY = 0.0016

export const identityTransform = (): Transform => ({
  x: 0,
  y: 0,
  scale: MIN_SCALE,
})

export function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min
  const lower = Math.min(min, max)
  const upper = Math.max(min, max)
  return Math.min(upper, Math.max(lower, value))
}

export function clampScale(scale: number): number {
  if (!Number.isFinite(scale)) return MIN_SCALE
  return clamp(scale, MIN_SCALE, MAX_SCALE)
}

/**
 * Keep a zoomed image on screen.
 * When it is larger than the stage, pan stops at the edges (no empty gap).
 * When it is smaller, it can move until it touches the stage edge.
 * Scale 1 is always centered.
 */
export function clampTranslation(
  transform: Transform,
  metrics: StageMetrics
): Transform {
  const scale = clampScale(transform.scale)
  if (scale <= MIN_SCALE + 1e-4) {
    return identityTransform()
  }

  const halfW = (Math.max(0, metrics.imageWidth) * scale) / 2
  const halfH = (Math.max(0, metrics.imageHeight) * scale) / 2
  const stageRight = metrics.stageLeft + metrics.stageWidth
  const stageBottom = metrics.stageTop + metrics.stageHeight
  const coversX = halfW * 2 >= metrics.stageWidth
  const coversY = halfH * 2 >= metrics.stageHeight

  const minX = coversX
    ? stageRight - metrics.centerX - halfW
    : metrics.stageLeft - metrics.centerX + halfW
  const maxX = coversX
    ? metrics.stageLeft - metrics.centerX + halfW
    : stageRight - metrics.centerX - halfW
  const minY = coversY
    ? stageBottom - metrics.centerY - halfH
    : metrics.stageTop - metrics.centerY + halfH
  const maxY = coversY
    ? metrics.stageTop - metrics.centerY + halfH
    : stageBottom - metrics.centerY - halfH

  return {
    scale,
    x: clamp(transform.x, minX, maxX),
    y: clamp(transform.y, minY, maxY),
  }
}

/**
 * Change scale while keeping the image point under (cursorX, cursorY) fixed.
 * `translate(x, y) scale(s)` with transform-origin at the image center.
 */
export function zoomAtPoint(
  transform: Transform,
  nextScale: number,
  cursorX: number,
  cursorY: number,
  metrics: StageMetrics
): Transform {
  const scale = clampScale(nextScale)
  const currentScale = transform.scale > 0 ? transform.scale : MIN_SCALE
  const k = scale / currentScale
  const x = transform.x * k + (cursorX - metrics.centerX) * (1 - k)
  const y = transform.y * k + (cursorY - metrics.centerY) * (1 - k)
  return clampTranslation({ x, y, scale }, metrics)
}

export function scaleFromWheel(
  scale: number,
  deltaY: number,
  deltaMode: number,
  pageHeight = 800
): number {
  let pixels = deltaY
  // DOM_DELTA_LINE = 1, DOM_DELTA_PAGE = 2
  if (deltaMode === 1) pixels *= 16
  else if (deltaMode === 2) pixels *= pageHeight
  if (!Number.isFinite(pixels)) return clampScale(scale)
  return clampScale(scale * Math.exp(-pixels * WHEEL_ZOOM_SENSITIVITY))
}

export function scaleFromPinch(
  startScale: number,
  startDistance: number,
  distance: number
): number {
  if (!(startDistance > 0) || !(distance > 0)) return clampScale(startScale)
  return clampScale(startScale * (distance / startDistance))
}

/**
 * Pinch zoom that also follows the fingers.
 * The image point under the midpoint where the pinch began stays under the midpoint as the fingers move.
 */
export function transformForPinch(
  start: Transform,
  nextScale: number,
  startX: number,
  startY: number,
  currentX: number,
  currentY: number,
  metrics: StageMetrics
): Transform {
  const scale = clampScale(nextScale)
  const currentScale = start.scale > 0 ? start.scale : MIN_SCALE
  const k = scale / currentScale
  return clampTranslation(
    {
      scale,
      x:
        start.x * k +
        (startX - metrics.centerX) * (1 - k) +
        (currentX - startX),
      y:
        start.y * k +
        (startY - metrics.centerY) * (1 - k) +
        (currentY - startY),
    },
    metrics
  )
}

export function transformForStep(
  transform: Transform,
  direction: 1 | -1,
  metrics: StageMetrics,
  factor = BUTTON_ZOOM_FACTOR
): Transform {
  const safeFactor = factor > 1 ? factor : BUTTON_ZOOM_FACTOR
  const nextScale =
    direction > 0 ? transform.scale * safeFactor : transform.scale / safeFactor
  return zoomAtPoint(
    transform,
    nextScale,
    metrics.centerX,
    metrics.centerY,
    metrics
  )
}

/** Double-click / double-tap toggles between fit (100%) and a closer zoom at the pointer. */
export function transformForDoubleClick(
  transform: Transform,
  cursorX: number,
  cursorY: number,
  metrics: StageMetrics
): Transform {
  if (transform.scale > MIN_SCALE + 0.05) {
    return identityTransform()
  }
  return zoomAtPoint(transform, DOUBLE_CLICK_SCALE, cursorX, cursorY, metrics)
}
