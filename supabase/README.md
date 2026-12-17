# Supabase backend

This directory holds the SQL migrations for the site's user profiles + game
history backend (hosted Postgres + Auth + Row-Level Security).

Vestaboard's optional private Note history is defined in
`migrations/0009_vestaboard_messages.sql`. Only the server's `service_role` can
read, insert, or update it; no public or authenticated-user access is granted.
See `services/vestaboard/README.md` for capture and configuration details.

Fantasy dashboard persistence is defined in `migrations/0010_vestaboard_fantasy.sql`.
The private `vestaboard_fantasy` singleton stores the shared league settings and
latest matchup snapshot. Only the gateway service role has access. See the
Fantasy persistence section in `services/vestaboard/README.md` for backfill,
restart behavior, and outage handling.

`migrations/0011_vestaboard_fantasy_weeks.sql` adds private weekly archives keyed
by season and week. `npm run fantasy:refresh -- --season 2026 --week 5` fetches and
verifies one week; add `--verify-rebuild` to export CSV backups, delete/rebuild
that archived week, and report field-level differences. Live tracking data stays
in `vestaboard_fantasy`. See the weekly refresh section of the service README.

## Supabase access

### Shared account

The `shared-account` Edge Function handles username/password sign-in and
anonymous recovery requests for the site and SF Journal. Deploy it without
gateway JWT verification so signed-out clients can call it. Credentials are
verified by Supabase Auth; the function returns session tokens, not the resolved
email. Keep the redirect allowlist scoped to the site's `/profile.html` and
`/reset-password.html` pages and configure production SMTP before enabling
recovery. Requests currently share the function's outbound Auth rate limits;
review Auth rate limits and trusted IP forwarding if traffic warrants it.

Deploy both web clients before manually applying
[`0012_restrict_email_for_username.sql`](0012_restrict_email_for_username.sql)
to remove direct browser access to the legacy email lookup. Apply that
restriction before inviting users to link real addresses.

Code reaches Supabase through one of three seams; reuse the matching one
instead of hand-building URLs and auth headers.

- **Browser:** `fe-artifacts/assets/js/dataClient.js` (supabase-js plus the
  public publishable key in `config.js`; RLS is the boundary).
- **Node admin scripts:** `scripts/lib/supabase-admin.mjs`. It reads
  `SUPABASE_URL` (falls back to `config.js`, must be an HTTPS project URL) and
  `SUPABASE_SERVICE_ROLE_KEY`, and provides `rest()` / `storage()` request
  helpers plus error summaries with the key redacted. `env`/`fetchImpl` are
  injectable for tests. Used by `publish-atlas`, `reset-name-leaderboard`,
  `upload-packs`, `upload-quizzes` and `upload-pack-images`.
- **Python gateway/scripts:** `services/vestaboard/supabase_rest.py`
  (`SupabaseClient`).

The server-side seams always send the key as `apikey`. They also send
`Authorization: Bearer` only for legacy `service_role` JWTs (`eyJ...`), because
Supabase says new `sb_secret_` keys belong on `apikey` alone.

- `migrations/0001_profiles_and_plays.sql` — `profiles` and `plays` tables, RLS
  policies, and the `auth.users` → `profiles` creation trigger.
- `migrations/0007_leaderboard.sql` — the read-only `leaderboard` view (best
  score per user per game+mode, joined to `profiles`, ranked with competition
  `rank()`), a supporting index on `plays`, and a public `select` grant.

## Leaderboard view (0007)

The `leaderboard` view powers the in-game leaderboards. It is a pure read-model
over `plays` — no new writable table — so the client just SELECTs:

```
GET /rest/v1/leaderboard?game_id=eq.<slug>&mode=eq.<mode>&order=rank.asc,achieved_at.asc&limit=100
```

Notes:
- **Board identity is `(game_id, mode)`** — e.g. `sf-neighborhoods/find` and
  `sf-neighborhoods/name` are separate boards; each city is separate again.
- **Best-per-user:** one row per user (their highest score); a user's own tie
  resolves to the first time they hit it (`achieved_at`).
- **Ranking:** competition `rank()` — tied players share a rank with a gap after
  (1,1,3). Within a tie, order display by `achieved_at` then `username`.
- **`security_invoker = on`:** the view runs as the querying role, so the
  existing public-read RLS on `plays`/`profiles` applies. No PII is exposed
  (`profiles` has no email). The explicit `grant select ... to anon,
  authenticated` is required because new entities are not auto-exposed to the
  Data API roles.

Applied to the remote project via `supabase db push` and verified with an anon
PostgREST read that returned ranked rows across multiple boards.

## How to apply & verify (HITL)

You (the human) apply this migration against the live Supabase project and run
the verification checks below. The agent cannot do this — it has no credentials.

### Step 0 — Disable email confirmation (Dashboard, not SQL)

Email confirmation is an Auth **project setting**, not something this SQL
migration can express. In the Supabase Dashboard:

> **Authentication → Sign In / Providers → Email → toggle OFF "Confirm email"**

This lets signups create a session immediately so the four checks below can be
run without an inbox round-trip.

### Step 1 — Apply the migration

Either paste the file into the Dashboard **SQL Editor** and run it, or use the
CLI from the repo root:

```bash
supabase db push
# or, applying the single file directly against your project's connection string:
psql "$SUPABASE_DB_URL" -f supabase/migrations/0001_profiles_and_plays.sql
```

The migration is re-runnable (`create table if not exists`, `drop policy if
exists`, `drop trigger if exists`, `create or replace function`).

### Verification checks

Run each against the live project and confirm the expected result.

#### Check 1 — Trigger auto-creates a profile

Create an auth user with a `username` in signup metadata, then confirm a
matching `profiles` row appeared automatically.

Easiest via the JS SDK from a browser console / small script:

```js
await supabase.auth.signUp({
  email: 'alice@example.com',
  password: 'correct-horse-battery-staple',
  options: { data: { username: 'Alice' } },
});
```

Then in the SQL Editor:

```sql
select p.user_id, p.username, p.created_at
from public.profiles p
join auth.users u on u.id = p.user_id
where u.email = 'alice@example.com';
```

**Expected:** exactly one row, `username = 'Alice'`. (Trigger works.)

#### Check 2 — Case-insensitive username uniqueness

With `Alice` already registered, attempt to insert a differing-only-by-case
username directly:

```sql
-- Reuse Alice's user_id; only the username case differs.
insert into public.profiles (user_id, username)
select user_id, 'alice'
from public.profiles
where username = 'Alice';
```

**Expected:** error —
`duplicate key value violates unique constraint "profiles_username_lower_key"`.
(A real second signup with username `alice` would likewise fail; the trigger
insert raises inside the signup and rolls it back.)

#### Check 3 — Public read with the anon key

Using the project's **anon** public key (no authenticated session), both selects
must succeed:

```js
const anon = createClient(SUPABASE_URL, SUPABASE_ANON_KEY);
console.log(await anon.from('profiles').select('*')); // -> { data: [...], error: null }
console.log(await anon.from('plays').select('*'));     // -> { data: [...], error: null }
```

**Expected:** both return data with `error: null`. (Public read policy works;
note no email column exists to leak.)

#### Check 4 — RLS blocks cross-user inserts

Authenticated as user A, attempt to insert a `plays` row carrying user **B's**
`user_id`. From an authenticated SDK session for user A:

```js
// bId = some other user's id (user B)
const { error } = await supabase.from('plays').insert({
  user_id: bId,
  game_id: 'sf-neighborhoods',
  mode: 'find',
  score: 5,
  total: 10,
});
console.log(error); // -> row-level security policy violation
```

**Expected:** insert is rejected — `new row violates row-level security policy
for table "plays"`. Inserting with A's *own* `user_id` should succeed.

---

**Validation gate for trace T1 is HITL.** The four checks above must be run and
confirmed by the human against the live Supabase project before T1 is
considered done.
