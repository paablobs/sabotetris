# Plan: create a level from a text

Status: implemented. Tested end to end with a local Supabase and a mock model.

Still pending, because it needs your key and your project:

- Phase 4 with the real model (`npm run eval:generator`): valid-spec rate, cost and latency are
  not measured.
- Deployment and testing on the live site (steps in [supabase-setup.md](supabase-setup.md)).

The open questions were settled as: a daily cap of 20 model calls (`LEVEL_DAILY_LIMIT`) and a
single endless level.

## Goal

A new menu option where the player describes the level they want (*"a haunted house where pieces
change shape and the lights go out every so often"*), the game generates it on top of the mod
harness, verifies it and lets them play it.

## Main decision: the model produces data, not code

Mods are TypeScript with functions. Running code that a model wrote from free text in the browser
would give it access to the page (anonymous session, `localStorage`, network). An infinite loop
would also hang the tab, and the verifier cannot detect that.

So the model returns **declarative JSON** (`LevelSpec`) and our own interpreter turns it into a
regular `ModPack`. From there the harness is used with no rule changes.

```text
text ──► model ──► LevelSpec (JSON) ──► compileSpec ──► ModPack
                                                         │
                            validateModPack + checkModPack
                                                         │
                                              preview ──► play
```

The cost of this decision: players can only ask for mechanics that can be built from the
vocabulary. The player is told what did not fit, and the vocabulary grows with each version.

### Shape of the `LevelSpec`

```json
{
  "name": "Haunted house",
  "speed": 450,
  "chaosInterval": 5000,
  "backgroundColor": "#1b1030",
  "officialEffects": ["locked-controls", "color-blind"],
  "effects": [{
    "name": "Power cut",
    "description": "The lights go out",
    "durationMs": 3000,
    "gravityScale": 1,
    "onStart": [{ "action": "swapPiece", "piece": "random" }],
    "every": null,
    "onEnd": [],
    "overlay": "spotlight"
  }],
  "unsupported": ["ghosts that chase the piece"]
}
```

| Part | Initial vocabulary |
|------|--------------------|
| Actions | move, rotate, hard drop, swap piece, lock or reverse controls, hide or force the next piece, raise the board, mirror, add or remove blocks, clear rows |
| Trigger | on start, every N ms while active, on end |
| Visual | blackout, fog, spotlight on the piece |
| Modifier | `gravityScale` |

The interpreter only uses `api.random()`, so levels are deterministic by construction. Ranges
(speed, intervals, number of effects and actions) are validated by our code, with tighter limits
than the harness so that no unplayable level comes out. `spotlight` follows the piece. Screen shake
is left for later: an overlay cannot do it, the board has to move, and it must respect
`prefers-reduced-motion`.

## Where the model runs

The API key cannot live in the GitHub Pages frontend.

| Option | For | Against |
|--------|-----|---------|
| **A. Supabase Edge Function (chosen)** | Works for every player; reuses anonymous Auth, Turnstile and CORS | You pay for each generation |
| B. The player's own key | No cost or backend for you | Hardly anyone has one; the key stays in the browser |
| C. Local development only | Simple, useful to whoever forks | Does not exist on the published site |

**Decided:** the option is for every player of the site, so A is used. The call sits behind a
`generate(prompt) => LevelSpec` interface, so B or C can be added later.

### The `generate-level` function

- Authentication as in `start-run`; its own limits per user, IP and a **global daily cap**. This
  needs a migration: `ranking_attempt` only accepts `start`, `submit` and `read`.
- Requests of up to 500 characters.
- Official SDK (`npm:@anthropic-ai/sdk`), model `claude-opus-5-6`, structured outputs with the
  `LevelSpec` schema, `effort: medium`, server-side `fallbacks`. This model requires 30-day data
  retention.
- The API schema does not support numeric or length limits: they are validated afterwards.
- If validation or the verifier fails, or a simple bot cannot survive 30s of the level, a single
  retry that sends the errors back.
- `refusal`, `max_tokens` and `schema_enforcement_failed` are visible errors; nothing is played.
- The `ANTHROPIC_API_KEY` secret lives only in Supabase. The player's text is not logged.
- Before publishing, check that a generation fits within the Edge Function time limit of your plan.

**Estimated cost, not measured:** with about 3,000 input and 4,000 output tokens, close to USD 0.09
per generation (USD 9 per 100). With `claude-haiku-5-5` it would be around USD 0.002, probably with
less creative levels. Compare both on the same requests before deciding.

## Changes to the game

1. **Content at runtime.** `ActiveContent.ts` fixed the mod at load time. `GameScene`,
   `GameOverScene` and the local ranking receive it when the scene activates. `mods/active.ts`
   stays the default. RESET from the pause menu keeps the generated level.
2. **Menu.** A `CREATE` button that opens an HTML panel (a canvas cannot take text), like the
   Turnstile one. The panel's keystrokes must not reach the game (`M`, `L`, `P`, `Esc`).
3. **Preview.** Name, difficulty, effects with their description and what could not be done;
   PLAY, REGENERATE and BACK buttons.
4. **Saving.** The latest levels in `localStorage`, validated again when read.
5. **Ranking.** Generated games are always local, with a single `generated` table so that there is
   no storage key per level.
6. **Without online configuration** the button only appears in admin mode, to load JSON.

## Phases

| Phase | Deliverable | Done when |
|-------|-------------|-----------|
| 1. Spec and interpreter | `_shared/game/spec.ts`, the verifier moved there, `mod -- import file.json` | Hand-written specs pass `check`; invalid specs are rejected; replay vectors do not change |
| 2. Play a spec | Per-scene content, preview, saving, JSON loading in admin mode | A level from JSON is playable on desktop and mobile |
| 3. Generation | Migration, `generate-level`, secrets, `docs/supabase-setup.md` | Tests for limits, errors and retry with a mock model |
| 4. Quality | 20–30 sample requests as an evaluation; compare models | The real valid-spec rate, cost and latency are known |
| 5. Release | `CREATE` button, README and `AGENTS.md` | Manual end-to-end test on the site |

Phases 1 and 2 need no key or backend and can be reviewed separately.

## Risks

- **Spending through abuse.** Mitigated with Turnstile, limits and a daily cap; also set a spending
  limit in the API console.
- **The level does not look like the request.** The verifier ensures it works, not that it is good.
  The preview and phase 4 are the defence.
- **Offensive text in names.** Today only the person who asked sees it. Sharing levels would need
  moderation.
- **Attempts to manipulate the model.** The output can only be a bounded `LevelSpec`.

## Out of scope

Sharing levels, a global ranking for generated levels, multi-level campaigns, new pieces or boards,
and arbitrary code.
