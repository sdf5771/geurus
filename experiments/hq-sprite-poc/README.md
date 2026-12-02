# Geurus HQ Sprite PoC

고해상도 그루 스프라이트를 검증하는 격리 실험 공간이다. 사용자 승인 전에는 이 폴더의 어떤 파일도 기존 `src/sprite/`, 런타임 atlas, `docs/design/` 정본을 대체하거나 애플리케이션 빌드에 포함하지 않는다.

## 현재 단계

- canonical identity reference: 확정
- 48×52 정지 마스터: **격리 PoC 후보 제작·자동 픽셀 QA 통과**. [원본](master/neutral-48x52.png) · [4× 시트](master/neutral-192x208.png) · [원본 대조](master/identity-comparison.png) · [검증 보고서](master/qa-report.md). vision/QA 독립 검토 전 제품 승격 금지
- 첫 앱 비교 크기: 사용자 선택 B, 96×104 셀. [정지 미리보기](master/neutral-preview-B-96x104.png)만 제작했고 앱에는 아직 미연결
- idle 8-frame strip: v1 후보 생성, identity·alpha QA 실패로 미승격
- working/tool/spawn 및 잎 변주: idle 승인 전 진행하지 않음

## 폴더

- `reference/`: 사용자 확정 기준 이미지와 identity 명세
- `master/`: 실제 논리 픽셀 정지 셀과 4× 시트, B 크기 미리보기, QA 증거
- `scripts/build_hq_master.py`, `scripts/verify_hq_master.py`: 정지 셀 재생성·검증
- `idle/`: idle 생성 후보·분리 프레임·최종 strip
- `qa/`: contact sheet·루프 미리보기·검증 기록

## 후보 상태

- `idle/candidates/idle-strip-v1.png`: 정확히 8포즈와 마지막 blink는 충족했으나 canonical보다 잎·눈이 작고 몸통이 납작하며 붉은 가장자리 픽셀이 남아 실패
- `preview/idle-4frame-preview.webp`: `neutral → inhale → neutral → blink` 방향 확인용 미리보기. vision 검토 결과 표시 가능하지만 blink 프레임의 전체 실루엣 축소 pop 때문에 제품 승격 금지
- `preview/v2/breathing-with-blink.webp`: 승인된 neutral에서 결정적으로 파생한 호흡·독립 blink 미리보기. QA·vision 재검증 PASS. 기존 런타임 자산으로는 아직 승격하지 않음
- `codex-imagegen/`: Codex 이미지 생성 정지 시안 비교. [1차](codex-imagegen/README.md)·[2차](codex-imagegen/iteration-2/README.md) 모두 원형 비교에는 쓸 수 있으나 부분 투명 픽셀이 가시 영역의 99% 이상이라 픽셀 자산 QA 실패, 앱 미연결
- 다음 반복은 행 전체에서 정체성을 다시 그리게 하지 않고, canonical 기준 셀을 먼저 정규화한 뒤 작은 변형을 만드는 방식으로 진행

## 승격 조건

1. 8프레임 identity 일관성 통과
2. baseline·앵커·투명도 검사 통과
3. 실제 표시 크기에서 픽셀 선명도 확인
4. 사용자 승인
5. 기존 스프라이트 보존·교체 정책 별도 확정
