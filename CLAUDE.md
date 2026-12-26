# Shlyopa (gym-log)

Telegram Mini App: a full-body workout journal (sets, weights, reps, progress, yearly calendar) plus "Шлёпа", a reminder/report bot. UI and texts in Russian.

## Stack
- App: plain static HTML/CSS/JS, no build, no dependencies (`telegram-web-app.js`, Google Fonts from CDN).
- Bot: Cloudflare Worker (ES module, no deps), Workers KV, cron every 15 min.
- Data: Telegram CloudStorage per user; localStorage fallback when opened outside Telegram.

## Hosting & deploy
- GitHub: `ineedaglokk/gym-log` (public), branch `main`.
- App: GitHub Pages, legacy build from `main` / root → https://ineedaglokk.github.io/gym-log/ (auto on every push, ~25 s).
- Bot: `.github/workflows/bot.yml` on push to `main` touching `bot/**` (or manual run): finds/creates KV namespace `shlepa-bot`, writes `bot/wrangler.toml` from the `.tpl`, `wrangler@3 deploy`, puts `BOT_TOKEN` secret, sets Telegram webhook `<worker>/tg` + commands.
- Worker URL: https://shlepa-bot.iwbbtbtb.workers.dev (GET `/` → "Шлёпа на месте 💪").
- Repo secrets: `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `BOT_TOKEN`. No local `.env`; tokens live only in GitHub secrets. The Cloudflare token also deploys FORMA's server (has D1 Write + Workers AI Read since 2026-11-11); never remove its old permissions — the bot deploy needs them.
- Mini App link is set in @BotFather (Configure Mini App / Menu Button) to the Pages URL.

## Commands
- Run locally: `python3 -m http.server 8000` in the root → http://localhost:8000 (local mode, localStorage; no cloud, no bot).
- Tests: `node --test` (node built-in runner, no deps; root `tests/` + FORMA's).
- After any js/css edit: `node tools/stamp.js` (cache-busting `?v=` in index.html). Syntax: `for f in *.js js/*.js; do node --check $f; done`.
- Local preview config: `.claude/launch.json` (gitignored): `gym-log` = python http.server on 8765, `forma-api` = FORMA's local server on 8787. No linter.

## Structure
- `index.html` — markup only; `css/app.css` — styles. Classic scripts, one global scope, load order matters.
- `progress.js` — pure progress math (`window.GymProgress`): `cmpSets`, `judge`, `periodTrend`, `levelUp`, `rampTip`. `js/journey.js` — pure: visits, weeks, whose turn (`nextWorkout`), `mergeDay`.
- `js/data.js` library + program pack/clean + state `S`; `js/store.js` cloud, pending queue, `persist`; `js/records.js` last results; `js/day.js` day model, `collect`, check-in; `js/log.js` the workout screen (old look); `js/program.js`; `js/library.js` sheets; `js/progress-view.js`; `js/bot.js` sync; `js/boot.js` start.
- `tools/stamp.js`, `tools/make-fixture.js` (made-up old journal for tests in `tests/fixtures/`).
- `cat.js` — `window.CAT`: 11 muscle groups, equipment, 1045 exercises (fitpush.ru slugs, photo flag), `m` = old seto names → new ids.
- `img/` — 277 exercise photos `<Name>_0.jpg` (Free Exercise DB).
- `bot/worker.js` — routes `/tg` (webhook, secret = sha256("shlepa-hook:"+token)[:48]), `/sync`, `/workout` (both verify Telegram initData HMAC, max age 7 days), `scheduled` → `tick()`.
- `bot/lines.js` — bot phrases; safe to extend. `NEWS` = one message to EVERYONE in the bot: a new `id` sends it again to all, only on the owner's explicit go.
- `bot/index.js` — what the worker runs; `bot/photos.js` — progress photos in the chat (reminders, weight, `/photo` screens, viewer by `file_id`); menus (`m:`/`p:` buttons) go through `onMenu` in the worker, every screen has a way back and «Закрыть»; `bot/album.js` — Durable Object `Album`, one per person: photo `file_id`s, before/after, clips; `bot/mp4.js`; `bot/media.wasm` built from `bot/media/` (`build.sh`, not run on deploy).
- `docs/analysis-2026-11.md` — progress-logic flaws, competitors, science, planned design (progress v2, drop sets, supersets).
- `docs/PROJECT_AUDIT.md`, `docs/FEATURE_GAP_ANALYSIS.md`, `docs/IMPROVEMENT_ROADMAP.md` — audit of 2026-11-10: data-loss paths, gap vs ONLYFITS reference, P0–P3 plan (nothing implemented yet).
- `forma/` — FORMA, a separate full fitness web app (workouts + food + recipes + stats + assistants). Own `forma/CLAUDE.md`: read it before touching anything there. It copies `cat.js`, `progress.js`, `img/` (keep copies in sync). `node --test` in the root also runs its tests.
- `README.md` — full feature/progress-logic description (RU). `ОПИСАНИЕ.md` — short RU summary, local only (not in repo).

## Data
- CloudStorage keys: `program` (user program; exercise options at [11] `{l,d,p}` = superset link, drops, replaced exercise), `remind` (bot settings, `v:2`), `gone` (exercises that left the program, packed, for their cards), `w_YYYY-MM-DD` (one workout: `{date,bw,wk,ex:{<exId>:{w,r,wu,dr,nt}},sk,sb,xd,ss,ad,ci}`; `ad` = extra exercises that day, `ci` = was in the gym without sets). App refuses values >4000 chars.
- localStorage: `tg-gym-log-v1`, `tg-gym-prog-v1`, `tg-gym-remind-sync`, `tg-gym-owner`, `tg-gym-pending-<uid>` (writes the cloud has not taken), `tg-gym-before-v2-<uid>` (one-time snapshot).
- Bot KV: `user:<telegramId>` → settings, `mode` rare/days, `next`, `lastW`, `wr` (two weeks), `visits` (marked in the chat, not yet in the app); fields listed at the top of `bot/worker.js`.
- Photos stay in Telegram; `Album` keeps `photos(day, fid, w, h, kg)` + temporary `jobs`, `frames`. KV `user.ph` = `{mode day|month|off, n, first, last, ask, res, hi}`.
- Bot only receives reminder settings and today's best-set comparison, never the full journal.

## Project rules
- Hardcoded URLs: `BOT_API` in `js/data.js`; `APP_URL`/`APP_ORIGIN` in `bot/worker.js` (CORS allows only the Pages origin). Change both together if hosting moves.
- Workout records are keyed by program exercise id, not name — never change ids on rename/replace (history depends on it).
- Push to `main` = prod deploy (app always, bot if `bot/**` changed). Only on explicit go.
- Owner, 2026-11-11: Шлёпа (mini app + bot) must keep working while FORMA is built. FORMA changes stay inside `forma/` and its own workflow; never touch root app files, `bot/**`, the `shlepa-bot` worker or its KV.
- Photos: Free Exercise DB, license unknown (likely Bodybuilding.com). Don't add more without checking.

## Decisions (why)
- Look: owner rejected (2026-12-24) every visual change of v2 and had the look of the live version put back 1:1 (`css/app.css` = its old `<style>`, cards built as before). Do not restyle or draw variants unasked; no cat pictures in the app.
- Owner, 2026-12-24: keep it MINIMAL — a set table instead of Excel plus clear reports, no heap of features. No home screen, levels, rewards.
- Bot writes rarely: days away (3/7/14/30) and a Sunday summary; no auto jokes, no post-workout reports (they annoyed the owner).
- Rejected by the user (2026-11-07), don't re-propose: rest timer, one-tap sets, live record toast, home-screen shortcut, workout summary/stories, plate calculator.
- Owner, 2026-12-26: progress photos — sent right in the chat, daily reminder ON by default (once a month / off by button), weight optional and not from the journal; on the 1st before/after for the month, every 3/6/12 months also a clip.
- Bot messages stay short (head + ≤3 highlights + next time); details live in the app.
- No server for the app — CloudStorage keeps each user's data in their own Telegram account, free hosting on Pages.
- Bot on Cloudflare Workers free tier, not Railway — cron + KV for free.

## Current status
- Live since 2026-12-24: v2 of the mini app + bot (new storage with a pending queue, workout queue, check-in, extra exercise, quiet bot) in the OLD look; FORMA at /gym-log/forma/ (status in `forma/CLAUDE.md`).
- Tested with `node --test` and a fake Telegram cloud on made-up old records. Backups (local only): `backups/2026-12-24-before-v2/` (previous live version), `backups/2026-12-24-v2-look/` (rejected look).
- 2026-12-26: progress photos live (commit 91429b9), tested only with local workerd + fake Telegram. The owner checks on a phone: send 2+ photos (an old one can be forwarded), `/photo` → «Собрать сейчас».
- Next step: owner checks v2 on a real phone. Rollback: `git revert` of the v2 commit and push.
- Not committed on purpose: audit docs in `docs/` (public repo), `AGENTS.md`, `ОПИСАНИЕ.md`, `.impeccable/`.
- Open issues: see DEVLOG; KV free tier caps bot users.
