# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users
- **Dancers** (b-boys, b-girls, openstyle dancers): local, from other cities and from abroad. They check the categories, the fee and how to register, then use the dashboard to pay and follow their battles.
- **Spectators**: people coming to watch. Entry is free; they RSVP and get a QR pass.
- Dancers and spectators matter equally on the public site. Sponsors come second.
- **Event-day crew** on `/dashboard`: judges voting on their phones beside the floor, MCs reading who battles next on a phone or tablet, the team running heats, payments and the screen on a laptop, and dancers checking their status on their phones.
- **Venue audience** watching `/screen` on the projector.

## Product Purpose
Kalcer Jam 2027 is a breaking and openstyle jam in Semarang, 16–17 July 2027, run by Anak Kalcer. The site explains the event, takes registrations and RSVPs, and runs the competition on the day: heats, brackets, judging and the projector screen.

## Positioning
A grassroots jam "built by the scene, for the scene": one fee covers every category, entry is free for spectators, and the main format is 7 to Smoke, where the first to win seven times takes the crown.

## Operating Context
- From now until July 2027 the homepage should first make the event clear (what it is, when, where, which categories). Registering and RSVPing are the next step.
- Registration runs 1 April to 10 July 2027.
- On event day the dashboard is used in a loud, crowded room, mostly with one hand on a phone.

## Capabilities and Constraints
- Next.js App Router with Tailwind v4. Content comes from Supabase and is edited at `/admin`; `src/lib/content.ts` holds the defaults.
- Bilingual: EN and ID.
- Roles are dancer, spectator, judge, MC, team and super admin. Supabase row-level security controls what each role can do.

## Brand Commitments
- Lime (#b6f004) on bone paper with ink black. Red and gold are reserved for signals only (live, the 7th win).
- Anton for display type, Archivo for text, pill-shaped buttons, a checkerboard "floor tape" motif.
- Voice: direct, part of the scene, short sentences.

## Evidence on Hand
Logos are in `public/brand`; 2025 and 2026 photos are in `public/img`. The venue, sponsors, lineup and news are still placeholders. Don't invent any of them.

## Product Principles
1. Make the event clear first: when, where, what the categories are.
2. Give dancers and spectators two equal, obvious paths.
3. On event day, speed and readability at arm's length beat decoration.
