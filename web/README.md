This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.

## Content & admin dashboard

All site copy lives in Supabase (project **KalcerJam**) and is edited at **`/admin`**.

- `src/lib/content.ts` holds the built-in defaults. Each top-level key (settings, home, rules, …) is one row in the `kj_content` table. A saved row is merged over its default, so new fields added in code show up automatically.
- Saving in `/admin` refreshes the live site right away. "Reset to default" deletes the section's row.
- Spectator RSVPs are saved to `kj_rsvp` (only while **Event settings → Rsvp open** is on) and can be viewed or exported as CSV in `/admin`.
- Images upload to the public `kj-media` storage bucket.
- **Logo & brand** (`brand` section): main logo, an optional dark logo for light backgrounds, the hero logo and the big year behind it, the organizer (Anak Kalcer) mark, the browser-tab icon and the link-preview image. They apply to the public site, `/dashboard`, `/admin` and `/screen`. Clearing an image field falls back to the built-in file in `public/brand/`, so the site never shows a broken logo.
- **Shared labels** also hold the small screen-reader and control texts (skip link, language switch, video pause, back to top), so nothing visible or read aloud is hardcoded.
- Schema and security rules: `supabase/migrations/`.

### Setting up a new Supabase project

If the project is ever lost (login fails with a network error and `<ref>.supabase.co` no longer resolves):

1. Create a project in the Supabase dashboard.
2. SQL Editor → paste all of `supabase/setup.sql` → **Run** (once). It applies every migration and makes `info@mjfird.com` the first super admin.
3. Authentication → Users → **Add user** `info@mjfird.com` with a password, tick "Auto confirm".
4. Edge Functions → **Deploy a new function** → name it `kj-admin-users` → paste `supabase/functions/kj-admin-users/index.ts` → Deploy (needed for the Accounts tab and login QR cards). Do the same for `kj-notify` (emails to dancers; optional, see "Event day" below).
5. Authentication → URL Configuration: set **Site URL** to the live site and add `https://<site>/dashboard` under Redirect URLs (email-link and Google sign-in).
6. Put the new Project URL and publishable key in `src/lib/supabase-env.ts` (or as `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` on the host) and redeploy.

`setup.sql` is generated from `supabase/migrations/`; when you add a migration, regenerate it.

### Adding an admin

1. Supabase dashboard → Authentication → Users → **Add user** (email + password, tick "Auto confirm").
2. SQL editor: `insert into kj_admins (email) values ('someone@example.com');`
3. They sign in at `/admin`.

Turn off public sign-ups (Authentication → Sign In / Providers → "Allow new users to sign up") so only users you add can sign in.

## Accounts, roles & competition (`/dashboard`)

Everyone signs in at **`/dashboard`** with an email link (or Google, once enabled). What they see depends on their role in `kj_profiles.role`:

| Role | Dashboard |
| --- | --- |
| **spectator** (default) | Free QR pass (RSVP), schedule, live link. Can switch to dancer. |
| **participant** | Dancer ID (KJ-0042), profile, category entry (eligibility checked), 2vs2 partner invites, payment proof, QR pass once paid, own battles, own prelim scores once published. |
| **judge** | Only the categories they sit on the panel for: live Mind/Body/Soul score sheet for prelim heats; A / B / extra-round vote for bracket battles. 7 to Smoke has no judge votes (the team taps each winner). |
| **mc** | Run sheet: on stage, up next, results to announce, champions, boards. Read only. |
| **team** | Competition runner (draw heats → ranking → bracket or 7 to Smoke, stage control, vote tallies, walkovers, undo), check-in desk (camera QR scan), payment verification, dancer roster (transfers, invited dancers, CSV), audit log. |

Admins (`kj_admins`) get the team console plus a **Roles** tab and a "View as" switcher. Only admins can grant judge / mc / team.
An admin can also judge: in the Judge view press **Make me a judge** (the team console stays available through "View as").

**Rehearsal:** in Competition, an admin can **Load demo dancers** (names start with "Demo ·") to try the whole flow — draw heats, judge on phones, build the bracket, run 7 to Smoke — then **Clear demo data**. The team can also add walk-in dancers by hand in the Dancers tab with a payment status (paid at the door, not paid yet, or free for invited guests; migration `20261122000000_kalcerjam_walkin_payments.sql`). Click a walk-in's payment pill in the list to change it, with method, amount and a note. Walk-ins marked not paid aren't drawn into battles.

Participant lists sync live (Realtime on `kj_entries`, migration `20261115000000_kalcerjam_sync.sql`) to the team roster, the judges' Participants tab and the public Categories page.

Rules live in the database (`supabase/migrations/20261114000000_kalcerjam_competition.sql`), so they hold even if someone calls the API directly: eligibility (Bgirl, Kids U-12 with guardian, Over 35, by 26 Jul 2027), scoring only while a category is in prelims, voting only on the live battle, scores/votes hidden from the public, dancers see their own scores only after "Dancers can see their scores" is on.
The bracket / 7 to Smoke logic is in `src/lib/tournament.ts` with tests (`npm test`).

### Category modules & judging flow

Every category is a module with a **format** (`kj_categories.format`, migration `20261118000000_kalcerjam_category_formats.sql`):

| Format | How it runs |
| --- | --- |
| **7 to Smoke** | No prelims. Every confirmed dancer goes straight into the line (invited first, rest random, or set the order by hand). |
| **Prelims → Bracket** | Judges score heats (Mind/Body/Soul), then a seeded Top 16/8/4 bracket. Prelims run as **heats** (two dancers at a time) or **solo prelims** (showcase style, one dancer at a time; see below). |
| **Bracket only** | No prelims, random draw into a bracket. |

Admins manage them in `/dashboard` → **Categories**: + New category, Edit, Duplicate, Delete (asks you to type the name if dancers already entered), and ↑↓ to reorder. The format locks once a category starts (reset it to change).

Judges work in three steps: **Category → battle list (in running order, with Scored / To score / LIVE) → score → Next**. The live battle is pinned at the top; in 7 to Smoke and bracket voting the screen follows the stage to the next exchange by itself. Tapping **Judge** again goes back to step 1.

### Going live checklist

1. Run the migration in the Supabase SQL editor (or `supabase db push`).
1b. Authentication → Emails → **Magic Link** template: add `{{ .Token }}` (e.g. "Your code: {{ .Token }}") so dancers get the 6-digit sign-in code. Without it the email only has a link, which breaks inside Instagram/TikTok browsers.
2. Authentication → Sign In / Providers: **allow new sign-ups** (dancers create their own accounts) and keep email enabled. Admin access is still limited by `kj_admins`.
3. Authentication → URL configuration: add `https://kalcerjam.site/dashboard` (and preview URLs) to redirect URLs.
4. Optional: enable the Google provider, then switch on **Event settings → Google login** in `/admin`.
5. `/admin` → Register & RSVP → **Payment info**: real bank / QRIS / PayPal details.
6. On 1 April: in `/dashboard` → Competition, switch **Registration open** on per category.

### Super admins & accounts

**Who can do what:** admins run the event and competition (Run show, categories, check-in, payments, roles). Only super admins can edit the website at `/admin` (content and media; enforced by row-level security, migration `20261117000000_kalcerjam_super_edits_site.sql`).

Super admins (`kj_admins.super = true`, set for info@mjfird.com) also get a **★ Accounts** tab in `/dashboard`: create a login with email + password and a role (judge, MC, team, dancer, spectator), make someone an admin or super admin, reset passwords, change emails, block, or delete accounts.

These actions run in the Supabase Edge Function `kj-admin-users` (`supabase/functions/kj-admin-users`), which uses the service-role key on Supabase's side and refuses anyone who isn't a super admin. Deploy changes with `supabase functions deploy kj-admin-users --no-verify-jwt` (the function checks the caller itself).

People with a password sign in at `/dashboard` → **Password**; everyone else can keep using the email link.

### Judge panels

Each category has its own panel of judges (`kj_category_judges`).

- **When you give someone the judge role** (Team → **Roles**, or ★ **Accounts**), you pick their categories in the same step. At least one is required, and the role and categories save together or not at all (`kj_set_judge`). The Roles list shows each judge's categories with a **Change** link.
- You can also adjust a panel later from **Categories → Judge panels** or a category's **Judge panel** card.
- When someone stops being a judge, they leave the panels of categories that haven't started.

- Only judges on a category's panel see it, score its prelims and vote on its bracket battles. The database enforces this, not only the app.
- Strict: a Prelims → Bracket or Bracket-only category can't start without at least one judge on its panel.
- Majorities and the "scored by every judge" checks count that category's panel, not every judge account.
- The team can change a panel during registration. Once the category starts it is locked; admins can still change it after a confirmation. Scores and votes from judges taken off a panel stay saved but stop counting.
- 7 to Smoke has no panel: the team taps the winner of every exchange.

### Solo prelims (showcase-style 1vs1 prelims)

For 1vs1 categories where every dancer performs alone in prelims instead of in heats. No migration needed.

- **Start:** Competition → category → **Solo prelims (showcase style)…** → reorder the running order (or Shuffle) → **Start solo prelims**. Invited dancers skip prelims, as with heats. Run show's quick "Start prelims" button still draws heats of two.
- **Judges:** the category opens as a **list of names** (running order, dancer on stage pinned on top, search when there are more than 8, "To score only" filter). Tap a name → Mind / Body / Soul → **Save** → back to the list with "✓ Saved {name}", and the judge's own total shows next to the name. Any order works; judges don't have to wait for the stage.
- **Team:** the Prelims card becomes the running order (No. 1, No. 2…). Put dancers on stage one by one so the projector and judges follow ("Dancer done → next dancer"). Ranking, tie-breaks, lock and bracket work exactly like heats.
- Stored as prelim slots with one dancer each (`kj_battles`, `kind = 'prelim'`, `b_entry` null). A heats draw never makes a one-dancer heat, so the app can tell the two styles apart.
- Judges can try it under **Practice judging → Practice · Solo prelims**.

### Showcase (dance competition)

A fourth category format, based on the FDBI FORDA 2025 showcase form, simplified to numbers only.

- **Flow:** registration (the person who enters types the crew name) → **Set running order / Start showcase** → the team calls crews to the stage one by one → judges score on their phones → **Lock scores → announce top 3**.
- **Score sheet (per judge, per crew):** Performance, Technique, Choreography, Creativity and Presentation, 1–20 each (max 100). Deductions, counted by each judge: illegal props −1 each (max −5), −0.5 per second over time, −0.5 per offensive word, −0.5 per sync error or crash. A judge's final = total − deductions (never below 0).
- **Result:** the average of the panel's finals. Ties break on Performance, then Choreography. Scores stay crew-only; the public live page and MC screen show the podium (`kj_categories.podium`).
- Uses the category's judge panel like the other judged formats. Tables: `kj_showcase_scores`; performances are `kj_battles` rows with `kind = 'showcase'`.

### Event day (migration `20261203000000_kalcerjam_event_day.sql`)

Run this migration (or re-run `setup.sql` on a new project). It adds partner invite links, judges' private notes, tie-break battles, the "keep crewmates apart" setting and the sign-in check used by the Ready? tab.

**Registration**
- Sign-in by **6-digit email code** (needs `{{ .Token }}` in the Magic Link template, see above). Inside Instagram/TikTok/Facebook in-app browsers the page explains how to open the real browser and hides Google sign-in.
- New accounts get a **welcome screen**: "I want to battle" or "I'm here to watch".
- WhatsApp number is required; country is a dropdown.
- 2vs2: the captain shares an **invite link** (WhatsApp or copy). The partner opens it, signs in and joins in one tap (`kj_join_team`). Typing the partner's dancer ID still works.
- Payment: QRIS image (`/admin` → Register & RSVP → QRIS image), screenshot **or** reference is enough, and a "we check within…" note (`paymentCheckNote`).

**Emails (optional, `kj-notify`)**: deploy `supabase/functions/kj-notify`, then add secrets `RESEND_API_KEY`, `KJ_MAIL_FROM` (a sender on a domain verified in Resend) and optionally `KJ_SITE_URL`. Dancers then get an email when their payment is confirmed or rejected and when they're invited to a team. Without the key nothing breaks; the Payments tab also has a WhatsApp button per dancer.

**Judging**
- Scores, votes and notes are saved on the phone first and sent when there's signal. Green = all saved, yellow = waiting to send (tap to retry), red = refused by the server (e.g. scores already locked), with Retry / Discard.
- Judge screen follows the judge's language (EN/ID). **Try a practice round** runs on made-up dancers; nothing is saved.
- Judges can keep a private note per dancer (team sees them in the prelim ranking; never public). Prelim and showcase screens show the judge's own average / lowest / highest so far.

**Running the show**
- Heats and showcase slots show **which judges haven't scored yet** by name.
- Putting a dancer on stage who just battled (or is on stage) in another category asks first. Auto-next skips such battles.
- A tie on the prelim cut line gets a **tie-break battle**: the panel votes like a bracket battle and the winner takes the last spot. "Lock scores" waits until it's decided.
- **Keep crewmates apart in round 1** (per category, bracket formats): swaps seeds so dancers from the same crew don't meet in round 1 where possible. Swaps are logged.
- **Team → ✓ Ready?**: checklist of payment details, pending/unpaid entries, partners, open registration, panel sizes and judges who never signed in.

### Judges decide, prelim recap & screen control (migration `20261205000000_kalcerjam_judges_decide_and_screen.sql`)

Run this migration (or re-run `setup.sql` on a new project).

**Who confirms a knockout result** (per category, bracket formats: Competition → category → *Knockout results*):
- **Team confirms** (default): judges vote, the team taps the winner in Run show and calls the next battle.
- **Judges decide**: a database trigger on `kj_votes` confirms the winner the moment the panel has a majority, moves them into the next round, starts an extra round by itself on a split (everyone voted, no majority) and puts the next battle of that category on stage. Tie-breaks are decided the same way (the team still locks prelims). The team can still undo, override or call a walkover. Logged as `battle.auto_decide` / `battle.auto_extra`.

**Prelim recap:** after the bracket is built, the category screen keeps a *Prelim scores (recap)* card: full ranking, each judge's Mind / Body / Soul, heat, seed, judges' notes and a CSV download. Crew only.

**Big screen control** (Run show → *Big screen*, saved in `kj_screen`): pick which categories the projector shows (none picked = all), what it shows (Auto, Stage only, Board only, Logo) and a light or dark background. Light is the default because it stays readable on weak projectors. `/screen?theme=dark` overrides the theme on one screen. "Board only" also shows the prelim heats / showcase running order (who dances when, never scores).

**Screens**
- `/screen`: projector mode. Huge on-stage names, up next, a full-screen winner flash, and brackets / 7 to Smoke / podiums rotating between battles. Never shows votes or scores.
- `/live` and `/screen` read `/api/board` (cached by the CDN for 2 seconds) instead of opening a Realtime connection per viewer, so a full venue won't hit Supabase's connection limits. Crew screens still use Realtime.
- **★ Accounts → Login QR cards**: printable cards that sign judges and MCs in with one scan. Links work once and expire with the email OTP expiry (1 hour by default), so print them on the morning.
