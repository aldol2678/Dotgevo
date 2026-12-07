# 자석 올가미 · 2D 잼 실험

기준: 인계 브랜치 `929caf4`. 아테나 PR #2, 아크의 오프닝 브랜치와 독립이며 지우개를 대체하지 않습니다.

`games/jeomjeom`에서 `python3 -m http.server 8000`을 실행하고
`http://localhost:8000/?boss=lasso`에서 플레이합니다. 일반 주소에서는 보스가 나타나지 않습니다.

- 점 → 선 → 면 진입 후, 붉은 점선이 닫히기 전 도형의 중심을 바깥으로 옮깁니다.
- 회피하면 손잡이가 열립니다. 손잡이를 둘러싸서 **기존 판정으로 인정되는 새 면**을 닫으면 반격합니다. 색 방울은 필수가 아니며, 이미 칠한 면은 새 면적으로 세지 않습니다.
- 두 번 반격하면 격파합니다. 피격 때는 기존 잉크 피해만 적용하며 완성한 면이나 유산을 지우지 않습니다. 주변에 반격할 빈 종이가 없으면 보스가 물러납니다.
- 주홍점의 기존 해금·진입 조건은 건드리지 않았습니다. 주홍점이 열리면 공격 예고선과 반격 손잡이는 즉시 사라집니다. 이 실험의 승리는 3D 진입 필수가 아닙니다.

검사: 저장소 루트에서 `node --test games/jeomjeom/tests/boss-lasso.test.mjs`.

## First-face ink feedback
The accepted face blooms from the closure point before joining the existing settled layer. First face: 0.52 s; later faces: 0.23 s. Uncolored faces stay outline-only, and reduced motion uses a localized outline accent without an expanding wash. No input lock or changes to face rules, score, or checkpoints. Compare with `?boss=lasso&facefx=off` to restore the previous visuals on the same branch.
