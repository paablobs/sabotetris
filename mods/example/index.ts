import { defineMod } from '../api.ts';

/** A short campaign showing instant, timed, gravity and visual effects. */
export default defineMod({
  id: 'example',
  name: 'Example Mod',
  levels: [
    { level: 1, name: 'Warm up', speed: 700, chaosInterval: 6000, scoreMultiplier: 1, backgroundColor: '#14324a', maxScore: 500,
      effects: ['mirror', 'heavy-air'] },
    { level: 2, name: 'Lights out', speed: 500, chaosInterval: 5000, scoreMultiplier: 2, backgroundColor: '#2b1b3d', maxScore: 1500,
      effects: ['mirror', 'blackout', 'shapeshift'] },
    // No `effects`: every unlocked official and custom effect is in the pool.
    { level: 3, name: 'Fog', speed: 350, chaosInterval: 4000, scoreMultiplier: 3, backgroundColor: '#1a1a1a', maxScore: Infinity,
      onEnter: ['thin-fog'] },
  ],
  effects: [
    {
      id: 'mirror',
      name: 'Mirror World',
      description: 'The board flips horizontally!',
      start(api) {
        const before = Array.from({ length: api.rows }, (_, r) => Array.from({ length: api.cols }, (_, c) => api.getCell(r, c) ?? null));
        // setCell refuses to cover the falling piece, so it survives the flip.
        for (let r = 0; r < api.rows; r++) {
          for (let c = 0; c < api.cols; c++) api.setCell(r, c, before[r][api.cols - 1 - c]);
        }
      },
    },
    {
      id: 'shapeshift',
      name: 'Shapeshift',
      description: 'The falling piece changes shape!',
      unlockLevel: 2,
      start(api) {
        const types = ['I', 'O', 'T', 'S', 'Z', 'J', 'L'] as const;
        api.swapPiece(types[Math.floor(api.random() * types.length)]);
      },
    },
    {
      id: 'heavy-air',
      name: 'Heavy Air',
      description: 'Everything falls in slow motion.',
      durationMs: 4000,
      gravityScale: 2,
    },
    {
      id: 'blackout',
      name: 'Blackout',
      description: 'You only see around the falling piece!',
      unlockLevel: 2,
      durationMs: 3000,
      draw(ctx, view) {
        const rows = view.piece?.cells.map(([row]) => row) ?? [0];
        const top = (Math.min(...rows) - 2) * view.cellSize;
        const bottom = (Math.max(...rows) + 3) * view.cellSize;
        ctx.fillStyle = '#000000';
        ctx.fillRect(0, 0, view.width, Math.max(0, top));
        ctx.fillRect(0, bottom, view.width, Math.max(0, view.height - bottom));
      },
    },
    {
      id: 'thin-fog',
      name: 'Thin Fog',
      description: 'A mist covers the bottom of the board.',
      // Activated by level 3's `onEnter`, so it lasts as long as that level.
      unlockLevel: 3,
      durationMs: Infinity,
      draw(ctx, view) {
        ctx.fillStyle = 'rgba(200, 210, 220, 0.35)';
        ctx.fillRect(0, view.height / 2, view.width, view.height / 2);
      },
    },
  ],
});
