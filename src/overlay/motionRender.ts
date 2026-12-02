import { atlasSlot, type Atlas, type AtlasSet } from '../sprite/atlas'
import { composeGrid } from '../sprite/compose'
import type { ExprKey } from '../sprite/expr'
import { boundsToCssRect, opaqueBounds, type GridBounds, type Rect } from '../sprite/hitbox'
import { leafFor, type LeafKey } from '../sprite/leaf'
import { colorOf, SPRITE_W } from '../sprite/palette'
import type { PoseKey } from '../sprite/pose'
import { PAD_X, PAD_Y } from '../sprite/raster'
import type { ResolvedFrame } from '../motion/player'
import { cellOriginForAnchor, type DevicePoint } from './placement'

/**
 * 프레임 하나를 화면에 놓은 결과. 그리기와 히트박스가 **같은 값**에서 나오게 한 곳에서 계산한다.
 * - 배율: 프레임 배율의 아틀라스(정수 pixelScale)
 * - 앵커: 발밑(8,16)이 `anchor`에 오도록 — 배율이 바뀌어도 땅에서 자라난다(spawn)
 * - dx·dy: 그 배율의 스프라이트 픽셀 단위로 셀을 옮긴다(정수 스냅)
 */
export interface PlacedFrame {
  readonly atlas: Atlas
  readonly frame: ResolvedFrame
  readonly leaf: LeafKey
  /** 셀 원점(기기 픽셀, 정수) */
  readonly cellX: number
  readonly cellY: number
}

export function placeFrame(
  frame: ResolvedFrame,
  anchor: DevicePoint,
  atlases: AtlasSet,
  leaf: LeafKey = 'pair',
): PlacedFrame | null {
  const atlas = atlases.get(frame.scale)
  if (!atlas) return null
  const p = atlas.pixelScale
  const origin = cellOriginForAnchor(anchor, p)
  return {
    atlas,
    frame,
    leaf: leafFor(frame.scale, leaf),
    cellX: origin.x + frame.dx * p,
    cellY: origin.y + frame.dy * p,
  }
}

/** 화면 그리기에 필요한 2D 컨텍스트의 최소 부분 */
export type StageContext = Pick<
  CanvasRenderingContext2D,
  'drawImage' | 'save' | 'restore' | 'translate' | 'scale' | 'fillRect'
> &
  Pick<CanvasFillStrokeStyles, 'fillStyle'>

/** 반전 시 스프라이트 열 x가 가는 열 — 원본 `translate(16 0) scale(-1 1)`과 같다 */
export function flipX(x: number): number {
  return SPRITE_W - 1 - x
}

/**
 * 아틀라스 셀 1:1 blit + fx 픽셀. 반전은 셀 가운데(= 스프라이트 x 8)를 축으로 한 정수 거울상이라
 * 보간이 생기지 않는다(회전·비정수 배율 없음). fx도 반전을 따른다(원본은 fx가 같은 `<g>` 안에 있다).
 */
export function drawPlacedFrame(ctx: StageContext, placed: PlacedFrame): void {
  const { atlas, frame, leaf, cellX, cellY } = placed
  const { col, row } = atlasSlot(frame.pose, leaf, frame.expr)
  const w = atlas.cellWidth
  const h = atlas.cellHeight
  const p = atlas.pixelScale
  if (frame.flip) {
    ctx.save()
    ctx.translate(cellX + w, cellY)
    ctx.scale(-1, 1)
    ctx.drawImage(atlas.source, col * w, row * h, w, h, 0, 0, w, h)
    ctx.restore()
  } else {
    ctx.drawImage(atlas.source, col * w, row * h, w, h, cellX, cellY, w, h)
  }
  for (const [x, y, key] of frame.fx) {
    const color = colorOf(key)
    if (!color) continue
    const sx = frame.flip ? flipX(x) : x
    ctx.fillStyle = color
    ctx.fillRect(cellX + (PAD_X + sx) * p, cellY + (PAD_Y + y) * p, p, p)
  }
}

const boundsCache = new Map<string, GridBounds | null>()

function gridBounds(pose: PoseKey, leaf: LeafKey, expr: ExprKey): GridBounds | null {
  const key = `${pose}/${leaf}/${expr}`
  if (!boundsCache.has(key)) boundsCache.set(key, opaqueBounds(composeGrid(pose, leaf, expr)))
  return boundsCache.get(key) ?? null
}

/** 그려진 불투명 픽셀(합성 그리드 + fx)의 bounding box — 반전 반영, 스프라이트 좌표 */
export function placedBounds(placed: PlacedFrame): GridBounds | null {
  const { frame, leaf } = placed
  const base = gridBounds(frame.pose, leaf, frame.expr)
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity
  const include = (x: number, y: number) => {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  if (base) {
    include(frame.flip ? flipX(base.maxX) : base.minX, base.minY)
    include(frame.flip ? flipX(base.minX) : base.maxX, base.maxY)
  }
  for (const [x, y, key] of frame.fx) {
    if (colorOf(key)) include(frame.flip ? flipX(x) : x, y)
  }
  return minX === Infinity ? null : { minX, minY, maxX, maxY }
}

/** 히트박스(CSS 픽셀) — 지금 그려진 위치 그대로 */
export function placedHitRect(placed: PlacedFrame, dpr: number): Rect | null {
  const bounds = placedBounds(placed)
  return bounds && boundsToCssRect(bounds, placed.cellX, placed.cellY, placed.atlas.pixelScale, dpr)
}
