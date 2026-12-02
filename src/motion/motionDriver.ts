import type { ExprKey } from '../sprite/expr'
import { motionOf, type MotionKey } from '../sprite/motion'
import type { PoseKey } from '../sprite/pose'
import type { SpriteScale } from '../sprite/raster'
import {
  NO_FX,
  advancePlayer,
  msUntilNextFrame,
  resolveFrame,
  startMotion,
  stillFrame,
  type PlayerState,
  type ResolvedFrame,
} from './player'

/** 재생 대상 — MOTION 모션 하나, 또는 모션이 없는 정지 포즈(crashed 등) */
export type MotionTarget =
  | { readonly kind: 'motion'; readonly key: MotionKey }
  | { readonly kind: 'still'; readonly pose: PoseKey; readonly expr: ExprKey }

/**
 * 유휴(idle·sleepy) 모션의 최소 프레임 간격 — 정본 3-4 「전부 유휴면 프레임률을 초당 2~4로 낮춘다」의 상한(초당 4).
 * idle 원본 프레임은 100~200ms라 이 간격에서는 일부 프레임을 건너뛴다(누적 시간은 보존).
 */
export const IDLE_FRAME_INTERVAL_MS = 250

const IDLE_MOTIONS: ReadonlySet<MotionKey> = new Set(['idle', 'sleepy'])

export function isIdleMotion(key: MotionKey): boolean {
  return IDLE_MOTIONS.has(key)
}

/** 다음 깨어날 때까지의 지연(ms). 프레임이 바뀌는 시점에만 깨어나고(rAF 폴링 없음), 유휴면 간격을 넓힌다 */
export function nextWakeDelay(state: PlayerState): number {
  const untilFrame = msUntilNextFrame(state)
  return isIdleMotion(state.motion) ? Math.max(untilFrame, IDLE_FRAME_INTERVAL_MS) : untilFrame
}

export interface MotionDriverOptions {
  readonly baseScale: SpriteScale
  /** 그릴 프레임이 바뀔 때마다 호출. 같은 프레임이면 부르지 않는다 */
  readonly render: (frame: ResolvedFrame) => void
  /** 1회성 모션(spawn·done)이 끝났을 때. 이 안에서 `show`를 불러도 된다 */
  readonly onFinished?: (key: MotionKey) => void
  readonly now?: () => number
  readonly setTimer?: (callback: () => void, ms: number) => unknown
  readonly clearTimer?: (handle: unknown) => void
}

export interface MotionDriver {
  /**
   * 대상을 바꾼다. 같은 대상이면 아무것도 하지 않는다(재시작 없음).
   * 1회성 모션은 즉시 시작한다. 반복 모션·정지 포즈는 1회성 모션이 재생 중이면 그 뒤로 미룬다.
   */
  show(target: MotionTarget): void
  /** 동작 줄이기. 켜면 정지 포즈 + 표정만 그리고 프레임 타이머를 멈춘다 */
  setReducedMotion(isReduced: boolean): void
  dispose(): void
}

function sameTarget(a: MotionTarget | null, b: MotionTarget): boolean {
  if (!a || a.kind !== b.kind) return false
  if (a.kind === 'motion' && b.kind === 'motion') return a.key === b.key
  if (a.kind === 'still' && b.kind === 'still') return a.pose === b.pose && a.expr === b.expr
  return false
}

function sameFrame(a: ResolvedFrame | null, b: ResolvedFrame): boolean {
  if (!a) return false
  return (
    a.pose === b.pose &&
    a.expr === b.expr &&
    a.dx === b.dx &&
    a.dy === b.dy &&
    a.fx === b.fx &&
    a.scale === b.scale &&
    a.flip === b.flip
  )
}

function oneShotTotal(key: MotionKey): number {
  return motionOf(key).frames.reduce((sum, f) => sum + f.ms, 0)
}

function isOneShot(target: MotionTarget): target is { kind: 'motion'; key: MotionKey } {
  return target.kind === 'motion' && !motionOf(target.key).loop
}

export function createMotionDriver(options: MotionDriverOptions): MotionDriver {
  const now = options.now ?? (() => performance.now())
  const setTimer = options.setTimer ?? ((callback: () => void, ms: number) => setTimeout(callback, ms))
  const clearTimer = options.clearTimer ?? ((handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>))
  const { baseScale } = options

  /** 지금 재생 중인 것 */
  let current: MotionTarget | null = null
  /** 1회성 모션 뒤에 재생할 것(마지막 요청) */
  let queued: MotionTarget | null = null
  let player: PlayerState | null = null
  let lastTick = 0
  /** 현재 대상을 시작한 시각 — 동작 줄이기 중 1회성 모션의 끝 시각 계산용 */
  let startedAt = 0
  let lastFrame: ResolvedFrame | null = null
  let timer: unknown = null
  let isReduced = false
  let isDisposed = false

  const cancelTimer = () => {
    if (timer !== null) clearTimer(timer)
    timer = null
  }

  const schedule = (ms: number) => {
    cancelTimer()
    timer = setTimer(tick, Math.max(0, ms))
  }

  const draw = (frame: ResolvedFrame) => {
    if (sameFrame(lastFrame, frame)) return
    lastFrame = frame
    options.render(frame)
  }

  const frameNow = (): ResolvedFrame => {
    if (!current) return stillFrame('idle', baseScale)
    if (current.kind === 'still') {
      return { pose: current.pose, expr: current.expr, dx: 0, dy: 0, fx: NO_FX, scale: baseScale, flip: false }
    }
    if (isReduced || !player) return stillFrame(current.key, baseScale)
    return resolveFrame(player, baseScale)
  }

  /** 대상을 처음부터 시작한다 */
  const begin = (target: MotionTarget) => {
    current = target
    lastTick = now()
    startedAt = lastTick
    player = target.kind === 'motion' ? startMotion(target.key) : null
    draw(frameNow())
    plan()
  }

  /** 다음 깨어날 시점을 잡는다 */
  const plan = () => {
    cancelTimer()
    if (isDisposed || !current || current.kind === 'still' || !player) return
    if (isReduced) {
      // 정지 화면이지만 1회성 모션의 「끝남」은 같은 시간 뒤에 알린다(확인 처리·후속 상태 전이 유지)
      if (isOneShot(current)) {
        schedule(oneShotTotal(current.key) - (now() - startedAt))
      }
      return
    }
    schedule(nextWakeDelay(player))
  }

  const finishOneShot = (key: MotionKey) => {
    const after = queued ?? { kind: 'motion', key: motionOf(key).next ?? key }
    queued = null
    begin(after)
    options.onFinished?.(key)
  }

  function tick() {
    // 타이머로 불렸든 직접 불렸든 대기 중인 타이머를 하나도 남기지 않는다(타이머 사슬이 둘이 되지 않게)
    cancelTimer()
    if (isDisposed || !current || current.kind === 'still' || !player) return
    const t = now()
    if (isReduced) {
      if (isOneShot(current)) finishOneShot(current.key)
      return
    }
    const oneShotKey = isOneShot(current) ? current.key : null
    const { state, finished } = advancePlayer(player, t - lastTick, () => oneShotKey ?? player!.motion)
    lastTick = t
    if (oneShotKey && finished.includes(oneShotKey)) {
      // 남은 시간은 버리고 후속 대상을 처음부터 — 늦게 깨어나도 다음 모션의 첫 프레임을 건너뛰지 않는다
      finishOneShot(oneShotKey)
      return
    }
    player = state
    draw(frameNow())
    plan()
  }

  return {
    show(target) {
      if (isDisposed) return
      if (current && isOneShot(current) && !isOneShot(target)) {
        if (sameTarget(current, target)) return
        queued = target
        return
      }
      if (sameTarget(current, target)) {
        queued = null
        return
      }
      queued = null
      begin(target)
    },
    setReducedMotion(next) {
      if (isDisposed || next === isReduced) return
      isReduced = next
      if (!current) return
      if (!isReduced && player && isOneShot(current)) {
        // 정지 → 재생: 1회성은 시작부터 흐른 시간만큼 진행한 자리에서 이어 간다(끝났으면 후속으로)
        player = startMotion(current.key)
        lastTick = startedAt
        tick()
        return
      }
      if (!isReduced && player) {
        player = startMotion(player.motion)
        lastTick = now()
      }
      draw(frameNow())
      plan()
    },
    dispose() {
      isDisposed = true
      cancelTimer()
    },
  }
}
