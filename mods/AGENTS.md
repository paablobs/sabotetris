# Mod harness

Create your own levels and chaos effects without touching the game engine. This guide is
written for people and for coding agents turning a request such as *"a haunted level where
pieces vanish"* into a working mod.

## Workflow

```bash
npm run mod -- new haunted     # creates mods/haunted/index.ts from the template
# edit mods/haunted/index.ts
npm run mod -- check haunted   # must print OK
npm run mod -- use haunted     # selects it (runs the check first)
npm run dev                    # play it
npm run mod -- use none        # back to the official game
```

`npm run mod -- list` shows the available mods. `mods/example/` is a complete reference.

## Rules for agents

- Write everything in English (names, descriptions, comments), even when the request is in
  another language.

1. Work only inside `mods/<id>/`. Do not edit the engine, `api.ts` or
   `_template/` to make a mod pass. If the API cannot express the request, say which
   capability is missing instead of working around it.
2. Import only from `../api.ts`.
3. Finish only when `npm run mod -- check <id>`, `npm run lint` and `npm run build` pass.
4. The check cannot judge how a mod feels. Tell the user what to try in the game.
5. Leave `mods/active.ts` as you found it unless the user wants the mod selected.

## A mod pack

`mods/<id>/index.ts` default-exports `defineMod({...})`:

| Field | Meaning |
|-------|---------|
| `id` | Kebab-case, same as the folder |
| `name` | Human-readable name |
| `levels` | Optional. Replaces the whole campaign (any number of levels) |
| `hardcore` | Optional. Replaces the hardcore level (`level: 11`) |
| `effects` | Optional. Your chaos effects |
| `builtinEffects` | `false` removes the 12 official effects and Space Invader |

## Levels

| Field | Meaning |
|-------|---------|
| `level` | 1, 2, 3… in order |
| `name` | Optional label |
| `speed` | Milliseconds per gravity step, at least 20. Lower is faster (official: 700 → 80) |
| `chaosInterval` | Milliseconds between chaos rolls, at least 500 (65% of rolls trigger an effect) |
| `scoreMultiplier` | Positive integer |
| `backgroundColor` | `#rrggbb` |
| `maxScore` | Points earned **within this level** to advance. `Infinity` on the last one |
| `effects` | Optional exact pool of effect ids. Without it, every effect unlocked at this level |
| `onEnter` | Optional effect ids triggered when the level starts |

Official effect ids: `panic-drop`, `locked-controls`, `magnetic-drift`, `greased-grip`,
`slippery-fingers`, `spinning-out`, `gravity-surge`, `reverse-polarity`, `phantom-lock`,
`color-blind`, `famine`, `quake` (and `space-invader` in hardcore).

## Effects

Required: `id` (unique, kebab-case), `name` (up to 20 characters), `description`.

| Field | Meaning |
|-------|---------|
| `unlockLevel` | First level whose random pool includes it (default 1) |
| `durationMs` | Omit for instant effects. `Infinity` is allowed |
| `gravityScale` | While active, multiplies the gravity interval (0.05–20): `0.5` falls twice as fast |
| `start(api, memory)` | On trigger. Re-triggering a running effect only restarts its timer |
| `tick(api, memory, elapsedMs)` | Every 20 ms while active |
| `end(api, memory)` | When the timer runs out, or on leaving the level that started it via `onEnter` |
| `draw(ctx, view)` | Canvas overlay clipped to the board while active. Visual only |

`tick`, `end`, `draw` and `gravityScale` require `durationMs`.

### `api`

| Member | Does |
|--------|------|
| `movePiece(dRow, dCol)`, `rotatePiece()` | Move or rotate the falling piece; `false` if blocked |
| `panicDrop()` | Slam the piece down and lock it |
| `swapPiece(type)` | Change the falling piece's shape; `false` if it does not fit |
| `getPiece()` | Copy of the falling piece: `type`, `color`, `row`, `col`, `cells` |
| `getCell(row, col)`, `setCell(row, col, color)` | Read or write placed blocks (20 rows × 10 columns) |
| `setIgnoreInput(ms)`, `setReverseInput(ms)` | Freeze or mirror the controls |
| `setNextPieceHidden(ms)`, `forceNextPieceType(type)` | Affect the next piece |
| `lockPhantomCell()`, `shiftBoardUp()`, `spawnSpaceInvader()` | Official hazards |
| `getLevel()`, `rows`, `cols` | Game information |
| `random()` | Seeded random number in [0, 1) |

A row filled with `setCell` clears, and scores, the next time a piece locks.

### Determinism

Game hooks must use `api.random()` for randomness and `elapsedMs` for time (never
`Math.random`, `Date.now` or timers), and must keep state in `memory`, never in module
variables. `memory` is private to each effect and lasts one game.

## Levels as data (`LevelSpec`)

A single endless level can also be written as JSON, with no code. It is the format the
in-game generator will use. `tests/fixtures/specs/haunted-house.json` is a complete example.

```bash
npm run mod -- import my-level.json my-level
```

All fields are required. Level: `name` (24), `speed` (80–1000), `chaosInterval` (2000–10000),
`backgroundColor`, `officialEffects` (ids above, without `space-invader`), `effects` (up to 4),
`unsupported` (notes on what could not be expressed, up to 5).

Effect: `name` (20), `description` (60), `durationMs` (`null`, or 500–8000 and at least 500 below
`chaosInterval`), `gravityScale` (0.5–3, `1` for none), `onStart`, `onEnd` (up to 4 actions each),
`every` (`null`, or `{ "ms": 500–4000, "actions": [...] }`), `overlay` (`null`, `blackout`, `fog`,
`spotlight`). Instant effects only use `onStart`.

| Action | Fields | Inside `every` |
|--------|--------|----------------|
| `move` | `direction` (`left`, `right`, `down`, `random`), `cells` 1–4 | yes |
| `rotate`, `mirrorBoard` | | yes |
| `swapPiece`, `forceNext` | `piece` (`I O T S Z J L` or `random`) | yes |
| `addBlocks` | `count` 1–6 (1–2 inside `every`) | yes |
| `removeBlocks` | `count` 1–6 | yes |
| `clearRows` | `count` 1–3 | no |
| `hardDrop`, `riseBoard` | | no |
| `lockControls` | `ms` 500–1500 | no |
| `reverseControls`, `hideNext` | `ms` 500–4000 | no |

## What the check covers

Field validation, then headless games that trigger every effect with several seeds, play
every level and hardcore, run the `draw` hooks and verify that equal seeds give equal
results. It does not catch infinite loops (the command hangs) or judge difficulty.

## Limits

- **Modded games are local only.** The global leaderboard re-runs each game on the server
  with the official rules. Each mod has its own local ranking.
- A build ships at most one mod, the one in `active.ts`. A fork that publishes its game
  should commit that file.
- Not moddable yet: piece shapes, board size, controls, scoring table, music.
