/**
 * 테스트 전용 소프트웨어 캔버스 — 정수 픽셀 버퍼에 실제로 그려서 「그려진 결과」로 단언하기 위한 것.
 * 제품 코드에서 import하지 않는다(`*.test.ts`만 사용).
 *
 * 지원: fillRect · clearRect · drawImage(1:1만) · save/restore · translate · scale(±1, 1).
 * 좌표가 정수가 아니거나 drawImage가 확대·축소면 **예외** — 픽셀 스냅·1:1 blit 규칙 위반을 테스트가 잡게 한다.
 */
export class SoftCanvas {
  readonly pixels: (string | null)[]
  fillStyle: string | CanvasGradient | CanvasPattern = '#000000'
  private tx = 0
  private ty = 0
  private sx = 1
  private readonly stack: [number, number, number][] = []

  constructor(
    readonly width: number,
    readonly height: number,
  ) {
    this.pixels = new Array<string | null>(width * height).fill(null)
  }

  save(): void {
    this.stack.push([this.tx, this.ty, this.sx])
  }

  restore(): void {
    const top = this.stack.pop()
    if (top) [this.tx, this.ty, this.sx] = top
  }

  translate(x: number, y: number): void {
    this.tx += this.sx * x
    this.ty += y
  }

  scale(x: number, y: number): void {
    if (Math.abs(x) !== 1 || y !== 1) throw new Error(`non-mirror scale(${x}, ${y})`)
    this.sx *= x
  }

  /** 지역 x 구간 [x, x+w) → 기기 픽셀 시작 열 */
  private columnStart(x: number, w: number): number {
    return this.sx > 0 ? this.tx + x : this.tx - x - w
  }

  private assertInt(...values: number[]): void {
    for (const v of values) if (!Number.isInteger(v)) throw new Error(`non-integer coordinate ${v}`)
  }

  fillRect(x: number, y: number, w: number, h: number): void {
    this.assertInt(x, y, w, h)
    const x0 = this.columnStart(x, w)
    const y0 = this.ty + y
    const color = typeof this.fillStyle === 'string' ? this.fillStyle : null
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x0 + i, y0 + j, color)
  }

  clearRect(x: number, y: number, w: number, h: number): void {
    for (let j = 0; j < h; j++) for (let i = 0; i < w; i++) this.set(x + i, y + j, null)
  }

  drawImage(
    source: unknown,
    sx: number,
    sy: number,
    sw: number,
    sh: number,
    dx: number,
    dy: number,
    dw: number,
    dh: number,
  ): void {
    if (!(source instanceof SoftCanvas)) throw new Error('source is not a SoftCanvas')
    if (sw !== dw || sh !== dh) throw new Error('drawImage must be 1:1')
    this.assertInt(sx, sy, sw, sh, dx, dy)
    for (let j = 0; j < sh; j++) {
      for (let i = 0; i < sw; i++) {
        const color = source.get(sx + i, sy + j)
        if (color === null) continue
        this.set(this.columnStart(dx + i, 1), this.ty + dy + j, color)
      }
    }
  }

  get(x: number, y: number): string | null {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return null
    return this.pixels[y * this.width + x]
  }

  private set(x: number, y: number, color: string | null): void {
    if (x < 0 || y < 0 || x >= this.width || y >= this.height) return
    this.pixels[y * this.width + x] = color
  }

  /** 불투명 픽셀의 bounding box (기기 픽셀, 반열림) */
  opaqueBox(): { left: number; top: number; right: number; bottom: number } | null {
    let left = Infinity
    let top = Infinity
    let right = -Infinity
    let bottom = -Infinity
    for (let y = 0; y < this.height; y++) {
      for (let x = 0; x < this.width; x++) {
        if (this.pixels[y * this.width + x] === null) continue
        if (x < left) left = x
        if (y < top) top = y
        if (x + 1 > right) right = x + 1
        if (y + 1 > bottom) bottom = y + 1
      }
    }
    return left === Infinity ? null : { left, top, right, bottom }
  }
}
