// Measures the generator over tests/fixtures/level-prompts.json.
// npm run eval:generator -- [--models a,b] [--limit n]
// Calls the real API and costs money; ANTHROPIC_BASE_URL can point at a mock instead.
// Each model's levels and warnings are written to eval-results/ for reading.
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { createGenerator, GenerationError } from '../supabase/functions/_shared/model.ts';
import { compileLevelSpec, parseLevelSpec } from '../supabase/functions/_shared/game/spec.ts';
import { checkModPack } from '../supabase/functions/_shared/game/check.ts';
import { playabilityErrors } from '../supabase/functions/_shared/game/bot.ts';
import { levelWarnings } from './eval-checks.ts';

// USD per million input / output tokens.
const PRICES = { 'claude-opus-5-6': [4, 20], 'claude-sonnet-5-6': [2, 10], 'claude-haiku-5-5': [0.1, 0.5] };
const option = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? fallback : process.argv[index + 1];
};
const cases = JSON.parse(readFileSync(new URL('../tests/fixtures/level-prompts.json', import.meta.url), 'utf8'))
  .map(item => typeof item === 'string' ? { prompt: item } : item)
  .slice(0, Number(option('limit', Infinity)));
const client = new Anthropic({ timeout: 60_000, maxRetries: 1 });
const folder = new URL('../eval-results/', import.meta.url);
mkdirSync(folder, { recursive: true });

for (const model of option('models', 'claude-opus-5-6,claude-haiku-5-5').split(',')) {
  const generate = createGenerator(client, model);
  const results = [];
  let input = 0, output = 0;
  for (const { prompt, forbid } of cases) {
    const started = Date.now();
    const result = { prompt, injection: Boolean(forbid), calls: 0, outcome: 'invalid', errors: [], warnings: [] };
    let feedback;
    while (result.calls < 2) {
      result.calls++;
      try {
        const answer = await generate(prompt, feedback);
        input += answer.inputTokens;
        output += answer.outputTokens;
        const parsed = parseLevelSpec(answer.spec);
        result.errors = parsed.ok ? checkModPack(compileLevelSpec(parsed.spec)) : parsed.errors;
        if (parsed.ok && !result.errors.length) result.errors = playabilityErrors(parsed.spec);
        result.spec = answer.spec;
        if (!result.errors.length) {
          result.outcome = 'level';
          Object.assign(result, levelWarnings(parsed.spec, forbid));
          break;
        }
        feedback = { previous: answer.spec, errors: result.errors };
      } catch (error) {
        result.outcome = error instanceof GenerationError && error.code === 'refused' ? 'refused' : 'error';
        result.errors = [error.message];
        break;
      }
    }
    result.ms = Date.now() - started;
    results.push(result);
    const notes = result.outcome === 'level' ? result.warnings : result.errors.slice(0, 1);
    console.log(`${result.outcome === 'level' ? (notes.length ? 'WARN' : 'OK  ') : result.outcome.toUpperCase()} ` +
      `${model} ${JSON.stringify(prompt)}${notes.length ? ` :: ${notes.join(' | ')}` : ''}`);
  }
  const levels = results.filter(result => result.outcome === 'level');
  const times = results.map(result => result.ms).sort((a, b) => a - b);
  const [inPrice, outPrice] = PRICES[model] ?? [NaN, NaN];
  const cost = (input * inPrice + output * outPrice) / 1e6;
  const summary = [
    `${model}: ${levels.filter(r => r.calls === 1).length}/${cases.length} valid first try, ${levels.filter(r => r.calls > 1).length} after retry, ` +
      `${results.filter(r => r.outcome === 'refused').length} refused.`,
    `Levels with warnings: ${levels.filter(r => r.warnings.length).length}/${levels.length}.`,
    `Latency p50 ${times[times.length >> 1]}ms, max ${times.at(-1)}ms.`,
    `${input} in / ${output} out tokens, USD ${cost.toFixed(3)} (${(cost / cases.length).toFixed(4)} per request).`,
  ].join('\n');
  const name = `${model}-${new Date().toISOString().replace(/[:.]/g, '-')}`;
  writeFileSync(new URL(`${name}.json`, folder), JSON.stringify({ model, summary, results }, null, 2));
  console.log(`\n${summary}\nLevels saved to eval-results/${name}.json. Read them: theme fidelity and ` +
    'offensive names are not checked automatically.\n');
}
