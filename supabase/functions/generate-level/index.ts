import Anthropic from 'npm:@anthropic-ai/sdk@1.25.0';
import { createGenerateHandler } from '../_shared/generate.ts';
import { createGenerator } from '../_shared/model.ts';
import { backend } from '../_shared/serve.ts';

const base = backend();
const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
const limit = Number(Deno.env.get('LEVEL_DAILY_LIMIT') ?? '20');
if (!base || !apiKey || !Number.isInteger(limit) || limit < 0 || limit > 100_000) {
  Deno.serve(() => new Response('Service not configured', { status: 503 }));
} else {
  // ANTHROPIC_BASE_URL, when set, is honoured by the SDK (used for local tests).
  // No SDK retries: two calls of 60s must finish before the browser gives up at 130s.
  const client = new Anthropic({ apiKey, timeout: 60_000, maxRetries: 0 });
  Deno.serve(createGenerateHandler({
    ...base,
    dailyLimit: limit,
    generate: createGenerator(client, Deno.env.get('LEVEL_MODEL') || 'claude-opus-5-6'),
  }));
}
