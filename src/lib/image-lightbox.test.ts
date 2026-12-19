import assert from 'node:assert/strict'
import test from 'node:test'
import {
  BUTTON_ZOOM_FACTOR,
  DOUBLE_CLICK_SCALE,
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
} from './image-lightbox.ts'

const stage: StageMetrics = {
  centerX: 500,
  centerY: 400,
  stageLeft: 0,
  stageTop: 0,
  stageWidth: 1000,
  stageHeight: 800,
  imageWidth: 800,
  imageHeight: 600,
}

const pointUnderCursor = (
  transform: Transform,
  cursorX: number,
  cursorY: number,
  metrics: StageMetrics
) => ({
  x: (cursorX - metrics.centerX - transform.x) / transform.scale,
  y: (cursorY - metrics.centerY - transform.y) / transform.scale,
})

test('wheel zooms in when the wheel scrolls up and out when it scrolls down', () => {
  const zoomedIn = scaleFromWheel(2, -100, 0)
  const zoomedOut = scaleFromWheel(2, 100, 0)
  assert.ok(zoomedIn > 2)
  assert.ok(zoomedOut < 2)
  assert.equal(scaleFromWheel(MIN_SCALE, 400, 0), MIN_SCALE)
  assert.equal(scaleFromWheel(MAX_SCALE, -400, 0), MAX_SCALE)
})

test('line and page wheel modes are converted to pixels before scaling', () => {
  const fromPixels = scaleFromWheel(2, 32, 0)
  const fromLines = scaleFromWheel(2, 2, 1)
  assert.equal(fromLines, fromPixels)
  const fromPage = scaleFromWheel(2, 1, 2, 800)
  assert.equal(fromPage, scaleFromWheel(2, 800, 0))
})

test('zoom keeps the image point under the cursor fixed', () => {
  const cursorX = 460
  const cursorY = 370
  const start = identityTransform()
  const zoomed = zoomAtPoint(start, 2, cursorX, cursorY, stage)
  const before = pointUnderCursor(start, cursorX, cursorY, stage)
  const after = pointUnderCursor(zoomed, cursorX, cursorY, stage)
  assert.ok(Math.abs(before.x - after.x) < 1e-9)
  assert.ok(Math.abs(before.y - after.y) < 1e-9)
  assert.equal(zoomed.scale, 2)
})

test('zoom stays cursor-centered when the image is not in the stage center', () => {
  const shifted: StageMetrics = { ...stage, centerX: 470, centerY: 430 }
  const cursorX = 200
  const cursorY = 250
  const start: Transform = { x: 20, y: -15, scale: 2 }
  const zoomed = zoomAtPoint(start, 3, cursorX, cursorY, shifted)
  assert.equal(zoomed.scale, 3)
  const before = pointUnderCursor(start, cursorX, cursorY, shifted)
  const after = pointUnderCursor(zoomed, cursorX, cursorY, shifted)
  assert.ok(Math.abs(before.x - after.x) < 1e-9)
  assert.ok(Math.abs(before.y - after.y) < 1e-9)
})

test('returning to 100% recenters the image', () => {
  const reset = zoomAtPoint(
    { x: 80, y: -40, scale: 3 },
    MIN_SCALE,
    120,
    90,
    stage
  )
  assert.deepEqual(reset, identityTransform())
})

test('pan is limited to the image edges while zoomed', () => {
  const zoomed = { x: 5000, y: -5000, scale: 2 }
  const clamped = clampTranslation(zoomed, stage)
  // 1600x1200 image in a 1000x800 stage.
  assert.equal(clamped.x, 300)
  assert.equal(clamped.y, -200)
  assert.equal(clampTranslation({ x: 40, y: 10, scale: 1 }, stage).x, 0)
})

test('a zoomed image smaller than the stage can move but stays fully visible', () => {
  const small: StageMetrics = {
    ...stage,
    imageWidth: 200,
    imageHeight: 100,
  }
  const clamped = clampTranslation({ x: 999, y: 999, scale: 2 }, small)
  // 400x200 image inside 1000x800.
  assert.equal(clamped.x, 300)
  assert.equal(clamped.y, 300)
})

test('button zoom is centered on the current view', () => {
  const start: Transform = { x: 40, y: -20, scale: 2 }
  const zoomed = transformForStep(start, 1, stage)
  assert.ok(Math.abs(zoomed.scale - 2 * BUTTON_ZOOM_FACTOR) < 1e-9)
  const before = pointUnderCursor(start, stage.centerX, stage.centerY, stage)
  const after = pointUnderCursor(zoomed, stage.centerX, stage.centerY, stage)
  assert.ok(Math.abs(before.x - after.x) < 1e-9)
  assert.ok(Math.abs(before.y - after.y) < 1e-9)
})

test('double-click toggles between fit and a closer zoom', () => {
  const closer = transformForDoubleClick(identityTransform(), 450, 380, stage)
  assert.equal(closer.scale, DOUBLE_CLICK_SCALE)
  const back = transformForDoubleClick(closer, 450, 380, stage)
  assert.deepEqual(back, identityTransform())
})

test('pinch scale follows the distance ratio and stays in range', () => {
  assert.equal(scaleFromPinch(2, 100, 150), 3)
  assert.equal(scaleFromPinch(2, 100, 20), MIN_SCALE)
  assert.equal(scaleFromPinch(5, 100, 400), MAX_SCALE)
  assert.equal(scaleFromPinch(2, 0, 100), 2)
})

test('a pinch with fixed spacing pans with the moving midpoint', () => {
  const start: Transform = { x: 12, y: -8, scale: 2 }
  const moved = transformForPinch(start, 2, 400, 300, 440, 340, stage)
  assert.equal(moved.scale, 2)
  assert.ok(Math.abs(moved.x - (start.x + 40)) < 1e-9)
  assert.ok(Math.abs(moved.y - (start.y + 40)) < 1e-9)
})

test('a pinch keeps the image point under the starting midpoint on the current midpoint', () => {
  const start: Transform = { x: 12, y: -8, scale: 2 }
  const startX = 460
  const startY = 370
  const currentX = 510
  const currentY = 420
  const pinched = transformForPinch(
    start,
    3,
    startX,
    startY,
    currentX,
    currentY,
    stage
  )
  const before = pointUnderCursor(start, startX, startY, stage)
  const after = pointUnderCursor(pinched, currentX, currentY, stage)
  assert.equal(pinched.scale, 3)
  assert.ok(Math.abs(before.x - after.x) < 1e-9)
  assert.ok(Math.abs(before.y - after.y) < 1e-9)
})
