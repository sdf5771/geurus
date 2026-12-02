import type { StoreApi } from 'zustand/vanilla'
import type { AgentSnapshotState } from '../agents/agentSnapshotStore'
import { createGeuruDirector } from '../motion/director'
import type { DisplayState } from '../motion/displayState'
import { createMotionDriver } from '../motion/motionDriver'
import type { AtlasSet } from '../sprite/atlas'
import { isInsideRect, type Rect } from '../sprite/hitbox'
import { pixelScaleFor, type SpriteScale } from '../sprite/raster'
import { createHitTracker } from './hitTracker'
import { drawPlacedFrame, placeFrame, placedHitRect, type StageContext } from './motionRender'
import { stageAnchor } from './placement'

/** 무대 기본 배율 — GARDEN idle 배율 ×2. spawn 프레임만 자기 배율(×1→×2→×3)을 쓴다 */
export const STAGE_SCALE: SpriteScale = 2

/** 포인터 좌표만 쓰는 최소 이벤트 */
type PointerLike = Pick<MouseEvent, 'clientX' | 'clientY'>

export interface MotionStageDeps {
  readonly ctx: StageContext & Pick<CanvasRenderingContext2D, 'clearRect'>
  /** 기기 픽셀 크기(backing store) */
  readonly width: number
  readonly height: number
  readonly atlases: AtlasSet
  readonly dpr: number
  readonly store: Pick<StoreApi<AgentSnapshotState>, 'getState' | 'subscribe'>
  /** 클릭 통과 전송(`true` = 통과) */
  readonly setIgnoreMouse: (ignore: boolean) => void
  /** mousemove·click을 받는 대상(window) */
  readonly pointerTarget: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
  /** mouseleave를 받는 대상(documentElement) */
  readonly leaveTarget: Pick<EventTarget, 'addEventListener' | 'removeEventListener'>
  /** `(prefers-reduced-motion: reduce)` 미디어 쿼리. 없으면 동작 줄이기 꺼짐 */
  readonly reducedMotion?: Pick<MediaQueryList, 'matches' | 'addEventListener' | 'removeEventListener'> | null
  readonly forcedState?: DisplayState | null
  readonly shouldSpawnOnStart?: boolean
  readonly onGeuruClick?: (x: number, y: number) => void
  readonly now?: () => number
}

/**
 * 오버레이 무대 연결 — 스토어 → 디렉터 → 드라이버 → 그리기·히트박스 → 클릭 통과.
 * 반환 함수로 모든 구독·타이머·리스너를 해제하고, 커서가 안에 있었으면 클릭 통과로 되돌린다.
 */
export function mountMotionStage(deps: MotionStageDeps): () => void {
  const { ctx, width, height, atlases, dpr } = deps

  // 발밑 앵커는 무대 기본 배율로 한 번만 정한다 — 프레임 배율이 바뀌어도(spawn) 발이 튀지 않는다
  const anchor = stageAnchor(width, height, pixelScaleFor(STAGE_SCALE, dpr))

  const tracker = createHitTracker(deps.setIgnoreMouse)
  // 재로드 등으로 main 상태가 트래커의 "밖" 가정과 어긋날 수 있어 마운트 시 클릭 통과로 맞춘다
  tracker.sync()

  // 히트박스 = 지금 그려진 프레임의 불투명 픽셀 bounding box. 그릴 때마다 갱신한다
  let hitRect: Rect | null = null
  /** 마지막 커서 위치(CSS). 커서가 가만히 있어도 그루가 움직이면 히트 여부를 다시 판정한다 */
  let pointer: { x: number; y: number } | null = null

  const driver = createMotionDriver({
    baseScale: STAGE_SCALE,
    now: deps.now,
    render: (frame) => {
      const placed = placeFrame(frame, anchor, atlases)
      if (!placed) return
      ctx.clearRect(0, 0, width, height)
      drawPlacedFrame(ctx, placed)
      hitRect = placedHitRect(placed, dpr)
      if (pointer) tracker.update(isInsideRect(hitRect, pointer.x, pointer.y))
    },
    onFinished: (key) => director.handleFinished(key),
  })

  // spawn 첫 프레임보다 먼저 맞춰 두어, 동작 줄이기면 처음부터 정지 프레임만 그린다
  const reducedMotion = deps.reducedMotion ?? null
  driver.setReducedMotion(reducedMotion?.matches ?? false)
  const handleReducedMotion = (event: Event) => driver.setReducedMotion((event as MediaQueryListEvent).matches)
  reducedMotion?.addEventListener('change', handleReducedMotion)

  const director = createGeuruDirector({
    show: (target) => driver.show(target),
    now: deps.now,
    forcedState: deps.forcedState ?? null,
    shouldSpawnOnStart: deps.shouldSpawnOnStart ?? false,
  })
  director.update(deps.store.getState())
  const unsubscribe = deps.store.subscribe((snapshot) => director.update(snapshot))

  const handleMouseMove = (event: Event) => {
    const { clientX, clientY } = event as unknown as PointerLike
    pointer = { x: clientX, y: clientY }
    tracker.update(isInsideRect(hitRect, clientX, clientY))
  }
  const handleMouseLeave = () => {
    pointer = null
    tracker.leave()
  }
  const handleClick = (event: Event) => {
    const { clientX, clientY } = event as unknown as PointerLike
    if (isInsideRect(hitRect, clientX, clientY)) deps.onGeuruClick?.(clientX, clientY)
  }

  deps.pointerTarget.addEventListener('mousemove', handleMouseMove)
  deps.leaveTarget.addEventListener('mouseleave', handleMouseLeave)
  deps.pointerTarget.addEventListener('click', handleClick)
  return () => {
    unsubscribe()
    director.dispose()
    driver.dispose()
    reducedMotion?.removeEventListener('change', handleReducedMotion)
    deps.pointerTarget.removeEventListener('mousemove', handleMouseMove)
    deps.leaveTarget.removeEventListener('mouseleave', handleMouseLeave)
    deps.pointerTarget.removeEventListener('click', handleClick)
    tracker.leave()
  }
}
