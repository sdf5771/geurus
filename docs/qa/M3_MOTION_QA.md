# M3 모션 시스템 독립 QA

- 확인일: 2026-12-02 (Asia/Seoul)
- 대상: 브랜치 `feat/m3-motion` (PR #6, base PR #5) · HEAD `b29e457`
- 환경: macOS 26 · 내장 디스플레이 DPR 2 · Node 24.22.1 · Electron 44.4.1 · Vitest 4.1.11
- 기준: 정본 `docs/GEURUS_PROJECT_CONTEXT.md` 3-4·3-5·3-6·3-11, 원본 `docs/design/motion-system.html`의 `MOTION`·`PAL`, `agent-log/product.md` M3 기록, `agent-log/architecture.md` 클릭 통과 복구
- 개인정보: 실제 Claude 기록은 **읽기 전용 1회 실행**에서 상태별 개수만 집계했다. ID·경로·프롬프트는 읽거나 기록하지 않았다. 그 밖의 검증은 모두 임시 가상 fixture로 했다.

## 결론

- 모션 재생 자체(7상태 프레임·dx/dy·fx·flip·spawn 배율·유지 시간), 클릭 통과의 그려진 위치 추종, 동작 줄이기, 유휴 프레임률 하향, 복구 경로, HQ opt-in은 **실제 Electron 창에서 통과**했다.
- 그러나 **실데이터에서는 그루가 올바른 상태를 보여 주지 못한다.** 앱 시작 시 미확인 기준선이 빈 스냅샷으로 잡혀, 과거 비정상 종료 에이전트 때문에 **crashed 정지 포즈로 영구 고정**된다(D1, 실데이터 재현). D1을 고쳐도 과거 미종료 에이전트 1,179개 때문에 **working이 영구 지속**된다(D2).
- **M3 QA 판정: 보류** — 모션 엔진은 PASS, 상태 연출(데이터 → 상태)은 D1 Blocker·D2 Major로 FAIL.

## 항목별 결과

| # | 항목 | 결과 | 근거 |
|---|---|---|---|
| 1 | `npm test`·`npm run build`·`npm run snapshot:check` | PASS | 26파일 **490** 통과 · typecheck+build 통과 · snapshot `16 applyLeaf + 112 compose + 7 motion` 일치. 빌드 산출물(`dist/assets/*.js`)에 `FORCE_STATE`·`softCanvas`·`__testing__`·`click captured`·`HQ_PREVIEW`·`VITE_*` 문자열 0건 |
| 2 | dev 토글 7상태 프레임 대조 | PASS (done 토글 Minor D3) | 아래 「모션 대조」. 7상태 모두 팔레트 밖·반투명 픽셀 0, 발밑·fx·이동·반전·배율 불변식 위반 0, 유지 시간 오차 최대 ±6ms |
| 3 | 클릭 통과 추종·바깥 통과·복구 회귀 | PASS | 커서 고정 후 30프레임 중 **30프레임**에서 main의 클릭 통과 상태가 그려진 bbox와 일치, 호출 14회 = 안/밖 전환 14회. 제품 코드 뮤테이션(프레임마다 재판정 제거) 시 23/30 불일치로 **하네스가 실패함을 확인**. reload 2종·크래시 모두 마지막 상태 `ignore=true` |
| 4 | 동작 줄이기 에뮬레이션 | PASS | 켜는 즉시 정지 프레임 1장, 2초간 프레임 0·tick 0. 끄면 재개(1.5초에 9프레임). 처음부터 켜진 상태면 spawn은 `stand+happy ×2` 정지, 1150ms 뒤 후속 정지 포즈로만 바뀜 |
| 5 | 유휴 프레임률 하향 | PASS (표현 Minor D5) | idle 중 `tick` 예약 지연 최솟값 **250ms**(n=18), 그리기 간격 251~584ms, 초당 약 3.7회 깨어남. crashed 정지 후 tick 0. working은 초당 약 12회 |
| 6 | M2 스냅샷 → 상태 전이 | 전이 PASS · **D1 Blocker · D2 Major 재현** | 아래 「데이터 경로」 |
| 7 | HQ opt-in(`VITE_GEURUS_HQ_PREVIEW=1`) 회귀 | PASS | M3가 HQ 관련 파일·hitTracker·hitbox·placement·`electron/`을 바꾸지 않음(diff 0). 실행 시 캔버스 1개, 모션 프레임·tick 0, 가시 bbox **156×180 기기 px**(기존 HQ QA와 동일), 부분 알파 0, 안쪽 이동 → 클릭 받음, 바깥 → 통과 |

## 하네스 방법

- 렌더러만 띄우는 Vite dev 서버(Electron 플러그인 제외한 임시 설정, 제품 코드 동일) + `electron .`를 `VITE_DEV_SERVER_URL`·원격 디버깅·`--inspect-brk`로 단독 실행. 빌드 확인은 `npm run build` 산출물을 `electron .`로 실행.
- **첫 로드부터 관측**: main.js 첫 줄 중단점에서 main 훅을 심고, 세션 프리로드(`contextBridge.executeInMainWorld`)로 페이지 훅을 앱 스크립트보다 먼저 설치. 제품 코드는 바꾸지 않았다.
  - 페이지 훅: 무대 캔버스의 `drawImage` 직후 마이크로태스크에서 `getImageData`로 실제 그려진 픽셀(bbox·해시)을 기록, `tick` 타이머 예약 지연 기록
  - main 훅: `setIgnoreMouseEvents` 호출·`agents:snapshot` 송신·창 표시·`did-navigate`·`render-process-gone` 기록, `sendInputEvent`로 커서 입력, `capturePage`로 창 캡처
- **기대값은 제품 코드가 아니라 원본 HTML에서** 얻었다(`motion-system.html`의 `MOTION`·`PAL`을 vm으로 평가). 픽셀 정확 대조는 원본과 의도적으로 다른 부분(잎 패치·`think` 표정 이력)에 걸리므로, 대신 아래 불변식을 값으로 단언했다.

## 모션 대조 (항목 2)

앵커는 무대 ×2·DPR 2 기준 기기 픽셀 (360, 444)이다. 네 포즈 모두 최하단 행이 15라서 **bbox 아래 끝 = 444 + dy·p**(p = 배율×DPR)가 모든 프레임에서 성립해야 한다.

| 검사 | 방법 | 결과 |
|---|---|---|
| 픽셀 순도 | 모든 불투명 픽셀이 alpha 255이고 원본 `PAL` 12색 중 하나 | 7상태 위반 0 (보간·안티앨리어싱 없음) |
| dy·앵커 | 프레임마다 bbox 아래 끝 = 444 + dy·p | 전 프레임 일치 |
| dx | 같은 포즈·표정·반전 프레임끼리 (Δdx·p, Δdy·p) 이동 후 픽셀 완전 일치 | working 16쌍·tool 24쌍·blocked 12쌍·done 2쌍 일치 |
| flip | tool의 같은 dx·dy 반전/비반전 쌍이 앵커+dx 축 거울상으로 픽셀 완전 일치 | 3쌍 일치 |
| fx | 원본 fx 좌표(반전 반영)의 기기 픽셀 색 = `PAL[키]` | 땀 `s`(blocked)·반짝 `H`(done·spawn)·zzz `z`(sleepy) 전부 일치 |
| spawn 배율 | squash 폭 ×1/×2/×3 = 28/56/84 px(1:2:3), ×1을 앵커 기준 최근접 3배 확대 = ×3 이미지 | 픽셀 완전 일치. 마지막 `stand×3`(폭 72) 뒤 idle ×2(폭 48)로 한 단계 줄어듦 관측(미정 상수, D6) |
| 유지 시간 | 연속 동일 프레임을 병합한 원본 ms와 실제 그리기 간격 비교 | 오차 최대 ±6ms(spawn·working·tool·blocked·done·sleepy). 예: tool의 dx 2 두 프레임은 한 번만 그려져 319ms(150+170) |
| 순서·반복 | 주기마다 같은 위치의 이미지 해시 동일 | 위반 0 |
| crashed | 정지 `stand+conflict` | spawn 뒤 1프레임, 이후 프레임·tick 0 |

창 캡처(`capturePage`)로 상태별 실제 창 이미지를 3시점씩 남겼다. 땀(blocked)·zzz(sleepy)가 창 이미지에서 보인다.

**콜드 스타트**: 빌드에서 첫 프레임 273ms, 창 표시 291ms(첫 spawn 프레임 140ms 중 약 120ms가 보임). dev에서는 첫 프레임 125ms, 창 표시 142ms. 두 경우 모두 spawn 7프레임이 전부 재생됐다.

## 데이터 경로 (항목 6)

격리 fixture의 meta·부모 JSONL·서브에이전트 JSONL을 실행 중에 바꿨다. 강제 상태 실행에서 얻은 이미지 해시로 그려진 프레임을 분류했다.

```
spawn → idle → (a1 시작) working → (Read 시작) tool → (Read 끝) working
→ (a1 완료) done 8프레임 1회 → idle
→ (a2·a3 시작) working → (a2 완료) done 1회 → working(a3 진행 중)
→ (a3 failed) crashed 정지
```

- 파일 쓰기 → 스냅샷 → 그리기 지연은 약 200ms. done 1회 뒤 idle 전이, done이 working보다 앞서는 우선순위와 그 뒤 working 복귀 모두 정상이다.
- **오래된 미종료 에이전트**: mtime을 2026-01-01로 둔 `async_launched` 1개만 있는 fixture로 시작하면 spawn 뒤 **working이 계속된다**(5초 내내 46프레임). 위험이 재현됐다(D2).
- **시작 기준선 경합**: 과거 `completed`·`failed` 에이전트가 있는 fixture
  - 작은 fixture: 첫 스캔이 렌더러 구독보다 먼저 끝나 idle(정상)
  - 119MB fixture(가상 큰 세션): 렌더러가 먼저 `revision 0, agents 0`을 받아 그것을 기준선으로 잡는다. 이어 온 revision 1의 과거 에이전트가 「새로 종료됨」으로 처리돼 **crashed 정지로 고정**된다. dev 2회·빌드 1회, 3/3 재현
  - 과거 `completed`만 있는 큰 fixture(빌드): spawn이 **첫 프레임에서 끊기고** 근거 없는 done이 1회 재생된 뒤 idle
  - **실데이터(읽기 전용, 빌드 1회)**: 6.6GB 첫 스캔이 **약 19.7초** 걸렸다. 그동안 렌더러는 revision 0(빈 목록)을 기준선으로 쓰고 idle을 보였다. 19.7초에 revision 1(에이전트 1,482: async_launched 1,018 · unknown 161 · completed 254 · abnormal 49)이 오자 **crashed 정지로 고정**됐다

## 결함

### D1 [Blocker] 시작 시 빈 스냅샷이 미확인 기준선이 되어 과거 비정상 종료로 crashed가 영구 고정

- 위치: `src/motion/director.ts` `evaluate()`의 `snapshot.revision >= 0`과 `src/motion/displayState.ts` `createAttentionTracker().update()`의 첫 호출 기준선. 이것이 `electron/agentMonitor.ts`가 첫 스캔 전 `current()`로 돌려주는 `{ revision: 0, agents: [] }`와 맞물린다
- 재현:
  1. 과거 세션에 `failed` 또는 `killed`로 끝난 서브에이전트가 있고, 첫 스캔이 렌더러 로드보다 오래 걸리는 프로젝트 루트를 준비한다(실데이터 6.6GB, 또는 100MB 이상 fixture)
  2. `npm run build && npm start`
  3. spawn 뒤 idle이 보이다가 첫 스캔이 끝나는 순간 conflict 표정 정지 포즈가 되고, 앱을 끌 때까지 바뀌지 않는다
- 기대: 앱 시작 이전에 끝난 에이전트는 확인된 기록으로 제외되고 idle(또는 실제 진행 중 상태)을 보여야 한다(frontend 설계 의도, `agent-log/product.md`)
- 실제: 기준선이 빈 집합이라 과거 종료 에이전트 전부가 미확인이 된다. `CRASHED_UNCONFIRMED_HOLD_MS = null`이라 crashed가 풀리지 않는다. 과거 completed만 있으면 spawn을 끊고 done을 1회 재생한다
- 단위 테스트의 빈틈: `director.test.ts`는 revision −1 다음 바로 revision 1부터 시작해서, 실제 모니터의 revision 0 빈 스냅샷이 오는 경로를 다루지 않는다
- 수정 방향(결정은 PM·backend·frontend 합의): 모니터가 첫 스캔 완료 여부를 IPC로 알리고 디렉터는 완료된 스냅샷에서만 기준선을 잡는 방식이 가장 안전해 보인다. `revision >= 1`만으로 바꾸면 루트가 없을 때의 issue 전용 revision이나 빈 루트에서 엣지가 남는다. 회귀 테스트는 「revision 0 빈 스냅샷 → 과거 terminal이 든 revision 1 → idle 유지」로 두기를 권장한다

### D2 [Major] 과거 미종료 에이전트 때문에 working이 영구 지속 (재현 확인)

- frontend가 기록한 함정이 실제로 재현됐다. 스냅샷에 최근성·생존 신호가 없어 `async_launched`·`unknown`인 옛 에이전트가 영원히 working으로 계산된다
- 재현: mtime이 오래된 `async_launched` 에이전트 1개만 있는 루트로 `npm run dev`를 실행하면 spawn 뒤 계속 working이다
- 실데이터에는 미종료 에이전트가 **1,179개**(async_launched 1,018 + unknown 161) 있다. D1을 고쳐도 이 기기에서 그루는 **항상 working**이다. idle·sleepy는 실사용에서 사실상 나오지 않는다
- 필요: backend 최근성·생존 신호(예: 마지막 기록 시각·세션 활성 여부), 그리고 표시 제외 기준에 대한 product 결정. 이 결정 없이는 M3의 사용자 수용 기준(상태가 맞게 보임)을 통과할 수 없다

### D3 [Minor] dev 토글 `done`이 「1회 후 idle」을 재현하지 못함 (dev 전용)

- `VITE_GEURUS_FORCE_STATE=done npm run dev`에서 **spawn이 재생되지 않고**, done이 끝날 때마다 다시 done이 시작돼 **무한 반복**한다(5.4주기 관측, 사이 idle 프레임은 같은 태스크에서 덮여 화면에 안 나옴)
- 원인: 강제 상태가 끝남 알림마다 `show(done)`을 다시 부르고, 1회성(done)이 1회성(spawn)을 즉시 대체한다
- 영향: 제품 빌드에는 없다. 다만 「done 1회 후 idle」을 토글로 확인할 수 없다. 실데이터 경로에서는 1회 후 idle이 정상이다

### D4 [Minor] done이 spawn을 끊음

- 1회성 모션끼리는 대기 없이 교체된다. 시작 직후(약 1.15초 안) done이 오면 spawn이 첫 프레임에서 끊긴다. 빌드 + 과거 completed 큰 fixture에서 관측했다(D1 때문에 쉽게 재현됨)
- D1을 고치면 드물어진다. spawn을 끝까지 재생한 뒤 done으로 넘어갈지는 디자인 판단이 필요하다

### D5 [Minor·명세 확인] idle 표현이 정본 3-6과 다름

- 정본 3-6 idle은 「기본 bob (2.6s) + **랜덤 blink**」인데, 구현은 원본 MOTION 그대로 1.18초 주기에 blink가 고정되어 있다. 2026-12-02 사용자 결정 「blink는 호흡 루프에서 분리해 랜덤 간격 재생(M3와도 맞출 것, 간격 미정)」도 아직 반영되지 않았다
- 초당 4프레임 하향으로 idle 그리기는 1주기에 7개 시각 프레임 중 약 절반만 나타난다. 정점(dy −3)이 최대 **584ms** 머물고(원본 180ms), blink는 4.9초 동안 3회 보였다(주기상 약 4회). frontend가 예고한 동작이며, 화면 인상은 사람 확인이 필요하다

### D6 [Minor·미정 상수] spawn 마지막 ×3 → idle ×2로 크기가 한 번에 줄어듦

- 관측: `stand×3`(폭 72 px) 360ms 뒤 idle ×2(폭 48 px)로 줄어든다. 원본에 정의가 없는 미정 항목(`agent-log/product.md`)이라 결함이 아니라 결정 대기다. 「자라났다가 줄어드는」 인상인지 사람 확인이 필요하다

### 관찰(결함 아님)

- **실데이터 첫 스캔 약 19.7초**(6.6GB). M2 기록의 845MB·2.6초보다 크게 늘었고, 그동안 상태는 빈 기준으로 idle이다. backend 성능 관측 대상이다
- blocked는 M2 데이터에 근거가 없어 데이터로는 나오지 않는다(설계대로, dev 토글로만 확인). sleepy도 `SLEEPY_AFTER_IDLE_MS = null`이라 자동 전환이 없다
- 사용자 노출 문구 추가는 없다(dev 콘솔 로그뿐). 라이팅 검수 대상이 아니다

## 사람이 확인해야 할 수동 체크리스트

| # | 항목 | 방법 | 합격 기준 |
|---|---|---|---|
| H1 | 상태별 움직임 인상 | `VITE_GEURUS_FORCE_STATE=<상태> npm run dev`로 7상태를 각 10초 본다(`done`은 D3 때문에 반복됨) | working 「빠른 bob」, tool 「완만한 좌우 + 끝에서 방향 전환」, blocked 「흔들고 420ms 쉼」, sleepy 「아주 느린 bob + zzz」로 읽힌다. 떨림·잔상·번짐이 없다 |
| H2 | idle 하향 체감(D5) | 강제 없이 `npm run dev`, 30초 관찰 | bob이 끊겨 보이거나 정점에 오래 머무는 것이 거슬리지 않는다. blink를 알아볼 수 있다 |
| H3 | spawn 성장·복귀(D6) | 앱을 3회 재시작 | ×1→×2→×3 성장이 「땅에서 자라남」으로 읽히고, ×3→×2 축소가 어색하지 않다(어색하면 디자인 결정 요청) |
| H4 | stretch 잎 겹침 | working·done 관찰 | `design.md` 이슈 1의 잎 겹침이 화면에서 눈에 띄지 않는다 |
| H5 | OS 클릭 통과 추종 | working 강제 상태에서 마우스를 그루 머리 위 가장자리에 **가만히** 두고, 그루가 올라왔을 때·내려갔을 때 각각 클릭 | 그루가 커서 아래 있을 때만 클릭이 그루에 잡히고, 아닐 때는 뒤 창(예: Finder)이 클릭된다 |
| H6 | OS 바깥 클릭 | 그루 주변 투명 영역 클릭 | 뒤 앱이 클릭을 받는다 |
| H7 | macOS 동작 줄이기 실토글 | 시스템 설정 → 손쉬운 사용 → 디스플레이 → 「동작 줄이기」를 앱 실행 중 켜고 끈다 | 켜면 즉시 정지 포즈, 끄면 움직임 재개. 재시작 없이 반영된다 |
| H8 | 동작 줄이기 켠 채 시작 | 설정을 켠 상태로 `npm start` | spawn 성장 없이 정지 포즈로 나타난다 |
| H9 | 실데이터 상태 | D1·D2 수정 후 실제 Claude 사용 중 `npm start` | 시작 직후 crashed·working으로 고정되지 않고, 실제 진행 중일 때만 working이 보인다 |
| H10 | 배터리·CPU | 활동 모니터에서 Geurus Helper(Renderer) CPU를 idle 10분 관찰 | idle에서 CPU가 체감 부하 없이 낮다(초당 약 4회 깨어남) |

## 실행·정리 기록

- 실행: `npm test` → 490 통과 · `npm run build` 통과 · `npm run snapshot:check` 일치 (Node 24.22.1)
- 띄운 프로세스: QA 전용 Vite dev 서버(127.0.0.1:5199)와 Electron 단독 인스턴스를 **한 번에 하나씩** 순차 실행했다(상태별 재시작 약 30회). 실행마다 종료했고, 마지막에 Geurus Electron·QA Vite 잔여 프로세스가 0인 것을 확인했다
- 하네스·fixture·캡처는 세션 scratchpad에만 두었다(저장소 밖). 큰 fixture와 뮤테이션용 사본은 삭제했다
- 저장소 변경은 이 보고서 1개뿐이며 커밋하지 않았다. 다른 에이전트의 미추적·수정 파일(`agent-log/*`, `docs/qa/M3_MOTION_REVIEW.md`, `experiments/hq-sprite-poc/idle-8f/`·`idle-r2/`)은 건드리지 않았다

## 재검증 2026-12-02 — D1 수정 (HEAD `abbe69a`)

- 대상: backend `ba3fc2f`(IPC 스냅샷 `initialScanComplete`), frontend `a54fe47`(완료 스냅샷에서만 기준선, false 스냅샷 무시)
- 환경·하네스: 위와 같다(scratchpad 하네스 재사용). main 훅이 `agents:snapshot` 송신마다 `initialScanComplete`·issue 코드도 기록하도록 하네스만 고쳤다. 제품 코드는 바꾸지 않았다
- 개인정보: 실데이터는 읽기 전용 빌드 실행 2회, 상태별 개수와 시간만 집계했다

### 결론

- **D1 해소.** 큰 fixture 재현 조건(렌더러가 rev 0 · 미완료 스냅샷을 먼저 받음)에서 dev 2회·빌드 1회, **3/3 모두 spawn 뒤 idle**이고 crashed·done 프레임은 0개였다. 같은 하네스에서 제품 코드 쪽 가드만 되돌린 사본(`isUsableSnapshot`을 `revision >= 0`으로)을 돌리면 crashed가 다시 나와 **하네스가 실패할 수 있음도 확인**했다
- 실데이터에서 crashed 고정은 사라졌다. D2(미종료 에이전트로 활동 상태 지속)는 그대로 재현된다(사용자 판정 대기)
- 새 결함: **N1 [Major]** 첫 스캔 중 읽기 실패한 세션이 나중에 읽히면 과거 종료 에이전트가 「새로 끝남」이 되어 crashed로 고정된다(D1과 같은 증상, 발생 조건은 드묾). **N2 [Minor, M2부터 있던 문제]** 루트·프로젝트 폴더 권한이 시작 뒤 돌아와도 모니터가 그 영역을 다시 보지 않는다
- **M3 QA 판정: D1 기준 통과.** 남은 것은 D2(사용자 판정)와 N1(수정 여부는 PM 판단)

### 항목별 결과

| # | 항목 | 결과 | 근거 |
|---|---|---|---|
| 1 | `npm test`·`npm run build`·`npm run snapshot:check` | PASS | 26파일 **500** 통과 · build 통과 · snapshot `16 applyLeaf + 112 compose + 7 motion` 일치. 빌드 산출물에 `FORCE_STATE`·`softCanvas`·`__testing__`·`click captured`·`HQ_PREVIEW`·`VITE_` 0건 |
| 2 | D1 재현 그대로(과거 completed·failed + 119MB fixture) | **PASS 3/3** | 아래 「D1 재현」 |
| 3 | 실데이터 첫 스캔 전후 | PASS (D2 재현됨) | 아래 「실데이터」 |
| 4 | 시작 뒤 새 abnormal → crashed, 새 completed → done 1회 후 하위 상태 | PASS (dev·빌드) | 과거 종료 + 큰 파일 fixture에서 시작한 뒤 `idle → working → done ×8(1회) → idle → working → crashed`(`killed`). 과거 h1·h2는 표시에 안 나옴 |
| 5 | 루트 없음·권한 없음 | 루트 없음 PASS · 권한 **N1·N2** | 아래 「루트·권한」 |
| 6 | renderer reload·main 발 reload·크래시 복구 | PASS | 아래 「재로드·복구」 |
| 7 | 첫 스캔 완료 시간(실데이터) | 측정 | **18.6초 · 22.2초**(2회). 이전 19.7초와 같은 수준 |
| 8 | 이전 PASS 항목 회귀 | PASS | 아래 「회귀 스팟 체크」 |

### D1 재현 (항목 2)

fixture: 과거 `completed` 1 + `failed` 1 + 큰 과거 세션(약 119MB, `completed` 1). `GEURUS_DEV_PROJECTS_ROOT`로 지정.

| 실행 | 받은 스냅샷(시작 기준 ms) | 그려진 상태 | crashed·done 프레임 |
|---|---|---|---|
| dev 1 | 2546 rev0 · 0개 · false → 2592 rev1 · 3개 · true | spawn ×7 → idle ×19 | 0 |
| dev 2 | 574 rev0 · false → 637 rev1 · true | spawn ×7 → idle ×20 | 0 |
| 빌드 | 551 rev0 · false → 645 rev1 · true | spawn ×7 → idle ×19 | 0 |
| 뮤테이션(가드 제거 사본, dev) | 904 rev0 · false → 969 rev1 · true | spawn ×7 → **crashed 정지** | 1 |

세 실행 모두 렌더러가 미완료 rev 0을 먼저 받는 경합 경로를 지났다. 이 순서는 이전에 crashed가 고정되던 순서와 같다.

### 실데이터 (항목 3·7)

| 실행 | rev0 (false) | 첫 true 스냅샷 | 그 전 표시 | 그 뒤 10초 |
|---|---|---|---|---|
| 1 | 0.58초 | **18.6초** · 에이전트 1,485 | idle | `tool` 67프레임, crashed 0 |
| 2 | 0.66초 | **22.2초** · 에이전트 1,485 | idle | `tool` 65프레임, crashed 0 |

- 상태별 개수: async_launched 1,021 · unknown 161 · completed 254 · abnormal 49. 도구 실행 중(`currentTool` 있음) 2개, 그중 하나는 이 QA 실행 자신이다
- abnormal 49개가 있어도 crashed로 고정되지 않았다 → D1은 실데이터에서도 해소
- **D2 여전히 재현됨**: 미종료 에이전트가 1,182개다. 오래된 `async_launched` 1개만 있는 fixture로 시작해도 spawn 뒤 working이 계속된다(46프레임). 실데이터에서 `tool`이 보인 것은 이 QA 실행이 실제로 도구를 쓰고 있어서일 수 있어, 실데이터만으로는 D2를 가르지 않았다
- 체감 영향(항목 7): 시작 뒤 **약 19~22초 동안** 그루는 spawn 뒤 idle만 보인다. 그 사이 첫 스캔 대상 세션에서 일어난 시작·종료는 기준선에 「이미 지난 기록」으로 들어간다. 예를 들어 그 20초 안에 끝난 에이전트의 done·crashed는 재생되지 않는다. 오탐(crashed 고정)을 없애는 대신 시작 직후 약 20초가 표시되지 않는 셈이다. 실제 Claude를 쓰는 중에 앱을 켜면 「잠깐 쉬다가 20초 뒤 갑자기 일함」으로 보일 수 있다. 첫 스캔 속도는 backend 관측 대상(관찰)

### 루트·권한 (항목 5)

| 시나리오 | 스냅샷 흐름 | 표시 | 판정 |
|---|---|---|---|
| 루트 없음 → 4.3초에 과거 종료가 든 루트 생성 → 8.3초 새 a1 | rev1 `read-failed` false(재시도 중 무시) → rev2 false → rev3 · 2개 · true → rev4 a1 | idle 유지 → a1에서 working, crashed 0 | PASS |
| 루트 권한 000 → 4.1초에 755 → 8.1초 새 a1 | rev1 `read-failed` false → rev2 `permission-denied` false → **rev3 · 0개 · true, issue 사라짐** | idle 유지. **a1은 끝까지 안 보임** | idle 유지는 PASS, 복구 실패 = N2 |
| 프로젝트 폴더 권한 000 → 4.0초에 755 → 새 a1 → 옛 세션에 한 줄 추가 | rev3 false → rev4 · 0개 · true | a1 working은 정상. 옛 프로젝트 기록은 끝까지 안 보임 | N2 |
| 세션 파일 권한 000 → 4.9초에 644 | rev1 · 0개 · **true**(`permission-denied`) → 권한 복구 직후 rev2 · h1 completed · h2 abnormal | spawn → idle → **5.1초에 crashed 정지, 끝까지 유지** | **FAIL = N1** |

### 재로드·복구 (항목 6)

과거 종료 기록이 든 fixture로 시작 → 새 a1 완료(done 1회) → 새 a2 failed(crashed 정지) → 복구 동작 → 새 a3 시작·완료.

| 동작 | 복구 뒤 표시 | 복구 뒤 첫 스냅샷 | 클릭 통과 마지막 상태 | 새 a3 |
|---|---|---|---|---|
| renderer `location.reload()`(Cmd+R 상당, dev) | spawn ×7 → idle | rev5 true(현재 값 재전송) | `ignore=true` | working → done ×8 → idle |
| main 발 `webContents.reload()`(dev) | spawn ×7 → idle | rev5 true | `ignore=true` | 같음 |
| `forcefullyCrashRenderer()`(dev) | spawn ×7 → idle | rev5 true | `ignore=true` | 같음 |
| `forcefullyCrashRenderer()`(빌드) | spawn ×7 → idle | rev5 true | `ignore=true` | 같음 |

- 이전 문서의 a1(completed)·a2(failed)와 시작 이전 기록 모두 새로 끝남으로 뜨지 않았다
- 관찰: 확인되지 않은 crashed(a2)는 재로드·크래시 복구로 풀린다. 새 문서가 기준선을 다시 잡기 때문이다. 설계상 결과이며 결함으로 보지 않았다
- HMR은 QA 하네스에서 꺼 두었고 제품 코드를 고칠 수 없어 실행하지 않았다. 같은 문서 안의 재구독(기준선 뒤 false → 현재 값 true 재수신)은 `director.test.ts`·`motionStage.test.ts` 단위 테스트가 다룬다(수동 H11)
- main 프로세스 재시작(dev에서 `electron/` 변경 시)은 새 모니터·새 렌더러로 시작하므로 항목 2와 같은 경로다

### 회귀 스팟 체크 (항목 8)

| 항목 | 결과 |
|---|---|
| 7상태 프레임 | 7상태 모두 그려진 이미지 해시가 이전 실행과 **100% 같음**(새 해시 0). 팔레트·발밑·fx·이동·반전·배율 불변식 위반 0, 유지 시간 오차 최대 ±7ms. 분석기가 sleepy 첫 프레임에서 −554ms를 보고했으나, 첫 루프는 원본대로 520ms이고 두 번째 루프부터 끝 프레임 560ms와 합쳐 1080ms가 된다. 분석기 정렬 문제이며 그리기 간격은 이전 실행과 ±6ms 안에서 같다 |
| 클릭 추종 | 커서 고정 후 30프레임 중 30프레임 일치, 호출 14회 = 안/밖 전환 14회 |
| 동작 줄이기 | 켜는 즉시 정지 1프레임·tick 0, 끄면 1.5초에 9프레임 재개. 처음부터 켜면 정지 포즈 2장만 |
| 유휴 하향 | idle 중 tick 예약 최솟값 ≥ 250ms(위반 0) |
| HQ opt-in | 캔버스 1 · 모션 프레임 0 · tick 0 · 가시 bbox 156×180 · 부분 알파 0 · 안쪽 → 클릭 받음, 바깥 → 통과 |
| D3 | dev 토글 `done`은 여전히 반복(5.5초에 43프레임) — 변경 없음 |

### 새 결함

#### N1 [Major] 첫 스캔에서 읽기 실패한 세션이 나중에 읽히면 과거 종료가 crashed로 고정

- 위치: `electron/agentMonitor.ts` `processPending()`. 이 함수는 `scanSession` 결과와 관계없이 `initialSessions`에서 세션을 지우고 완료를 선언한다. 여기에 `src/motion/displayState.ts`의 기준선 규칙이 맞물린다. 이 규칙은 「기준선에 없다가 종료 상태로 처음 나타난 에이전트도 미확인」으로 본다
- 재현:
  1. 과거 `completed`·`failed` 에이전트가 든 부모 세션 JSONL의 권한을 `000`으로 둔다
  2. `GEURUS_DEV_PROJECTS_ROOT=<루트> npm run dev`(빌드도 같은 경로)
  3. rev1이 `permission-denied` issue와 함께 `initialScanComplete: true`·에이전트 0개로 온다
  4. 파일 권한을 `644`로 돌린다
- 기대: 앱 시작 이전에 끝난 에이전트이므로 표시하지 않는다(idle)
- 실제: 권한 변경 이벤트로 다시 스캔되면 과거 h1·h2가 처음 나타나고, 곧바로 **crashed 정지로 고정**된다(`CRASHED_UNCONFIRMED_HOLD_MS = null`)
- 발생 조건: 첫 스캔 중 세션 읽기 실패(권한·일시적 I/O 오류). 실데이터 2회 실행에서는 나오지 않아 빈도는 낮다. 일어나면 D1과 같은 영구 오탐이다
- 수정 방향(결정은 backend·frontend 합의): (a) 모니터가 첫 스캔에서 실패한 세션이 있으면 완료를 미루거나, 그 세션이 나중에 읽혔을 때 그 에이전트를 「이미 지난 기록」으로 표시해 보낸다. (b) 디렉터가 **이전 스냅샷에서 진행 중으로 본 적이 있는 에이전트가 종료로 바뀔 때만** 「새로 끝남」으로 센다. 처음부터 종료 상태로 나타난 에이전트는 기록으로 본다. (b)는 N2의 늦게 발견되는 프로젝트에도 통한다. 대신 디바운스 한 번 안에 시작과 종료가 모두 끝난 아주 짧은 에이전트의 done을 놓친다

#### N2 [Minor · M2부터 있던 문제] 시작 시 권한이 없던 루트·프로젝트 폴더를 다시 보지 않음

- 루트나 프로젝트 폴더 권한이 시작 뒤 돌아와도 모니터가 그 영역을 다시 스캔하지 않는다. 루트는 새 에이전트도 끝까지 안 보이고, 프로젝트는 그 폴더 기록이 끝까지 안 보인다. 이번 PR의 diff는 완료 플래그만 더했고 재시도 경로는 그대로라서 이전부터 있던 동작이다
- 루트 권한 없음 issue(`permission-denied`)는 바로 다음 rev에서 사라진다. 사용자에게 오류를 보여 줄 때 근거가 남지 않는다
- 위험: 지금은 crashed가 나지 않는다. 다만 누군가 재시도를 넣으면 N1과 같은 경로로 과거 종료가 crashed로 뜬다. N1과 함께 고치기를 권장한다

### 사람이 확인할 수동 항목 (추가)

| # | 항목 | 방법 | 합격 기준 |
|---|---|---|---|
| H11 | HMR 재구독 | `npm run dev` 중 렌더러 파일(예: 오버레이 컴포넌트)에 공백을 넣고 저장했다 되돌린다. 과거 종료 기록이 있는 실제 루트 사용 | 저장 직후 done·crashed가 새로 뜨지 않는다 |
| H12 | 시작 직후 약 20초 | 실제 Claude 서브에이전트가 도는 중에 `npm start` | 약 20초 idle 뒤 활동 상태로 바뀌는 것이 어색하지 않다(어색하면 제품 결정 필요) |
| H9 갱신 | 실데이터 상태 | D2 판정 뒤 다시 확인 | crashed 고정은 해소. working·tool 지속 여부는 D2 결정에 따름 |

### 실행·정리 기록

- 실행: `npm test` 500 통과 · `npm run build` · `npm run snapshot:check` (Node 24.22.1). 앱 실행 약 30회. QA Vite(127.0.0.1:5199)와 Electron 단독 인스턴스는 한 번에 하나씩만 띄우고 실행마다 종료했다. 마지막에 Geurus Electron·QA Vite 잔여 프로세스 0을 확인했다(5190 포트 vite는 다른 프로젝트 것이라 손대지 않음)
- 뮤테이션 확인용 렌더러 사본·큰 fixture는 scratchpad에서 삭제했다. 권한을 바꾼 fixture는 원래 권한으로 되돌린 뒤 지웠다
- 저장소 변경은 이 절 추가뿐이고 커밋하지 않았다

## 재검증 2 — N1 수정 (HEAD 9f48353)

- 대상: backend `7ac6f9d`(IPC v2.2 `AgentSnapshot.endedAt`·`AgentSnapshotMessage.monitorStartedAt`, 렌더러 `endedAfterStart`), `9f48353`(agent-log 기록)
- 환경·하네스: 위와 같다. 하네스만 두 가지 고쳤다. (1) main 훅이 에이전트별 `endedAt`과 스냅샷 `monitorStartedAt`도 기록한다. (2) fixture 도우미가 실제 Claude 기록처럼 `timestamp`를 쓸 수 있다. 예전 fixture에는 `timestamp`가 없어 `endedAt = null` 대체 경로만 지났기 때문에, **timestamp 있음(주 경로)·없음(대체 경로)을 둘 다** 돌렸다. 제품 코드는 바꾸지 않았다
- 개인정보: 실데이터는 읽기 전용 빌드 실행 1회만 했다. 상태별 개수와 시각 차이만 집계했다. 세션 수 확인도 파일 개수만 셌다

### 결론

- **N1 해소.** 부모 JSONL을 읽을 수 없는 상태로 시작한 뒤 권한을 되돌려도, 과거 h1(completed)·h2(failed)가 나타났을 때 화면은 idle을 유지했다. crashed·done 프레임은 0개였다. dev·빌드 × timestamp 있음·없음, 4/4로 확인했다. 같은 하네스에서 제품 코드의 `endedAfterStart` 판정만 끈 렌더러 사본을 돌리면 권한 복구 순간 crashed가 다시 나온다. **하네스가 실패할 수 있음도 확인**했다
- 회귀 없음: D1 3/3, 재로드·크래시 복구, 7상태 이미지 해시, 클릭 추종, 동작 줄이기, 유휴 하향, HQ opt-in 모두 이전과 같다
- 실데이터: 종료 에이전트 303개 모두 `endedAt`이 있었다(null 0). 모두 앱 시작 전 시각이다. crashed 0
- 새 결함 없음. 관찰 2건(아래)
- **M3 QA 판정: N1 기준 통과.** 남은 것은 D2(사용자 판정)와 N2(Minor, M2부터 있던 문제)다

### 항목별 결과

| # | 항목 | 결과 | 근거 |
|---|---|---|---|
| 0 | `npm test`·`npm run build`·`npm run snapshot:check` | PASS | 26파일 **508** 통과 · build 통과 · snapshot `16 applyLeaf + 112 compose + 7 motion` 일치. 빌드 산출물에 `FORCE_STATE`·`softCanvas`·`__testing__`·`click captured`·`HQ_PREVIEW`·`VITE_` 0건 |
| 1 | N1 재현(부모 JSONL 000 → 시작 → 644) | **PASS 4/4** | 아래 「N1 재현」 |
| 2 | 그 상태에서 새 완료 → done 1회 → 하위 상태, 새 failed → crashed | PASS 4/4 | 같은 실행. `working → done ×8 → idle → working → crashed 정지` |
| 3 | D1 재현 회귀(과거 completed·failed + 119MB) | **PASS 3/3** | dev 2회·빌드 1회 모두 rev0(0개·false)를 먼저 받고 이어 rev1(3개·true)을 받았다. `spawn ×7 → idle ×20`. crashed·done 0 |
| 4 | 실데이터(읽기 전용, 빌드 1회) | PASS | 아래 「실데이터」 |
| 5 | renderer reload·main reload·크래시 복구(dev 3 + 빌드 1) | PASS | 아래 「재로드·복구」 |
| 6 | 첫 스캔 중에 끝난 에이전트는 표시 안 됨(H12) | **변경 없음 확인** | 아래 「H12」 |
| 7 | 이전 PASS 스팟 체크 | PASS | 아래 「회귀 스팟 체크」 |
| + | `endedAt` 경계(같은 디바운스 안 시작+종료, timestamp 없음·미래·과거) | PASS(설계대로) | 아래 「endedAt 경계」 |

### N1 재현 (항목 1·2)

fixture: `old` 프로젝트 세션에 과거 h1 `completed`·h2 `failed`가 있고, `live` 프로젝트는 비어 있다. `old/session-1.jsonl`을 `000`으로 둔 채 시작한다. 이어서 3.5~4초에 `644`로 돌리고, 4초 뒤 새 a1을 시작해 완료하고, 새 a2를 시작해 `failed`로 끝낸다. timestamp 있음 모드에서 과거 기록은 `2026-11-01T03:00Z`, 새 기록은 쓴 시각이다.

| 실행 | 권한 복구 뒤 스냅샷 | 권한 복구 ~ a1 전 표시 | 전체 표시 |
|---|---|---|---|
| dev · timestamp 있음 | rev2 `h1:completed:1793502000000, h2:abnormal:1793502000000`(과거 endedAt) | idle만 | spawn ×7 → idle → working → done ×8 → idle → working → crashed 정지 |
| dev · 없음 | rev2 `h1:completed:null, h2:abnormal:null` | idle만 | 같음 |
| 빌드 · 있음 | rev2 과거 endedAt | idle만 | 같음 |
| 빌드 · 없음 | rev2 null | idle만 | 같음 |
| 뮤테이션(렌더러 `endedAfterStart` 판정 제거 사본, dev · 있음) | 같음 | **idle → crashed 정지** | 권한 복구 직후 crashed 고정(이전 N1과 같음) |

- 4/4 모두 a2 실패 전 crashed 프레임 0, a1 완료 전 done 프레임 0이었다
- 시작 시 rev1은 `permission-denied` issue와 함께 `initialScanComplete: true`·0개다(설계대로). 기준선은 빈 집합이고, 과거 기록은 판정으로만 가려진다
- 새 a1·a2의 `endedAt`은 쓴 시각이고(timestamp 있음), `monitorStartedAt`보다 뒤다. timestamp 없음 모드에서는 a1·a2를 먼저 `async_launched`로 봤기 때문에(`seenRunning`) 새로 끝남으로 센다

### endedAt 경계 (추가, dev · 한 실행)

| 시나리오 | 스냅샷 | 표시 | 판정 |
|---|---|---|---|
| q1: 한 번에 시작+완료, timestamp 지금 | `completed:<지금>` | **done ×8 → idle** | PASS. 이전 수정안 (b)에서 우려한 「디바운스 안의 짧은 에이전트 done 누락」이 timestamp 경로에서는 생기지 않는다 |
| q2: 한 번에 시작+완료, timestamp 없음 | `completed:null` | 표시 없음(idle) | 설계대로. 실제 기록은 timestamp가 있어(실측 null 0) 해당 없음 |
| q3: 한 번에 시작+failed, timestamp 1시간 뒤(미래) | `abnormal:null`(5분 넘는 미래라 비움) | 표시 없음 | 설계대로. crashed 오탐 없음 |
| q4: 시작(진행 중으로 봄) → 완료 timestamp 미래 | `async_launched` → `completed:null` | working → **done ×8 → idle** | PASS(`seenRunning` 대체 경로) |
| q5: 시작 뒤 한 번에 시작+failed, timestamp 과거 | `abnormal:1793491200000` | 표시 없음 | 설계대로(종료 시각 기준) |
| q6: 한 번에 시작+failed, timestamp 지금 | `abnormal:<지금>` | crashed 정지 | PASS |

### 실데이터 (항목 4, 읽기 전용 빌드 1회)

| 측정 | 값 |
|---|---|
| Electron 프로세스 시작 → `monitorStartedAt` | **+228ms**(모니터 생성 시각. 렌더러가 rev0을 받기 약 0.6초 전). 모든 스냅샷에서 값이 같음 |
| 첫 true 스냅샷 | **21.1초** · 에이전트 1,488(async_launched 1,024 · unknown 161 · completed 254 · abnormal 49) |
| 종료 에이전트(303) `endedAt` | **null 0** · 시작 전 303 · 시작 뒤 0 · 진행 중인데 endedAt 있음 0 |
| 표시 | spawn → idle(첫 스캔 동안) → `tool` 61프레임. **crashed 0 · done 0** |

- abnormal 49개가 모두 「지난 기록」으로 판정됐다. 실데이터에서 대체 경로(`seenRunning`)를 쓰는 종료 기록은 없었다
- `tool` 표시는 이 QA 실행의 실제 도구 사용이거나 D2(미종료 1,185개) 때문이다. 이전과 같다

### 재로드·복구 (항목 5)

fixture에 timestamp를 넣었다(과거 기록은 과거 시각, 새 기록은 쓴 시각). 과거 종료 기록이 든 상태로 시작 → 새 a1 완료(done 1회) → 새 a2 failed(crashed 정지) → 복구 동작 → 새 a3 시작·완료.

| 동작 | 복구 뒤 표시 | 클릭 통과 마지막 상태 | 새 a3 |
|---|---|---|---|
| renderer `location.reload()`(dev) | spawn ×7 → idle | `ignore=true` | working → done ×8 → idle |
| main 발 `webContents.reload()`(dev) | spawn ×7 → idle | `ignore=true` | 같음 |
| `forcefullyCrashRenderer()`(dev) | spawn ×7 → idle | `ignore=true` | 같음 |
| `forcefullyCrashRenderer()`(빌드) | spawn ×7 → idle | `ignore=true` | 같음 |

- 시작 이전 기록(h1·h2)도, 이전 문서에서 이미 본 a1·a2도 새로 끝남으로 뜨지 않았다. a1·a2는 `endedAt ≥ monitorStartedAt`이지만, 새 문서의 첫 완료 스냅샷에서 기준선에 들어가 가려진다(재검증 1과 같은 결과)

### H12 (항목 6)

같은 형태의 과거 세션 1,000개(약 400MB)로 첫 스캔을 약 1.3초로 늘렸다. 렌더러가 rev0(false)을 받은 직후(0.84초) z1을 한 번에 시작·완료했고, 0.3초 뒤 w1을 시작했다.

- 첫 true 스냅샷(2.06초): `z1:completed:<시작 뒤 시각>`, `w1:async_launched`
- 표시: spawn → idle → **working**(w1) → (w1 완료) done ×8 → idle. **z1의 done은 재생되지 않았다**
- z1은 앱 시작 뒤에 끝났지만 첫 완료 스냅샷에 종료로 들어 있어 기준선에 포함된다. 기준선 판정이 `endedAfterStart`보다 먼저라서 이전과 같다. **H12 동작 변경 없음**. 시작 직후 약 20초(실데이터 21.1초) 안에 끝난 에이전트는 여전히 표시되지 않는다. 판정은 사람 확인 항목 H12 그대로다

### 회귀 스팟 체크 (항목 7)

| 항목 | 결과 |
|---|---|
| 7상태 프레임 | 강제 상태 7개를 다시 실행했다. 그려진 프레임 228개 모두 최초 QA 실행의 이미지 해시와 같다(**새 해시 0**) |
| 클릭 추종 | 커서 고정 뒤 30프레임 중 30프레임 일치, 호출 14회 = 안/밖 전환 14회 |
| 동작 줄이기 | 켜는 즉시 정지 1프레임·켠 동안 tick 0, 끄면 1.5초에 9프레임 재개. 처음부터 켜면 정지 포즈 2장만 |
| 유휴 하향 | idle tick 예약 최솟값 250ms |
| HQ opt-in | 캔버스 1 · 모션 프레임 0 · tick 0 · 가시 bbox 156×180 · 부분 알파 0 · 안쪽 → 클릭 받음, 바깥 → 통과 |

### 관찰(결함 아님 · 이번 PR 범위 밖)

- **O1 세션이 아주 많으면 첫 스캔이 수 분 걸림(M2 모니터).** 세션 5,000개(약 2GB, 프로젝트 50개)인 가상 루트에서 첫 true 스냅샷이 **약 303초** 뒤에 왔다. 그중 약 294초는 `discoverAll`이 끝나기 전(감시자 준비·탐색 단계)이었다. 세션 1,000개(약 400MB)는 1.3초였다. 세션 수에 따라 시간이 선형보다 크게 늘어난다. 이 기기의 실데이터는 세션 파일 19개(디렉터리 30개)라 해당하지 않는다. 다만 세션이 수천 개인 사용자는 그동안 그루가 idle만 보인다(H12 구간이 몇 분으로 늘어남). 원인 분석은 하지 않았다. backend 관측 대상이다
- **O2 시각 기준 판정의 한계(설계대로).** 시작 뒤 쓰였지만 timestamp가 시작 이전인 기록(q5)과, timestamp가 5분 넘게 미래이면서 진행 중 상태를 거치지 않은 종료(q3)는 표시되지 않는다. 시계가 크게 틀린 경우에만 생긴다. 오탐(crashed 고정) 대신 미표시를 택한 계약(`agent-log/interfaces.md` v2.2)과 맞다

### 실행·정리 기록

- 실행: `npm test` 508 통과 · `npm run build` · `npm run snapshot:check`(Node 24.22.1). 앱 실행 약 25회. QA Vite(127.0.0.1:5199)와 Electron 단독 인스턴스는 한 번에 하나씩만 띄우고 실행마다 종료했다. 마지막에 Geurus Electron·QA Vite 잔여 프로세스 0을 확인했다(5190 포트 vite는 다른 프로젝트 것이라 손대지 않음)
- 권한을 바꾼 fixture(`n1-ts`·`n1-nots`)는 `644`로 되돌린 것을 확인한 뒤 삭제했다. 뮤테이션용 렌더러 사본, 대량 세션 fixture(2GB·400MB), 경계·재로드 fixture도 삭제했다
- 저장소 변경은 이 절 추가뿐이고 커밋하지 않았다. `npm run build`가 `dist/`·`dist-electron/` 산출물을 다시 만들었다(추적 대상 아님)
