# M3 모션 시스템 코드 리뷰 — PR #6

**대상**: PR #6 `feat/m3-motion` (base `feat/electron44-m2-data-layer`, 스택 PR) · 커밋 e4a8dd1..b29e457
**리뷰 범위**: `src/sprite/motion.ts`, `src/motion/{player,motionDriver,displayState,director}.ts`, `src/overlay/{motionRender,motionStage,OverlayStage}.ts(x)`, `src/overlay/__testing__/softCanvas.ts`, 각 테스트, `scripts/snapshot-sprite-original.mjs`, fixture, `agent-log/product.md`
**Figma 명세**: 없음 — 디자인 검토 미포함 (원본 `docs/design/motion-system.html` 대조로 대체)
**방법**: 읽기 전용. diff·소스 정독 + 스크래치 패드에서 esbuild 번들로 디렉터 재현 1건. 테스트·빌드는 다시 돌리지 않음(qa가 같은 체크아웃 사용 중). `dist/`는 13:22 빌드본을 grep만 함

---

## Blocker

### B1. 첫 스냅샷 경합으로 과거 비정상 종료가 「미확인 crashed」가 되어 앱이 끝날 때까지 풀리지 않음
- `src/motion/director.ts:83`, `src/motion/displayState.ts:128` — 기준선은 「revision ≥ 0인 첫 스냅샷」에서 잡는다
- 그런데 main은 스캔을 마치기 전에 **revision 0, agents []** 자리표시자를 보낸다
  - `electron/agentMonitor.ts:48` 초기값 `{ revision: 0, agents: [] }`
  - `electron/main.ts:125-127` 렌더러가 구독하면 `agentMonitor.current()`로 바로 답한다
  - `electron/main.ts:143-145` 창을 먼저 만든 뒤 `agentMonitor.start()`를 부르고, 스캔은 chokidar `ready` → `discoverAll` → `processPending` 뒤에 끝난다
  - `agentMonitor.ts:184-190` 접근 오류 같은 issue가 있으면 `discoverAll`이 **agents가 빈 채로** revision 1을 먼저 publish한다. 세션 스캔은 그다음 `processPending`에서 한다
- 그래서 렌더러가 스캔보다 먼저 뜨면(기록이 많은 사용자일수록 흔하다) 기준선이 빈 집합이 된다. 그다음 전체 스캔에 들어 있는 **과거 종료 에이전트가 전부 「새로 종료됨」으로 잡힌다**
  - 과거 `completed`는 시작하자마자 done을 1회 재생한다(오탐)
  - 과거 `abnormal`이 하나라도 있으면 **crashed 정지 포즈에 고정된다**. `CRASHED_UNCONFIRMED_HOLD_MS = null`이고 확인 UI도 없어 재시작 전까지 풀리지 않는다. 재시작해도 같은 경합을 다시 탄다
- 재현(스크래치, 제품 코드 무수정): `update({rev:-1,[]})` → `update({rev:0,[]})` → `update({rev:1,[old completed, old abnormal]})` → `state === 'crashed'`
- 테스트 `director.test.ts:50-56`은 −1에서 곧바로 「완전한」 revision 1로 가는 경우만 다룬다. 실제 main 순서(0 자리표시자, issue만 담은 빈 publish)는 다루지 않는다
  > 수정 방향(backend + frontend): `AgentSnapshotMessage`에 「첫 전체 스캔 완료」 신호(예: `isInitialScanComplete: boolean`)를 넣고, 디렉터는 그 값이 true인 첫 스냅샷에서만 기준선을 잡는다. 렌더러에서 「revision 0 무시」만으로는 막을 수 없다(issue만 담은 빈 revision 1 경로가 남는다). IPC 계약 변경이므로 `agent-log/interfaces.md`에 기록하고, main 순서 그대로 재현하는 회귀 테스트(0 빈 스냅샷 → issue만 있는 빈 스냅샷 → 전체 스냅샷)를 추가한다. 담당: **backend**(신호) · **frontend**(디렉터)

---

## Major

### M1. `CRASHED_UNCONFIRMED_HOLD_MS = null`이 미정 값 가운데 안전하지 않은 쪽의 기본값
- `src/motion/displayState.ts:43`. `SLEEPY_AFTER_IDLE_MS = null`은 「아무것도 하지 않음」이라 안전하다. crashed hold의 null은 반대로 **영구 고정**이다
- 정본 3-3에 따라 `completed`가 아니면 전부 `abnormal`이다(블랙리스트). 사용자가 서브에이전트를 취소·중단하는 흔한 경우도 여기에 들어갈 가능성이 높다. 그러면 B1이 고쳐져도 **실행 중 취소 한 번에 그루가 남은 세션 내내 crashed**가 되고 working·done이 전부 가려진다. 확인 UI는 M4다
  > 수정 방향: 머지 전에 PM이 사용자 결정을 받는다. 결정 전까지 쓸 임시값은 유한한 값(예: done 길이 몇 배 또는 수십 초)으로 둔다. 임의 결정을 피하려는 의도는 맞지만, 「결정 대기」의 기본값은 되돌리기 쉬운 쪽이어야 한다. 담당: **product-planner** 결정 → **frontend** 반영

### M2. 끊긴 옛 에이전트(`unknown`·`async_launched`)가 그루를 계속 working으로 만든다
- `src/motion/displayState.ts:74-75`. 최근성·생존 신호가 없어 결과 레코드 없이 끊긴 과거 세션 에이전트가 영원히 「실행 중」으로 분류된다. Ctrl+C로 끊었거나 알림을 놓친 경우다. 실사용 데이터에서는 idle에 거의 도달하지 못할 수 있다
- `agent-log/product.md` 함정에 기록돼 있어 숨은 결함은 아니다. 다만 M3의 사용자 체감(idle·sleepy·done이 보이는가)을 직접 무너뜨리므로 「알려진 한계」로만 두고 머지하기는 어렵다
  > 수정 방향: backend가 최근성(transcript mtime, 세션 활성 여부) 필드나 「stale」 판정을 내고 디렉터가 오래된 비종료 에이전트를 표시에서 뺀다. 이번 PR 범위가 아니면 M4 전 선행 과제로 못박고 수동 QA에서 실데이터 체감을 확인한다. 담당: **backend** → **frontend**

---

## Minor

- `src/motion/motionDriver.ts:189-192` — 1회성(spawn 약 1.15s, done 약 1.03s)이 재생 중이면 crashed·blocked처럼 **우선순위가 더 높은 반복·정지 대상도 끝날 때까지 미뤄진다**. 정본 3-6 우선순위와 꼭 충돌하지는 않지만 의도라면 주석과 product 기록에 명시하고, 아니라면 「상위 우선순위는 즉시 끊음」으로 바꾼다
- `src/motion/motionDriver.ts:157-162` — `finishOneShot`이 `begin(next)`(idle 렌더) 뒤에 `onFinished`를 부른다. 디렉터가 같은 tick에 다른 대상(working)을 다시 begin하므로 **같은 tick에 render가 두 번** 일어나고, 커서가 히트박스 경계에 있으면 클릭 통과 IPC가 in→out→in으로 두 번 오간다. 화면 깜빡임은 없지만 낭비다. `onFinished`를 먼저 부르고, 그 안에서 show가 없으면 그때 next로 가는 순서를 권장한다
- `src/overlay/motionStage.ts:60-71` — 드라이버의 `onFinished`가 아래에서 선언되는 `director`를 참조한다(TDZ). 지금은 생성 중 동기 finish가 없어 안전하지만, 배선 순서가 바뀌면 ReferenceError가 난다. `let director: GeuruDirector | null`과 옵셔널 호출 또는 생성 순서 정리를 권장한다
- `src/overlay/motionStage.ts:69` — 커서가 정지해 있어도 프레임마다 재판정하는 것은 맞는 설계다. IPC는 hitTracker가 경계를 넘을 때만 보내므로 과도한 왕복은 없다. 다만 tool(±2px 이동 + flip)·blocked 흔들림에서 커서가 경계에 있으면 초당 최대 약 7회 토글한다. 누른 채로 그루가 빠져나가면 mouseup이 뒤 앱으로 가는 문제도 있다(M4 몸통 드래그에서 문제가 된다). 버튼이 눌려 있는 동안 통과 전환을 보류하거나 1px 히스테리시스를 M4 전에 검토한다
- `src/motion/displayState.ts:120-122` — `confirmed`·`terminalSince`가 사라진 에이전트를 정리하지 않아 장시간 실행 시 단조 증가한다(키 문자열 수준이라 실영향은 작다). update 때 현재 agents에 없는 키를 지운다
- `src/motion/director.ts:115-117` — done 1회 재생이 끝나면 그 시점의 미확인 completed를 **전부** 확인 처리한다. done 재생 막바지에 끝난 다른 에이전트도 함께 확인돼 그 에이전트의 done은 사실상 보이지 않는다. 단일 그루 단계에선 수용할 만하니 product 기록에 남긴다
- 정본 3-6 idle은 「기본 bob (2.6s) + 랜덤 blink」인데 원본 MOTION idle은 1.18s 한 바퀴에 blink 고정 위치다. 구현은 원본을 따랐다(지시상 옳다). 여기에 idle 4fps 하향까지 겹쳐 정점 체류(ease-in-out 의도)와 blink 길이가 달라진다. 정본·원본 불일치를 `agent-log/design.md`에 기록하고 vision이 실화면 체감을 확인한다
- dpr 1.5에서 spawn 배율이 ×1/×2/×3 → 기기 px 2/3/5가 된다(`pixelScaleFor` 반올림). 정수라 스냅 위반은 아니지만 「1→2→3 성장」 비율이 아니다. `motionRender.test.ts:108-113` 폭 비율 검사는 dpr 2에서만 한다. 의도된 한계라면 기록만 한다
- `agent-log/product.md` 3단계 표에 적힌 커밋 해시(`916df3a`·`7b3d08b`·`302cc07`·`7d0e9f1`)가 실제 브랜치 커밋(e4a8dd1·fc16356·b6c0304·e7289ff·b29e457)과 다르다(리베이스 전 값으로 보임)
- `agent-log/architecture.md` 렌더러 표·「⚠️ 3단계 전 검토: stageAnchor」 항목이 M3 반영 없이 남아 있다. product.md는 Nit-1을 해소했다고 적었으므로 architecture.md도 맞춘다

## Nit

- `src/overlay/__testing__/softCanvas.ts:32-35` `translate`가 정수 검사를 하지 않는다. 비정수 translate는 이후 `set()`에서 소수 인덱스로 조용히 흘러 픽셀이 사라질 뿐 예외가 나지 않는다. 「픽셀 스냅 위반은 예외」라는 도구의 약속에 구멍이 있다. `clearRect`(59)와 비문자열 `fillStyle`(55, 조용히 투명)도 마찬가지다
- softCanvas는 `imageSmoothingEnabled`를 모델링하지 않는다. smoothing 누락은 테스트로 잡히지 않는다. 지금은 1:1 blit·정수 거울상이라 실영향은 없지만, 도구 주석에 「smoothing은 검증 범위 밖」을 적어 둔다
- `src/overlay/motionRender.test.ts:62` `box.bottom <= canvas.height`는 바닥이 잘려도 통과한다(잘리면 정확히 같아진다). `<`로 바꾸거나 기대 바닥(anchor.y)과 같은지 단언한다
- `src/overlay/motionStage.ts:64-65` `placeFrame`이 null이면 드라이버의 `lastFrame`은 갱신된 채 hitRect만 옛 값으로 남는다. 아틀라스 3종이 항상 구워져 실발생은 없다. dev 경고 정도를 권장한다
- `motionDriver.ts:194-196` 1회성 재생 중 같은 1회성을 다시 show하면 큐에 든 반복 대상이 지워진다. 디렉터가 끝남 알림 때 재평가하므로 실해는 없다

---

## 중점 항목별 판단

1. **히트박스 = 그려진 픽셀**: 충족. `motionRender.test.ts:46-64`가 7모션 전 프레임 × dpr 1/2/1.5에서 「SoftCanvas에 실제로 그린 불투명 bbox」와 `placedHitRect`가 정확히 같음을 단언한다. 소스 값을 되읽는 공허한 단언이 아니다. dx/dy·scale·flip(`flipX = 15−x`, 셀 26=16+2·5 대칭이라 `translate(cellX+w)·scale(-1,1)`과 일치)·fx 모두 같은 `PlacedFrame`에서 나온다. 클릭 통과 IPC는 경계를 넘을 때만 간다(Minor 토글 빈도 참고). **복구 설계 회귀 없음**: 마운트 `tracker.sync()`(motionStage.ts:53), 해제 시 `tracker.leave()`(114) 유지, main 쪽 무변경
2. **타이머·구독 누수**: 없음. 해제 순서는 unsubscribe → director.dispose → driver.dispose → 리스너 제거. `tick`·`schedule`이 매번 cancel해서 타이머 사슬이 하나로 유지된다(`motionDriver.test.ts:134`, `motionStage.test.ts:100` `getTimerCount()===0`). StrictMode 이중 마운트도 마운트마다 독립 인스턴스이고 store reset(-1)은 기준선을 건드리지 않는다. setTimeout 드라이버는 `now()` 차분으로 진행해 지연·절전 복귀에 강하다(`MAX_STEPS`, loop 나머지 연산). 유휴 하향은 `nextWakeDelay`로 깨어남 자체를 줄인다
3. **표시 상태·미확인**: B1·M1·M2 참고. 우선순위·tool 동순위 처리·done 확인 흐름 자체는 정확하다
4. **픽셀 스냅**: 위반 없음. 앵커(`Math.floor`)·셀 원점·dx·dy·fx가 전부 정수 × 정수다. 반전은 정수 거울상이고 회전·비정수 배율은 없다. backing store 360×240 × {1, 1.5, 2}는 정수다. `imageSmoothingEnabled=false`는 캔버스 크기 설정 뒤에 지정된다(OverlayStage)
5. **테스트 실효성**: 전반적으로 양호하다. 가짜 타이머(`setTimeout`·`clearTimeout`·`Date`) + 주입한 `now`로 실제 시간을 쓰지 않는다. 스테이지 통합 테스트는 실제 드라이버·디렉터·스토어 위에서 「매 10ms마다 마지막 IPC = 그려진 픽셀 판정의 반대」를 단언하고, 참·거짓 양쪽을 다 지나갔는지까지 확인한다(공허참 방지). 구멍은 B1 경로 미검증과 softCanvas 정수 검사 누락(Nit)이다
6. **dev 토글 제거**: 충족. `import.meta.env.DEV ? … : null`로 정적 제거된다. 13:22 `dist/assets/*.js`에서 `VITE_GEURUS`·`console.debug`·`captured`·DISPLAY_STATES 배열 문자열 0건(prefers-reduced-motion 1건이라 M3 빌드본으로 판단, HEAD와 같은 빌드인지는 미확인)

## Praise

- `src/overlay/motionRender.ts` — 그리기와 히트박스를 하나의 `PlacedFrame`에서 파생해 「그린 것 ≠ 잡히는 것」이 생길 여지를 구조적으로 없앴다
- `src/overlay/motionStage.ts:49` — 앵커를 무대 기본 배율로 한 번만 고정해 spawn 배율 변화에도 발밑이 안 튄다(architecture Nit-1 해소, 테스트 `motionRender.test.ts:99`)
- `src/motion/motionDriver.ts` — rAF 폴링 없이 프레임 경계에서만 깨어나고, 동작 줄이기 중에도 1회성 「끝남」 시각을 보존해 확인 처리 흐름을 유지한다
- `src/overlay/__testing__/softCanvas.ts` — 소스 문자열 단언 대신 실제 픽셀 버퍼로 검증하는 도구라 리뷰 지침의 「렌더 후 실제 값」 요구에 정확히 맞는다(Nit 보강만 필요)
- `scripts/snapshot-sprite-original.mjs` — MOTION을 키·프레임 순서 그대로 직렬화해 원본과 대조하고, `toStrictEqual`로 누락 필드까지 잡는다
- 미정 값을 임의로 정하지 않고 상수와 주석으로 분리해 결정 지점을 드러냈다(M1은 기본값 방향만 문제)

---

**종합 평가**
- Blocker: 1건 / Major: 2건 / Minor: 10건 / Nit: 5건 / Figma 불일치: 해당 없음
- 머지 권장 여부: **보류**
  - B1: 실제 main의 스냅샷 순서에서 재현된다. 과거 비정상 종료 하나로 그루가 crashed에 영구 고정된다
  - M1·M2: 미정 상수의 기본값 방향과 stale 에이전트 문제다. 둘 다 사용자 체감을 직접 무너뜨리므로 결정 또는 선행 과제 지정이 필요하다
  - 렌더·히트박스·타이머·픽셀 스냅·dev 토글 제거는 머지 수준이다
- 수정 담당: B1 **backend**(초기 스캔 완료 신호) + **frontend**(디렉터 기준선) · M1 **product-planner** 결정 → **frontend** · M2 **backend** → **frontend**

---

## 재리뷰 2026-12-02 — 보류 뒤 추가 커밋 (HEAD `9f48353`)

**대상**: `git diff b29e457..9f48353` — `ba3fc2f`(IPC v2.1 `initialScanComplete`) · `a54fe47`·`abbe69a`(디렉터 기준선) · `7ac6f9d`·`9f48353`(IPC v2.2 `endedAt`·`monitorStartedAt`)
**리뷰 범위**: `shared/ipc.ts`, `electron/{agentMonitor,transcript}.ts`, `src/agents/agentSnapshotStore.ts`, `src/motion/{director,displayState}.ts`, 각 테스트, `agent-log/{interfaces,product}.md`
**방법**: 읽기 전용. diff·소스 정독, `npx vitest run` 1회(26파일 **508 통과**, 6.4초). 앱 실행·파일 수정 없음. 뮤테이션은 소스를 고칠 수 없어 테스트 단언을 대조해 추론했다

### 1. B1·N1 해소 여부

- **B1 해소.** 디렉터가 `revision >= 0 && initialScanComplete`인 스냅샷만 쓴다(`src/motion/director.ts:47-49`, `133-135`). rev 0 자리표시자, issue만 담은 중간 스냅샷, 루트 재시도 중 false가 모두 버려진다. main은 첫 `discoverAll`이 찾은 세션 집합이 전부 스캔된 뒤에만 true로 바꾼다(`electron/agentMonitor.ts:134`, `169-176`). false→true 전환은 agents가 같아도 새 revision으로 강제된다(`410-415`)
  - `discoverAll`과 겹친 `processPending` 경합도 맞다. 겹친 실행이 일부 세션을 먼저 가져가도 남은 세션은 `pendingSessions`에 남는다. `finally`의 `schedule()`이 그 세션을 다음 실행에 넘기므로, 집합이 빌 때까지 true가 나가지 않는다. 겹친 실행이 이미 끝났으면 `initialSessions`가 빈 집합이 되고, 바로 다음 `processPending`에서 true가 된다. 두 경우 모두 「스캔 끝난 뒤 true」가 지켜진다
- **N1 해소(crashed 고정 경로).** 기준선 밖 종료는 `endedAt >= monitorStartedAt`일 때만 센다(`src/motion/displayState.ts:108-115`, `164-167`). 늦게 읽힌 과거 종료는 `endedAt`이 시작 전이라 걸러진다. 이 판정은 `seenRunning`보다 먼저 적용된다. 그래서 부모 JSONL을 못 읽는 동안 `unknown`(working)으로 보였다가 나중에 과거 종료로 바뀐 에이전트도 걸러진다
  - 남는 경로는 `endedAt === null`(timestamp 없음·해석 불가·5분 넘는 미래)이면서 이번 실행에서 진행 중으로 본 적이 있는 경우뿐이다. 실측 0건이라 수용할 만하다(아래 Minor R3)
- QA 재검증(`docs/qa/M3_MOTION_QA.md` 「재검증 2026-12-02」)은 HEAD `abbe69a` 기준이다. 따라서 N1 수정(`7ac6f9d`)의 **실앱 재현은 아직 없다**. 단위·스테이지 테스트(`motionStage.test.ts:253` N1 순서, `agentMonitor.test.ts` N1 chmod 재현)로는 덮였다. qa가 「세션 파일 권한 000 → 644」 시나리오를 HEAD `9f48353`에서 한 번 더 돌려야 N1을 닫을 수 있다

### 2. 계약 일관성

| 경로 | 판단 |
|---|---|
| rev 0 자리표시자 | `monitorStartedAt`이 rev 0에도 들어 있다(`agentMonitor.ts:72`). false라 디렉터가 무시한다. 안전 |
| issue 중간 스냅샷 | 현재 `initialScanComplete` 값을 그대로 싣는다. 첫 스캔 전 watcher error도 false. 안전 |
| 루트 재시도 | 재시도 중 false. 루트가 생기면 `discoverAll` → 집합 스캔 → true. 테스트 있음(`agentMonitor.test.ts` 마지막 케이스). 안전 |
| 재구독(같은 문서) | 스토어 초기화(`revision -1`·false·`monitorStartedAt null`) → 디렉터 무시 → 직전 표시 유지 → main 재전송 true. tracker 상태가 보존돼 확인한 done이 다시 뜨지 않는다(`director.test.ts` 「기준선 뒤 false」). 안전 |
| renderer reload | 새 디렉터가 재전송 true를 기준선으로 잡는다. 시작 뒤 끝났지만 reload 전에 미확인이던 종료는 기준선에 묻힌다(설계 결과로 기록됨, QA도 관찰로 분류). 안전한 방향 |
| main 시계 | `monitorStartedAt`은 `electron/main.ts:34` 모듈 로드 시각이고, `endedAt` 미래 가드도 main `Date.now()`를 쓴다. 렌더러 `performance.now()`와 섞이지 않는다(`displayState.ts:130` 주석과 `director.ts:104` 호출에서 확인) |
| timestamp 해석 | `Date.parse` + `Number.isFinite`(`transcript.ts:124-129`). 실측은 전부 UTC `Z`다. 오프셋 없는 ISO는 로컬 시각으로 해석되지만 실측 0건이라 문제없다 |
| 5분 미래 가드 | `agentMonitor.ts:362`. 이 가드 때문에 null이 된 종료는 「본 적 있을 때만」 규칙으로 간다. 안전한 방향(Nit R-n2 참고) |
| null 처리 | `endedAt`·`monitorStartedAt` 둘 중 하나라도 null이면 `seenRunning`으로 판정한다. 구버전 main이 필드를 빠뜨려 `undefined`가 오면 비교가 false가 되거나 `initialScanComplete`가 falsy여서 idle에 머문다. 「놓치는 방향」으로 일관된다 |

### 3. 상태 추적 집합 (`displayState.ts`)

- `baseline`(첫 true의 종료), `confirmed`(done 재생 끝·crashed hold 만료), `seenRunning`(비종료로 본 적 있음), `terminalSince`(새로 끝남을 센 시각)의 역할이 겹치지 않는다
- 걸러진 과거 종료는 `terminalSince`에서 지우고 `confirmed`에 넣지 않는다(`165-166`). 그래서 `confirmDone`이 이 종료를 확인 처리하지 않고(`181`은 `terminalSince.has`로 거른다), 나중에 `endedAt`이 바뀌면 다시 판정된다. 정합하다
- **누적은 악화됐다(Minor R4).** `seenRunning`이 새로 생겼고 지우는 경로가 없다. 실데이터에서는 미종료 에이전트 1,182개가 첫 true에서 곧바로 들어간다. 키 문자열 수준이라 메모리 영향은 작다. 다만 지난 Minor의 정리 권고를 그대로 적용하면 **이제는 안전하지 않다** — R4 참고

### 4. 테스트 실효성

- 뮤테이션 추론(단언 대조):
  - `isUsableSnapshot`에서 `initialScanComplete` 제거 → `director.test.ts`, `motionStage.test.ts`가 실패한다. QA도 실앱 하네스에서 같은 뮤테이션으로 실패를 확인했다
  - `>=`를 `>`로 → `displayState.test.ts`의 `endedAt: START` 케이스가 실패한다
  - `seenRunning` 폴백을 true/false 상수로 → 각각 `'unseen'`, `'run'` 케이스가 실패한다
  - main이 항상 true → 경합 게이트 테스트와 rev 0 자리표시자 테스트가 실패한다
  - 플래그 변경 시 revision 강제 누락 → 빈 루트 테스트(`sent`가 비게 됨)가 실패한다
- 스테이지 테스트는 실제 `connectAgentSnapshots` → 스토어 → 디렉터 → 드라이버 → SoftCanvas 경로를 탄다. 얼굴 픽셀 두 칸으로 상태를 읽고, 그 판독이 네 상태를 실제로 구분하는지 먼저 단언한다(`new Set(...).size === 4`). 공허참이 생기지 않는다
- 남은 구멍은 Minor R5·R6이다

### 5. 지난 Major (사용자 판정 대기 — 상태만)

- **M1** `CRASHED_UNCONFIRMED_HOLD_MS = null`: 변경 없음. 판정 대기(판정함 4)
- **M2** 오래된 미종료 에이전트 working: 변경 없음. QA D2로 실데이터 재현(미종료 1,182개). 판정 대기(판정함 8)

### 6. 지난 Minor 변화

| 지난 Minor | 상태 |
|---|---|
| `product.md` 커밋 해시 오기 | **해소**(`abbe69a`·`9f48353`에서 실제 해시로 정정) |
| `displayState.ts` 확인 기록 누적 | **악화**(`seenRunning` 추가). 정리 방식도 바뀌어야 함(R4) |
| `architecture.md` M3 미반영 | **미해소.** `stageAnchor` 「⚠️ 3단계 전 검토」(81행)가 그대로다. 작업 트리에 커밋되지 않은 「⚠️ M2↔M3 초기 스냅샷 기준선 경합」 절이 있는데, 이미 수정된 내용을 「수정 방향」으로 적고 있어 커밋 전에 「해소(ba3fc2f·a54fe47·7ac6f9d)」로 바꿔야 한다 |
| `director.ts` done 일괄 확인 | 변경 없음(`confirmDone` 로직 그대로) |
| `motionDriver` 1회성 선점·이중 render, `motionStage` TDZ·경계 토글, idle 정본 불일치, dpr 1.5 spawn 비율 | 변경 없음(파일이 diff에 없음) |
| Nit 5건(softCanvas 정수 검사 등) | 변경 없음 |

---

### Blocker

없음.

### Major

없음. (N1은 코드상 해소. 실앱 재검증만 남음 — 위 1절)

### Minor

- **R1. 시작 직후 약 20초 동안 끝난 에이전트가 기준선에 묻힌다** — `src/motion/displayState.ts:151`
  - 기준선은 「첫 true에서 종료 상태인 것 전부」다. 첫 스캔(실데이터 18~22초) 중에 끝났고 그 세션이 종료 뒤에 스캔되면, `endedAt >= monitorStartedAt`이어도 기준선에 들어가 done·crashed가 재생되지 않는다. QA H12의 원인이 이것이다
  - v2.2로 이제 구분할 근거가 있다. 기준선을 `isTerminal && !endedAfterStart(...)`로 잡으면 이 구간을 살릴 수 있다
  - 다만 그렇게 하면 renderer reload 뒤에도 시작 뒤 끝난 미확인 crashed가 다시 뜬다(M1이 null인 동안에는 reload로도 안 풀림). **M1 판정과 묶어 결정할 사항**이다. 이번 PR에서 고칠 필요는 없고 product 기록에 「알려진 한계」로 남긴다. 담당: product-planner 판단 → frontend
- **R2. 기준선·확인된 에이전트는 같은 agentId로 다시 끝나도 재판정되지 않는다** — `displayState.ts:161`
  - 걸러진 과거 종료는 `endedAt`이 갱신되면 다시 판정되지만(`162-163` 주석), `baseline`·`confirmed`에 든 키는 영구히 건너뛴다. 같은 agentId로 이어서 실행되는 경우(예: 완료된 서브에이전트에 메시지를 보내 재개)에 두 번째 종료가 보이지 않는다
  - `parentFacts`가 재개를 진행 중으로 되돌리지 않는 것(`transcript.ts:164`, `async_launched`는 `unknown`일 때만 반영)은 이번 diff 이전부터 있던 동작이다
  - 실제로 재개 시 어떤 레코드가 쓰이는지 backend가 확인해야 한다. 재개가 실재하면 확인 단위를 `key`가 아니라 `key + endedAt`으로 두는 쪽이 이번 설계와 일관된다. 담당: backend 확인 → frontend
- **R3. 부모 JSONL을 못 읽는 동안 과거 에이전트가 working으로 보인다** — `electron/agentMonitor.ts:337-350`
  - 부모 읽기가 실패하면 `parent.records`가 빈 채로 진행된다. 자식 JSONL에서 cwd를 얻으면 에이전트가 `status: 'unknown'`으로 나가 working으로 분류된다. QA N1 fixture는 자식 transcript가 없어 이 경로를 지나지 않았다
  - 권한이 돌아오면 `endedAt`으로 걸러져 crashed는 나지 않는다. 그동안의 working 오표시와, 그 사이 `seenRunning` 등록 → `endedAt` null 종료일 때 crashed 가능성이 남는다(실측 null 0건)
  - M2(D2)와 같은 계열이라 M2 판정 때 함께 다룬다. 담당: backend
- **R4. `seenRunning`·`confirmed`·`terminalSince` 누적 — 정리 방법을 바꿔야 함** — `displayState.ts:141-145`
  - 지난 리뷰는 「현재 agents에 없는 키를 지운다」를 권고했다. v2.2 뒤에는 `confirmed`를 그렇게 지우면 안 된다. META_GRACE 만료·세션 재발견으로 사라졌다 다시 나타난 에이전트가 `endedAt >= monitorStartedAt`이면 done·crashed가 **다시 재생된다**
  - `terminalSince`·`seenRunning`만 부재 키를 지우는 것은 안전하다. 놓치는 방향(null 폴백만 영향)이기 때문이다. `confirmed`는 유지하거나 R2와 함께 `key + endedAt` 단위로 바꾼다. 담당: frontend
- **R5. chmod 테스트가 root에서 조용히 통과한다** — `electron/agentMonitor.test.ts:209`, `294`
  - `if (process.getuid?.() === 0) return`은 skip이 아니라 **pass**로 집계된다. 지금은 CI 워크플로가 없고(`.github/workflows` 없음) macOS 비root라 실해는 없다. Docker·root CI가 생기면 N1·중간 스냅샷 회귀 테스트가 초록인 채 아무것도 검증하지 않는다. `it.skipIf(process.getuid?.() === 0)`로 바꿔 보고에 skip이 드러나게 한다
  - 같은 이유로 **main 쪽 `endedAt` 배선(`agentMonitor.ts:362`, `371`)과 5분 미래 가드의 유일한 테스트가 294행 chmod 테스트 안에 있다.** root에서는 v2.2 main 경로 테스트가 0이 된다. 미래 가드·`endedAt` 전달 단언을 chmod 없는 별도 케이스로 떼어 낸다
  - Linux에서는 chmod가 chokidar `change`로 오는지 확인되지 않았다(inotify `IN_ATTRIB`). CI를 붙일 때 한 번 확인한다. 담당: backend(테스트)
- **R6. 미래 가드 경계 미검증** — `agentMonitor.test.ts` f1 케이스는 +24시간만 본다. 허용치를 0이나 23시간으로 바꾸는 뮤테이션이 살아남는다. +4분(유지)·+6분(null) 두 점을 추가한다. 담당: backend

### Nit

- **R-n1** `electron/agentMonitor.ts:132-133` 주석은 「겹친 실행은 아직 루프 안에서 대기 중이므로」라고 단정한다. 실제로는 겹친 실행이 이미 끝났을 수도 있다. 그 경우에도 빈 집합 → 다음 `processPending`에서 true가 되어 동작은 맞다. 주석만 두 경우를 적는다
- **R-n2** 5분 넘게 미래인 종료는 스캔 때마다 다시 평가된다. 시계가 그 시각을 지난 뒤 그 세션이 다시 스캔되면 `endedAt`이 유효해지고 시작 뒤 종료로 세진다. 다른 기기 기록 한정이고 interfaces.md 알려진 한계에 가깝다. 한 줄 추가만 권장한다
- **R-n3** `agentMonitor.test.ts:353`, `371` 테스트 타임아웃 7초 안에 5초짜리 `until`이 둘 있다. 느린 환경에서는 「watcher timeout」 대신 vitest 타임아웃으로 실패해 원인이 흐려진다
- **R-n4** `interfaces.md` v2.2 「렌더러 규칙」의 「지난 기록으로 본 에이전트는 확인 집합에 넣지 않아 … 다시 판정」은 **기준선에 든 에이전트에는 해당하지 않는다**(R2). 문구에 범위를 밝힌다

### Praise

- `electron/agentMonitor.ts:410-415` — 플래그 전환을 내용 비교 dedupe보다 먼저 보고 새 revision을 강제한다. 「빈 루트 → rev 1 true」가 빠지지 않는다. 단조성(true → false 없음)도 필드 하나로 단순하게 지켰다
- `src/motion/displayState.ts:108-115` — 모르는 기록은 놓치는 쪽을 택했고, 근거를 주석에 적었다. crashed 영구 고정(M1 null)과의 상호작용을 고려한 선택이다
- `electron/agentMonitor.test.ts` 경합 게이트 테스트 — `discoverAll`과 겹친 `processPending`을 실제로 끼워 넣고 게이트를 풀기 전후를 단언한다. 「동기 mock 위의 초록」이 아니라 비동기 경계를 그대로 재현한다
- `src/overlay/motionStage.test.ts:200-` — 상태를 그려진 픽셀로 읽고, 판독기가 상태를 구분하는지 먼저 단언한다. 소스 되읽기 단언이 없다
- `agent-log/interfaces.md` v2.2 — 실측 근거(종료 레코드 1,273건, timestamp 누락 0, 역전 최대 123ms)와 놓치는 방향의 알려진 한계를 함께 적었다

---

**종합 평가 (재리뷰)**
- Blocker: 0건 / Major: 0건 / Minor: 6건(R1~R6) / Nit: 4건 / Figma 불일치: 해당 없음
- 지난 B1: **해소.** N1: **코드상 해소**, HEAD `9f48353` 실앱 재검증 대기(qa)
- **이번 추가 커밋 기준 머지 준비: Ready**(조건: qa의 N1 실앱 재검증 통과. R5는 머지 전 반영 권장, 나머지는 후속 가능)
- **PR 전체 머지 여부: 보류 유지** — 사용자 판정 대기 항목이 남아 있다
  - M1 `CRASHED_UNCONFIRMED_HOLD_MS = null`(판정함 4). R1 결정도 여기에 묶인다
  - M2 오래된 미종료 에이전트 working(판정함 8). R3이 이 계열이다
- 수정 담당: R1 product-planner → frontend · R2 backend 확인 → frontend · R3 backend(M2와 함께) · R4 frontend · R5·R6 backend · `architecture.md` 정리 PM/frontend
