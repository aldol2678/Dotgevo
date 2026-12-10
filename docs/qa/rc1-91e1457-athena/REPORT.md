# V2.1 RC1 독립 검수 보고 — 소스·기하·회귀 (ATHENA)

- 검수자: 아테나
- 대상: `91e1457df2170a2372a8dcbbc324e8b60dc6ea11` (PR #36 Draft, 브랜치 `ark/v2.1-fold-cut-m0-m2`)
- 비교 기준: main `4a1685bc25935f6fbeb3f62fd1c30b3cb20a6470`
- 검수일: 2026-12-10
- 방식: 해당 SHA를 격리 worktree로 checkout해서 읽기·실행·증거 수집만 했습니다. RC1 브랜치는 바꾸지 않았습니다. 이 폴더는 main에서 새로 딴 별도 브랜치에만 있습니다.
- 환경: Linux 컨테이너, Node v22.23.5 (V8 12.4.254.21), Playwright 1.62.0, Chromium headless shell 158.0.8127.88, 소프트웨어 렌더링. 실제 GPU·실기기·사람·소리 없음.

아래 "실행"은 제가 직접 돌려 로그를 남긴 것이고, "열람"은 코드를 읽기만 한 것입니다.

## 판정 요약

| # | 항목 | 판정 | 근거 |
|---|------|------|------|
| 1 | 변경 범위, V1/V2 기본 경로·올가미·BASIC FOLD·GDD v2.0·M4/M5 원본 보존 | PASS | 실행 (git) |
| 2a | Node 전체 독립 실행 | PASS | 실행: 238/238, `node-test-rc1.tap` |
| 2b | FREE FOLD 기하 (3~32 볼록, 양방향 winding, 경계·슬리버·비정상 좌표, 보존, 0/90/180°, 양쪽 면, 프레이밍) | PASS | 실행: 제가 따로 짠 무작위 검사 60,000면 + 꼭짓점 근접 160,420건, 실패 0 |
| 2c | FREE FOLD 입력 상태 | PASS (헤드리스 한정) | 실행: 후보 스모크 15/15 중 M6·RC1 터치 테스트 포함. 코드 열람. 실기기 터치는 범위 밖 |
| 3a | CUT/PASTE/FOLD/EXTRUDE/rub, 고속 탄, 만료·재사용·중복 소비·점수 오염 | PASS | 실행: 독립 검사 46/46, `foldcut-probes.out` |
| 3b | flag-off 기존 V2 동등성 | PASS (시뮬레이션) | 실행: 300판·1,528,646틱 틱 단위 비교, 차이 0 |
| 3c | 시드 1~60 전투/VIEWPORT 재현, M5 원본 대조 | 조건부 PASS | 실행: Chromium 158에서는 전 행 일치. 인계서 명령 그대로 Node 22.23.5에서는 불일치 (F1) |
| — | 실제 GPU·실기기·사람 손·소리, 배포 프리뷰 | HOLD | 제 환경에서 불가 |

차단 결함은 찾지 못했습니다. 권고는 맨 아래에 있습니다.

## 1. 변경 범위와 보존

- RC1 HEAD = `91e1457…`, merge-base = main `4a1685b…`. 커밋 16개, 파일 30개, +20832/−11.
- 기존 파일 중 바뀐 것은 7개뿐: `balance.json`(`FOLD_CUT` 블록 추가), `src/v2/copy.js`, `core.js`, `main.js`, `render.js`, `windows.js`, `tests/v2_smoke.py`.
- V1 파일, `docs/gdd/gdd-v2.0.md`, `src/v2/lasso.js`, `src/v2/bot.js`는 손대지 않았습니다.
- `docs/qa/v2.1-m4-balance-20261210.json`은 `fd4c721` 이후, `docs/qa/v2.1-m5-balance.json`은 `97e2dd6` 이후, `src/v2/fold.js`(BASIC FOLD)는 `3295691` 이후 변경 없음.
- `balance.v2`는 `FOLD_CUT`을 빼면 main과 값이 모두 같습니다 (`flagoff-equiv.out`).

## 2. Node 전체와 FREE FOLD

- `node --test games/jeomjeom/tests/*.test.mjs` → 238 통과, 0 실패 (`node-test-rc1.tap`). CI는 Node 24이고 저는 Node 22.23.5입니다.
- `freefold-fuzz.mjs`: 무작위 엄격 볼록면 60,000개(꼭짓점 3~32, 양방향 winding, 납작한 면, 15%는 약 8e5까지 평행이동). 유효 분할 59,599건, `no-split` 401건. 다음 모두 실패 0:
  면적 보존, 슬리버 0.5% 이상, 두 조각이 볼록이고 원래 면 경계 위, 올바른 쪽, 힌지 끝이 경계 위, 단위 법선, 입력 불변, 접기 강체성(점간 거리, 힌지까지 거리), 힌지 고정, 0° 평면, 90° 높이 = 거리, 180° 거울상, z ≥ 0, 양쪽 면, 투영 면적, 0~180° 전체가 미리보기 상자 안.
- 거절 사유 확인: 같은 점 → `short-axis`; 변을 따라/변 바로 밖/모서리 접선/빗나감/0.4% 슬리버 → `no-split`; 안에서 멈춤·시작 → `short-stroke`; NaN·Infinity·1e9·문자열·null 좌표는 예외 없이 거절. 0.6% 슬리버, 모서리-모서리, 변 위 끝점은 허용.
- 잘못된 면 거절: 오목, 나비넥타이, 오각별, 일직선 꼭짓점, 중복 꼭짓점, 2점, 33점, 면적 0, 배열 아님, NaN, 두 번 감긴 사각형.
- `freefold-nearvertex.mjs`: 꼭짓점·변을 0~1e-3 오프셋으로 겨눈 접선 160,420건(5e5 평행이동 포함) → 정상 125,840, `no-split` 34,580, 문제 0.
- 후보 브라우저 스모크 `python tests/v2_smoke.py -v` → 15/15 (`v2-smoke-rc1.out`). `test_m6_free_fold_lab_pointer_and_angle`, `test_rc1_mobile_touch_and_cancel` 포함. 헤드리스 에뮬레이션이며 실기기 검증이 아닙니다.
- 열람 메모: `geometry.js`는 절대 EPS 1e-7과 좌표 한계 1e6을 씁니다. 실습 화면은 좌표를 정수로 반올림하므로 문제될 범위가 아니고, ×1e-4~×1e3 크기와 8e5 평행이동에서 실행으로 확인했습니다.

## 3. 전투 연동

### 3a. 독립 검사 46/46 (`foldcut-probes.mjs`)

- 고속 탄: 100~60,000 px/s 무작위 40,000발, 관통 0. 벽 두 개를 지나는 탄은 먼저 만나는 벽에 맞음. HP 1 벽은 한 번 막고 사라짐.
- 재료: `MIN_PIECES` 미만·창에 맞지 않는 종류는 재료가 안 됨. 재료는 한 번만 잡히고 덮어쓰이지 않음.
- 붙여넣기: 비정상 좌표는 벽을 만들지 않고 재료도 유지. 화면 밖 요청은 경기장 안으로 보정. 쿨다운 2.5초, 벽 상한 2개, 쿨다운 중 시도해도 재료 유지.
- 벽 수명 8.000초. 큐브 벽만 접힘. 같은 벽 재접기 거절. 접기 0.35초·90°. 보강은 한 번만(+3), 이전 피해는 회복 안 됨, 수명 연장 없음. 남은 수명이 `FOLD_S` 이하면 접기 불가. 접는 중 부서진 벽은 보강 없이 제거.
- 콤보: 안 접힌 벽·접는 중인 벽은 콤보 대상 아님. 접힌 벽은 한 번만 소비.
- rub: 무작위 띠 19,937개, 조밀 표본과 판정 불일치 0. 게임 루프에서 벽 제거와 `wallErase` 이벤트 확인.
- 점수 오염: PASTE 도구를 올가미로 잡아도 점수·찢기 게이지·콤보·포획 수·빈 올가미 수·무기 수 변화 없음.
- 창 전환과 재시작은 벽·재료·쿨다운을 모두 비움. flag off에서는 `edit` 객체와 도구가 생기지 않음.
- EXTRUDE: 접힌 벽이 있으면 콤보 기둥(보스 −2), 없으면 일반 기둥. 보스 HP 1에 콤보 2 피해는 HP 0에서 한 번만 집계. 보스 등장 전에는 벽을 소비하지 않음.

### 3b. flag-off 동등성 (`flagoff-equiv.mjs`)

main과 RC1(flag off)을 시드 1~60 × {기본, god, PAINT 시작, VIEWPORT 시작, VIEWPORT+god} 300판에 대해 매 틱 상태·이벤트·엔티티 좌표를 비교했습니다. 1,528,646틱, 차이 0.

### 3c. 밸런스 재현

| 실행 | 엔진 | 전투 base/edit 승 | VIEWPORT base/edit 승 | 커밋된 240행과 일치 |
|------|------|------|------|------|
| 커밋된 `v2.1-rc1-balance.json` | 미상 | 21 / 21 | 54 / 55 | — |
| 제 재실행 | Chromium 158.0.8127.88 | 21 / 21 | 54 / 55 | 240/240 |
| 제 재실행 | Node 22.23.5 | 16 / 18 | 54 / 55 | 전투 base 15/60, edit 15/60; VIEWPORT 52/60, 52/60 |

M5 실험 660판(`v21-balance-lab.mjs`)도 같습니다. Chromium 158에서는 커밋된 `v2.1-m5-balance.json`과 전 행이 같고 선택도 `COOLDOWN`입니다. Node 22.23.5에서는 flag-off 기준선부터 다르고(훈련 11/30 대 10/30, 홀드아웃 5/30 대 11/30) 선택이 `LIFE`로 바뀝니다 (`cmp-m5-node22.out`, `cmp-m5-chromium158.out`).

같은 엔진에서 반복하면 결과는 같습니다(결정적).

## 발견 사항

### F1. 밸런스 수치가 JS 엔진에 따라 달라짐 — 심각도 중간 (증거·방법, 게임 결함 아님)

- 원인(실행으로 확인): `Math.sin(2.5)`가 Node 22.23.5에서 `0.5984721441039564`, Chromium 158에서 `…565`. 마지막 자리 차이가 전투 중 증폭되어 봇의 승패가 갈립니다.
- RC1이 만든 문제가 아닙니다. main의 flag-off 판도 엔진에 따라 다릅니다 (`base-arm-at-4a1685b.json` 대 `chromium-arms.json`).
- 영향
  - 인계서의 재현 명령 `node games/jeomjeom/tests/v21-balance-lab.mjs`는 Node 버전에 따라 커밋된 원본과 다른 숫자를 냅니다.
  - M5의 `COOLDOWN` 선택은 엔진만 바꿔도 `LIFE`로 뒤집힙니다. 후보 간 차이가 엔진 잡음보다 작습니다. 인계서가 이미 적은 "확실한 개선은 없음"과 같은 방향입니다.
  - GDD v2.0 수용 기준 61 "같은 시드 + 같은 입력 = 같은 판"은 같은 엔진 안에서만 성립합니다. 브라우저가 다르면 같은 시드 링크가 다른 판이 될 수 있습니다.
- 추정(미확인): 커밋된 수치는 Chromium 계열과 같은 삼각함수 구현을 쓰는 엔진에서 나왔을 것입니다. CI가 쓰는 Node 24에서는 확인하지 못했습니다.
- 제안: 밸런스 원본 JSON에 엔진·버전을 기록하고 인계서에 재현 엔진을 명시. 엔진 간 재현이 필요하면 시뮬레이션의 삼각함수를 자체 구현으로 바꾸는 패치를 별도 브랜치로 제안할 수 있습니다.

### F2. 보스 무적 시간 중 콤보를 쓰면 접힌 벽만 사라짐 — 심각도 낮음 (설계 메모)

- 위치: `src/v2/core.js:302-304`(`queueExtrude`가 벽을 즉시 소비) + `core.js:100`(`hitCd > 0`이면 피해 없음).
- 재현: `foldcut-probes.mjs`의 V3. 보스 `hitCd = 5`에서 접힌 벽을 두고 EXTRUDE → 벽 소비, 보스 HP 5 → 5.
- 제안: 무적 중이면 벽을 소비하지 않거나 돌려주기. 채택 여부는 기획 판단입니다.

### F3. flag off에서도 바뀌는 렌더 한 곳 — 심각도 낮음

- 위치: `src/v2/render.js:633`. 도움말 글자의 y좌표를 경기장 안으로 묶는 처리가 flag와 무관하게 들어갔습니다.
- 시뮬레이션에는 영향이 없고(3b) 화면 가장자리의 글자 위치만 달라집니다. "기본 V2 경로 불변"의 예외로 인계서에 적어 두는 것이 맞습니다.

### F4. 탄 충돌은 확장 사각형 판정 — 정보

모서리에서 반지름의 최대 0.413배까지 더 막습니다(무작위 40,000발 중 125발). 플레이어에게 유리한 쪽이고 관통은 없습니다.

## 검증하지 못한 것

- 실제 GPU 부하, 실제 Android, 사람 손 플레이, 음향: 제 환경에 없음.
- 배포 프리뷰(`*.pages.dev`): 제 환경의 네트워크에서 차단되어 열지 못했습니다. 브라우저 확인은 모두 로컬 checkout 기준입니다.
- Node 24(CI 버전)와 다른 Node 버전에서의 밸런스 재현: 제 환경에는 Node 22.23.5만 있습니다.
- 오목 다각형, 다중 접기, FREE FOLD의 전투 연동: 요청서에서 범위 밖.

## 권고

- 소스·기하·회귀 관점에서 RC1을 flag 기본 off인 opt-in 후보로 유지하는 데 차단 결함은 없습니다.
- 공식 채택 전 권장: F1에 따라 밸런스 근거에 엔진을 명시하고 "개선 없음"을 전제로 판단할 것, F2 채택 여부 결정, F3를 인계서에 기재.
- 실기기·실GPU·사람 손 항목이 HOLD이므로 출시 판정은 계속 HOLD가 맞습니다. 최종 판정은 알돌님 몫입니다.

## 재현 방법

```
git worktree add --detach ../rc1 91e1457df2170a2372a8dcbbc324e8b60dc6ea11
git worktree add --detach ../main 4a1685bc25935f6fbeb3f62fd1c30b3cb20a6470
E=docs/qa/rc1-91e1457-athena
(cd ../rc1 && node --test games/jeomjeom/tests/*.test.mjs)
node $E/freefold-fuzz.mjs        "$PWD/../rc1"
node $E/freefold-nearvertex.mjs  "$PWD/../rc1"
node $E/foldcut-probes.mjs       "$PWD/../rc1"
node $E/flagoff-equiv.mjs        "$PWD/../main" "$PWD/../rc1"
node $E/rc1-repro.mjs            "$PWD/../rc1"
(cd ../rc1 && node games/jeomjeom/tests/v21-balance-lab.mjs > /tmp/m5-rerun.json)
node $E/cmp-m5.cjs /tmp/m5-rerun.json ../rc1/docs/qa/v2.1-m5-balance.json
python3 $E/engine_check.py   "$PWD/../rc1" /tmp/chromium-arms.json
python3 $E/m5_in_chromium.py "$PWD/../rc1" /tmp/m5-chromium.json
(cd ../rc1 && python3 tests/v2_smoke.py -v)
```

## 파일

| 파일 | 내용 |
|------|------|
| `node-test-rc1.tap` | Node 전체 실행 원본 |
| `freefold-fuzz.mjs` / `.out`, `freefold-nearvertex.mjs` / `.out` | FREE FOLD 기하 검사 |
| `foldcut-probes.mjs` / `.out` | 전투 연동 46개 검사 |
| `flagoff-equiv.mjs` / `.out` | flag-off 틱 단위 동등성 |
| `rc1-repro.mjs` / `rc1-repro.json` | 240판 재현 (Node 22) |
| `m5-rerun.json`, `cmp-m5-node22.out` | M5 실험 재실행 (Node 22)과 대조 |
| `m5_in_chromium.py`, `m5-rerun-chromium.json`, `cmp-m5-chromium158.out` | M5 실험을 Chromium 158에서 재실행 |
| `engine_check.py`, `chromium-arms.json`, `cmp-rc1-chromium158.out`, `engine-probe-node22.out` | 240판을 Chromium 158에서 재실행, 엔진 삼각함수 비교 |
| `base-arm.mjs`, `base-arm-*.json`, `edit-arm-src.json`, `cmp-arms.cjs`, `cmp-m5.cjs` | main·이전 커밋·RC1의 Node 22 기준선 |
| `v2-smoke-rc1.out` | 후보 브라우저 스모크 15/15 |
