// Measures the generator over tests/fixtures/level-prompts.json.
// node --experimental-strip-types scripts/eval-generator.mjs [--models a,b] [--limit n]
// Calls the real API and costs money; ANTHROPIC_BASE_URL can point at a mock instead.
import { readFileSync } from 'node:fs';
import Anthropic from '@anthropic-ai/sdk';
import { createGenerator } from '../supabase/functions/_shared/model.ts';
import { compileLevelSpec, parseLevelSpec } from '../supabase/functions/_shared/game/spec.ts';
import { checkModPack } from '../supabase/functions/_shared/game/check.ts';

// USD per million input / output tokens.
const PRICES = { 'claude-opus-5-6': [4, 20], 'claude-sonnet-5-6': [2, 10], 'claude-haiku-5-5': [0.1, 0.5] };
const option = (name, fallback) => {
  const index = process.argv.indexOf(`--${name}`);
  return index < 0 ? fallback : process.argv[index + 1];
};
const prompts = JSON.parse(readFileSync(new URL('../tests/fixtures/level-prompts.json', import.meta.url), 'utf8'))
  .slice(0, Number(option('limit', Infinity)));
const client = new Anthropic({ timeout: 60_000, maxRetries: 1 });

for (const model of option('models', 'claude-opus-5-6,claude-haiku-5-5').split(',')) {
  const generate = createGenerator(client, model);
  const times = [];
  let first = 0, retried = 0, input = 0, output = 0;
  for (const prompt of prompts) {
    const started = Date.now();
    let feedback;
    let problem = 'invalid';
    for (let call = 0; call < 2; call++) {
      try {
        const result = await generate(prompt, feedback);
        input += result.inputTokens;
        output += result.outputTokens;
        const parsed = parseLevelSpec(result.spec);
        const errors = parsed.ok ? checkModPack(compileLevelSpec(parsed.spec)) : parsed.errors;
        if (!errors.length) {
          call ? retried++ : first++;
          problem = '';
          break;
        }
        feedback = { previous: result.spec, errors };
        problem = errors[0];
      } catch (error) {
        problem = error.message;
        break;
      }
    }
    times.push(Date.now() - started);
    console.log(`${problem ? 'FAIL' : 'OK  '} ${model} ${prompt}${problem ? ` :: ${problem}` : ''}`);
  }
  times.sort((a, b) => a - b);
  const [inPrice, outPrice] = PRICES[model] ?? [NaN, NaN];
  const cost = (input * inPrice + output * outPrice) / 1e6;
  console.log(`\n${model}: ${first}/${prompts.length} valid first try, ${retried} after retry. ` +
    `Latency p50 ${times[times.length >> 1]}ms, max ${times.at(-1)}ms. ` +
    `${input} in / ${output} out tokens, USD ${cost.toFixed(3)} (${(cost / prompts.length).toFixed(4)} per level).\n`);
}
