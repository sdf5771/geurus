import { pixelScaleFor } from '../sprite/raster'
import type { Rect } from '../sprite/hitbox'

export interface HqBounds {
  readonly minX: number
  readonly minY: number
  readonly maxX: number
  readonly maxY: number
}

export interface HqPlacement {
  readonly x: number
  readonly y: number
  readonly pixelScale: number
  readonly hitRect: Rect | null
}

/** 셀의 실제 알파로 최외곽 사각형을 잡는다. 잎 사이의 빈 공간은 기존 클릭 계약처럼 포함된다. */
export function hqOpaqueBounds(image: ImageData): HqBounds | null {
  let minX = Infinity
  let minY = Infinity
  let maxX = -Infinity
  let maxY = -Infinity

  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const alpha = image.data[(y * image.width + x) * 4 + 3]
      if (alpha === 0) continue
      if (alpha !== 255) throw new Error('HQ preview master contains partial alpha')
      minX = Math.min(minX, x)
      minY = Math.min(minY, y)
      maxX = Math.max(maxX, x)
      maxY = Math.max(maxY, y)
    }
  }

  return minX === Infinity ? null : { minX, minY, maxX, maxY }
}

/** 중앙 정렬, 셀 바닥을 창 바닥에 맞춘다. 모든 그리기 좌표는 기기 픽셀 정수다. */
export function hqPlacement(
  canvasWidth: number,
  canvasHeight: number,
  cellWidth: number,
  cellHeight: number,
  bounds: HqBounds | null,
  dpr: number,
): HqPlacement {
  const pixelScale = pixelScaleFor(2, dpr)
  const x = Math.floor((canvasWidth - cellWidth * pixelScale) / 2)
  const y = canvasHeight - cellHeight * pixelScale
  const hitRect = bounds && {
    left: (x + bounds.minX * pixelScale) / dpr,
    top: (y + bounds.minY * pixelScale) / dpr,
    right: (x + (bounds.maxX + 1) * pixelScale) / dpr,
    bottom: (y + (bounds.maxY + 1) * pixelScale) / dpr,
  }
  return { x, y, pixelScale, hitRect }
}

/** 검증된 불투명 마스터의 논리 픽셀을 정수 기기 픽셀 사각형으로 그린다. */
export function paintHqPixels(
  ctx: Pick<CanvasRenderingContext2D, 'fillStyle' | 'fillRect'>,
  image: ImageData,
  placement: HqPlacement,
): void {
  for (let y = 0; y < image.height; y++) {
    for (let x = 0; x < image.width; x++) {
      const offset = (y * image.width + x) * 4
      if (image.data[offset + 3] === 0) continue
      ctx.fillStyle = `rgb(${image.data[offset]}, ${image.data[offset + 1]}, ${image.data[offset + 2]})`
      ctx.fillRect(
        placement.x + x * placement.pixelScale,
        placement.y + y * placement.pixelScale,
        placement.pixelScale,
        placement.pixelScale,
      )
    }
  }
}
