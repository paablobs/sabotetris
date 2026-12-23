import { defineMod, OFFICIAL_LEVELS } from '../api.ts';

export default defineMod({
  id: '__MOD_ID__',
  name: '__MOD_NAME__',
  // Keep the official campaign or replace it with your own levels.
  levels: [
    ...OFFICIAL_LEVELS.slice(0, 9),
    { ...OFFICIAL_LEVELS[9], onEnter: [] },
  ],
  effects: [
    {
      id: 'garbage-drop',
      name: 'Garbage Drop',
      description: 'A junk block lands on the board!',
      start(api) {
        const col = Math.floor(api.random() * api.cols);
        for (let row = api.rows - 1; row >= 0; row--) {
          if (api.getCell(row, col) === null) {
            api.setCell(row, col, '#777777');
            return;
          }
        }
      },
    },
  ],
});
