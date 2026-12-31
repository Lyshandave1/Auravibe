# Readability on 1x DPI Monitors, Light Mode Selection & Monochrome Now Playing Backgrounds

<!-- MACHINE_BLOCK_START -->
> Date: 2026-12-31
> Type: bug / performance

## 1. Blurry / Faded Text & Numbers on Low-End / 1x DPI Windows Monitors
- **Symptom**: Small numbers, timestamps, and secondary labels looked thin, washed-out, or slightly blurry on standard 1x DPI Windows displays.
- **Root Cause**: Global `-webkit-font-smoothing: antialiased` disabled native ClearType subpixel rendering on 1x screens, compounded by `400`-weight body text and `10px–11px` dim `font-mono` labels.
- **Fix**: Scoped `-webkit-font-smoothing: antialiased` to HiDPI (`2x`/`192dpi`) media queries in `frontend/src/index.css`, bumped base `body` weight to `500`, and standardized small labels/counters to `text-xs` + `tabular-nums`.
- **Lesson**: Never force `antialiased` font smoothing on 1x DPI displays; let Windows ClearType render crisp subpixels and reserve `antialiased` for Retina/HiDPI.

## 2. Invisible Black-on-Black Text When Copying in Light Mode
- **Symptom**: Selecting/copying artist names on dark hero banners (e.g., Artist Profile in Light Mode) turned the selected characters black on a dark background.
- **Root Cause**: `html.light ::selection` forced `color: #000000`, which breaks any dark-surfaced card/banner rendered inside Light Mode.
- **Fix**: Changed `html.light ::selection` to `background: rgba(244, 63, 94, 0.32); color: inherit;` so white text on dark banners stays white while dark text on light surfaces stays dark.
- **Lesson**: Use `color: inherit` with a mid-alpha accent highlight for Light Mode `::selection` whenever dark media banners coexist with light surfaces.

## 3. Now Playing Animated Background Appeared Static on B&W / Single-Color Covers
- **Symptom**: Songs with monochrome covers (e.g., *The 1975 — About You*) looked static in Now Playing while colorful covers moved visibly.
- **Root Cause**: Color extraction produced 3 nearly identical mid-gray orbs that blended invisibly into the blurred gray cover backdrop, and tight keyframe drift masked subtle motion.
- **Fix**: In `frontend/src/lib/colorExtractor.ts`, capped luminance (`<= 0.62`), detected monochrome covers (`avgSat < 0.14`) to generate contrasting silver-mist/deep-slate/pearl-gray orbs, and added tonal spread for single-color covers. In `frontend/src/components/MusicPlayer.tsx` and `frontend/src/index.css`, added a counter-drifting dark depth cloud, widened GPU `translate3d` drift (`±18%–24%`), and added an adaptive dark readability scrim + lyric `text-shadow` so text stays razor-sharp at 60fps.
- **Lesson**: Always test dynamic color-extracted backgrounds against extreme inputs (pure B&W, single-hue, and high-brightness covers) and keep text readability decoupled via a dedicated dark scrim.
<!-- MACHINE_BLOCK_END -->

<!-- USER_BLOCK_START -->
## Additional Notes
<!-- User-editable section -->
<!-- USER_BLOCK_END -->
