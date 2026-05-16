Sample Mangler
==============

Sample Mangler is a desktop audio batch tool for building new WAV files from
imported source material. It began as the Guitar Art visual synth, but the
current app is focused on sample library management, source grouping, and
deterministic composite rendering.

Current Functions
-----------------

- Import WAV, MP3, AIF, and AIFF files into a managed Source Library.
- Drag files directly into the Import Group or add existing library items.
- Reorder sources, adjust per-source gain, mute sources, and clear the group.
- Render one file or a batch of up to 64 composite WAV files.
- Select one or more composite techniques:
  - Layer Mix
  - Sequence / Splice
  - Convolution
  - Band Split Recombination
  - Envelope Transfer
  - Granular Weave
- Use a numeric seed so batch output can be reproduced.
- Choose peak normalization or leave output unnormalized.
- Keep generated composites in the same library as source files.
- Rerun a generated composite recipe by restoring its source order, gains,
  technique, seed, and normalization.
- Delete source or composite items from the managed library.

Storage
-------

The app copies imports and generated files into Electron's app data folder.
On macOS development builds this is typically:

  /Users/ben/Library/Application Support/sample-mangler/audio-lab/

Source files are stored in:

  audio-lab/originals/

Generated composite WAV files are stored in:

  audio-lab/composites/

Library metadata is written to library.json and, when Node's SQLite API is
available, library.sqlite.

Stack
-----

- Electron desktop app packaged with Electron Forge.
- Vite builds the Electron main, preload, and renderer targets.
- React + TypeScript power the renderer UI.
- Electron preload exposes a narrow IPC bridge for library, import group, and
  composite rendering operations.
- Rust native audio engine exposed to Node through napi-rs.
- Symphonia decodes imported audio formats for native composite rendering.
- CPAL is still present for native audio input and recording support inherited
  from the earlier app.
- rustfft and DSP utilities remain in the native engine.
- Playwright runs the renderer smoke test.

Project Layout
--------------

- src/main: Electron main process, IPC handlers, managed library storage, and
  batch render orchestration.
- src/preload: Safe renderer bridge exposed as window.sampleMangler.
- src/renderer: React UI and client wrappers for library, import group, and
  render APIs.
- src/shared: Shared TypeScript types, IPC channel names, and composite
  technique definitions.
- native/audio-engine: Rust napi-rs binding, audio decoding, DSP helpers, and
  composite render implementations.
- scripts: Smoke-test utilities.

Development
-----------

Install dependencies:

  npm install

Run the app in development:

  npm run dev

Run Electron without rebuilding the native engine:

  npm start

Checks
------

Type-check TypeScript:

  npm run typecheck

Run native Rust tests:

  npm run test:native

Run the renderer smoke test:

  npm run test:renderer

Run the full test suite:

  npm test

Packaging
---------

Package the app:

  npm run package

Build distributables:

  npm run make
