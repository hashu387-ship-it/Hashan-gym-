# Exercise player (vendored)

The 3D exercise player from https://github.com/cihataykas/talktofit-3d-exercises
(`web/src/player`, MIT License, Copyright (c) 2026 Mustafa Cihat Aykaş), with these changes:

- `skin.ts` blends poses with smooth curves and turns joints around their own pivots, so a rep has no jerks or squeezed limbs.
- The original `index.ts` was removed. `src/motion/engine.ts` replaces it with one shared stage, tempo, muscle heat, movement path and the mistake view.

The exercise data it plays lives in `public/3d/` and is imported with `scripts/import-3d.mjs`.
The gym machines in that data come from https://github.com/devteamdrew/gym3d (MIT); see
`public/3d/data/equipment/gym3d-LICENSE.txt`.
