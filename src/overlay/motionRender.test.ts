import { describe, expect, it } from 'vitest'
import { MOTION, MOTION_KEYS } from '../sprite/motion'
import { bakeAllAtlases, type AtlasSet } from '../sprite/atlas'
import { composeGrid } from '../sprite/compose'
import { colorOf } from '../sprite/palette'
import { PAD_X, PAD_Y, pixelScaleFor } from '../sprite/raster'
import { resolveFrame, stillFrame, type ResolvedFrame } from '../motion/player'
import { SoftCanvas } from './__testing__/softCanvas'
import { drawPlacedFrame, flipX, placeFrame, placedHitRect } from './motionRender'
import { stageAnchor } from './placement'

/** 실제 앱과 같은 경로: 아틀라스를 소프트 캔버스에 굽고, 360×240 창 캔버스에 그린 결과를 본다 */
const atlasCache = new Map<number, AtlasSet>()
function atlasesFor(dpr: number): AtlasSet {
  if (!atlasCache.has(dpr)) {
    atlasCache.set(
      dpr,
      bakeAllAtlases(dpr, (w, h) => {
        const surface = new SoftCanvas(w, h)
        return { ctx: surface, source: surface as unknown as CanvasImageSource }
      }),
    )
  }
  return atlasCache.get(dpr)!
}

const STAGE = { width: 360, height: 240 }
const BASE_SCALE = 2

function render(frame: ResolvedFrame, dpr: number) {
  const canvas = new SoftCanvas(Math.round(STAGE.width * dpr), Math.round(STAGE.height * dpr))
  const anchor = stageAnchor(canvas.width, canvas.height, pixelScaleFor(BASE_SCALE, dpr))
  const placed = placeFrame(frame, anchor, atlasesFor(dpr))!
  drawPlacedFrame(canvas as unknown as CanvasRenderingContext2D, placed)
  return { canvas, placed, anchor }
}

const allFrames: [string, number, ResolvedFrame][] = MOTION_KEYS.flatMap((key) =>
  MOTION[key].frames.map((_, i): [string, number, ResolvedFrame] => [
    key,
    i,
    resolveFrame({ motion: key, frameIndex: i, elapsed: 0 }, BASE_SCALE),
  ]),
)

describe.each([1, 2, 1.5])('dpr %s — 히트박스 = 실제로 그려진 픽셀', (dpr) => {
  it.each(allFrames)('%s #%i', (_key, _i, frame) => {
    const { canvas, placed } = render(frame, dpr)
    const box = canvas.opaqueBox()!
    const hit = placedHitRect(placed, dpr)!
    // 그려진 불투명 픽셀의 bounding box(기기 픽셀)를 CSS로 환산한 값과 정확히 같다
    expect(hit).toEqual({
      left: box.left / dpr,
      top: box.top / dpr,
      right: box.right / dpr,
      bottom: box.bottom / dpr,
    })
    // 창 안에 담긴다 — 잘린 부분이 있으면 box가 캔버스 경계에 붙는다
    expect(box.left).toBeGreaterThan(0)
    expect(box.top).toBeGreaterThan(0)
    expect(box.right).toBeLessThan(canvas.width)
    expect(box.bottom).toBeLessThanOrEqual(canvas.height)
  })
})

describe('그리기 의미 — 원본 motion-system.html 렌더 규칙', () => {
  const dpr = 2

  it('반전: 그린 픽셀 x = 원본 그리드 15−x (fx 포함)', () => {
    const frame = resolveFrame({ motion: 'tool', frameIndex: 4, elapsed: 0 }, BASE_SCALE)
    expect(frame.flip).toBe(true)
    const { canvas, placed } = render(frame, dpr)
    const grid = composeGrid(frame.pose, placed.leaf, frame.expr)
    const p = placed.atlas.pixelScale
    for (let y = 0; y < grid.length; y++) {
      for (let x = 0; x < 16; x++) {
        const drawn = canvas.get(placed.cellX + (PAD_X + flipX(x)) * p, placed.cellY + (PAD_Y + y) * p)
        expect(drawn).toBe(colorOf(grid[y][x]))
      }
    }
  })

  it('fx 픽셀은 스프라이트 좌표 그대로 팔레트 색으로 얹힌다', () => {
    const frame = resolveFrame({ motion: 'blocked', frameIndex: 3, elapsed: 0 }, BASE_SCALE)
    const { canvas, placed } = render(frame, dpr)
    const p = placed.atlas.pixelScale
    for (const [x, y, k] of frame.fx) {
      expect(canvas.get(placed.cellX + (PAD_X + x) * p, placed.cellY + (PAD_Y + y) * p)).toBe(colorOf(k))
    }
  })

  it('dx·dy는 그 배율의 스프라이트 픽셀 정수만큼 옮긴다', () => {
    const rest = render(resolveFrame({ motion: 'idle', frameIndex: 0, elapsed: 0 }, BASE_SCALE), dpr)
    const peak = render(resolveFrame({ motion: 'idle', frameIndex: 3, elapsed: 0 }, BASE_SCALE), dpr)
    const p = pixelScaleFor(BASE_SCALE, dpr)
    expect(peak.canvas.opaqueBox()!.top).toBe(rest.canvas.opaqueBox()!.top - 3 * p)
  })

  it('spawn: 배율이 바뀌어도 발밑(앵커)이 그대로 — 땅에서 자라난다', () => {
    const bottoms = MOTION.spawn.frames
      .map((f, i) => ({ f, frame: resolveFrame({ motion: 'spawn', frameIndex: i, elapsed: 0 }, BASE_SCALE) }))
      .filter(({ f }) => f.dy === 0)
      .map(({ frame }) => {
        const { canvas, anchor } = render(frame, dpr)
        return canvas.opaqueBox()!.bottom - anchor.y
      })
    expect(new Set(bottoms)).toEqual(new Set([0]))
    const widths = [1, 3, 5].map((i) => {
      const box = render(resolveFrame({ motion: 'spawn', frameIndex: i, elapsed: 0 }, BASE_SCALE), dpr).canvas.opaqueBox()!
      return box.right - box.left
    })
    expect(widths[1]).toBe(widths[0] * 2)
    expect(widths[2]).toBe(widths[0] * 3)
  })

  it('정지 프레임(동작 줄이기)은 기본 자세 그대로 — 1단계 정지 렌더와 같은 히트박스', () => {
    const { placed } = render(stillFrame('idle', BASE_SCALE), dpr)
    expect(placedHitRect(placed, dpr)).toEqual({ left: 168, top: 192, right: 192, bottom: 222 })
  })
})
