# Puff

A private weekly skate challenge app for my crew.

Every week someone sets a trick by filming themselves landing it. Everyone else has until the
deadline to upload a clip of them landing it too. Miss the deadline and you take the **Puff**.
The site keeps score, so nobody has to argue about who actually landed what.

**Live:** https://puff-crew.netlify.app (you need an invite code from a crew to get in)

It's a website rather than an App Store app, so the crew just opens a link in Safari. It's built
mobile-first since that's where everyone uses it, and it can be added to the home screen if you want
it to feel like an app.

## What it does

- **Crews.** Sign up, then start a crew or join one with an 8-character invite code. Crews are
  completely private. You can't see anything from a crew you're not in.
- **Setting the challenge.** Anyone in the crew can set it: upload the video of you landing the
  trick, name it, pick a deadline, publish. Only one challenge can run at a time, so whoever publishes
  first is the setter for the week. If you try to publish after someone else, it tells you who beat you.
- **Submitting.** Upload your clip before the deadline and you're marked COMPLETED right away. You
  can swap it for a better one until time runs out.
- **Puffs happen automatically.** A scheduled job runs every minute on the database. When the
  deadline passes, anyone without an on-time clip gets PUFFED, whether or not anyone has the app open.
- **Fairness stuff.** If a challenge gets canceled, nobody gets a Puff. If you join mid-challenge,
  you can still take part, but missing it just excuses you since you had less time. Admins can
  correct a result if something went wrong (like someone sent the clip in the group chat instead),
  but they have to give a reason and the whole crew can see it.
- **Stats and leaderboard.** Landed, Puffs, completion rate, current streak and best streak for
  everyone. The leaderboard can be sorted by any of those.
- **Reactions.** 🔥 🤯 🤙 💀 👏 on every clip and on the trick video.
- **Profiles.** Profile pictures, plus each person's full challenge history.

## Tech

- **Frontend:** React 19, TypeScript, Vite, React Router, CSS Modules. No UI library, all the
  components are my own.
- **Backend:** Supabase: Postgres, Auth, Storage, pg_cron and pg_net.
- **Hosting:** Netlify, which deploys from GitHub on every push to `main`.
- **Uploads:** tus-js-client for resumable uploads.

## Some things I'm happy with

**The database enforces the rules, not the app.** Every table has Row Level Security, and anything
that changes data goes through a Postgres function that checks who's asking. So even if someone
pulled the public API key out of the browser and called Supabase directly, they couldn't see another
crew's videos or give themselves a make. The app never touches a secret key, and the build fails on
purpose if one ends up in the environment variables.

**Deadlines are handled server-side and can't be gamed.** "On time" is based on when Storage
actually finished receiving the file, not on the phone's clock. There's a 5-minute grace window so a
clip that finished uploading at 11:59 still gets recorded, but a late file never counts. The deadline
job is idempotent and catches up on its own after missed runs. Every status change gets written to an
audit table with who made it and why.

**Video is the expensive part, so I was careful with it.**
- Videos live in private storage buckets, never in the database. They're only reachable through
  signed links that expire after an hour.
- Uploads go in 6 MB chunks, so if your signal drops halfway through it resumes instead of starting over.
- Clips only load when you scroll near them, and starting one pauses the others.
- To stay inside the free storage tier, an hourly job deletes video files from challenges that ended
  more than 4 weeks ago. The results, stats and reactions stay. It works by having Postgres call the
  Storage API through pg_net, using a key kept in Supabase Vault.

**Stats are computed in one SQL function** (`crew_member_stats`) so every screen shows the same
numbers. Streaks use a window function. Canceled challenges and excused weeks don't count against
anyone or break a streak.

**Mobile details.**
- Each page's code is only downloaded when you open it, and the libraries are split into their own
  files so phones keep them cached between deploys.
- Profile pictures get cropped and shrunk to 512×512 in the browser before uploading.
- The layout is pinned so iPhone Safari's bounce scrolling doesn't drag the top and bottom bars around.
- There's an offline banner, and if I deploy while someone has the app open, they get a
  "new version, reload" screen instead of a broken page.

## Testing

```bash
npm test        # 109 tests
npm run check   # TypeScript + ESLint
```

Most of the tests run every migration against an in-memory Postgres (PGlite), with small stand-ins for
Supabase's auth and storage. They cover:
- deadlines, grace periods, cancellations, late joiners, admin corrections, and missed or repeated runs
  of the scheduled job
- stats, streaks and the leaderboard
- reactions, profile pictures and the video cleanup
- a lot of privacy checks: people outside a crew, people who left, and signed-out users get blocked
  everywhere

There are also tests for time zones and daylight saving time, since deadlines are stored in UTC and
shown in local time.

## Running it locally

You'll need Node 22 and a Supabase project.

```bash
npm install
cp .env.example .env.local   # add your Supabase URL + publishable key
npm run dev                  # http://localhost:5173
```

`npm run dev:phone` exposes the dev server on your Wi-Fi so you can test on a real phone.

The two environment variables are `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. Both are
public values. Never put the secret / `service_role` key in here.

### Database

The schema is in [`supabase/migrations/`](supabase/migrations/). On a fresh Supabase project, run the
files in order in the SQL Editor:

| # | File | What it adds |
| - | ---- | ------------ |
| 1 | `20261028000000_profiles_crews.sql` | profiles, crews, roles, invite codes |
| 2 | `20261029000000_challenges.sql` | challenges and participation |
| 3 | `20261030000000_video_submissions.sql` | private video bucket, clip uploads |
| 4 | `20261031000000_challenge_demo_video.sql` | the setter's trick video |
| 5 | `20261123000000_puff_status_values.sql` | PUFFED / EXEMPT statuses (run this one by itself) |
| 6 | `20261123000100_automatic_puffs.sql` | deadline logic, audit log, admin corrections |
| 7 | `20261123000200_schedule_puff_job.sql` | the every-minute deadline job |
| 8 | `20261124000000_crew_stats_reactions.sql` | stats, streaks, reactions |
| 9 | `20261125000000_profile_pictures.sql` | profile picture bucket |
| 10 | `20261126000000_anyone_sets_challenge.sql` | anyone can set the challenge, first to publish wins |
| 11 | `20261127000000_video_cleanup.sql` | old video cleanup |
| 12 | `20261127000100_schedule_video_cleanup.sql` | schedules the cleanup hourly |
| 13 | `20261130000000_late_joiners.sql` | people who join mid-challenge can take part |
| 14 | `20261201000000_trick_video_reactions.sql` | reactions on the trick video |

The video cleanup needs a one-time secret key stored in Supabase Vault before it'll delete anything:

```sql
select vault.create_secret('https://<project-ref>.supabase.co', 'puff_project_url');
select vault.create_secret('<sb_secret_ key>', 'puff_storage_key');
```

You can check both scheduled jobs with `select public.puff_system_status();`.

Deployment (Netlify, env vars, Supabase auth settings, custom domain) is written up in
[DEPLOY.md](DEPLOY.md).

## Project layout

```
src/
  pages/          one file per screen
  components/     UI, split by feature (challenge, video, crew, stats, layout)
  data/           every Supabase call lives here
  lib/            helpers: time, stats, errors, image resizing
  auth/ crew/     signed-in user and active crew state
  types/          database types
supabase/
  migrations/     schema, RLS policies, functions, scheduled jobs
  tests/          database tests
  maintenance/    a one-off script for wiping all data
tests/            time zone and leaderboard tests
netlify.toml      build settings, SPA redirects, caching and security headers
```

## What I'd add next

- Push notifications when someone uploads or a new challenge drops. iPhone only allows this for sites
  added to the home screen, so it needs a bit of extra setup.
- A season mode, so streaks and the leaderboard can reset every few months.
- Trimming clips in the browser before upload, so people don't burn storage on long videos.
