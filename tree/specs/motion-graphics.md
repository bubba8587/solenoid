---
aliases: ["Motion graphics"]
tags: [spec]
---
<!-- [[B3]] -->

# Spec: Motion graphics

Serves [[B3]] sameNodeEverywhere. This spec covers animated and 3D marketing clips that disassemble and animate individual node cards. Plain screen recordings of the app belong to the `demo-video` skill instead.

## The rebuild

- A motion clip may disassemble a card and reconstruct it in a 3D renderer (three.js) instead of capturing screen video.
- Every box, border, corner radius, SVG shape, glyph, and color in the clip is measured directly from the live app's rendered layout rather than redrawn by hand.
- The live app owns the layout, and the 3D player only animates the captured pieces.

## The rest frame

- Every clip ends in a rest frame with all pieces returned to the exact positions produced by the live app.
- The rest frame must match a direct screenshot of the app in the same graph and state, verified automatically by `render.mjs --check`.

## The pipeline

- The pipeline lives under `scripts/motion/`, and usage instructions live in the `motion` skill.
- `capture.mjs` extracts card geometry and styles from the live page, `export.py` converts that snapshot into 3D geometry, and `player.js` renders the clips.
- This reconstruction pipeline would become unnecessary if the real React components could be rendered directly inside the 3D engine with full per-part motion and depth control.
