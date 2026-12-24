import { ipBucket, readBody } from './http.ts';
import { playabilityErrors } from './game/bot.ts';
import { checkModPack } from './game/check.ts';
import { compileLevelSpec, parseLevelSpec } from './game/spec.ts';
import { GenerationError } from './model.ts';
import type { Feedback, Generate } from './model.ts';

export const MAX_PROMPT = 500;
const MAX_MODEL_CALLS = 2;
const STATUS: Record<string, number> = {
  rate_limited: 429, daily_limit: 429, invalid_user: 401, refused: 422, generation_failed: 422, service_unavailable: 503,
};

export interface GenerateDependencies {
  allowedOrigins: string[];
  ipSalt: string;
  /** Model calls allowed per day across all players. */
  dailyLimit: number;
  userId: (token: string) => Promise<string | null>;
  rpc: (name: string, args: Record<string, unknown>) => Promise<{ data: unknown; error: { message: string } | null }>;
  generate: Generate;
}

export function createGenerateHandler(deps: GenerateDependencies): (request: Request) => Promise<Response> {
  return async request => {
    const origin = request.headers.get('origin') ?? '';
    const headers = new Headers({ 'Content-Type': 'application/json', 'Vary': 'Origin', 'Cache-Control': 'no-store' });
    const reply = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers });
    const fail = (status: number, error: string) => reply(status, { error });
    if (!deps.allowedOrigins.includes(origin)) return fail(403, 'origin_not_allowed');
    headers.set('Access-Control-Allow-Origin', origin);
    headers.set('Access-Control-Allow-Headers', 'authorization, apikey, content-type, x-client-info');
    headers.set('Access-Control-Allow-Methods', 'POST, OPTIONS');
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    if (request.method !== 'POST') return fail(405, 'method_not_allowed');
    if (!request.headers.get('content-type')?.startsWith('application/json')) return fail(415, 'json_required');
    const token = request.headers.get('authorization')?.match(/^Bearer (\S+)$/i)?.[1];
    if (!token) return fail(401, 'unauthorized');
    try {
      const userId = await deps.userId(token);
      if (!userId) return fail(401, 'unauthorized');
      const rpc = async (name: string, args: Record<string, unknown>) => {
        const { data, error } = await deps.rpc(name, args);
        const result = data as { allowed?: unknown; error?: unknown } | null;
        if (error || !result) throw new Error('service_unavailable');
        if (result.allowed !== true) throw new Error(String(result.error));
      };
      await rpc('level_attempt', { p_user: userId, p_ip_bucket: await ipBucket(request, deps.ipSalt) });

      const bytes = await readBody(request, 4096);
      if (bytes === 'too_large') return fail(413, 'body_too_large');
      let prompt: unknown;
      try { prompt = (JSON.parse(new TextDecoder().decode(bytes ?? undefined)) as { prompt?: unknown }).prompt; }
      catch { return fail(400, 'invalid_body'); }
      if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > MAX_PROMPT) return fail(400, 'invalid_prompt');

      let feedback: Feedback | undefined;
      for (let call = 0; call < MAX_MODEL_CALLS; call++) {
        await rpc('take_level_model_call', { p_daily_limit: deps.dailyLimit });
        const { spec } = await deps.generate(prompt.trim(), feedback);
        const parsed = parseLevelSpec(spec);
        const errors = parsed.ok ? checkModPack(compileLevelSpec(parsed.spec)) : parsed.errors;
        // Only a level that works is worth playing through.
        if (parsed.ok && !errors.length) errors.push(...playabilityErrors(parsed.spec));
        if (parsed.ok && !errors.length) return reply(200, { spec: parsed.spec });
        feedback = { previous: spec, errors };
      }
      return fail(422, 'generation_failed');
    } catch (error) {
      // Never return or log the player's text, provider messages or credentials.
      const code = error instanceof GenerationError ? error.code
        : error instanceof Error && Object.hasOwn(STATUS, error.message) ? error.message : 'service_unavailable';
      return fail(STATUS[code], code);
    }
  };
}
