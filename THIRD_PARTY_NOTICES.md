# Third-party notices

Spellbound's original source code is MIT-licensed (see `LICENSE`). The following third-party material is
distributed with it or in its build, under its own licence. Every audio file's source, pinned version and
processing is recorded in [`docs/audio-licenses.md`](docs/audio-licenses.md).

## Audio samples (all CC0 1.0, public domain dedication)

| Used for | Folder | Source |
| --- | --- | --- |
| Piano (Lunara's Lament, the foundation) | `public/audio/signature/piano/` | VCSL (Versilian Community Sample Library), Kawai upright piano |
| Bells (Solenne's Ascent) | `public/audio/cinematic/bells/` | VCSL vibraphone |
| Violins and cellos (The Hollow Requiem) | `public/audio/cinematic/` | VSCO 2 Community Edition |
| Older experiment routes only | `public/audio/hybrid-dark/`, `public/audio/signature/guitar/` | VCSL; Karoryfer "Black And Green Guitars" |

CC0 places no conditions on reuse; the sources are credited anyway. The pad, bass, drums, chime and Vesper's
voice are synthesized in the browser (no samples).

Guitar recordings by RJ Pasin, used only in a local listening experiment, are **not** part of this repository
or its build (they are git-ignored under `assets/imports/` and served only by the local dev server).

## Fonts

- **Cormorant Garamond** (500, 600 and 500 italic, latin), via `@fontsource/cormorant-garamond`.
  Copyright 2015 The Cormorant Project Authors. Licensed under the SIL Open Font License, Version 1.1
  (https://openfontlicense.org). The font files are bundled into the build unchanged.

## Libraries (bundled into the build)

- **Tone.js**: MIT License, Copyright (c) Yotam Mann.
- **React** and **React DOM**: MIT License, Copyright (c) Meta Platforms, Inc. and affiliates.

Development tools (Vite, TypeScript, Vitest, fast-check, @vitejs/plugin-react) are not shipped in the build.
