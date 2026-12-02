import { useEffect, useRef } from 'react'
import { agentSnapshotStore } from '../agents/agentSnapshotStore'
import { parseForcedState } from '../motion/director'
import type { AtlasSet } from '../sprite/atlas'
import { createIgnoreMouseSender } from './ignoreMouseBridge'
import { mountMotionStage } from './motionStage'

/** 앱 시작 시 그루가 땅에서 자라나는 spawn을 한 번 재생 */
const SHOULD_SPAWN_ON_START = true

/** dev 전용 상태 강제 토글: `VITE_GEURUS_FORCE_STATE=blocked npm run dev` (빌드에서는 항상 null) */
const FORCED_STATE = import.meta.env.DEV ? parseForcedState(import.meta.env.VITE_GEURUS_FORCE_STATE) : null

const REDUCED_MOTION_QUERY = '(prefers-reduced-motion: reduce)'

/** 페이지당 하나 — 브리지 부재 경고가 StrictMode 이중 마운트에도 한 번만 뜨게 모듈 범위에 둔다 */
const sendIgnoreMouse = createIgnoreMouseSender(
  () => window.geurus,
  () => {
    if (import.meta.env.DEV) {
      console.warn('[geurus] window.geurus is missing (preload not loaded?) — click-through IPC disabled')
    }
  },
)

interface OverlayStageProps {
  atlases: AtlasSet
  dpr: number
}

export function OverlayStage({ atlases, dpr }: OverlayStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    // backing store = CSS 크기 × dpr. 아틀라스가 이미 scale×dpr로 구워져 있어 1:1 blit만 한다.
    canvas.width = Math.round(canvas.clientWidth * dpr)
    canvas.height = Math.round(canvas.clientHeight * dpr)
    ctx.imageSmoothingEnabled = false

    return mountMotionStage({
      ctx,
      width: canvas.width,
      height: canvas.height,
      atlases,
      dpr,
      store: agentSnapshotStore,
      setIgnoreMouse: sendIgnoreMouse,
      pointerTarget: window,
      leaveTarget: document.documentElement,
      reducedMotion: window.matchMedia?.(REDUCED_MOTION_QUERY) ?? null,
      forcedState: FORCED_STATE,
      shouldSpawnOnStart: SHOULD_SPAWN_ON_START,
      onGeuruClick: import.meta.env.DEV
        ? (x, y) => console.debug('[geurus] geuru click captured', x, y)
        : undefined,
    })
  }, [atlases, dpr])

  return <canvas ref={canvasRef} className="overlay-stage" />
}
