import { useEffect, useRef } from 'react'
import hqMasterUrl from '../../experiments/hq-sprite-poc/master/neutral-48x52.png?url'
import { isInsideRect } from '../sprite/hitbox'
import { createHitTracker } from './hitTracker'
import { hqOpaqueBounds, hqPlacement, paintHqPixels } from './hqPreview'
import { createIgnoreMouseSender } from './ignoreMouseBridge'

const sendIgnoreMouse = createIgnoreMouseSender(
  () => window.geurus,
  () => {
    if (import.meta.env.DEV) {
      console.warn('[geurus] window.geurus is missing (preload not loaded?) — click-through IPC disabled')
    }
  },
)

interface HqPreviewStageProps {
  dpr: number
}

/** 격리된 정지 HQ 비교 모드. 기존 아틀라스와 제품 기본 표시에는 영향을 주지 않는다. */
export function HqPreviewStage({ dpr }: HqPreviewStageProps) {
  const canvasRef = useRef<HTMLCanvasElement>(null)

  useEffect(() => {
    const canvas = canvasRef.current
    if (!canvas) return
    const ctx = canvas.getContext('2d')
    if (!ctx) return

    canvas.width = Math.round(canvas.clientWidth * dpr)
    canvas.height = Math.round(canvas.clientHeight * dpr)
    ctx.imageSmoothingEnabled = false

    const tracker = createHitTracker(sendIgnoreMouse)
    tracker.sync()
    let isCancelled = false
    let removeListeners = () => {}
    const image = new Image()

    image.onload = () => {
      if (isCancelled) return
      if (image.naturalWidth !== 48 || image.naturalHeight !== 52) {
        console.error('[geurus] HQ preview master size mismatch')
        return
      }

      const source = document.createElement('canvas')
      source.width = image.naturalWidth
      source.height = image.naturalHeight
      const sourceCtx = source.getContext('2d', { willReadFrequently: true })
      if (!sourceCtx) return
      sourceCtx.drawImage(image, 0, 0)
      const pixels = sourceCtx.getImageData(0, 0, source.width, source.height)
      let bounds
      try {
        bounds = hqOpaqueBounds(pixels)
      } catch (error) {
        console.error('[geurus] HQ preview master is not binary alpha', error)
        return
      }
      const placement = hqPlacement(canvas.width, canvas.height, source.width, source.height, bounds, dpr)

      ctx.clearRect(0, 0, canvas.width, canvas.height)
      paintHqPixels(ctx, pixels, placement)

      const handleMouseMove = (event: MouseEvent) => {
        tracker.update(isInsideRect(placement.hitRect, event.clientX, event.clientY))
      }
      const handleMouseLeave = () => tracker.leave()
      const handleClick = (event: MouseEvent) => {
        if (import.meta.env.DEV && isInsideRect(placement.hitRect, event.clientX, event.clientY)) {
          console.debug('[geurus] HQ geuru click captured', event.clientX, event.clientY)
        }
      }

      const root = document.documentElement
      window.addEventListener('mousemove', handleMouseMove)
      root.addEventListener('mouseleave', handleMouseLeave)
      window.addEventListener('click', handleClick)
      removeListeners = () => {
        window.removeEventListener('mousemove', handleMouseMove)
        root.removeEventListener('mouseleave', handleMouseLeave)
        window.removeEventListener('click', handleClick)
      }
    }
    image.onerror = () => console.error('[geurus] HQ preview master failed to load')
    image.src = hqMasterUrl

    return () => {
      isCancelled = true
      image.onload = null
      image.onerror = null
      removeListeners()
      tracker.leave()
    }
  }, [dpr])

  return <canvas ref={canvasRef} className="overlay-stage" />
}
