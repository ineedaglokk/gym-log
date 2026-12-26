# DEVLOG — project journal

Rules: no duplicates. If an entry about this feature or bug exists, update it instead of adding a new one.
Search here by keywords (grep); don't read the whole file.
History before 2026-11-07: git log and README / ОПИСАНИЕ.md "Последние обновления".

## Open issues
- 2026-12-26: progress photos are deployed but not checked in a real Telegram, and the free plan's CPU limit for a Durable Object (30 s per call by the docs) not checked on the live account; one step of 15 photos takes ~0.3 s locally.
- 2026-12-24: v2 of the mini app and the bot was checked on made-up data with a fake Telegram cloud, not yet inside a real Telegram on a phone and not on the live KV.

## Risks & gotchas
- After editing any js/css of the mini app run `node tools/stamp.js` (rewrites `?v=` in index.html; `tests/stamp.test.js` fails if forgotten), or Telegram serves the cached file.
- Telegram CloudStorage: 4096 chars per value (app stops at 4000), 1024 keys per user.
- Bot KV on the Cloudflare free tier: ~1000 writes/day caps active bot users at a few hundred.
- After the first deploy with the Durable Object `Album`, a plain `git revert` of the photo feature will not deploy: Cloudflare refuses a script that no longer exports a class with live objects. Keep the class exported, or add a `deleted_classes` migration (that erases everyone's albums).
- Photo ids work only with this bot's token: a new bot = the albums are lost. Whether a photo survives after the person deletes the chat is unknown; a lost one is skipped.
- Mini app scripts are classic scripts in one global scope: load order in index.html matters (journey → data → store → …), and names must be unique across `js/*.js`.
- `pushing` in `js/store.js` must be set before its async body can finish: an empty queue once left it stuck and no later write reached the cloud (caught before release, covered by `tests/store.test.js`).
- A day may hold more sets than the program asks for now: `exRow` shows a cell for each recorded set, otherwise re-saving the day would cut them.
- FORMA accounts and sync exist in code but the server is not deployed: until `API_URL` is set, data lives only on the device (IndexedDB) and a manual backup file is the only copy; Safari may clear a site's storage if it is not opened for a while and is not added to the Home Screen.
- FORMA sync conflicts: a day edited on two devices is merged (a food item deleted on one of them can come back; steps / sleep / weight keep the merging device's value); for profile, program and settings the account's version wins, so an edit made offline on a stale device is dropped.
- FORMA password hashing is PBKDF2 with 100,000 rounds: not checked against the CPU limit of the free Workers plan (`PBKDF2_ITER` lowers it).
- FORMA's `shared/cat.js`, `shared/progress.js`, `img/ex/` are copies of the root files: change both or re-copy.
- Preview browser is hidden while Claude works: CSS animations are throttled, so screenshots can lag one step — finish animations (`document.getAnimations().forEach(a => a.finish())`) and wait a second before a screenshot.
- Superset links are stored as the next exercise's id (`ln`); saveProg drops links whose pair is no longer adjacent, replaceEx re-points them to a new id.

## Done
- 2026-12-26 — progress photos in the bot: photo in the chat → `Album` Durable Object keeps its `file_id`; optional weight; daily / monthly reminder joined to the training one; on the 1st at 12:00 before/after, every 3/6/12 months also an H.264 clip built in the worker by our own wasm (stb + minih264, no npm packages) — bot/photos.js, album.js, mp4.js, media/, tests/photos.test.mjs. Deployed 2026-12-26.
- 2026-12-24 — mini app v2 + quiet bot (branch `shlyopa-v2`): the look of the live version (every restyle was rejected and rolled back), workout queue instead of weekdays, «был в зале» check-in (`ci`), extra exercise for today (`ad`), failed cloud writes queued on the phone and merged, `app.js` split into `js/*`; bot writes only after 3/7/14/30 days away (or on program days) + Sunday summary, answers edit the message, no auto jokes and post-workout reports.
- 2026-11-11 — FORMA (`forma/`): separate fitness web app, first full version — onboarding with calorie targets, Today (rings, week strip, trackers, timeline), gym (templates, program editor, workout log on shared progress.js, library, exercise card), food diary (321 foods + Open Food Facts search), 48 recipes, month calendar, stats with weekly conclusions, profile, backup/restore, PDF/text report, assistants' chat + Cloudflare Worker code (not deployed). 69 tests. Details: `forma/CLAUDE.md`.
- 2026-11-11 — FORMA accounts: nickname + password typed once per device, journal kept in the account and synced between devices (offline-first, `js/core/sync.js`), server on Cloudflare D1 (`forma/server`, local stand-in `server/dev.js`); assistants now use the same sign-in instead of access codes. Not deployed.
- 2026-11-07 — exercise card (repRecords frontier, chart, history), «Все упражнения» with removed ones (archive `gone`, exById falls back to it and to the catalog id), weekly hard sets per muscle (hardSets, weekOf), short bot report (≤3 highlights + next-time weights; rampShort) — app.js, progress.js, index.html, bot/worker.js, bot/lines.js, tests
- 2026-11-07 — drop sets (x.dr, setting 0–3, log rows), supersets (link to next, grouped cards, day ss), «Заменить» asks about history (fresh by default, pv hint), today's substitute from the skipped card (sb/xd), no «просело» after a superset change or a 2+ week break — app.js, progress.js, index.html, tests
- 2026-11-07 — progress v2: noise band (−1 rep is not a drop), 12-rep cap for the rep↔weight formula, all sets on one weight shown as reps, month compared with the end of the previous month, "Просело" only two workouts in a row; progress math moved to progress.js with node tests — progress.js, app.js, tests/progress.test.js

## Bugs & fixes
### [BUG] Records could be lost when the Telegram cloud failed (audit D1, D2, 2026-12-24)
- Symptom: a workout typed while CloudStorage was down, or a failed write, disappeared after the next good start (found by reading code, never reported by a user).
- Cause: the app fell back to a local copy that the next start overwrote with the cloud; failed writes were never retried; `collect()` rebuilt the day and dropped fields it did not know.
- Fixed by: queue `tg-gym-pending-<uid>` in `js/store.js` (retried, merged per exercise by `GymJourney.mergeDay`), no editing until the journal is loaded, `collect()` keeps unknown fields, a one-time local snapshot `tg-gym-before-v2-<uid>`.
- Prevention: `tests/store.test.js`, `tests/journey.test.js`.

### FORMA server deploy: D1 refused the token (2026-11-11)
- Symptom: `Cloudflare refused to list D1 databases (HTTP 401)` / `{"code":10000,"message":"Authentication error"}` in `Deploy FORMA server`.
- Cause: the repo secret `CLOUDFLARE_API_TOKEN` was made from the "Edit Cloudflare Workers" template for the bot: no D1, no Workers AI.
- Fixed by: the owner added Account → D1 → Write and Account → Workers AI → Read to that token (same token value, nothing to change in GitHub); re-run passed.
- Prevention: the workflow's first Cloudflare call names the missing permission; keep the token's old permissions (the bot deploy needs them).

### [BUG] «⇄ Заменить» carried history to a different exercise
- Symptom: after replacing an exercise, "прошлый раз" showed the old exercise's sets and weights were prefilled from it; progress compared two different movements (16 kg dumbbells vs a 50 kg machine).
- Cause: replace kept the program slot id; records are keyed by id.
- Didn't help: —
- Fixed by: askReplace/replaceEx — choice "Другое упражнение" (new id, old def kept in `pv` for the hint and old months) vs "То же движение" (old behaviour); separate "today only" substitute.
- Prevention: never reuse an id for a different movement; ids decide what is compared.
- Dates: 2026-11-07
### [BUG] Month progress showed "Просело" for an exercise that grew over the month
- Symptom: Leg press 100×12 → 110×12 → 110×11 in a month showed «Просело −1 повт.»; the +10 kg did not show at all.
- Cause: monthSummary checked "last vs previous workout" (down) before "last vs first of the month" (up); a −1 rep counted as weaker; only the best set counted; the window was the calendar month.
- Didn't help: —
- Fixed by: periodTrend in progress.js — start = end of the previous month (≤42 days) or the first workout, end = the better of the last two; down only when both last workouts are weaker; sets weaker only beyond 4% (1RM test-retest CV ≈4%); trade-offs by Epley only ≤12 reps.
- Prevention: tests/progress.test.js covers these cases; run `node --test` before pushing progress changes.
- Dates: 2026-11-07
