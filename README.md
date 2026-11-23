# Puff

Private weekly skate-challenge app for the crew. Miss the week's challenge and you take the **Puff**.

Mobile-first website built with React + TypeScript + Vite, with Supabase for accounts and data.
Works in Safari on iPhone and in any desktop browser. Adding it to the Home Screen is optional.

**Going live:** see [DEPLOY.md](DEPLOY.md) (Netlify + the Supabase settings for production).

## Run it

```bash
npm install
cp .env.example .env.local   # then fill in your Supabase values (see below)
npm run dev                  # http://localhost:5173
npm run dev:phone            # also exposes it on your LAN so you can open it on your iPhone
```

Without `.env.local` the app shows a "Not connected yet" screen instead of crashing.

## Supabase setup

### 1. Create a project
Go to [supabase.com/dashboard](https://supabase.com/dashboard) → **New project**. Any region; save the database password somewhere safe (the app never needs it).

### 2. Create the tables
The schema lives in [`supabase/migrations/`](supabase/migrations/), one file per phase. Apply them
**in filename order**, each **exactly once**:

| Order | File                                    | Adds                                                   |
| ----- | --------------------------------------- | ------------------------------------------------------ |
| 1     | `20261028000000_profiles_crews.sql`     | profiles, crews, crew members, roles, invite codes     |
| 2     | `20261029000000_challenges.sql`         | challenges, participation, PENDING/COMPLETED/PUFFED    |
| 3     | `20261030000000_video_submissions.sql`  | private `challenge-videos` bucket, storage policies, submissions |
| 4     | `20261031000000_challenge_demo_video.sql` | trick video on each challenge (required to publish)  |
| 5     | `20261123000000_puff_status_values.sql` | adds the PUFFED / EXEMPT stored statuses. **Run it by itself** |
| 6     | `20261123000100_automatic_puffs.sql`    | automatic puff system, audit history, admin corrections |
| 7     | `20261123000200_schedule_puff_job.sql`  | turns on pg_cron and schedules the deadline job (see step 6 below) |
| 8     | `20261124000000_crew_stats_reactions.sql` | member stats (streaks, completion %) and emoji reactions on clips |
| 9     | `20261125000000_profile_pictures.sql`   | private `avatars` bucket, profile pictures |

- **Dashboard (simplest):** open **SQL Editor → New query**, paste the full contents of one file,
  click **Run**, and wait for "Success. No rows returned". Repeat for the next file in a new query.
  An error like `type "challenge_status" already exists` means that file was already applied. Don't run it again.
- **CLI:**
  ```bash
  npx supabase login
  npx supabase link --project-ref <your-project-ref>
  npx supabase db push
  ```
  The CLI tracks which files are applied. Don't mix it with manual SQL Editor runs on the same project.

Check **Table Editor**: every table should show **RLS enabled**.

### 3. Environment variables
In the dashboard click **Connect** (or **Project Settings → API Keys / Data API**) and copy:

| `.env.local` variable           | Where to find it                                                |
| ------------------------------- | --------------------------------------------------------------- |
| `VITE_SUPABASE_URL`             | Project URL, e.g. `https://abcd1234.supabase.co`                |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | **Publishable** key (`sb_publishable_…`). The legacy `anon` key also works. |

**Never** use the secret / `service_role` key here. Everything prefixed `VITE_` ends up in the
browser. The app refuses to start if it detects a secret key. Restart `npm run dev` after editing
`.env.local`.

### 4. Auth settings
- **Authentication → URL Configuration**
  - Site URL: `http://localhost:5173` (change to your real domain when you deploy)
  - Redirect URLs: add `http://localhost:5173/**`, and your LAN address for phone testing,
    e.g. `http://192.168.1.20:5173/**`
- **Authentication → Sign In / Providers → Email**: "Confirm email" is on by default. Leave it on
  for real use. For quick local testing you can turn it off so sign-up logs you straight in.
- Supabase's built-in email sender only allows a few emails per hour. If confirmation emails stop
  arriving, wait or set up custom SMTP (Authentication → Emails).

### 5. Video storage
Migration 3 creates everything Storage needs: the **private** `challenge-videos` bucket (50 MB per
file, video types only) and its access policies. After running it, check:

- **Storage → Buckets:** `challenge-videos` exists and is **not** marked Public.
- **Storage → Policies** (under `challenge-videos` / `objects`): three policies, for read, upload, and delete.

**File size (manual, only if you want bigger clips).** The Free plan allows at most **50 MB per
file**, roughly 30–60 seconds of iPhone 1080p video. To allow more you need a paid plan, then:
1. **Storage → Settings:** raise the global upload file size limit.
2. **Storage → Buckets → challenge-videos → Edit:** raise its file size limit.
3. Set `VITE_MAX_VIDEO_MB` in `.env.local` to the same number and restart `npm run dev`.

Nothing else needs configuring. Uploads use Supabase's resumable (TUS) endpoint, which is on by default.

### 6. Automatic Puffs (scheduler)

Outcomes are decided by the database:

| When                                         | Status        | Set by                              |
| -------------------------------------------- | ------------- | ----------------------------------- |
| An on-time clip is recorded                  | **COMPLETED** | `submit_video` (immediately)        |
| You filmed the trick video                   | **COMPLETED** | `publish_challenge` / `set_challenge_demo` |
| Deadline + 5 min passed, no on-time clip     | **PUFFED**    | the scheduled deadline job          |
| Challenge canceled                           | **EXEMPT**    | `cancel_challenge`                  |
| Admin correction (reason required)           | any           | `admin_set_participant_status`      |

"On time" means Storage finished receiving the file before the deadline. The 5-minute grace only
lets an on-time upload finish saving. It never accepts a file that arrived late. Every change is
written to `participant_status_audit` with its source, reason, and who made it.

**Configure the scheduler.** It uses pg_cron, which is built into Supabase:

1. Run migration 7 (`20261123000200_schedule_puff_job.sql`) in the SQL Editor. It enables pg_cron
   and schedules `puff-finalize-deadlines` to run every minute.
   - If it errors on `create extension`: go to **Integrations → Cron** (or **Database →
     Extensions**), enable **pg_cron**, then run the file again. It's safe to re-run.

**Verify it actually runs.** Don't trust it until you've seen these:

1. Job exists and is active:
   ```sql
   select jobid, jobname, schedule, active from cron.job where jobname = 'puff-finalize-deadlines';
   ```
2. Wait 2 minutes, then check it ran successfully:
   ```sql
   select status, start_time, return_message from cron.job_run_details
   where jobid = (select jobid from cron.job where jobname = 'puff-finalize-deadlines')
   order by start_time desc limit 5;
   ```
   You want rows with `status = 'succeeded'`, about one per minute.
3. Overall health:
   ```sql
   select public.puff_system_status();
   ```
   `scheduler_installed` and `scheduler_active` should be `true`, `last_run_source` `cron`, and
   `last_run_at` within the last minute.
4. In the app, admins see **Crew → Puff checker**. It only says **Running** if the job exists and
   ran in the last 5 minutes.

To stop it: `select cron.unschedule('puff-finalize-deadlines');`

**If runs are missed** (job paused, project paused, outage), every run finalizes *all* overdue
challenges, so the next run catches up. As a backup, when anyone in the crew opens an overdue
challenge, the app asks the server to finalize it with the same rules.

**Free plan note:** Supabase pauses free projects after a period of inactivity. A paused project
runs nothing, including this job. When it's restored, the first run catches up on everything missed.

## Testing authentication and crews

Use two separate browser sessions (e.g. a normal window and a private window) to act as two people.

1. **Sign up** as person A (display name, username, email, password).
   - Confirm email on → you see "Check your email". Click the link, then sign in.
   - Confirm email off → you go straight to crew setup.
   - Check **Table Editor → profiles**: a row with A's username and display name.
2. **Start a crew** as A. You land on the Crew screen as **Admin** with an 8-character invite code.
3. **Sign up** as person B in the other window. Try A's username first; it should say it's taken.
4. B enters a **wrong code**, which should be rejected, then **A's code**. B lands on the Crew screen and sees A and B.
5. As A, open **•••** next to B: **Make admin**, then **Remove admin**. Try **New code**; the old code must stop working.
6. As A, try **Leave crew** while you're the only admin. It should be blocked until B is an admin.
7. **Remove** B as A. B's Crew screen should lose access (B is sent to crew setup on next load).
8. **Isolation check:** as a third person C, start a different crew. C must never see A or B's crew,
   members or profiles, and vice versa.
9. **Profile:** edit display name / username and save. Sign out and back in. Changes persist.

To check RLS directly, run this in the **SQL Editor** (it simulates a signed-in user):

```sql
begin;
set local role authenticated;
set local request.jwt.claims = '{"sub":"<some-user-uuid>"}';
select * from public.crews;        -- only that user's crews
select * from public.profiles;     -- themself + crewmates only
rollback;
```

## Testing challenges

Needs an admin (A) and a member (B) in the same crew, in two browser windows.

1. **A: Home → Create a challenge.** Defaults: starts now, deadline this Sunday 11:59 PM in your
   time zone. Tap **Save as draft**.
   - B's Home still says "No challenge yet" (drafts are admin-only), and B's History doesn't list it.
2. **A: open it from History → Publish.** Both A and B see it on Home with **PENDING**, the deadline
   in their own time zone, and a live countdown.
3. **A: create a second challenge and Publish now.** It's refused ("Only one challenge can run at a
   time") and kept as a draft.
4. **B: Submit your clip** → B shows **COMPLETED** straight away (refresh A's window to see it).
5. **B** sees no Edit / Publish / Cancel / Correct buttons. B can't open `/challenges/new` either.
6. **A: Edit** the live challenge (title, deadline). The start time is locked once it has started.
7. **Deadline:** see "Testing automatic Puffs" below.
8. **Cancel:** publish another challenge, then **Cancel challenge**. Wait out its deadline (or set one
   2 minutes out before canceling): nobody is PUFFED, and pending people show **EXEMPT**.
9. **Late joiner:** a third person who joins the crew mid-challenge sees it but isn't in the list, and
   is never puffed for it.
10. **Profile** shows Landed / Puffs / Streak computed from these results.

## Testing the trick video

1. **Admin: Create a challenge.** The first thing on the form is **Upload video of the trick**. Pick
   a clip and you'll see a preview. Then fill in **What did you land?**, the rules, and the dates.
2. **Publish now** without a video → it asks for one. With a video → a progress bar, then the
   challenge opens with the clip at the top ("Proof · Landed by you").
3. The admin shows as **COMPLETED** right away and gets no "Submit your clip" button. Everyone
   else is PENDING.
4. **Save as draft** without a video works. The draft's **Publish** button stays disabled until
   you add one via **Edit**.
5. **Edit** a live challenge → **Replace video**. The old file is removed from Storage.
6. Members watch the trick video but can't change it. People outside the crew can't see it.

## Testing video submissions

Needs a published, live challenge with at least two participants. Best tested on a real iPhone
(`npm run dev:phone`, same Wi-Fi).

1. **Submit your clip** → choose a video from Photos. You should see a preview, its size and length.
2. Add a caption → **Upload clip**. A progress bar shows % and MB. When done, the clip appears
   under **Clips** and plays inline. Your row in Crew progress says "Clip in".
3. The other member sees and plays the clip. Someone outside the crew can't. Their app never
   receives a link to it.
4. **Replace clip** → pick another video → upload. There's still one clip for you, showing the new
   one. The old file is deleted from Storage (check Storage → challenge-videos).
5. **Too big:** pick a clip over 50 MB. You're told its size and how to trim it, and nothing uploads.
6. **Dropped connection:** start a large upload, turn on Airplane Mode, then turn it off. It
   retries on its own. If it gives up, **Retry upload** continues from where it stopped.
   **Pause upload** then **Retry upload** does the same.
7. **After the deadline** the Submit/Replace button is gone, and the server refuses uploads anyway.
   Clips stay watchable.
8. A member who joined mid-challenge can watch clips but can't submit.

## Testing automatic Puffs

Needs the scheduler set up and verified (Supabase setup step 6), plus an admin (A) and two members
(B, C) in one crew.

1. **A:** create and publish a challenge with the deadline **3 minutes from now**.
2. **B:** submit a clip before the deadline → **COMPLETED** immediately. **C:** do nothing.
3. Wait for the deadline. The status reads "Finalizing…". Within about 5–6 minutes after the
   deadline, C becomes **PUFFED** and the status says **Final**, without anyone opening the app.
   Check it's the job that did it:
   ```sql
   select new_status, source, changed_by, created_at from public.participant_status_audit
   order by id desc limit 5;   -- C's row: puffed / deadline / null (= the system)
   ```
4. **C:** the Submit button is gone. A late upload is refused by Storage, and recording an old file
   is refused because results are final.
5. **A: Correct status** next to C → **Completed**, reason "Sent it in the group chat on time" →
   saved. It shows under **Corrections** for the whole crew. The next job run doesn't undo it.
6. **Cancel:** publish another challenge, cancel it before its deadline → pending people are
   **EXEMPT** and stay that way after the deadline.

Automated tests cover all of this, plus deadline changes, repeated runs, missed runs, and DST.
Run them with `npm test`.

## Stats, leaderboard and reactions

All stats come from one database function, `public.crew_member_stats(crew)`, so every screen agrees.
It counts each member's **stored** status, which means admin corrections are included automatically.

| Stat             | Definition |
| ---------------- | ---------- |
| **Landed**       | Challenges with status COMPLETED |
| **Puffs**        | Challenges with status PUFFED |
| **Rate**         | Landed ÷ (Landed + Puffs), rounded. Shows "–" until there's at least one result |
| **Streak**       | COMPLETED results in a row, counting back from the most recent, stopping at the first Puff |
| **Best streak**  | Longest run of COMPLETED results with no Puff in between |

- **Canceled challenges don't count at all.** They add no makes and no Puffs, and they don't break streaks.
- **Excused** (an admin set EXEMPT) works the same way: it's never a penalty and doesn't break a streak.
- **Open challenges:** a clip counts right away. A missing clip counts for nothing until the deadline job decides.
- Only challenges published while you were in the crew are yours. Older ones never count against you.
- Results are ordered by deadline.

**Leaderboard** (Crew → Leaderboard) ranks by **Landed** (ties: fewer Puffs, then current streak),
**Streak** (ties: best streak, then Landed) or **Rate** (ties: more results; people with no results go last).
Exact ties share a rank.

**Reactions:** 🔥 🤯 🤙 💀 👏 on any clip. Each person can leave each emoji once, and tapping it again
removes it. Replacing a clip clears its reactions, since it's a new video. Reactions can only be read
or changed by members of the clip's crew, and only through `toggle_reaction`.

### Testing it

Needs migration 8 applied, plus a crew with a few finished challenges (or follow "Testing automatic Puffs" first).

1. **Crew** tab: each member shows "N landed · N Puffs · %". Tap a member to open their profile:
   stats, plus every challenge they were in with its outcome. Tap a challenge to open it with all clips.
2. **Crew → Leaderboard:** switch between Landed / Streak / Rate.
3. **A:** correct someone's PUFFED to **Completed** on a past challenge, then reopen their profile.
   Landed goes up, Puffs goes down, and the streak recalculates.
4. Open a challenge with clips and tap 🔥 on someone's clip. The count goes up and the button turns lime.
   Sign in as another member: they see the count. Tap it again and it's removed.
5. **Privacy:** someone outside the crew can't open member pages, stats, or reactions (tests cover this).

## What's real and what's placeholder

| Area                                   | Status                                   |
| -------------------------------------- | ---------------------------------------- |
| Sign up / sign in / sign out           | Supabase Auth                            |
| Profiles (username, display name)      | Supabase `profiles` table                |
| Crews, invite codes, roles, membership | Supabase, enforced by RLS + functions    |
| Challenges, participation, statuses    | Supabase. Statuses are stored and decided by the database (see "Automatic Puffs") |
| Stats, streaks, leaderboard            | Computed by the database (`crew_member_stats`), crew members only |
| Profile pictures                       | Supabase Storage (private `avatars` bucket), shrunk to 512×512 JPEG in the browser, shown via signed URLs to crewmates only |
| Emoji reactions on clips               | Supabase `submission_reactions`, changed only via `toggle_reaction` |
| Video clips                            | Supabase Storage (private bucket), metadata in `challenge_submissions`, played via 1-hour signed URLs |
| Completing a challenge                 | Automatic: an on-time clip = COMPLETED. The deadline job sets PUFFED. Admins correct with a reason (audited) |

## Scripts

| Script              | What it does                                       |
| ------------------- | -------------------------------------------------- |
| `npm run dev`       | Start the dev server                               |
| `npm run dev:phone` | Dev server reachable from other devices on Wi-Fi   |
| `npm run typecheck` | TypeScript project check (`tsc -b`)                |
| `npm run lint`      | ESLint                                             |
| `npm run check`     | Typecheck + lint                                   |
| `npm run build`     | Typecheck + production build into `dist/`          |
| `npm run preview`   | Serve the production build locally                 |
| `npm run icons`     | Regenerate the placeholder PNG icons               |
| `npm test`          | Database tests (PGlite) + time-zone/DST and leaderboard tests |

## Structure

```
supabase/migrations/       SQL schema, RLS policies, and app functions
netlify.toml               Netlify build, SPA redirects, caching + security headers (see DEPLOY.md)
scripts/check-env.mjs      Pre-build check of the Supabase env vars (used on Netlify)
public/                    PWA manifest, favicon, icons
scripts/generate-icons.mjs Zero-dependency PNG icon generator
src/
  App.tsx                  Setup check → AuthProvider → router
  router.tsx               Routes + guards (guest-only, signed-in, has-a-crew)
  auth/                    Session + profile context, route guards
  crew/                    Active-crew context, RequireCrew guard
  data/                    All Supabase calls (auth, profiles, crews, challenges)
  lib/                     supabase client, validation, errors, time/phase helpers
  types/database.ts        Database types (hand-written to match the migrations)
  components/              UI primitives, layout, brand, icons, feature pieces
  pages/                   One component per screen (auth/ holds sign in, sign up, crew setup)
  styles/                  Design tokens + global styles
```

## Installing on iPhone

1. Run `npm run dev:phone` and open the **Network** URL it prints in Safari on your iPhone (same Wi-Fi).
   Add that URL to Supabase's Redirect URLs (see Auth settings).
2. Tap **Share → Add to Home Screen**.

Home Screen apps on iOS keep their own storage, separate from Safari. If you confirm your email in
Safari, open the Home Screen app afterwards and sign in there. There's no service worker yet, so the
app needs a connection to load.
