# Puff

Private weekly skate challenges for the crew. Every week there's one trick. Land it on video before
the deadline, or take the **Puff**.

Puff is a website: open the link in Safari on your iPhone, or in any desktop browser, and sign in.
There's nothing to download or install.

- **Live site:** hosted on Netlify. See [DEPLOY.md](DEPLOY.md) for how it's published.
- **Backend:** Supabase (accounts, database, private video storage, and the Puff timer).

---

## How it works

1. **Sign up** with your email, a username and a display name, then confirm your email.
2. **Join your crew** with its 8-character invite code, or start a new crew. Crews are private:
   only members can see anything inside them.
3. **Set the challenge.** Anyone in the crew can do it: film yourself landing the trick, name it,
   set a deadline and publish. Only one challenge runs at a time, so **the first person to publish
   is this week's setter**. Anyone else trying is told who beat them to it. After the deadline,
   anyone (including the same person) can set the next one. Everyone sees it on **Home** with a countdown.
4. **Upload your clip** from your phone before the deadline. You're **COMPLETED** right away. You
   can replace your clip until the deadline.
5. **Deadline passes.** Anyone without an on-time clip gets **PUFFED** automatically, even if nobody
   has the site open.
6. **Hype it up:** react to the trick video and every clip with 🔥 🤯 🤙 💀 👏, check the **Leaderboard**, and look back through
   **History**.

### The tabs

| Tab | What's there |
| --- | ------------ |
| **Home** | This week's challenge: the trick video, the deadline countdown, your upload, the crew's progress and clips |
| **Crew** | Leaderboard, invite code, members (tap anyone for their profile and history). Admins manage members here |
| **History** | Every past challenge with its clips and outcomes |
| **Profile** | Your picture, stats, challenge history and account settings |

### Statuses

| Status | When |
| ------ | ---- |
| **PENDING** | The challenge is open and you haven't uploaded yet |
| **COMPLETED** | Your clip finished uploading before the deadline, or you're the setter (you filmed the trick video) |
| **PUFFED** | The deadline passed with no on-time clip |
| **EXEMPT** | The challenge was canceled, an admin excused you, or you joined mid-challenge and didn't get a clip in |

- "On time" means the video finished uploading before the deadline. A 5-minute grace period only
  lets an upload that finished in time get saved. Late videos are never accepted.
- The setter can edit, or cancel, their own challenge until the deadline. Drafts are visible only to
  the person writing them.
- Admins don't set challenges any differently from anyone else. They look after the crew: they can
  cancel any challenge, manage members and invite codes, and correct anyone's status (not their
  own) with a reason. Corrections are visible to the whole crew and kept in the challenge's history.
- Someone who joins the crew while a challenge is running is added to it straight away and can
  upload a clip. Because they had less time, missing it gets them EXEMPT, not a Puff. Joining
  before a challenge starts means normal rules.

### Stats and leaderboard

| Stat | Meaning |
| ---- | ------- |
| **Landed** | Challenges completed |
| **Puffs** | Challenges puffed |
| **Rate** | Landed ÷ (Landed + Puffs). Shows "–" until you have a result |
| **Streak** | Challenges landed in a row, up to the latest one. A Puff resets it to 0 |
| **Best streak** | Longest streak ever |

- Canceled challenges and excused weeks never count against anyone, and they don't break streaks.
- Admin corrections update the stats immediately.
- Challenges from before you joined don't count.

The **Leaderboard** ranks by **Landed** (ties: fewer Puffs, then streak), **Streak** (ties: best
streak, then Landed) or **Rate** (ties: more results). Exact ties share a rank.

### Privacy

- Everything belongs to a crew. Only that crew's members can see its challenges, clips, reactions,
  stats and member profiles. People outside the crew, people who left, and signed-out visitors get nothing.
- Videos are kept for 4 weeks after a challenge ends, then deleted automatically to save space
  (the results stay).
- Videos and profile pictures are stored in **private** storage, never in the database. They're
  shown through links that expire after an hour.
- Every table has Row Level Security. Changes go through database functions that check who's asking.
- The website only contains Supabase's **public** key. Secret keys are never used in this project, and
  the build refuses to run if one is supplied.

---

## Tech

React 19 + TypeScript + Vite, React Router, CSS Modules. Supabase (Postgres with Row Level Security,
Auth, Storage, pg_cron). Videos upload in resumable 6 MB chunks (tus-js-client), so a dropped
connection picks up where it left off. Hosted on Netlify (see [`netlify.toml`](netlify.toml)).

Built for phones first:
- Each screen's code loads only when it's opened.
- Clips load as you scroll to them, and only one plays at a time.
- Photos are shrunk to 512×512 before upload.
- There are loading, offline and error screens throughout.

## Deploying

See **[DEPLOY.md](DEPLOY.md)**. It covers GitHub → Netlify, environment variables, the Supabase
settings for the live site, a launch checklist, updating the site, and adding a custom domain.

## Working on it locally

```bash
npm install
cp .env.example .env.local   # fill in your Supabase URL + publishable key (see below)
npm run dev                  # http://localhost:5173
```

To try a change on your phone before deploying it, run `npm run dev:phone` and open the **Network**
address it prints in Safari (same Wi-Fi).

Without `.env.local` the app shows a "Not connected yet" screen instead of crashing.

### Environment variables

| Variable | Value |
| -------- | ----- |
| `VITE_SUPABASE_URL` | Project URL, e.g. `https://abcd1234.supabase.co` (Supabase → Project Settings → Data API) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | The **publishable** key, `sb_publishable_…` (Project Settings → API Keys) |
| `VITE_MAX_VIDEO_MB` | Optional upload limit per clip, default 50 |

Use the same values in `.env.local` (local) and in Netlify (live). **Never** use the secret /
`service_role` key. Everything prefixed `VITE_` is visible in the browser.

### Database (Supabase)

The schema lives in [`supabase/migrations/`](supabase/migrations/). On a new Supabase project, run
each file **in order, once**, in **SQL Editor → New query** (paste the whole file → **Run**):

| # | File | Adds |
| - | ---- | ---- |
| 1 | `20261028000000_profiles_crews.sql` | Profiles, crews, members, roles, invite codes |
| 2 | `20261029000000_challenges.sql` | Challenges and participation |
| 3 | `20261030000000_video_submissions.sql` | Private `challenge-videos` bucket and clip uploads |
| 4 | `20261031000000_challenge_demo_video.sql` | The setter's trick video on each challenge |
| 5 | `20261123000000_puff_status_values.sql` | PUFFED / EXEMPT statuses. **Run it by itself** |
| 6 | `20261123000100_automatic_puffs.sql` | Automatic Puffs, status history, admin corrections |
| 7 | `20261123000200_schedule_puff_job.sql` | The every-minute deadline job (pg_cron) |
| 8 | `20261124000000_crew_stats_reactions.sql` | Stats, streaks, leaderboard data, reactions |
| 9 | `20261125000000_profile_pictures.sql` | Private `avatars` bucket and profile pictures |
| 10 | `20261126000000_anyone_sets_challenge.sql` | Any member can set the week's challenge; first to publish wins |
| 11 | `20261127000000_video_cleanup.sql` | Automatic cleanup of old videos (see below) |
| 12 | `20261127000100_schedule_video_cleanup.sql` | Runs the cleanup every hour (pg_cron + pg_net) |
| 13 | `20261130000000_late_joiners.sql` | People who join mid-challenge take part in it |
| 14 | `20261201000000_trick_video_reactions.sql` | Emoji reactions on the trick video too |

- Supabase may warn that a file contains "destructive operations". That's expected for files 8–14
  (they replace functions and set permissions) and is safe.
- An error like `already exists` means the file was already applied. Don't run it twice.
- Future database changes get a new file here and go into Supabase **before** the site update that needs them.

**Auth:** in **Authentication → URL Configuration**, add `http://localhost:5173/**` to Redirect URLs
so email links work during local development. The live-site settings are in DEPLOY.md.

**Video size:** the Supabase Free plan allows 50 MB per file, roughly 30–60 seconds of iPhone video.
For bigger clips (paid plan): raise **Storage → Settings** and the `challenge-videos` bucket limit,
then set `VITE_MAX_VIDEO_MB` to match.

### Automatic video cleanup

To stay inside Supabase's free 1 GB of storage, an hourly job deletes old video files:

- **Clips and trick videos** of challenges that ended **more than 4 weeks ago**. Results, Puffs,
  stats, streaks, captions and reactions all stay; the app shows "Clip expired" in place of the video.
- **Leftover files** nothing points to (a failed upload, an old profile picture) after 2 days.

Only Supabase's Storage service can delete files, so the job sends it delete requests using a
**secret key stored in Supabase Vault** (encrypted, inside the database). The key is never in the app,
on GitHub or on Netlify. Until the key is set up, the job deletes nothing.

**One-time setup** (after running files 11 and 12):
1. Supabase → **Project Settings → API Keys** → **Secret keys** → create a new secret key named
   `puff-cleanup` and copy it (`sb_secret_…`).
2. **SQL Editor → New query**, paste this with your project URL and that key, and **Run**:
   ```sql
   select vault.create_secret('https://<your-project-ref>.supabase.co', 'puff_project_url');
   select vault.create_secret('sb_secret_…paste here…', 'puff_storage_key');
   ```
   The SQL Editor keeps your queries in its sidebar (under **PRIVATE**). Afterwards, delete that
   query there (**⋯ → Delete query**) so the key isn't left sitting in it.
3. Check it: `select private.cleanup_videos();` should return `"configured": true`.

To change the key later: `select vault.update_secret((select id from vault.secrets where name = 'puff_storage_key'), 'sb_secret_new…');`
To keep videos longer, change `28 days` in `private.video_retention()`. To stop it:
`select cron.unschedule('puff-video-cleanup');`

### Checking the Puff timer

The deadline job runs every minute inside Supabase. Admins can see its health on the **Crew** tab
(**Puff checker**). To check from the SQL Editor:

```sql
select public.puff_system_status();
-- scheduler_installed and scheduler_active = true, last_run_at within the last minute
```

If runs are ever missed (e.g. the project was paused), the next run catches up on every overdue
challenge. Opening an overdue challenge also triggers the same check. To turn it off:
`select cron.unschedule('puff-finalize-deadlines');`

**Free plan note:** Supabase pauses free projects after about a week without use, and nothing runs
while paused. Restore it from the dashboard; the job then catches up.

## Tests

```bash
npm test          # database rules (in-memory Postgres) + time zone / DST + leaderboard
npm run check     # TypeScript + lint
npm run build     # production build
```

The database tests apply every migration and check:
- deadlines, Puffs, cancellations, admin corrections and repeated or missed timer runs;
- stats and streaks;
- reactions and profile pictures;
- that people outside a crew, former members and signed-out visitors are blocked everywhere.

For the hands-on checks on a real iPhone and computer, use the checklist in
[DEPLOY.md](DEPLOY.md#5-check-the-live-site).

## Scripts

| Script | What it does |
| ------ | ------------ |
| `npm run dev` | Local dev server |
| `npm run dev:phone` | Dev server reachable from your phone on the same Wi-Fi |
| `npm run build` | Typecheck + production build into `dist/` |
| `npm run preview` | Serve the production build locally |
| `npm run typecheck` | TypeScript check |
| `npm run lint` | ESLint |
| `npm run check` | Typecheck + lint |
| `npm test` | All automated tests |
| `npm run icons` | Regenerate the app icons |

## Project layout

```
netlify.toml               Netlify build, page redirects, caching + security headers
DEPLOY.md                  How to publish and update the live site
supabase/migrations/       Database schema, security rules and functions (run in order)
supabase/tests/            Database tests
tests/                     Time zone / DST and leaderboard tests
scripts/                   Pre-build env check, icon generator
public/                    Favicon, icons, web manifest
src/
  App.tsx                  Setup check → auth → router
  router.tsx               Pages (each loaded on demand) + sign-in / crew guards
  auth/  crew/             Signed-in user and active-crew state
  data/                    Every Supabase call
  lib/                     Supabase client, time, stats, errors, image helpers
  components/              UI pieces (challenge, video, crew, stats, layout…)
  pages/                   One file per screen
  styles/                  Design tokens + global styles
  types/database.ts        Database types (match the migrations)
```
