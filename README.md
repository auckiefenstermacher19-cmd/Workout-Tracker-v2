# Workout Tracker

A three-page personal fitness PWA hosted on GitHub Pages. Workout
data lives in a small Cloudflare Worker's own storage, so no key,
token or secret is needed anywhere. GitHub keeps a backup copy.

---

## How it works

```
[index.html]     Workout Tracker  --reads/writes-->  [Cloudflare Worker]
[dashboard.html] Dashboard        --reads-------->    storage (Durable Object):
[records.html]   Records          --reads-------->      workout_tracker.csv
                                                        personal_records.csv
                                                        exercises.json
                                                             |
                                    every 3 hours, GitHub Actions copies them
                                    to the data-backup branch of this repo
```

**index.html** is the mid-workout logger. Pick a day, log sets, every
keystroke autosaves (debounced ~1.5s) through the Worker.

**dashboard.html** is the history viewer, browsable by date, with a
calendar popup and weekly load rollups.

**records.html** shows your all-time best weight at every rep count
you've logged, per exercise, grouped by workout day.

All three pages link to each other via the header/footer nav.

### Where the data is

- **Live copy:** the Worker's Durable Object storage. The Worker
  reaches it through its own binding, so nothing can expire.
- **Backup:** the `data-backup` branch of this repo, updated every
  three hours by `.github/workflows/data-backup.yml` (only when
  something changed). Its commit history is the dated history of
  your data.
- **The CSV/JSON files on `main`** are the seed copy: the Worker read
  them once, the first time it started with empty storage. They are
  not updated by saves.

Every save sends the file's current version ("sha"). If another save
landed first, the Worker answers 409 and the app retries on fresh
data, so two saves never overwrite each other.

---

## File structure

```
/
├── index.html              Workout Tracker
├── dashboard.html          Dashboard
├── records.html            Personal Records
├── exercise-library.html   Manage exercises
├── styles.css              Shared stylesheet
├── app.js                  Shared logic -- calls the Worker
├── core.js                 Pure data logic (tested in tests/)
├── config.js               Holds only your Worker's URL
├── exercises.json           Seed copy of the exercise list
├── workout_tracker.csv      Seed copy of the workout log
├── personal_records.csv     Seed copy of personal records
├── cloudflare-worker/
│   ├── worker.js            The Worker and its storage (DataStore)
│   └── wrangler.toml        Worker settings, deployed by Cloudflare
└── README.md                This file
```

GitHub Pages serves the site from the repo root. The
`cloudflare-worker/` folder is deployed to Cloudflare, not to Pages.

---

## Deploying the Worker

Cloudflare Workers Builds deploys `cloudflare-worker/` on every push
to `main`. It is connected once in the Cloudflare dashboard:
**Workers & Pages -> workout-tracker-proxy -> Settings -> Build ->
Connect**, repository `Workout-Tracker-v2`, branch `main`, deploy
command `npx wrangler deploy`, and under **Advanced settings ->
Path** `cloudflare-worker` (left at `/` the build cannot find
`wrangler.toml`). Leave **API token** blank: Cloudflare creates and
manages its own build token, which nobody handles or renews.

Settings live in `wrangler.toml` (`ALLOWED_ORIGIN`, the seed repo,
the `DATA` Durable Object binding). To roll back a bad deploy:
dashboard -> the Worker -> **Deployments** -> pick the previous one ->
**Rollback**. Stored data is not touched by a deploy or rollback.

Tests: `node --test 'tests/**/*.test.js'` (CI runs them on every PR).

---

## Updates reach phones right away

GitHub Pages lets browsers keep each file for 10 minutes, and a phone
can keep a tab open for days. So every page carries a version
(`<meta name="app-version">`, and `?v=` on its scripts and stylesheet),
and `update-check.js` compares it with `version.json` (never cached)
whenever the app opens or comes back on screen. If a newer version is
published it reloads onto it, waiting until you are not typing and no
save is in flight.

After changing any page, script or stylesheet, run
`node tools/stamp-version.js`. CI fails if you forget.

---

## Adding or editing exercises

The live list is stored by the Worker. Structure:

```json
{
  "Back": [
    { "name": "BB Row", "defaultSets": 4 }
  ]
}
```

Add, reorder, or rename entries on the Manage page (exercise-library.html).
Renaming an exercise only affects new sessions going forward --
existing history under the old name stays under the old name.

---

## Known limitations

**Worker cold starts.** The free Cloudflare Workers tier may have a
brief (under 50ms typically) cold-start delay on the first request
after a period of inactivity. Not noticeable in normal use.

**Worker free tier limits.** 100,000 requests/day on the free plan
-- far more than a single person logging workouts will ever use.

**No offline support.** The Worker needs to be
reachable for any read or write. If you're offline mid-workout,
typed data still saves to your browser's local storage instantly
and will sync once you're back online and reload the page.

**Single-user only.** The Worker has no per-user authentication
of its own -- anyone who knows
your Worker's URL could read or write your workout data. Setting
`ALLOWED_ORIGIN` in the Worker restricts browser-based requests to
only your GitHub Pages domain, which covers the realistic threat
model for a personal tracker, but is not the same as real user
authentication.

## Test checklist before first real use

- [ ] Worker deployed by Workers Builds (latest commit on its Deployments tab)
- [ ] `config.js` has the correct Worker URL
- [ ] Tap a workout day on index.html -- exercises appear
- [ ] Type a weight and reps -- save-status pill cycles
      Typing -> Saving -> Saved within ~2 seconds
- [ ] Open `<worker URL>/raw/csv` -- new row appended
- [ ] dashboard.html shows today's session with correct load numbers
- [ ] records.html shows day-grouped personal records
