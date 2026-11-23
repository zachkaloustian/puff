# Deploying Puff to Netlify

Puff is a website. Your crew opens a link in Safari or any browser, signs in, and uses it.
No App Store, TestFlight, or installing is needed. "Add to Home Screen" is optional.

How the pieces fit:

| Piece | Where it runs | What you do |
| ----- | ------------- | ----------- |
| The website (this folder) | **Netlify** builds it from GitHub and hosts it | Steps 1–3 below, once |
| Database, logins, videos, pictures, Puff timer | **Supabase** (already set up) | Step 4: a few settings |

Everything Netlify needs is already in [`netlify.toml`](netlify.toml):

- **Build command:** `node scripts/check-env.mjs && npm run build`. The check stops the deploy with a clear
  message if the Supabase settings are missing, or if a secret key was pasted by mistake.
- **Publish directory:** `dist`.
- **Node version:** 22.
- **Redirects:** every page address (e.g. `/crew/leaderboard`, a shared `/challenges/<id>` link, or a
  refresh) serves the app. React Router then shows the right screen.
- **Headers:** caching (code files are cached forever, the page itself is always re-checked so updates
  show up right away) and security (the site can't be embedded elsewhere, and it only runs its own code and
  only talks to Supabase and Google Fonts).

You don't need to type any build settings into Netlify.

---

## 0. Before you start

- [ ] All 10 files in `supabase/migrations/` are applied to your Supabase project, in order.
      (On 2026-11-23 the first 9 were confirmed live; the 10th, `20261126000000_anyone_sets_challenge.sql`, was added after.)
- [ ] `npm test` passes (74 tests) and `npm run build` works on your computer.

## 1. Put the code on GitHub

Netlify deploys from a GitHub repository. Make the repository **just the `puff` folder**, not the
whole `portfolio` folder.

`.env.local` (your keys) and `node_modules` are listed in `.gitignore`, so they're never uploaded.

**Easiest: GitHub Desktop**
1. Install [GitHub Desktop](https://desktop.github.com/) and sign in (create a free GitHub account if needed).
2. **File → Add local repository →** choose `C:\Users\zkalo\portfolio\puff`.
   It says "this directory does not appear to be a Git repository". Click **create a repository**,
   keep the name `puff`, and click **Create repository**.
3. Before committing, look at the list of changed files and make sure **`.env.local` is not in it**.
4. Click **Publish repository**. Keep **"Keep this code private"** ticked. Click **Publish**.

**Or, from a terminal** (in the `puff` folder), after creating an empty private repo named `puff` on github.com:
```bash
git init
git add .
git status            # check that .env.local is NOT listed
git commit -m "Puff"
git branch -M main
git remote add origin https://github.com/<your-username>/puff.git
git push -u origin main
```

## 2. Create the site on Netlify

1. Go to [app.netlify.com](https://app.netlify.com) and **sign up with GitHub**.
2. Click **Add new site → Import an existing project** (Netlify sometimes calls it "Add new project").
   Choose **GitHub**, allow Netlify access when asked, and pick the **puff** repository.
3. On the settings screen:
   - **Branch to deploy:** `main`
   - **Base directory:** leave empty
   - **Build command / Publish directory:** already filled from `netlify.toml`. Leave them.
4. **Before clicking Deploy**, add the environment variables (step 3). They're on the same screen
   (**Add environment variables**). Then click **Deploy**.

## 3. Production environment variables

Add these in Netlify (on the import screen, or later under **Site configuration → Environment variables**):

| Key | Value | Where to find it |
| --- | ----- | ---------------- |
| `VITE_SUPABASE_URL` | `https://<your-project-ref>.supabase.co` | Same as in your `.env.local` (Supabase → Project Settings → Data API) |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | `sb_publishable_…` | Same as in your `.env.local` (Supabase → Project Settings → API Keys) |
| `VITE_MAX_VIDEO_MB` | *(optional)* e.g. `50` | Only if you raised the upload limit in Supabase |

Things to know:
- **Only these public values.** Never add the `service_role` / `sb_secret_…` key to Netlify or anywhere
  in this project. The build refuses to run if you do.
- **Don't tick "Contains secret values".** These two are public by design: they ship to every visitor's
  browser, and security comes from the database rules, not from hiding the key. Netlify's secret scanner
  would fail the build when it finds them in the output.
- They're baked in at build time. **After changing one, redeploy:** **Deploys → Trigger deploy →
  Deploy site**.

When the deploy finishes (1–2 minutes), Netlify shows your address, like `https://random-name-123.netlify.app`.
To pick a nicer one: **Site configuration → Change site name**, e.g. `puff-crew` → `https://puff-crew.netlify.app`.

If the deploy fails, open it and read the log. A message starting with **✖ Puff can't be built for
production** tells you exactly which variable is wrong.

## 4. Supabase settings for the live site

In the [Supabase dashboard](https://supabase.com/dashboard), open your project:

1. **Authentication → URL Configuration**
   - **Site URL:** your Netlify address, e.g. `https://puff-crew.netlify.app`
   - **Redirect URLs → Add URL:** `https://puff-crew.netlify.app/**`
   - Keep `http://localhost:5173/**` too if you want email links to work while testing on your computer.

   Confirmation emails send people back to this address. If it's wrong, the link in the email goes
   to `localhost` and fails on a phone.
2. **Turn email confirmation back on.** It's off right now for testing (I checked: sign-ups are
   auto-confirmed). Go to **Authentication → Sign In / Providers → Email** and switch **Confirm email** on.
   The sign-up screen already shows "Check your email" when it's on.
3. **Email sending limits:** Supabase's built-in email only sends a few messages per hour. That's fine
   for a crew signing up over a few days. If people say the email never arrived, wait an hour, or set up
   custom SMTP under **Authentication → Emails → SMTP Settings** (e.g. Resend or Postmark; both have free tiers).

Nothing else changes. Database rules, private video storage and the Puff timer already run on Supabase
and don't depend on where the website is hosted.

## 5. Check the live site

Do this on your **iPhone in Safari** and once on a **computer**. Use two accounts (A = admin, B = member)
and a third (C) that is **not** in the crew.

**Loading and links**
- [ ] The Netlify address opens and shows the sign-in screen. No install step.
- [ ] Sign in, open **Crew → Leaderboard**, then **refresh**. It stays on the leaderboard (no 404).
- [ ] Copy a challenge link, open it in a new tab. It opens that challenge.
- [ ] Turn on Airplane Mode. A red "You're offline" bar appears. Turn it off, and it goes away.

**Accounts** (with "Confirm email" on)
- [ ] Sign up a new account. You see "Check your email". The email link opens the **Netlify** site
      (not localhost) and you're signed in.
- [ ] Sign out and back in. Edit your display name.

**Crew, challenges, videos**
- [ ] A creates a crew. B joins with the invite code.
- [ ] B (not an admin) creates a challenge, uploads the trick video, publishes. A sees it on Home.
- [ ] A tries to publish a different challenge. It's refused with "B already set this week's challenge".
- [ ] A uploads a clip **from the iPhone** (a 20–60 s video). The progress bar moves; it finishes;
      A shows COMPLETED. The clip plays inline on both phones.
- [ ] Scroll a challenge with several clips. Each loads as you reach it. Playing one pauses the other.
- [ ] React with 🔥 on a clip; the other account sees it after a refresh.
- [ ] Add a profile picture on the Profile tab; it shows on the Crew list for the other account.
- [ ] **Crew** tab (as A): the **Puff checker** box says the scheduler is running and ran in the last few minutes.

**Privacy** (as C, signed in but not in the crew)
- [ ] Open a challenge link from A's crew. You get "Challenge not found" and no video.
- [ ] Open `/crew/members/<B's id>` (copy it from B's profile address). You get "Not in this crew".

If something on this list fails, note what you tapped and what you saw, and bring it back here.

---

## Updating the site later

- **App changes:** commit and push to GitHub (GitHub Desktop: **Commit to main → Push origin**).
  Netlify rebuilds and publishes in a minute or two. Anyone with the site open gets the new version
  the next time they move between screens, or a "New version available → Reload" screen if needed.
- **Database changes:** new files in `supabase/migrations/` still go into the Supabase SQL Editor, in
  order, like before. Apply them **before** pushing app code that needs them.
- **Roll back a bad deploy:** Netlify → **Deploys** → click an older deploy → **Publish deploy**.

## Custom domain (optional, any time)

1. Buy a domain (Netlify, Namecheap, Cloudflare, Google/Squarespace Domains…), e.g. `puffcrew.com`.
2. Netlify → **Domain management → Add a domain** → enter it → follow the prompts:
   - Bought it through Netlify: nothing else to do.
   - Bought it elsewhere: either switch the domain's nameservers to the 4 Netlify shows you (simplest),
     or add the records Netlify shows at your registrar (a `CNAME` for `www` pointing to
     `<your-site>.netlify.app`, and an `A`/`ALIAS` record for the bare domain).
3. Wait for DNS (minutes to a few hours). Netlify then sets up **HTTPS** automatically. Wait until it
   shows the certificate before sharing the link.
4. **Update Supabase** (step 4 again): set **Site URL** to `https://puffcrew.com` and add
   `https://puffcrew.com/**` (and `https://www.puffcrew.com/**`) to Redirect URLs. Keep the
   `netlify.app` entry until everyone has moved over.
5. People who installed Puff to their Home Screen from the old address need to add it again from the
   new one. Logins don't carry over between addresses, so everyone signs in once more.

The security policy in `netlify.toml` doesn't mention your domain, so nothing there needs changing.

## Troubleshooting

| Symptom | Fix |
| ------- | --- |
| Deploy log: "✖ Puff can't be built for production" | Fix the variable it names (step 3), then **Trigger deploy** |
| Deploy log mentions **secrets scanning** | You ticked "Contains secret values" on a `VITE_` variable. Untick it (they're public) |
| Site shows "Not connected yet" | Variables were added after the build. **Trigger deploy** again |
| Email confirmation link opens `localhost` | Site URL / Redirect URLs in Supabase (step 4) |
| "The database is missing an update" | A migration wasn't applied. Run the newest file in `supabase/migrations/` |
| Every page errors / "Can't reach the server" | Supabase project paused (Free plan, after ~a week unused). Dashboard → **Restore** |
| Videos won't play after the app was open a long time | Video links expire after an hour. Tap **Reload** on the clip or refresh the page |
| Upload fails at the start | Clip is over the size limit (50 MB on Free). Trim it in Photos |
