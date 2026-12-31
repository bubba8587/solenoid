---
aliases: ["Pinned cards"]
tags: [spec, canvas]
---
<!-- [[A1]] visualGraphCalculator, [[B3]] sameNodeEverywhere, [[B20]] mobileFriendly -->

# Spec: Pinned cards

Serves [[A1]] visualGraphCalculator, [[B3]] sameNodeEverywhere and [[B20]] mobileFriendly. This spec defines what a pin is, and the two places pins show: the HUD list and the switcher, a full-screen spread of every pinned card to jump from.

- **Files:** `pinStore.ts` (the pins, and whether the switcher is open), `pinActions.ts` (`canPin`, `togglePins`), `components/PinLayer.tsx` (the HUD list), `PinSwitcher.tsx`, `pinLayout.ts`, `pinLinks.ts` and `cardFace.ts` (the switcher).

## A pin

- **A pin is a card, not one of its outputs** (author 2026-12-31). A card with many outputs, or none (a Dashboard), pins like any other. A save keeps `{ nodeId }` ([[save-format]]).
- **What can be pinned:** Every card and group but a Conduit and a Format Controller, which are part of the wiring.
- **Pinning:** `P` pins every selected card, or unpins them when all are pinned. The node menu's Pin or Unpin does the same to the cards that menu acts on, and a popup's menu to the card it came from. Pinning works on a locked canvas.

## The HUD list

`PinLayer` is a section of [[alert-node-alerts-hud#The HUD column]]. A card with one output shows its value beside its name, one with several a row per output it shows (five, then a count that opens them all), one with none its name alone, and a group its readouts ([[group-collapse]]). A press goes to the card.

## The switcher

- **Opening:** `Q`, or View ▸ Pinned cards, which the command palette and the phone's menu list too. It shows the pins of the level on screen, so a composite drill-in shows its own. `Q` also works over a Dashboard, and going to a card then closes the board (`revealCanvas`).
- **Choosing:** It starts on the selected card if that is pinned, else on the one nearest the middle of the view. Arrow keys move to the nearest card that way, Enter or a press goes, 1 to 9 go straight to a card, `P` or Delete unpins, and `Q`, Escape or a press beside the cards closes it. Going to a card centers and selects it.
- **Motion:** The cards lift from where they stand on the canvas, and the chosen one flies to where the canvas now shows it as the rest fade. One off screen comes from just past the edge. Under reduced motion there is none.
- **The ring on the current card is neutral and thick** (author 2026-12-31: "thin accented border right outside another accented border might be difficult to see"), since a card's own border is a thin accent one. Its corners follow the card's own at the size it is drawn (author 2026-12-31).
- **Nothing is said twice** (author 2026-12-31: "careful not to duplicate on-screen information"). The badge holds only the number key, and the name only where the card is drawn too small to read its title, which the picture then leaves out. There is no line of key hints.

### The layout

`layoutPins` tries the cards in every count of rows and of columns, and keeps the arrangement with the largest cards, marked down by how much of the graph's left of, right of, above and below it loses (`kept`). Each card sits as near its own place as the others allow (`placeApart`), where place is half real distance and half rank, so one far-off card can't squash the rest. Sizes are drawn part of the way to one area (`evenScale`), so a one-number card is readable beside a chart. Tiles never overlap or leave the screen.

A dotted line joins two pinned cards when one feeds the other with no pinned card between (`pinLinks`). They are faint but for the current card's.

### The card faces

`cardFace` copies the card's drawn elements, so a tile is the card as the canvas shows it, and retakes the copy when the card changes. An open group comes with its cards and cables. The copy loses the attributes the canvas finds live cards and sockets by, and its selection ring. A card taller than 2.2 times its width is cut, fading out.

Tests: `pinStore.test.ts`, `pinLayout.test.ts` (random pins never overlap or leave the screen, and an arrow never moves against itself) and `cableWalk.test.ts` (`pinLinks`).
