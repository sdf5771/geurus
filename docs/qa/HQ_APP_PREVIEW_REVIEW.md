# HQ 앱 비교 모드 코드 리뷰

**대상:** 로컬 HQ B opt-in 비교 구현  
**리뷰 범위:** `src/main.tsx`, `src/overlay/HqPreviewStage.tsx`, `src/overlay/hqPreview.ts`, `src/overlay/hqPreview.test.ts`, 48×52 마스터 import 및 기존 `OverlayStage`/hit tracker/ignore-mouse 계약  
**기준:** 사용자 선택 48×52 논리 마스터·첫 비교 B 96×104 셀·기본 자산 유지, `experiments/hq-sprite-poc/hq-design-spec.md`, `docs/qa/HQ_APP_PREVIEW_QA.md`  
**Figma 명세:** URL 없음. 저장소 HQ 제작 명세로 대조했다.

## Blocker

- 없음.

## Major

- `src/overlay/hqPreview.ts:49` — 비정수 DPR에서 `round(2 × DPR)`을 써서 B 셀의 **CSS 크기가 96×104로 유지되지 않는다**. 예를 들어 DPR 1.25에서는 논리 픽셀당 3 기기 픽셀이라 셀은 115.2×124.8 CSS px, 불투명 bbox는 93.6×108 CSS px가 된다. DPR 1.5에서는 정확히 96×104이고 DPR 1.75에서는 약 109.7×118.9다. 앱 비교 크기 및 클릭 면적이 모니터 배율에 따라 크게 달라져 동일한 B 조건 비교로 해석할 수 없다. `src/overlay/hqPreview.test.ts:27-41`은 DPR 1·1.5·2만 확인하며, QA 실측도 DPR 2에 한정된다. **수정 담당: frontend.** 첫 비교를 DPR 1·1.5·2로 제한하거나, 비정수 DPR에서 목표 CSS 크기와 픽셀 격자 품질의 허용 오차를 디자인과 합의해 배율·히트박스를 다시 검증해야 한다. `experiments/hq-sprite-poc/app-preview.md:5`에는 차이가 이미 고지돼 있으므로 숨은 결함으로 취급하지 않지만, 제품 크기 채택 전에 해결할 주요 계약 문제다.

## Minor

- `src/main.tsx:12-17` — HQ 비교 모드에서도 기본 아틀라스 전체를 선굽기한다. 화면은 HQ만 쓰므로 실험 실행 시 불필요한 시작 연산·메모리가 든다. 옵션 판정을 굽기보다 먼저 하고 기본 경로에서만 굽도록 분리하면 비교 실행 시간이 명확해진다.
- `src/main.tsx:14` — `VITE_GEURUS_HQ_PREVIEW`는 개발 전용 조건이 아니므로 `VITE_GEURUS_HQ_PREVIEW=1 npm run build`에도 HQ가 내장된다. opt-in 실험으로는 의도에 맞지만 배포 빌드에 환경값이 남으면 기본 자산 보존 가정이 깨진다. 배포 절차에서 플래그를 고정하거나 개발 환경으로 한정하는 가드가 필요하다. 현재 일반 `npm run build`에서는 기본 분기다.

## 확인한 계약과 장점

- `src/overlay/HqPreviewStage.tsx:35-36,87-95` — 마운트 시 클릭 통과를 동기화하고, 이미지 로드 실패·크기 불일치·부분 알파 오류에서는 그리기/히트 리스너를 붙이지 않는다. 정리 시에도 클릭 통과로 복귀한다. 이미지 오류가 클릭 가로채기로 이어지지 않는다.
- `src/overlay/hqPreview.ts:18-58` — 실제 알파 bbox에서 반열림 CSS 좌표의 클릭 사각형을 계산한다. 기존 `OverlayStage`와 같은 잎 사이 투명 틈 포함 정책이고, DPR 1·1.5·2의 계산값은 그린 기기 픽셀과 맞는다.
- `src/main.tsx:20-24` — `AgentSnapshotConnection`이 분기 밖이라 M2 구독을 보존한다. HQ 옵션이 없으면 기존 `OverlayStage`를 표시한다. `src/overlay/HqPreviewStage.tsx:2`는 격리 PoC 마스터를 import하며 기본 팔레트나 아틀라스를 교체하지 않는다.
- `docs/qa/HQ_APP_PREVIEW_QA.md:12-17` — Electron DPR 2에서 HQ 78×90 CSS px bbox, 불투명 기기 픽셀과 부분 알파 0, 기본 모드 24×30 CSS px bbox를 실측했다. 다만 실제 main IPC 클릭 상태 전환과 OS 뒤 창 클릭은 미검증이다.

## 검증

- Node 24.21.0에서 `npm run build` 통과: renderer/main/preload 빌드 및 TypeScript 통과.
- `npx vitest run src/overlay/hqPreview.test.ts`: 5개 테스트 통과.
- 실제 OS 클릭 통과, Spaces/전체 화면, DPR 1·1.25·1.75 실표시는 이 코드 리뷰에서 검증하지 않았다. 별도 실기기 QA가 필요하다.

**종합 평가:** Blocker 0 / Major 1 / Minor 2. **판정: 실험 진행 가능, 제품 기본 크기 채택은 보류.** 비정수 DPR의 B 크기 계약과 OS 클릭 통과가 해결·검증되면 재리뷰한다. 기존 기본 경로의 코드상 회귀는 발견하지 못했다.
