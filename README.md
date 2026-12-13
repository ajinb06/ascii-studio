# ASCII Studio

ASCII Studio is a browser-based creative studio that turns images, videos, GIFs and text into ASCII artwork. Load a file, tune the character ramp, tone and colours, then export a PNG, plain text file, WebM video or animated GIF.

The app runs as a modern retro workstation: a dark terminal-styled interface with a live CRT preview, not a command-line utility. All processing happens in the browser tab. There is no backend, account or upload step.

![ASCII Studio — Image Studio preview](docs/screenshots/image-studio.png)

## At a glance

- **Workspaces:** Image, Video, GIF and Text, plus a local Gallery.
- **Export:** PNG, TXT, WebM video and animated GIF.
- **Processing:** 100% in the browser. No uploads, accounts or servers.
- **Stack:** React 18, TypeScript 5.6, Vite 6, Canvas 2D and IndexedDB.

## Table of contents

- [Features](#features)
- [Screenshots](#screenshots)
- [Technology stack](#technology-stack)
- [Getting started](#getting-started)
- [How it works](#how-it-works)
- [Local storage and privacy](#local-storage-and-privacy)
- [Accessibility](#accessibility)
- [Project limitations](#project-limitations)
- [Project structure](#project-structure)
- [Testing and build](#testing-and-build)
- [Future improvements](#future-improvements)
- [License](#license)

---

## Features

### Image Studio

- Upload a PNG, JPG, JPEG or WebP image by file picker or drag-and-drop.
- Adjust output width, brightness, contrast, character spacing and preview scale.
- Choose from six built-in character ramps, or type a custom ramp.
- Reorder, remove and reverse single characters in the ramp editor.
- Colour modes: Full RGB, Monochrome (custom ink), Green Phosphor and Amber Terminal.
- Background colour picker, background swatches and a transparent background option.
- Live ASCII preview with a copy-to-clipboard action.
- Export as PNG or TXT.

### Video Studio

- Load an MP4 or WebM video and watch it play as ASCII in real time.
- Play, pause, restart, seek and change playback speed (0.5×, 1×, 1.5×, 2×).
- Export the current output as a WebM video, with frame-rate selection and a progress readout.
- Generate an ASCII animation from a clip at 5, 10, 15 or 24 FPS.
- Play the generated animation with play/pause, restart, frame scrubbing, speed and loop controls.
- Export the generated animation as an animated GIF.

### GIF Studio

- Import an animated GIF by file picker or drag-and-drop.
- Play, pause, restart, scrub frames, change speed and toggle looping.
- Convert every frame with the same ramp, tone and colour settings.
- Export an animated GIF with size presets (Original, Small, Medium, Large, Custom), frame rate, colour and background options.

### Text Studio

- Type up to 600 characters and render them as ASCII.
- Font family (Monospace, Sans Serif, Serif), font size, bold, italic and alignment.
- Letter spacing, line spacing, output columns and output rows.
- Character ramp, colour mode, background and transparency controls.
- Copy the ASCII, export PNG or TXT, and save to the gallery.

### Gallery

- Save image, video-frame and text artworks to local storage.
- Search by name, filter by source type, and sort by newest or oldest.
- Preview a saved artwork with its saved settings.
- Download a saved artwork as PNG or TXT.
- Delete saved artwork, with a confirmation step.

---

## Screenshots

All screenshots are captured from the running application at 1440×900.

### Image Studio

![Image Studio](docs/screenshots/image-studio.png)

### Video Studio

![Video Studio](docs/screenshots/video-studio.png)

### GIF Studio

![GIF Studio](docs/screenshots/gif-studio.png)

### Text Studio

![Text Studio](docs/screenshots/text-studio.png)

### Gallery

![Gallery](docs/screenshots/gallery.png)

---

## Technology stack

| Area | Technology |
| --- | --- |
| UI | React 18.3 (`react`, `react-dom`) |
| Language | TypeScript 5.6 (strict mode) |
| Build tool | Vite 6 with `@vitejs/plugin-react` |
| Rendering | Canvas 2D API, DOM `<pre>` output |
| Video playback | HTML5 `<video>` element |
| Video export | `MediaRecorder` and `HTMLCanvasElement.captureStream()` (WebM) |
| GIF decoding | A small built-in GIF decoder running in a Web Worker, with a main-thread fallback |
| GIF encoding | A built-in GIF encoder (no external image library) |
| Storage | IndexedDB |
| Tests | Node's built-in test runner, test files bundled with esbuild (installed with Vite), plus `fake-indexeddb` for storage tests |

There are no component frameworks, state libraries or image libraries beyond React and the browser APIs above.

---

## Getting started

### Prerequisites

- Node.js 18 or newer (required by Vite 6).
- npm, which ships with Node.js.
- A modern Chromium-based browser for the full feature set (see [Project limitations](#project-limitations)).

### Clone and install

No repository URL is recorded in `package.json`, so use the URL of the copy you are working from:

```bash
git clone <repository-url>
cd ascii-studio
npm install
```

### Run the development server

```bash
npm run dev
```

Vite prints the local URL, usually `http://localhost:5173/`.

### Run tests

```bash
npm test
```

### Create a production build

```bash
npm run build
```

The output is written to `dist/`.

### Preview the production build

```bash
npm run preview
```

### Scripts

| Command | What it does |
| --- | --- |
| `npm run dev` | Starts the Vite development server. |
| `npm run build` | Type-checks the project with `tsc -b`, then builds with Vite. |
| `npm run typecheck` | Runs `tsc --noEmit` without building. |
| `npm test` | Runs the TypeScript test files with Node's test runner. |
| `npm run preview` | Serves the built `dist/` folder locally. |

---

## How it works

The processing pipeline is the same for every workspace, with a different source step at the front.

1. **Source loading.** The browser reads the file. Images are decoded into an `HTMLImageElement`. Videos are attached to a hidden `<video>` element. GIFs are decoded into full RGBA frames, in a Worker when available. Text is drawn onto a Canvas with the chosen typography.
2. **Sampling.** The source is drawn onto a small Canvas that matches the output grid. Each Canvas pixel becomes one ASCII cell. The grid keeps a 1:2 character aspect ratio so shapes stay in proportion.
3. **Luminance conversion.** Each sampled pixel gets a perceptual luminance value (ITU-R BT.709 weights). Brightness and contrast are applied first, and transparent pixels become spaces.
4. **Character ramp mapping.** The luminance is scaled across the active ramp. Dark pixels map to the left of the ramp and bright pixels to the right. A custom ramp is validated before use, with a fallback ramp when it is invalid.
5. **Colour rendering.** Full RGB keeps the source colour per character. Monochrome, Green Phosphor and Amber Terminal use one foreground colour. The preview is drawn as text in the page; exports are painted onto a Canvas with the same layout.
6. **Export.** PNG and TXT exports are generated from the same ASCII output. WebM export records a Canvas stream with `MediaRecorder`. GIF export renders each frame and encodes it with the built-in encoder. Every export uses a generated file name based on the source file and settings.

For video, frame capture seeks the video to each sampling time, so an exported animation has a fixed, repeatable frame rate rather than the display refresh rate.

---

## Local storage and privacy

- All processing happens in the browser. The source contains no network requests and no analytics.
- Nothing is uploaded. There is no server, login or cloud storage.
- The Gallery uses IndexedDB, database `ascii-studio-gallery`, with two object stores: `artworks` (full records) and `artworkSummaries` (light card data).
- A saved artwork contains the ASCII text, colour spans (for RGB), the settings used, and a PNG thumbnail up to 480 px wide. The original image, video or GIF is **not** stored.
- Original media is held only in memory while it is loaded, and object URLs are released when you replace or clear it.
- Storage is limited by the browser's IndexedDB quota. When the quota is full, saving fails with a message asking you to delete older artwork. The app does not set its own size cap on the gallery.
- Gallery data belongs to the browser profile and origin. Clearing site data removes it. Tabs of the same origin share it, but it is not synced between browsers or devices.
- The app keeps the last chosen settings only in memory; they reset on page reload.

---

## Accessibility

Implemented in the current code:

- All interactive controls are native buttons, inputs, selects and ranges, reachable by keyboard.
- Custom upload dropzones use `role="button"`, `tabIndex={0}`, and handle both Enter and Space.
- Visible 2 px focus ring in the sage accent colour on buttons, links, selects, inputs, text areas, sliders, swatches and dropzones.
- The transparent-background checkbox shows its focus ring on the visible toggle track.
- Dialogs trap Tab and Shift+Tab, close with Escape, block the background with `inert`, and return focus to the control that opened them.
- Radio-style groups are plain toggle buttons with `aria-pressed`, so they work with Tab, Enter and Space.
- Ramp tokens have accessible names such as "Character 4: `", and media sliders announce values such as "Frame 4 of 8".
- Toast-style status messages, errors and progress use live regions, alerts and progressbar roles.
- Contrast was tuned to WCAG 2.2 AA: normal text at least 4.5:1, large text at least 3:1, and control borders and the focus ring at least 3:1 against the dark surfaces.
- `prefers-reduced-motion: reduce` removes decorative motion: the loading spinner stops rotating, the status light stops pulsing, and press and hover scaling is removed. Loading text and state colours remain.

Untested or limited:

- No screen-reader testing has been done (for example NVDA, JAWS or VoiceOver).
- Browser testing has been done in Chromium only.
- Preset and colour-mode groups use Tab between options rather than arrow-key roving.
- There is no skip link.

---

## Project limitations

- **Image input:** PNG, JPG, JPEG and WebP, up to 25 MB. SVG, AVIF and HEIC are rejected. Animated WebP is loaded as a still image, not as an animation.
- **Video input:** MP4 and WebM, up to 250 MB. Decoding depends on the browser's codec support.
- **Video export:** WebM only, video only, with no audio track. It needs `MediaRecorder` and `canvas.captureStream()`, so a browser without both APIs cannot export, and WebM recording support varies by browser. Export is limited to 300 seconds and uses a default bitrate of 4 Mbps. Available frame rates are 15, 24, 30 and 60 FPS.
- **Video-to-ASCII animation:** clips up to 20 seconds, up to 480 frames, at 5, 10, 15 or 24 FPS.
- **GIF input:** up to 20 MB, up to 1200 × 1200 px, up to 180 frames, and a 24 million total-pixel budget per file.
- **GIF export:** up to 180 frames, 32–1200 px on each edge, 1.44 million pixels per frame, and a 24 million total-pixel budget. Large or long exports may be rejected with an explanation before encoding starts.
- **Text:** up to 600 characters. Output grid is 24–160 columns and 12–120 rows.
- **Output grid:** images and video use 24–180 output columns, with a 360,000-cell grid cap. PNG export shrinks very large canvases to an 8192 px edge.
- **Gallery:** requires IndexedDB. Storage is subject to browser quota, is local to the browser profile, and has no import, export-all or sync.
- **Browser support:** the app was tested in Chromium only. Firefox and Safari were not verified, and WebM recording support varies by browser and platform.
- **Theme:** the interface has one dark theme. There is no light theme or theme switching.

---

## Project structure

```text
ascii-studio/
├── index.html
├── package.json
├── vite.config.ts
├── tsconfig*.json
├── scripts/
│   └── run-tests.mjs          # bundles tests with esbuild and runs Node's test runner
├── src/
│   ├── main.tsx               # React entry point
│   ├── App.tsx                # workspace state, loading, export and save handlers
│   ├── a11y/                  # dialog focus helpers and keyboard activation helper
│   ├── components/            # header, sidebars, workspaces, players and dialogs
│   ├── constants/             # presets, limits, colour modes and default settings
│   ├── engine/
│   │   ├── imageLoader.ts     # image validation and loading
│   │   ├── pixelExtractor.ts  # Canvas sampling into a pixel grid
│   │   ├── asciiConverter.ts  # luminance mapping and colour modes
│   │   ├── asciiPainter.ts    # preview painting
│   │   ├── exporters.ts       # PNG and TXT export, Canvas layout
│   │   ├── gif/               # GIF decoding, worker and frame processing
│   │   ├── gifEncoder/        # GIF export planning, rendering and encoding
│   │   ├── text/              # text rendering and typography limits
│   │   └── video/             # video loading, playback export and animation capture
│   ├── gallery/               # artwork model and draft builder
│   ├── hooks/                 # playback, GIF animation, request guard, dialog focus
│   ├── storage/               # IndexedDB artwork store
│   ├── styles/                # design tokens and global styles
│   └── types/                 # shared TypeScript types
└── tests/                     # Node test files
```

`dist/` is generated by `npm run build`.

---

## Testing and build

```bash
npm test
npm run typecheck
npm run build
```

The test suite runs TypeScript files directly through `scripts/run-tests.mjs`, which bundles each test with esbuild and runs it with Node's built-in test runner.

The 19 test files cover:

- Luminance conversion, output dimensions and image processing.
- PNG and TXT export, text rendering and text typography.
- GIF decoding, GIF loading and GIF export planning.
- Video export UI, video export behaviour and video animation generation.
- Gallery storage, schema migration and reconnection after a closed database.
- Load-request guarding and late-response handling.
- Contrast ratios, reduced-motion rules and keyboard accessibility guards.
- Dialog focus order, Tab wrapping and focus restoration.

---

## Future improvements

These are ideas only. None of them is implemented.

- Add an SVG export option.
- Add an export-all or import for the gallery.
- Allow arrow-key movement inside preset and colour-mode groups.
- Add tested support statements and CI runs for Firefox and Safari.
- Add screen-reader testing.
- Add a light theme.
- Make video export bitrate and size configurable.

---

## License

No licence file is present in this repository. No licence has been specified, so the project is not currently offered under an open-source licence.
