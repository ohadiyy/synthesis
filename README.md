# ChordPad · סינט אקורדים

A calm, stage-ready chord pad web app in Hebrew (RTL) for tablets and phones.
Pick chords for a song, tap them, and sing right away.

Live app: https://ohadiyy.github.io/synthesis/

## What it does

- **Step 1 · בחירת אקורדים**: chord library over all 12 roots, `#` / `♭` naming, common
  qualities first and advanced ones behind “עוד סוגי אקורדים +”, key helper, search,
  one-tap demo songs, saved songs, and a forgiving “הדבקה מהירה של שיר” importer for messy
  text copied from chord sites.
- **Step 2 · נגינה**: giant colour-coded chord pads, latch playing (tap a chord to sustain
  it, tap again or “עצור” to stop), transpose, 4 synth presets, a volume knob that goes up
  to very loud (a limiter keeps the top of the range clean), and a “הגדרות / מילים” drawer
  with volume, warmth, bass, smooth voice leading, octave, metronome and lyrics.
- **מילים ואקורדים**: the “♪ מילים” button on the play bar opens the song lyrics beside the
  pads, with each chord as a pressable chip above the word where it changes. Tapping a
  lyric chord plays the matching pad (or the chord itself) and lights up both. Lyrics and
  chord positions come from “הדבקה מהירה”, or from a typed line like `[C]יש לי חלום`.
- Auto-saves the current draft in `localStorage`. Screen Wake Lock keeps the tablet awake
  during performance when the browser supports it.

## Sound

All audio is generated with the Web Audio API: no samples, no external files, no API keys.

`src/audio/synthEngine.ts` builds:

`voices → low-pass warmth filter → (dry + convolution reverb) → compressor → master volume → limiter`

Presets: פד חם (warm pad), קלידים רכים (soft keys), אורגן חם (warm organ), מיתרים (strings).

## Development

```bash
npm install
npm run dev       # local dev server
npm run build     # type-check + single-file build into dist/
npm run preview   # preview the production build
```

Stack: React + Vite + TypeScript. The production build is a single `index.html`
(`vite-plugin-singlefile`), deployed to GitHub Pages by the workflow in
`.github/workflows/deploy-pages.yml`.
Base path is `/synthesis/`, so the app works at `https://ohadiyy.github.io/synthesis/`.
