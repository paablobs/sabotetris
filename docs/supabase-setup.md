# Global ranking: security and going to production

## What this version guarantees

**The browser can no longer choose the score that gets stored.** It sends the
alias, the run identifier and a sequence of actions. The backend rebuilds the
game and computes score and level with the same simulation the game uses.

- The server assigns the random seed, mode, version and expiry.
- It does not accept `score`, `level`, seeds or rules chosen by the client.
- It checks actions, available time, that the game is over, ownership and single use.
- PostgreSQL only lets the server function finalise a run. Neither the public key
  nor an authenticated user can insert results or call those RPCs.
- The **existing Cloudflare Turnstile** CAPTCHA stays in Supabase Auth.
- Without configuration or connection, or when choosing SKIP, the game is played
  and saved locally. Local results are never imported into the global ranking.

This validates a **reproducible game**, not that a person played it: bots,
planning ahead with the seed, automation and quota abuse remain possible. It is
not a guarantee of being "unhackable", nor enough for cash prizes. The privileged
service and its credentials are part of the trusted base.

## 1. Review Supabase and Cloudflare (manual)

In your current project, without recreating it or changing plan:

1. Authentication: keep **Anonymous sign-ins** and **CAPTCHA/Turnstile** enabled.
   The Turnstile secret key goes in Supabase Auth, **never** in Vite variables.
   Also review the Auth limits: the ranking code does not limit direct requests
   that create guests. The documentation states 30 sign-ups/hour/IP by default;
   check the real value in your dashboard.
2. Turnstile: keep the hostname `paablobs.github.io`, without protocol or path.
   Add `localhost` only if needed for development.
3. API: use the project URL and **publishable key** in the frontend; never the
   secret key, the PostgreSQL password or `service_role`. Public keys are not secrets.
4. Data API → exposed schemas: **do not include `private`**. Do not disable RLS or
   grant permissions to `anon`/`authenticated` to work around publishing errors.
5. Account security: MFA, least access for collaborators and a look at Security
   Advisor. Do not enable features or integrations you do not need. If a
   privileged key was ever in Git, a bundle or logs: rotate it and review the
   activity; deleting it from the file does not revoke a stolen copy.

Guests have no password or recovery. Clearing storage creates another identity
and requires the CAPTCHA again. Aliases are not verified identities.

## 2. Apply the migrations, in order

**This change resets the verified global top.** Earlier scores cannot be checked
after the fact: they are kept in `private.ranked_scores` but are no longer shown
as verified. They are neither deleted nor migrated as legitimate. Games opened
before the change have to stay local or be started again.

From this branch, with the Supabase CLI:

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push
```

Do not share credentials or paste them into Git or chat. Files, in order:

1. `supabase/migrations/20260601000000_global_ranking.sql`: original integration.
   **If it is already applied, do not run it again.**
2. `supabase/migrations/20260602000000_verified_ranking.sql`: new rules, verified
   tables, quotas and closing of the vulnerable path.

SQL Editor alternative, as postgres: run each pending file **in full, only once**,
keeping the order. Do not mix it with the CLI without recording/reconciling the
history. The migrations are not idempotent. Try them on a staging project first,
and keep a private backup from before the change.

Also run `supabase/schedule.sql` as postgres if it is not set up yet; it is safe
to repeat. Check that the `sabotetris-cleanup` cron job exists and succeeds.

**Deployment order:** SQL → Edge Functions → frontend. There is a short window
without online publishing for old clients; that is intentional, it fails closed.
The old `submit_ranked_run` loses its permissions even for `service_role` and its
body rejects submissions. Do not restore that path for old clients.

## 3. Secrets and function deployment

Edge Functions → Secrets (backend only):

| Name | Value |
|---|---|
| `ALLOWED_ORIGINS` | `https://paablobs.github.io` |
| `RATE_LIMIT_SALT` | Private random value, at least 32 characters; generate with `openssl rand -hex 32` |

For development you can add `http://localhost:5173,http://127.0.0.1:5173` to
`ALLOWED_ORIGINS`. These are origins without `/sabotetris/` or a trailing slash.
CORS **is neither anti-cheat nor authentication**: a program can forge `Origin`.

Supabase provides `SUPABASE_URL` and `SUPABASE_SERVICE_ROLE_KEY` to the backend.
Do not copy them to Pages or Vite. Unconfigured functions fail closed (503).

```bash
npx supabase functions deploy start-run --no-verify-jwt
npx supabase functions deploy submit-score --no-verify-jwt
npx supabase functions deploy leaderboard --no-verify-jwt
```

`verify_jwt = false` is intentional for publishable keys and current signing.
**Writes are not anonymous:** both handlers validate the bearer with
`auth.getUser(token)` and require a real guest of the project. Public reads need
no session but go through quotas. `get_leaderboard` is no longer executable by
`anon`/`authenticated`: do not leave a direct path that bypasses those quotas.

GitHub Actions does not deploy SQL or functions. Nothing has been deployed from
this branch and your remote project has not been changed.

## 4. Public frontend variables

Keep the current ones; `.env.example` shows the names:

```dotenv
VITE_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_YOUR_PUBLIC_KEY
VITE_TURNSTILE_SITE_KEY=YOUR_PUBLIC_SITE_KEY
```

All three are public and must exist to enable online play. Restart Vite after
changing them. In GitHub Actions → Variables, set the same three; they need a new
build. Never add privileged credentials there for this flow.

Preparation lasts 30s at most, with a PLAY LOCAL / SKIP button; each web request
has an 8s timeout. The game waits for the seed before starting. Guests with a
valid session do not solve the CAPTCHA again for every game.

## 5. Checks before publishing

```bash
npm ci
npm test
npm run test:db       # Isolated Docker, no host ports or data
npm run check:edge    # Deno 2.9.6; the first run needs network
npm run lint
npm run build
npm run dev
```

The tests cover deterministic vectors, results in both modes, tampered payloads,
limits, time, terminal state, receipts, real permissions, cutover of old data,
persistent quotas and concurrency. PostgreSQL uses a minimal Auth contract: **it
does not replace real GoTrue/PostgREST/gateway/Turnstile**.

On staging and after deploying, check manually:

- Clean browser: PLAY → CAPTCHA → game → SAVE. Compare the computed score with the
  local one and see it from another device in GLOBAL → SOFT/HARD.
- Repeat on mobile, including gestures, pausing with the back button and invaders.
  The tap that pressed PLAY must not trigger SKIP by accident.
- Network loss/SKIP: you keep playing locally. It must not report a publication.
- Cut the network while saving, reconnect and RETRY GLOBAL UPLOAD without leaving
  Game Over: same receipt, never two results. Reloading or closing does not
  recover pending submissions.
- Add `score`/`level`/`seed` to the POST, change actions, submit an unfinished
  game, advance ticks or use another guest's ID: rejected, no score inserted.
- With the publishable key, with and without a session: the `start_ranked_run`,
  `inspect_ranked_run`, `finalize_verified_run`, `submit_ranked_run`,
  `get_leaderboard` and cleanup RPCs and the private tables must deny access. The
  valid read path is the `leaderboard` function.
- Admin points and replay limits: show LOCAL ONLY; that game is not published.
- Confirm the `private` schema is not exposed, the effective grants, quotas after
  several invalid attempts, Cron and backup recovery.
- Measure latency/CPU on real Supabase with long games before a big launch. The
  Deno check is type-only; it does not certify the hosting CPU budget.

## Protocol and data

`supabase/functions/_shared/game/` is the single source of the simulation, data
and PRNG. Version `sabo-replay-v1` fixes **20ms** ticks, gravity with an
accumulated remainder (including intervals under 20ms), effect order and action
cooldowns. It does not replicate the inaccuracies of the old frame-dependent
loop. Changing gameplay requires a **new version** and keeping a compatible
verifier for open games, or rejecting them explicitly; never reinterpret them.

- Replay: at most **90,000 ticks (30 active minutes)**, **12,000 actions**,
  **4 action groups/tick**, **192KiB** per request. Beyond that the game continues
  locally. Pause does not advance simulation, projectiles or ticks.
- Server time: ticks × 20ms ≤ time since start + **2s** of tolerance. It does not
  stop someone from planning quickly and waiting before uploading. The client
  clock has no say.
- Run: 24h for the first submission; receipts, seed, hash and metrics are kept for
  7 days after acceptance. Identical retries return the same receipt even after
  expiry; changing alias or replay after the first success is rejected. The full
  replay is not stored: the hash links retries, it cannot rebuild evidence.
- `private.ranked_verified_scores`: **20 per mode**, up to 40 rows. Ordered by
  score descending, reception ascending, UUID. It holds version, hash and ticks,
  no public user ID. One person can have several results.
- `private.ranked_scores`: private archive of earlier **unverified** results.
- Inactive guests: cleaned up at 30 days; receipts at 7 days and quotas at 2 days.
  The tops have no FK to guests or receipts: cleaning those keeps the records.

Persistent quotas (fixed windows; bursts are possible when a window changes):

| Operation | Limits |
|---|---|
| Start/submit attempts, each type | 300/min global and 20,000/day global |
| Start attempts | 20/10min/user and 120/10min/IP bucket |
| Submit attempts | 30/10min/user and 120/10min/IP bucket |
| Inspection/replay of your own run | 8/10min/run |
| Successful starts, in addition | 10/10min/user, 120/day/user, 60/10min/IP, 10,000/day global |
| Public reads | 1,200/min global, 20,000/day global and 120/min/IP bucket |

Authenticated attempts are counted in a separate transaction **before** reading,
parsing or replaying the body: invalid JSON or a rejected replay does not roll the
counter back. Quotas are evaluated in order: when a global or per-user one denies,
no further per-IP counters are created. The daily read limit also bounds the
creation of those buckets even if IPs are rotated. Authentication, CORS, method
and content-type rejections never reach these quotas and need platform
protections. The last `x-forwarded-for` is only used as a supplementary HMAC
signal; verify how the gateway sanitises it. User, run and global limits do not
trust that header. Changing quotas requires a new migration, not editing an
applied one.

Reads return only alias, score, level, mode and date, at most 20 rows; the client
deduplicates and caches for 60s per mode. No Auth data is public.

## Monitoring, cost and recovery

Review Usage and the Auth/Edge/Postgres logs weekly at first and on traffic
spikes; watch 429, 400, 503, cron failures, latency and new guests. Do not log
tokens, secrets, raw IPs or full request bodies. No external alerts were
installed and no DDoS protection is promised. SQL quotas do not prevent rejected
requests from consuming invocations and network, or direct abuse of Auth.

Do not change plan or buy extras on the assumption that they are needed. Free
quotas can run out and the project can be limited or paused. Check
[pricing](https://supabase.com/pricing) and
[cost control](https://supabase.com/docs/guides/platform/cost-control): the Pro
Spend Cap does not cover every resource. The local fallback is intentional.

For backups, from a secure administrative `psql`, export **outside the repository**:

```sql
\copy private.ranked_verified_scores(id,mode,player_name,score,level,rules_version,replay_digest,active_ticks,created_at) TO '/private/path/verified.csv' CSV HEADER
\copy private.ranked_scores(id,mode,player_name,score,level,created_at) TO '/private/path/legacy.csv' CSV HEADER
```

Test recovery on **another, new project**: apply both migrations and use
`\copy ... FROM ... CSV HEADER` with the same columns. Restore each CSV only into
its matching table; **do not promote legacy to verified**. Tops are recovered,
not sessions or open games. Do not test by deleting production tables. In an
incident: pause publishing, preserve private evidence, review permissions, rotate
compromised credentials and deploy a fix, without reopening the old RPC.

## Level generator (optional)

Enables the **CREATE** button for every player. **You pay for every generated
level** on the Claude API, so do not enable it without a spending limit.

1. In the [API console](https://platform.claude.com) create a key used only for
   this and **set a monthly spending limit**. The default model requires 30-day
   data retention in the organisation.
2. Apply `supabase/migrations/20261223000000_level_generator.sql`
   (`npx supabase db push`).
3. Edge Functions → Secrets (besides `ALLOWED_ORIGINS` and `RATE_LIMIT_SALT`):

   | Name | Value |
   |---|---|
   | `ANTHROPIC_API_KEY` | The key. Only here; never in `VITE_...` variables or Git |
   | `LEVEL_DAILY_LIMIT` | Maximum model calls per day (default 20; `0` turns it off) |
   | `LEVEL_MODEL` | Optional (default `claude-opus-5-6`) |

4. `npx supabase functions deploy generate-level --no-verify-jwt`
5. Generate a test level on staging and check the duration in the logs. Each model
   call has 60s and there can be two; the browser waits 130s. Check that this fits
   within your plan's
   [function time limit](https://supabase.com/docs/guides/functions/limits).
6. Only then set the GitHub Actions variable `VITE_LEVEL_GENERATOR=true` and
   build again.

Limits: 30 requests/min global, 5/hour per guest and 10/hour per IP bucket. The
daily cap counts calls, including the retry, so one level can use two. On abuse
or unexpected spending: `LEVEL_DAILY_LIMIT=0` stops it at once, without
redeploying the frontend. The player's text is neither stored nor logged.

**Run the evaluation before enabling** (it calls the real API and costs money):

```bash
ANTHROPIC_API_KEY=... npm run eval:generator
```

It sends the requests in `tests/fixtures/level-prompts.json`, including prompt
injection attempts, and reports valid answers, latency and cost. Each level is
also flagged when its text looks non-English, contains markup, links or what an
injection asked for. As in the function, a level a simple bot cannot survive for
30s is retried and then counted as invalid. These are
heuristics: read the levels saved in `eval-results/` to judge theme fidelity and
offensive names, which nothing checks automatically.

## Official sources consulted

- [RLS](https://supabase.com/docs/guides/database/postgres/row-level-security)
- [Functions, search_path and EXECUTE](https://supabase.com/docs/guides/database/functions)
- [API keys and privileges](https://supabase.com/docs/guides/api/api-keys)
- [Anonymous Auth and abuse](https://supabase.com/docs/guides/auth/auth-anonymous)
- [CAPTCHA / Turnstile](https://supabase.com/docs/guides/auth/auth-captcha)
- [Auth limits](https://supabase.com/docs/guides/auth/rate-limits)
- [Edge limits](https://supabase.com/docs/guides/functions/limits): 2s of active
  CPU per request; waiting on the network does not count as CPU. Confirm the
  current policy.

These sources back the separation of privileges and the platform limits; score
authenticity comes from the server simulation, not from RLS or CAPTCHA.
