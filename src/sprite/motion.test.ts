import { describe, expect, it } from 'vitest'
import { MOTION_ORIGINAL } from './__fixtures__/sprite.original'
import { EXPR_KEYS } from './expr'
import { MOTION, MOTION_KEYS } from './motion'
import { isPalKey } from './palette'
import { POSE_KEYS } from './pose'
import { SPRITE_SCALES } from './raster'

describe('MOTION — 원본(motion-system.html) 그대로 이식', () => {
  it('원본 스냅샷과 키 순서·프레임까지 같다', () => {
    // toStrictEqual: undefined 필드·키 누락까지 구분한다
    expect(JSON.parse(JSON.stringify(MOTION))).toStrictEqual(MOTION_ORIGINAL)
    expect(Object.keys(MOTION)).toEqual(Object.keys(MOTION_ORIGINAL as object))
    expect([...MOTION_KEYS]).toEqual(Object.keys(MOTION))
  })

  it('모든 포즈·표정·fx 색·배율이 이식된 데이터 안에 있다', () => {
    for (const key of MOTION_KEYS) {
      const motion = MOTION[key]
      expect(EXPR_KEYS).toContain(motion.expr)
      for (const frame of motion.frames) {
        expect(POSE_KEYS).toContain(frame.pose)
        if ('expr' in frame) expect(EXPR_KEYS).toContain(frame.expr)
        if ('scale' in frame) expect(SPRITE_SCALES).toContain(frame.scale)
        for (const [x, y, k] of 'fx' in frame ? frame.fx : []) {
          expect(Number.isInteger(x) && Number.isInteger(y)).toBe(true)
          expect(isPalKey(k)).toBe(true)
        }
        expect(Number.isInteger(frame.dx) && Number.isInteger(frame.dy)).toBe(true)
        expect(frame.ms).toBeGreaterThan(0)
      }
    }
  })

  it('zzz(z)는 sleepy 모션에만 나온다', () => {
    for (const key of MOTION_KEYS) {
      const hasZ = MOTION[key].frames.some((f) => ('fx' in f ? f.fx : []).some(([, , k]) => k === 'z'))
      expect(hasZ).toBe(key === 'sleepy')
    }
  })
})
