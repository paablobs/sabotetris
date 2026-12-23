// Mod pack tooling: npm run mod -- <new|import|check|use|list> [args]
import { cpSync, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const mods = new URL('../mods/', import.meta.url);
const path = relative => fileURLToPath(new URL(relative, mods));
const list = () => readdirSync(mods, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && !entry.name.startsWith('_'))
  .map(entry => entry.name);

function fail(message) {
  console.error(message);
  process.exit(1);
}

function requireNewId(id, usage) {
  if (!/^[a-z0-9]+(-[a-z0-9]+)*$/.test(id ?? '') || ['none', 'api', 'active'].includes(id)) fail(usage);
  if (existsSync(path(id))) fail(`mods/${id} already exists`);
}

/** Writes a LevelSpec JSON file as a mod, only if it passes the harness. */
async function importSpec(file, id) {
  const usage = 'Usage: npm run mod -- import <spec.json> <kebab-case-id>';
  if (!file) fail(usage);
  requireNewId(id, usage);
  const { specMod } = await import('../supabase/functions/_shared/game/spec.ts');
  const { checkModPack } = await import('../supabase/functions/_shared/game/check.ts');
  let spec;
  let errors;
  try {
    spec = JSON.parse(readFileSync(file, 'utf8'));
    errors = checkModPack(specMod(id, spec));
  } catch (error) {
    fail(error.message);
  }
  if (errors.length) fail(errors.join('\n'));
  mkdirSync(path(id));
  writeFileSync(path(`${id}/index.ts`),
    `import { specMod } from '../api.ts';\n\nexport default specMod('${id}', ${JSON.stringify(spec, null, 2)});\n`);
  console.log(`Created mods/${id}/index.ts\nNext: npm run mod -- use ${id}`);
}

function requireMod(id) {
  if (!list().includes(id)) fail(`Unknown mod "${id}". Available: ${list().join(', ') || 'none'}`);
}

async function check(ids) {
  const { checkModPack } = await import('../supabase/functions/_shared/game/check.ts');
  let failed = false;
  for (const id of ids) {
    let errors;
    try {
      const { default: pack } = await import(new URL(`${id}/index.ts`, mods).href);
      errors = pack.id === id ? checkModPack(pack) : [`pack id "${pack.id}" must match its folder "${id}"`];
    } catch (error) {
      errors = [`could not load: ${error.message}`];
    }
    console.log(`${errors.length ? 'FAIL' : 'OK  '} ${id}`);
    for (const error of errors) console.log(`     - ${error}`);
    failed ||= errors.length > 0;
  }
  if (failed) process.exit(1);
}

const [command, id, extra] = process.argv.slice(2);
if (command === 'list') {
  console.log(list().join('\n'));
} else if (command === 'new') {
  requireNewId(id, 'Usage: npm run mod -- new <kebab-case-id>');
  cpSync(path('_template'), path(id), { recursive: true });
  const file = path(`${id}/index.ts`);
  const name = id.split('-').map(word => word[0].toUpperCase() + word.slice(1)).join(' ');
  writeFileSync(file, readFileSync(file, 'utf8').replace('__MOD_ID__', id).replace('__MOD_NAME__', name));
  console.log(`Created mods/${id}/index.ts\nNext: npm run mod -- check ${id} && npm run mod -- use ${id}`);
} else if (command === 'import') {
  await importSpec(id, extra);
} else if (command === 'check') {
  if (id) requireMod(id);
  await check(id ? [id] : list());
} else if (command === 'use') {
  if (!id) fail('Usage: npm run mod -- use <id|none>');
  if (id !== 'none') {
    requireMod(id);
    await check([id]);
  }
  const body = id === 'none'
    ? "import type { ModPack } from './api.ts';\n\nconst activeMod: ModPack | null = null;\n"
    : `import activeMod from './${id}/index.ts';\n\n`;
  writeFileSync(path('active.ts'), `// The mod the game runs with. Change it with \`npm run mod -- use <id|none>\`.\n${body}export default activeMod;\n`);
  console.log(id === 'none' ? 'Official game restored.' : `"${id}" is active. Run npm run dev to play it.`);
} else {
  fail('Usage: npm run mod -- <new|import|check|use|list> [args]');
}
