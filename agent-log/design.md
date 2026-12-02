# 디자인 원본 · 브랜드 · 라이팅

> 최종 갱신: 2026-09-15

## 디자인 원본 (`docs/design/`)

Claude Design `https://claude.ai/design/p/090eeae0-32c6-408c-af34-5105f88aea58`에서 export → **5종만 남기고 정리** [사용자 지시 2026-09-15]

| 파일 | 정본·브리프 표기 | 내용 |
|---|---|---|
| `motion-system.html` | `Geurus_모션_시스템.html` | POSE 4종 · MOTION 7종 · EXPR(**옛 버전 — think에 zzz**) · `PAD_X/PAD_Y` · 앵커 |
| `screen-layout.html` | `Geurus_화면_구성.html` | BUBBLE · GARDEN |
| `finishing-set.html` | `Geurus_마감_세트.html` | LEAF · LEAF_OFFSET · AGENT_TYPE · TRAY · 빈 상태 · EXPR 5종(**최신**) |
| `character.html` | `GitGrove_Character.html` | 그루 팔레트 · 표정 · Do/Don't (GitGrove 원본) |
| `writing-guide.html` | `GitGrove_라이팅_가이드.html` | **프로젝트 라이팅 가이드** |

- 제거: `docs/design/CLAUDE.md`(GitGrove 디자인 프로젝트 지시문 — 자동 로드 혼동 위험), GitGrove 화면 시안 30여 개 등 60개 → 휴지통 `~/.Trash/geurus-docs-design-20260915-203759/`
- 에이전트에게 "GitGrove 기존 화면과 일관성"을 요구하지 않는다. 브랜드 기준은 위 5종 + 정본 4절
- `scripts/snapshot-sprite-original.mjs`가 `finishing-set.html`·`motion-system.html`을 입력으로 씀 → **docs/design은 저장소에 커밋해야 함**
- `docs/transcript-schema.md` = 정본의 `claude-code-transcript-schema.md`

## EXPR 이식 원본 — 키별 지정 ⚠️ [실측 2026-09-15]

zzz는 **`sleepy` 전용**(사용자 확정). 원본마다 버전이 달라 키별로 지정:

| 파일 | `think` | `sleepy` |
|---|---|---|
| `motion-system.html` | ✗ zzz `8,13`·`7,13` (옛 버전) | zzz 없음 |
| `character.html` | ✗ zzz 있음 | zzz 3개 |
| **`finishing-set.html`** | ✓ **zzz 없음** | ✓ **`5,13`·`4,14`** |

- `think`·`sleepy` ← finishing-set · `idle`·`happy`·`conflict` ← 두 파일 동일 · `blink`·`merge` ← motion-system
- 테스트로 고정: `EXPR.think`에 `z` 없음, `sleepy`에 `5,13`·`4,14`
- vision 독립 검증: PAL·POSE·LEAF·LEAF_OFFSET·EXPR·TRAY_GLYPH 원본과 일치, POSE×LEAF·EXPR 7종 PNG가 원본과 **바이트 동일**

## 원본 데이터 이슈 — 처리 완료

1. **stretch 잎 겹침 → C 확정** [사용자 2026-09-16]
   - 현상: `LEAF_OFFSET.stretch.spread=-1`이 중심 옆 열(7↔8)을 맞바꿔 서로 다른 키가 같은 칸으로 모임 — `triple` (1,7), `stem` (2,7)·(2,8), `bud` (1,7)·(1,8). 결과로 stretch × triple은 가운데 잎이 좌우 반전, stretch × bud는 봉오리 속 짙은 픽셀이 축소
   - **이식 오류 아님** — 원본 HTML 렌더와 PNG 바이트 동일(vision)
   - 조치: 그대로 두고 **정본 3-8에 적용 계약 명시**(패치는 키 삽입 순서대로, 겹치면 나중 키 우선). 재구현·리팩터에서 결과가 조용히 달라지는 것을 막기 위함
   - **3단계 재검토 예약**: 모션이 실제로 재생돼 stretch가 화면에 보일 때 어색하면 그때 디자인 원본을 손보고 다시 이식
2. **정본·PM 브리프 정정 완료** [사용자 허가 2026-09-16, PM 수정 — 정본 v2.6]
   - "행 8~11 좌표 4종 동일" → **EXPR이 덮는 칸** 기준임을 명시(squash 행 11의 1·12·14열은 다름)
   - "EXPR = 행 8~11" → `sleepy` zzz는 행 4~5, `conflict` 땀도 눈·입 밖임을 4중 레이어 설명에 추가
   - "표정 6종 · 288장" → **7종 · 336장**(정본 3-4·4-1, PM 브리프 8절)
   - 옛 파일명 → `docs/design/*` 현재 경로(정본 0-1·3-4·3-5·3-7·3-8·3-9·4절·9절, PM 브리프 2절)
   - PM 브리프 7절 트레이 메뉴 "종료·설정" → **`종료`만**(설정은 이후 단계)
   - 정본 2절 마일스톤 1 상태 → 완료(PR #1), 수동 검증 일부 대기 표기

## 브랜드 하드 룰 (vision 감사 · PM 머지 전 확인)

- 그루: **정수배 확대만**, 회전·기울임·blur·그림자 금지, 몸통 골드 `#e6a536`·새싹 그린 `#6fcf7c` 변경 금지, 팔레트 밖 색 금지, 스쿼시/스트레치는 그리드로
- 캔버스 이식: `width="1.02"` → 1 · 배율별 따로 굽기 · 패딩 셀 `PAD_X=5, PAD_Y=7` · 앵커 하단 중앙(8,16) · `imageSmoothingEnabled=false`
- 16px 미만은 잎 변주 생략(`leafFor` → `pair`)
- 트레이: 템플릿 이미지(검정+알파만), 2x는 정수 확대

## HQ 스프라이트 실험 방향 [사용자 확정 2026-09-18]

- 제작 기준은 사용자 확정 `experiments/hq-sprite-poc/reference/geuru-canonical-idle-v1.png`을 **유지**한다. Codex 이미지 생성 A/B는 명암·잎 형태 참고 자료이며 제품 자산으로 승격하지 않는다
- 기존 12색 밖의 **골드·그린 명암 단계는 HQ 실험에서 제한적으로 허용**한다. 추가 색의 정확한 수·HEX는 아직 정해지지 않았다. 기존 `docs/design/character.html`의 16×18 원본 팔레트와 현재 런타임 자산을 변경한다는 결정은 아니다
- 불투명 픽셀 셀·앵커·baseline·실제 앱 표시 크기 QA를 거친 뒤에만 제품 적용을 검토한다. 2차 생성 시안의 부분 알파 99.552%/99.532% 실패는 [실험 보고서](../experiments/hq-sprite-poc/codex-imagegen/iteration-2/README.md)에 기록
- web-design이 [HQ 제작 명세 초안](../experiments/hq-sprite-poc/hq-design-spec.md)을 작성했다 [2026-09-18]. 추가 골드·그린 4색과 48×52 논리 셀(192×208은 4× 시트), 앱 표시 크기 A/B/C는 **제안이며 미확정**. 기존 `reference/identity-spec.md`는 192×208을 제작 셀로 적고 있어 계약 충돌이 있다. 기존 neutral의 셀 점유율 60.4%×75.0%와 정체성 명세의 78~83%×84~87%도 달라 사용자 선택 대기. 앱 자산은 그대로 둔다
- 사용자 후속 결정 [2026-09-18]: **48×52 직접 제작**, 192×208은 4× 시트; 캐릭터 점유율 **가로 78~83%·세로 84~87%**로 다시 그리기; 첫 앱 비교는 **B 96×104 셀**. 제품 기본 크기는 실기기 QA 뒤 판단. 추가 4색의 정확한 HEX와 면적 제한은 아직 디자인 후보

## 라이팅

- 가이드: `docs/design/writing-guide.html` (`docs/WRITING_GUIDE.md`로 옮기는 작업은 **미완료**)
- 해요체·한국어 먼저·짧게·가운뎃점 `·`·서양 숫자(99+)·에러는 사유 먼저 코드 뒤·느낌표/과장/장식 이모지 금지
- 1단계 노출 텍스트는 트레이 메뉴 **`종료`** 하나 — GitGrove 트레이 선례와 동일, vision·qa 가이드 부합 확인

## HQ 그루 팔레트·idle 결정 [사용자 2026-12-02]

- 근거: Codex idle-8f 1차(`experiments/hq-sprite-poc/idle-8f/`)에 대한 Claude qa PASS·vision 부분 이탈(`claude-vision.md`). 중간 이탈 4건은 9/18 정지 마스터에서 물려받은 것이라 `master/vision-review.md`의 색·광원 통과 판정은 정정 대상
- 잎 주색은 밝은 새싹 그린 `L #6FCF7C`, 짙은 `l #3F9550`은 그늘에만
- 몸통 윗면(행 16~17 부근) 연두 띠 제거
- idle은 발 고정 제자리 호흡, 호흡 폭 2 논리 px
- blink는 호흡 루프에서 분리해 랜덤 간격으로 재생 (간격 범위 미정 — 기본 그루 M3 구현과 같은 규칙으로 맞춘다)
- 추가 4색 HEX는 **후보 유지·제품 팔레트 확정 보류**. vision 위치 규칙 보완안: `goldDeep`은 몸통 우하단·발 접합부만, `leafLight`는 잎 안쪽만, 어느 색이든 윤곽을 따라 긴 한 줄 띠 금지, 잎 계열 `L` 면적 > `l`, 20% 면적 상한은 보조 지표
- 교훈: 면적 가드레일만으로는 색 위치 이탈(필로 셰이딩·꼭지판 띠)을 못 잡는다 — 검수 항목에 색 위치 규칙을 넣는다
