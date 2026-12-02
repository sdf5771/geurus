import { describe, expect, it, vi } from 'vitest'
import { isInsideRect } from '../sprite/hitbox'
import { createHitTracker } from './hitTracker'
import { hqOpaqueBounds, hqPlacement, paintHqPixels } from './hqPreview'

function imageWithPixels(): ImageData {
  const data = new Uint8ClampedArray(48 * 52 * 4)
  for (const [x, y] of [[5, 3], [43, 47], [24, 24]]) {
    const offset = (y * 48 + x) * 4
    data.set([230, 165, 54, 255], offset)
  }
  return { data, width: 48, height: 52, colorSpace: 'srgb' }
}

describe('HQ 정지 마스터 표시', () => {
  const pixels = imageWithPixels()
  const bounds = hqOpaqueBounds(pixels)

  it('마스터의 실제 알파 bbox를 계산한다', () => {
    expect(bounds).toEqual({ minX: 5, minY: 3, maxX: 43, maxY: 47 })
    expect(hqOpaqueBounds({ ...pixels, data: new Uint8ClampedArray(pixels.data.length) })).toBeNull()
    const partial = new Uint8ClampedArray(pixels.data)
    partial[(24 * 48 + 24) * 4 + 3] = 128
    expect(() => hqOpaqueBounds({ ...pixels, data: partial })).toThrow('partial alpha')
  })

  it.each([
    [1, 2, 96, 104],
    [1.5, 3, 96, 104],
    [2, 4, 96, 104],
  ])('DPR %s에서 정수 기기 픽셀로 B 셀을 그린다', (dpr, scale, cssWidth, cssHeight) => {
    const placement = hqPlacement(360 * dpr, 240 * dpr, 48, 52, bounds, dpr)
    expect(placement.pixelScale).toBe(scale)
    expect(placement.pixelScale * 48 / dpr).toBe(cssWidth)
    expect(placement.pixelScale * 52 / dpr).toBe(cssHeight)
    expect(Number.isInteger(placement.x)).toBe(true)
    expect(Number.isInteger(placement.y)).toBe(true)
    expect(placement.hitRect?.right! - placement.hitRect?.left!).toBe(39 * scale / dpr)
    expect(placement.hitRect?.bottom! - placement.hitRect?.top!).toBe(45 * scale / dpr)
    expect(placement.hitRect?.bottom).toBeLessThanOrEqual(240)
  })

  it('비정수 DPR에서 픽셀을 보간 없이 정수 사각형으로 그리고 bbox 진입·이탈을 전달한다', () => {
    const placement = hqPlacement(540, 360, 48, 52, bounds, 1.5)
    const fillRect = vi.fn()
    const ctx = { fillStyle: '', fillRect }
    paintHqPixels(ctx, pixels, placement)
    expect(fillRect.mock.calls).toHaveLength(3)
    for (const [x, y, width, height] of fillRect.mock.calls) {
      expect([x, y, width, height].every(Number.isInteger)).toBe(true)
      expect([width, height]).toEqual([3, 3])
    }

    const setIgnore = vi.fn()
    const tracker = createHitTracker(setIgnore)
    tracker.sync()
    const rect = placement.hitRect!
    tracker.update(isInsideRect(rect, rect.left, rect.top))
    tracker.update(isInsideRect(rect, rect.right, rect.bottom))
    expect(setIgnore.mock.calls).toEqual([[true], [false], [true]])
  })
})
