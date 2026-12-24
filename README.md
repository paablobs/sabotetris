# Sabotetris

> The pieces are fighting back.

<a href="docs/sabotetris-demo.mp4">
  <img src="docs/sabotetris-demo.gif" alt="Sabotetris demo: stacking and clearing lines while random chaos effects sabotage the falling piece, then levelling up" width="100%" />
</a>

<sub>Silent walkthrough. Click it for the full-quality <a href="docs/sabotetris-demo.mp4">MP4</a>.</sub>

Sabotetris is classic Tetris with a twist: while you stack blocks and clear lines, a **Chaos Engine** keeps sabotaging you with random effects. Survive as long as you can and climb the leaderboards.

**[Play in your browser](https://paablobs.github.io/sabotetris/)**

**Build your own sabotage:** fork or clone the repository and [create your own levels and chaos effects](#create-your-own-levels) on your machine. No account, API key or backend needed.

## How it works

- Play like standard Tetris, continuously, until you die.
- Every so often, a random **chaos effect** hits: your piece drops, your controls freeze, the board shakes, and more.
- Each level has a target score. Reach it and the next level starts automatically. The board stays as it is, but the game gets faster and more chaotic.
- Higher levels unlock new effects. You start with 3 and reach 12 by level 10, and chaos strikes more often as you advance.
- Level 10 has no target score, so you can keep going as long as you survive.
- The background color slowly shifts as you approach the next level.

## Chaos effects

Effects unlock level by level and stay in the pool once unlocked.

| Unlock | Effect | What it does |
|--------|--------|--------------|
| L1 | Panic Drop | Piece drops to the bottom immediately |
| L1 | Locked Controls | Input freezes for a few seconds |
| L1 | Magnetic Drift | Piece drifts sideways |
| L2 | Greased Grip | Piece slips left |
| L3 | Slippery Fingers | Piece slides right |
| L4 | Spinning Out | Piece rotates |
| L5 | Gravity Surge | Piece accelerates down |
| L6 | Reverse Polarity | Controls reversed (left ↔ right) |
| L7 | Phantom Lock | A phantom block appears on the bottom half of the board |
| L8 | Color Blind | Next piece hidden from view |
| L9 | Famine | The same piece type repeats |
| L10 | Quake | Board shifts up, garbage row added at the bottom |

### Hardcore mode

A separate single-level mode for players who want maximum chaos. Find out for yourself what it's about.

## Create your own levels

Think you can sabotage players better than we do? Fork or clone the repository and make the game yours. Everything runs locally with **Node.js 24**: no account, API key or backend.

```bash
npm ci
```

Pick how much you want to write.

### Without programming: describe the level as JSON

Save this as `my-level.json` and change whatever you like:

```json
{
  "name": "Night shift",
  "speed": 500,
  "chaosInterval": 5000,
  "backgroundColor": "#101828",
  "officialEffects": ["color-blind"],
  "effects": [
    {
      "name": "Power cut",
      "description": "The lights go out",
      "durationMs": 3000,
      "gravityScale": 1,
      "onStart": [],
      "every": null,
      "onEnd": [],
      "overlay": "spotlight"
    }
  ],
  "unsupported": []
}
```

Turn it into a level and play it:

```bash
npm run mod -- import my-level.json night-shift
npm run mod -- use night-shift
npm run dev
```

All the fields, actions and limits are listed under [LevelSpec](mods/AGENTS.md#levels-as-data-levelspec).

### With TypeScript: anything the engine can do

Build whole campaigns and new sabotage mechanics:

```bash
npm run mod -- new my-mod
# edit mods/my-mod/index.ts
npm run mod -- check my-mod
npm run mod -- use my-mod
npm run dev
```

### With a coding agent: just ask

Open your copy with a coding agent and describe what you want, for example *"a haunted level where the lights go out and ghosts shake the pieces"*. [AGENTS.md](AGENTS.md) tells it how to build, check and select it.

`npm run mod -- use none` brings back the official game. Your levels keep their own local ranking and are never published to the global one.

## Create a level from a description

When the site has the level generator enabled, **CREATE** on the main menu asks you to describe a level ("a haunted house where the lights go out"). An AI model turns it into a speed, a background and chaos effects; you review it, play it, and it stays saved in your browser. Generated levels are endless, keep their own local score table and are never published to the global ranking. Your description is sent to the model, so leave personal data out of it.

Setting it up on your own deployment costs money per level: see [docs/supabase-setup.md](docs/supabase-setup.md).

## Controls

### Desktop

| Key | Action |
|-----|--------|
| ← → | Move piece |
| ↑ | Rotate piece |
| ↓ | Soft drop (speed up descent) |
| Space | Hard drop (slam down) |
| Esc / P | Pause / Resume |
| M | Toggle mute |

The pause menu offers CONTINUE, RESET (restart from level 1) and HOME.

### Mobile

Touch devices are detected automatically.

| Gesture | Action |
|---------|--------|
| Swipe left / right | Move piece |
| Swipe up | Rotate piece |
| Swipe down | Soft drop |
| Double tap | Hard drop |
| Phone back button | Pause / Resume |

## Leaderboards

- **Global ranking** — The top 20 scores for each mode (Softcore and Hardcore) are shared across all players and devices.
- **Local ranking** — Your own top 20 per mode, stored in your browser.
- **No account needed** — You play as a guest: no email or password. You may be asked to complete a quick automatic human check.
- **Local-only play** — Choose PLAY LOCAL / SKIP to keep your scores on your device only.
- **Failed upload?** — You can retry from the Game Over screen without creating duplicates.

Names and global scores are public. Scores are calculated in your browser, so this is a **recreational leaderboard, not verified competitive scoring**.
