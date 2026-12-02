import type { ExprKey } from './expr'
import type { PalKey } from './palette'
import type { PoseKey } from './pose'
import type { SpriteScale } from './raster'

/**
 * MOTION 프레임 테이블 — 원본 `docs/design/motion-system.html`의 `MOTION` 상수를 **그대로** 옮긴다.
 * 재설계하지 않는다. 원본과의 일치는 `npm run snapshot:check` + `motion.test.ts`가 지킨다.
 *
 * - `dx`·`dy`: 스프라이트 픽셀 단위 정수 · `ms`: 프레임 유지 시간
 * - `expr`: 프레임 한정 표정(없으면 모션의 `expr`) · `fx`: 프레임 한정 오버레이 픽셀 `[x, y, 팔레트키]`(스프라이트 좌표)
 * - `scale`: 정수 배율(spawn 전용) · `flip`: 좌우 반전
 * - 모션 `loop`: 반복 · `next`: 1회 재생 후 전이할 모션
 */
/** 원본 선언 순서 */
export const MOTION_KEYS = ['idle', 'working', 'tool', 'blocked', 'done', 'spawn', 'sleepy'] as const

export type MotionKey = (typeof MOTION_KEYS)[number]

export type FxPixel = readonly [x: number, y: number, key: PalKey]

export interface MotionFrame {
  readonly pose: PoseKey
  readonly dx: number
  readonly dy: number
  readonly ms: number
  readonly expr?: ExprKey
  readonly fx?: readonly FxPixel[]
  readonly scale?: SpriteScale
  readonly flip?: boolean
}

export interface Motion {
  readonly loop: boolean
  readonly next?: MotionKey
  readonly expr: ExprKey
  readonly frames: readonly MotionFrame[]
}

export const MOTION = {
  idle: { loop: true, expr: 'idle', frames: [
    { pose: 'stand', dx: 0, dy: 0, ms: 200 },
    { pose: 'stand', dx: 0, dy: -1, ms: 120 },
    { pose: 'stand', dx: 0, dy: -2, ms: 100 },
    { pose: 'stand', dx: 0, dy: -3, ms: 180 },
    { pose: 'stand', dx: 0, dy: -2, ms: 100 },
    { pose: 'stand', dx: 0, dy: -1, ms: 120 },
    { pose: 'stand', dx: 0, dy: 0, ms: 200 },
    { pose: 'stand', dx: 0, dy: 0, ms: 160, expr: 'blink' },
  ] },
  working: { loop: true, expr: 'think', frames: [
    { pose: 'squash', dx: 0, dy: 0, ms: 90 },
    { pose: 'stand', dx: 0, dy: -2, ms: 70 },
    { pose: 'stretch', dx: 0, dy: -3, ms: 110 },
    { pose: 'stand', dx: 0, dy: -2, ms: 70 },
    { pose: 'squash', dx: 0, dy: 0, ms: 90 },
    { pose: 'stand', dx: 0, dy: -1, ms: 70 },
    { pose: 'stretch', dx: 0, dy: -2, ms: 100 },
    { pose: 'stand', dx: 0, dy: -1, ms: 70 },
  ] },
  tool: { loop: true, expr: 'think', frames: [
    { pose: 'lean', dx: 0, dy: 0, ms: 150 },
    { pose: 'lean', dx: 1, dy: -1, ms: 130 },
    { pose: 'lean', dx: 2, dy: 0, ms: 150 },
    { pose: 'lean', dx: 2, dy: 0, ms: 170 },
    { pose: 'lean', dx: 1, dy: -1, ms: 130, flip: true },
    { pose: 'lean', dx: 0, dy: 0, ms: 150, flip: true },
    { pose: 'lean', dx: -1, dy: -1, ms: 130, flip: true },
    { pose: 'lean', dx: -2, dy: 0, ms: 170, flip: true },
    { pose: 'lean', dx: -1, dy: -1, ms: 130 },
  ] },
  blocked: { loop: true, expr: 'conflict', frames: [
    { pose: 'stand', dx: -1, dy: 0, ms: 90 },
    { pose: 'squash', dx: 0, dy: 0, ms: 70, fx: [[14, 6, 's'], [15, 7, 's']] },
    { pose: 'stand', dx: 1, dy: 0, ms: 90 },
    { pose: 'stand', dx: 1, dy: -1, ms: 70, fx: [[1, 6, 's'], [0, 7, 's']] },
    { pose: 'stand', dx: -1, dy: 0, ms: 90 },
    { pose: 'squash', dx: 0, dy: 0, ms: 70, fx: [[14, 6, 's'], [15, 7, 's']] },
    { pose: 'stand', dx: 0, dy: 0, ms: 420 },
  ] },
  done: { loop: false, next: 'idle', expr: 'merge', frames: [
    { pose: 'squash', dx: 0, dy: 0, ms: 110 },
    { pose: 'stretch', dx: 0, dy: -3, ms: 90 },
    { pose: 'stretch', dx: 0, dy: -5, ms: 120, fx: [[2, 3, 'H'], [13, 4, 'H']] },
    { pose: 'stand', dx: 0, dy: -4, ms: 100, fx: [[1, 2, 'H'], [14, 3, 'H'], [7, 0, 'H']] },
    { pose: 'stand', dx: 0, dy: -2, ms: 90, fx: [[2, 1, 'H'], [13, 2, 'H']] },
    { pose: 'squash', dx: 0, dy: 0, ms: 130, fx: [[0, 5, 'H'], [15, 6, 'H']] },
    { pose: 'stand', dx: 0, dy: -1, ms: 90 },
    { pose: 'stand', dx: 0, dy: 0, ms: 300 },
  ] },
  spawn: { loop: false, next: 'idle', expr: 'happy', frames: [
    { pose: 'squash', dx: 0, dy: 0, ms: 140, scale: 1 },
    { pose: 'stretch', dx: 0, dy: 0, ms: 120, scale: 1 },
    { pose: 'squash', dx: 0, dy: 0, ms: 130, scale: 2 },
    { pose: 'stretch', dx: 0, dy: 0, ms: 120, scale: 2 },
    { pose: 'squash', dx: 0, dy: 0, ms: 150, scale: 3 },
    { pose: 'stretch', dx: 0, dy: -1, ms: 130, scale: 3, fx: [[7, 0, 'H']] },
    { pose: 'stand', dx: 0, dy: 0, ms: 360, scale: 3 },
  ] },
  sleepy: { loop: true, expr: 'sleepy', frames: [
    { pose: 'squash', dx: 0, dy: 0, ms: 520 },
    { pose: 'stand', dx: 0, dy: -1, ms: 380, fx: [[13, 4, 'z']] },
    { pose: 'stand', dx: 0, dy: -1, ms: 420, fx: [[13, 3, 'z'], [14, 2, 'z']] },
    { pose: 'squash', dx: 0, dy: 0, ms: 480, fx: [[14, 1, 'z']] },
    { pose: 'squash', dx: 0, dy: 0, ms: 560 },
  ] },
} as const satisfies Record<MotionKey, Motion>

export function motionOf(key: MotionKey): Motion {
  return MOTION[key]
}
