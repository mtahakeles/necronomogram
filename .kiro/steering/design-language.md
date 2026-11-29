---
inclusion: fileMatch
fileMatchPattern: ["src/ui/**/*", "index.html"]
---

# Design language: "the engineer's grimoire"

## Mood
A 1920s engineering handbook found in a crypt. Aged paper, black-brown ink, precise technical lettering. The chart is the hero; everything else stays quiet. Spooky comes from motion and texture, not from clutter.

## Tokens (define in `src/ui/styles/tokens.css`)
- Paper `#efe6d2`, paper shadow `#d9cba8`, ink `#1d1a16`, faded ink `#5b5146`, blood accent `#8c1c13` (used sparingly: the ruler and the result reading), candle glow `#f2c46d` (focus rings, hover).
- Dark "crypt" background around the paper sheet: `#141210`.
- Type: a technical serif for headings (e.g. "IM Fell English" or a self-hosted alternative), a monospace for numbers ("JetBrains Mono" or system mono). Self-host fonts; no external font requests at runtime.
- Line weights: axes 0.35 mm, major ticks 0.25 mm, minor ticks 0.18 mm.

## Signature moments
1. **Resurrection animation:** when a chart is generated, axes draw themselves like ink from a quill (stroke-dashoffset), bottom to top, 1.2 s total, then tick labels fade in. Respect `prefers-reduced-motion` (no animation).
2. **The ruler:** a translucent bone-coloured straightedge the user drags across the chart; where it crosses the result scale, the reading glows in blood red, next to the exact model value. Keyboard: Tab to an endpoint, arrow keys move it.
3. **The certificate:** a wax-seal style badge under the chart with the real numbers from the Monte Carlo audit.

## Layout
- Studio page: left column (data + model choices, 320 px), centre (the paper sheet with the chart), right drawer (model summary + certificate details), collapsible on small screens.
- One primary action per step, labelled with a verb: "Summon the data", "Raise the chart", "Print".
- Empty state shows a ghostly outline of a nomogram and a single button: "Try the heart disease demo".

## Print
- `@media print`: hide all UI, print only the paper sheet on A4 landscape, pure black on white, no textures, no animation, certificate and disclaimer included, plus dataset citation in 7 pt.

## Writing on screen
- Plain English, short sentences. Spooky flavour only in headings and button labels, never in explanations of statistics.
- Always show the disclaimer: "For research and education. Not for clinical decisions without validation."
