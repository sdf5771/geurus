import type { ExprKey } from '../sprite/expr'
import { motionOf, type FxPixel, type MotionFrame, type MotionKey } from '../sprite/motion'
import type { PoseKey } from '../sprite/pose'
import type { SpriteScale } from '../sprite/raster'

/**
 * MOTION 프레임 테이블 재생기 — 순수 함수. 시간은 호출부가 넘기는 경과(ms)로만 진행한다.
 * 원본 `motion-system.html`의 `tick`과 같은 규칙: 프레임의 `ms`가 차면 다음 프레임,
 * 끝에 닿으면 `loop`면 처음으로, 아니면 `next` 모션으로 전이한다(원본 미리보기는 멈추지만 `next`가 정본 의도).
 */
export interface PlayerState {
  readonly motion: MotionKey
  readonly frameIndex: number
  /** 현재 프레임에서 흐른 시간(ms), 0 ≤ elapsed < frame.ms */
  readonly elapsed: number
}

export function startMotion(motion: MotionKey): PlayerState {
  return { motion, frameIndex: 0, elapsed: 0 }
}

export function frameOf(state: PlayerState): MotionFrame {
  return motionOf(state.motion).frames[state.frameIndex]
}

/** 다음 프레임 전환까지 남은 시간(ms) */
export function msUntilNextFrame(state: PlayerState): number {
  return frameOf(state).ms - state.elapsed
}

export interface AdvanceResult {
  readonly state: PlayerState
  /** 이번 진행에서 끝까지 재생된 1회성 모션(`loop:false`) — 재생 순서대로 */
  readonly finished: readonly MotionKey[]
}

/** 한 번의 진행에서 넘길 수 있는 최대 프레임 수 — 잘못된 dt(Infinity 등)로 멈추지 않게 */
const MAX_STEPS = 10_000

/**
 * `dt`(ms)만큼 진행한다. 큰 dt(유휴 프레임률 하향·창 가림 뒤 복귀)도 프레임 유지 시간대로 건너뛴다.
 * 1회성 모션이 끝나면 `next`로 전이하되, `afterOneShot`이 있으면 그쪽을 우선한다.
 */
export function advancePlayer(
  state: PlayerState,
  dt: number,
  afterOneShot: (finished: MotionKey) => MotionKey = (finished) => motionOf(finished).next ?? finished,
): AdvanceResult {
  const finished: MotionKey[] = []
  if (!(dt > 0)) return { state, finished }

  let { motion, frameIndex, elapsed } = state
  let remaining = dt
  const loopTotal = (key: MotionKey) => motionOf(key).frames.reduce((sum, f) => sum + f.ms, 0)

  for (let step = 0; step < MAX_STEPS; step++) {
    const def = motionOf(motion)
    // 반복 모션은 한 바퀴 이상 남은 시간을 미리 덜어 낸다(결과는 같고 연산만 준다)
    if (def.loop && frameIndex === 0 && elapsed === 0) remaining %= loopTotal(motion)
    const frame = def.frames[frameIndex]
    const left = frame.ms - elapsed
    if (remaining < left) {
      elapsed += remaining
      break
    }
    remaining -= left
    elapsed = 0
    if (frameIndex + 1 < def.frames.length) {
      frameIndex++
    } else if (def.loop) {
      frameIndex = 0
    } else {
      finished.push(motion)
      motion = afterOneShot(motion)
      frameIndex = 0
    }
  }
  return { state: { motion, frameIndex, elapsed }, finished }
}

/** fx 없음 — 같은 참조를 써서 프레임 비교가 참조 동일성으로 끝나게 한다 */
export const NO_FX: readonly FxPixel[] = []

/** 화면에 그릴 프레임 — 모션 기본값을 채우고 표시 배율까지 정한 결과 */
export interface ResolvedFrame {
  readonly pose: PoseKey
  readonly expr: ExprKey
  /** 스프라이트 픽셀 정수 */
  readonly dx: number
  readonly dy: number
  readonly fx: readonly FxPixel[]
  /** 표시 배율(정수, 굽힌 아틀라스 중 하나) */
  readonly scale: SpriteScale
  readonly flip: boolean
}

/**
 * 프레임 → 그릴 값. `scale`은 프레임이 정한 정수 배율(spawn의 ×1→×2→×3)을 **그대로** 쓰고,
 * 없으면 무대 기본 배율이다. dx·dy는 그 배율의 스프라이트 픽셀 단위(정수 스냅).
 */
export function resolveFrame(state: PlayerState, baseScale: SpriteScale): ResolvedFrame {
  const frame = frameOf(state)
  return {
    pose: frame.pose,
    expr: frame.expr ?? motionOf(state.motion).expr,
    dx: frame.dx,
    dy: frame.dy,
    fx: frame.fx ?? NO_FX,
    scale: frame.scale ?? baseScale,
    flip: frame.flip ?? false,
  }
}

/**
 * 동작 줄이기(prefers-reduced-motion) 정지 프레임의 포즈 — 정본 3-6 표의 「포즈 + 표정」 열.
 * tool만 `lean`, 나머지는 `stand`(done·spawn의 squash→stretch는 움직임이라 정지 시 기준 자세).
 */
const STILL_POSE: Readonly<Record<MotionKey, PoseKey>> = {
  idle: 'stand',
  working: 'stand',
  tool: 'lean',
  blocked: 'stand',
  done: 'stand',
  spawn: 'stand',
  sleepy: 'stand',
}

/** 정지 포즈 + 표정만. 이동(dx·dy)·튕김(배율 변화)·fx·반전 없음 */
export function stillFrame(motion: MotionKey, baseScale: SpriteScale): ResolvedFrame {
  return {
    pose: STILL_POSE[motion],
    expr: motionOf(motion).expr,
    dx: 0,
    dy: 0,
    fx: NO_FX,
    scale: baseScale,
    flip: false,
  }
}
