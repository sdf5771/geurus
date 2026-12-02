# Codex 이미지 생성 2차 실험 (2026-09-18)

## 목적과 기준

사용자 확정 원형 `../../reference/geuru-canonical-idle-v1.png`을 편집 참조로 사용했다. `docs/design/character.html`의 기존 그루와 `../../reference/identity-spec.md`의 HQ 정체성을 유지하면서, 1차 후보의 거부 사유를 생성 프롬프트에 직접 전달했다. Figma URL은 제공되지 않았다. 내장 `image_gen`으로 생성한 단일 정지 시안이며 앱에는 적용하지 않았다.

| 방향 | 원본 결과 | 관찰 | 판정 |
|---|---|---|---|
| A: 절제된 계단 명암 | [geuru-stepped-shading-v2.png](geuru-stepped-shading-v2.png) | 기존 원형에 가장 가깝고 골드·그린 명암 군집을 정돈하려는 방향 | 비교용 시안 |
| B: 큰 잎과 단순한 명암 | [geuru-broad-leaves-v2.png](geuru-broad-leaves-v2.png) | 잎 분리와 몸통 명암 덩어리를 단순화하려는 방향. A와 시각적 차이는 작음 | 비교용 시안 |

## 실제 생성 프롬프트

두 호출 모두 `referenced_image_paths`에 `../../reference/geuru-canonical-idle-v1.png`을 넣었다. 아래는 내장 `image_gen`에 전달한 원문이다.

### A

```text
Use case: stylized-concept
Asset type: Geurus desktop overlay mascot sprite, single neutral idle pose exploration
Input image: canonical approved Geuru identity reference; preserve its identity and composition.
Primary request: Make one upgraded, exceptionally crisp pixel-art Geuru with restrained stepped gold and green shading. Keep the wide rounded gold seed body, central dark-green stem, two VERY LARGE broad rounded leaves with dark veins and upper-left highlights, two large navy SQUARE eyes with cream square highlights at upper left, two coral square cheeks, small horizontal dark-brown rectangular mouth, and two short wide separate brown root feet. Fixed upper-left light. Character upright and centered.
Scene/backdrop: genuinely transparent alpha background, no floor or shadow.
Style/medium: hand-placed orthogonal pixel clusters, deliberately coarse square pixel blocks. Every visible pixel must be fully opaque alpha 255; every background pixel alpha 0. Hard nearest-neighbor stair-step edges. Flat solid-color cells in discrete shading bands; no within-cell gradients.
Composition/framing: single character with clear margin, whole body and feet visible, centered on its vertical axis. Intended to be normalized later into a 192x208 transparent cell with baseline y=190 and anchor (96,190), and viewed at small desktop overlay sizes.
Constraints: preserve canonical face spacing, large leaf/body relationship and broad torso. Prior Codex A/B images failed because over 99% of visible pixels were partially transparent, and their 192x208 cell, baseline, anchor and small-size readability were unverified. Explicitly avoid that failure: binary alpha only and clear silhouette. Generate a single still image, not a spritesheet.
Avoid: outlines, antialiasing, semitransparent edges, blur, glow, drop shadow, continuous gradients, red fringe, backdrop, text, extra objects, tiny eyes, narrow rabbit-ear leaves, exaggerated pose.
```

### B

```text
Use case: stylized-concept. Geuru mascot sprite second direction: stronger broad leaf separation and simplified large shading clusters for tiny desktop overlay readability. Preserve canonical reference identity exactly: wide gold body, two large broad leaves, dark square eyes with cream square highlights, coral square cheeks, small brown rectangular mouth, two separate root feet, upper-left lighting. Single neutral still centered, genuine transparent background. CRITICAL: prior A/B generated images failed: over 99% of visible pixels had partial alpha; 192x208 cell and anchor/baseline and small display were not validated. Create hard orthogonal square pixel clusters with alpha only 0 or 255, solid stepped colors, absolutely no antialiasing, blur, gradient, semi-transparent edge, outlines, shadow, red fringe, props, text, or spritesheet. Preserve exact silhouette ratios and face positions. Intended for later normalization to 192x208 with baseline y190 and anchor (96,190).
```

## 원본 PNG 검증

Pillow로 RGBA 알파 히스토그램과 비투명 픽셀의 경계 상자를 읽었다. 생성 이미지를 변환하거나 픽셀을 수정하지 않았다.

| 후보 | 원본 크기 | 비투명 픽셀 | 부분 투명 픽셀 | 비투명 중 부분 투명 비율 | 알파 경계 상자 |
|---|---:|---:|---:|---:|---|
| A | 1205×1306 | 729,068 | 725,800 | 99.552% | `(0,62)–(1151,1252)` |
| B | 1205×1306 | 688,251 | 685,031 | 99.532% | `(0,39)–(1175,1250)` |

**결론: 이전 거부 사유가 해소되지 않았다.** 명시적으로 이진 알파를 요구해도 출력은 거의 전체 가시 영역에 부분 알파를 가진다. 192×208 셀, `(96,190)` 앵커·`y=190` baseline, 실제 앱 표시 크기도 검증되지 않았다. 눈으로 볼 때 큰 잎·사각 눈·넓은 몸통·분리된 발의 원형은 대체로 보존되어 취향 비교 자료로는 쓸 수 있다. A/B의 시각적 차이가 작은 점도 한계다. 제품 자산 승격 및 기존 idle v2 대체는 불가하다.

## 다음 디자인 결정

사용자 선택 전 방향을 확정하지 않는다.

1. **기존 HQ 정본 유지**: 이미 정체성이 확정된 이미지에서 결정적 픽셀 제작을 진행한다. 형태 변경 위험이 가장 작다.
2. **A의 명암 방향**: 골드·그린 단계 명암을 더 다듬는다. 더 풍부한 인상이 가능하지만 팔레트 확장 범위 결정이 필요하다.
3. **B의 잎 방향**: 넓은 잎의 실루엣을 우선한다. 작은 크기에서 읽기 쉬울 가능성이 있지만 실제 앱 크기 확인이 필요하다.

**사용자 결정 [2026-09-18]: 기존 HQ 정본을 제작 기준으로 유지한다.** A/B는 명암·잎 방향 참고에만 쓴다. 기존 12색 밖의 골드·그린 명암 단계는 HQ 실험에서 제한적으로 허용한다. 정확한 추가 색과 셀·실제 앱 표시 크기는 아직 미확정이다. 이진 알파의 정규화 픽셀 셀을 별도로 제작하고 앵커·baseline·앱 크기를 검증해야 한다.
