# Changelog

What changed in the app, newest first. Started Nov 26 2026; for anything earlier, read `git log` and the dated
sections of `README.md`.

## 2026-12-31 · The 2027 look and player stats

He was less engaged with the tracker and wanted two things: a new look, and a way past streaks as the measure of a
day. Guide: `README.md`, "The 2027 look and player stats". Live as artifact version `1798756855-8f7f` (the page
itself as `1798756848-900f`).

### Added

- **Six player stats:** Body, Spirit, Mind, Money, Build, Love, levels 1 to 99, and one overall number. Scored from
  habits, finished tasks, the ship log and skills. They only go up, and nothing is stored (`core/player.js`).
- **The player card** where the belt card was: a hexagon of the six stats, a tile for each with today's points, and
  a replay that grows the shape from two months back to today. Other tabs get one compact row.
- **A stat sheet** for each stat: where it stands, what fed it today, what raises it.
- **Season 2027:** the card counts the days of 2027 and the overall gained since Dec 31 2026.
- **The 2027 look** (`css/skin27.css`): black, mono, flat. The default. **Look** in the habits sheet switches between
  it and Neon HUD, kept on the device (`gol-skin`).
- **Feeds stat** on each habit in the habits sheet (habit field `stat`).

### Changed

- On the 2027 look a habit row shows what a check pays ("+12 Mind") in place of the XP hint, the day card shows the
  day's stat points in place of the XP and sweep lines, the flame chip and the belt chip leave the row, the HUD line
  drops the sweep count, and the page is always dark.
- The rest-days picker in the habits sheet goes up to 4, the limit since Dec 27. It stopped at 3, so Train's 4
  showed as 0.

### Not changed

- XP, belts, sweeps, streaks, trophies and rewards: scored as before, shown on Neon HUD as before, and under Belts
  and ranks on the 2027 look. Belt promotions and trophy screens still show on both looks.
- Neon HUD: every stylesheet before `skin27.css` is as it was.
- The stored data. One optional habit field was added (`stat`).

### Tests

- `test/player.mjs` added (in `npm test`): the engine in Node, the 2027 look in a browser.
- `test/fake-runtime.js` starts every test page on Neon HUD unless the test asks for the 2027 look, so the older
  walks check what they always checked. Four Node tests got a `getAttribute` on their document stub.
- Harness baseline re-recorded. All 105 steps differ from the catch-up baseline, and only in what this change put on
  the page: the Look row, `data-skin`, `gol-skin`, `data-stat` and the stat hint on habit rows, the stat points block
  on the day card, and the Feeds stat picker. No error and no console line.
- `header-fit` ran with the real fonts this time (from a local stylesheet) and passed on Neon HUD. The 2027 look's
  header was checked by hand at every width from 280 to 600 px.

### Known gaps

- The Coach does not know the stats yet: it still speaks in XP and streaks.
- Love has no habit feeding it by default. Only finished Family tasks count until he adds one.

## 2026-12-18 to 2026-12-27 · Catch-up: live changes that were never committed here

Between Dec 5 and Dec 27 the live app moved on in other chats and this repo did not. On Dec 31 `src/` was brought
back in line with the live artifact (version `1798384890-4957`, 11 files). This entry is rebuilt from the code and
its dated comments, so it lists what changed, not the story of each change.

### Changed

- **Injury spells (Dec 18).** Medical Rest days in a row are one injury and one use of the monthly cap, however long
  the run is (`medicalSpells`, `medicalState` in `core/state.js`).
- **Recovery days (Dec 19).** The first 3 days of a spell hold by themselves. Past that the spell holds only once he
  has given his reason for needing longer (`m.medical.longer`, told to the Coach or Claude).
- **A light eating day always counts (Dec 18).** Marking the day checks Eat enough, and a short or missing total
  never unchecks it (`m.lightAuto` remembers that the mark did the checking). 2,700 stays the number to aim for.
- **Calories paused, protein instead (Dec 27).** `targets.eatBy = 'protein'`: the Eat habit is hit at `targets.pro`,
  and the monthly calorie rule and light eating days are off while it is on.
- **Train: up to 4 rest days a week (Dec 27)** for 3 full-body days, 1 light and 3 rest.
- **The old nickname is out of the identifiers:** `MOOSE_RANKS`, `mooseRank`, `mooseStage` are now `POWER_RANKS`,
  `powerRank`, `powerStage`.
- **Phone layout:** the weight block on Body stacks under 460 px, a lift session's date has a short form that stays on
  one line, a habit's level no longer wraps in the rank list.
- **Coach:** its tools and rules follow the changes above.

### Tests

- `test/medical-rest.mjs` and `test/light-eat.mjs` still described the rules from before Dec 18 and failed against
  the live code. They now check the rules above. Harness baseline re-recorded: all 105 steps differ from the Dec 5
  baseline, with no error and no console line. `header-fit` skipped itself in this sandbox (web fonts are blocked).

## 2026-12-05 · "Want to make it easier?" (habit stacking on the habit row)

Slide a habit to the right and tie it to something he already does. Guide: `README.md`, "Want to make it easier?".
Live as artifact version `1796496191-a938`.

Two versions shipped this day. The first (artifact version `1796495138-cea3`) was a separate Habit stacks card with
chains. He used it, built two stacks, and asked for it to live on the habit itself. This entry describes what is live.

### Added

- **Slide a habit right** on Today: a **Want to make it easier?** button comes out from the left edge. Finger, mouse
  drag or keyboard. Scrolling up and down is untouched, and a slide never checks the habit.
- **The sheet:** type what the habit gets tied to, **While** (same time) or **After** (right after), up to 3 a habit,
  flip or remove any of them.
- **A line under the habit** for each one, with its own small check (`m.stk` on the day doc). It does not check the
  habit and pays no XP.
- **Coach** can read them (`habitStacks`). It cannot add or check them.

### Removed

- The separate Habit stacks card, its chains, the "Check both" button and the per-chain streak.

### Not changed

- XP, belts, sweeps, streaks, and the habit's own check.
- The two stacks he built in the first version: same data, now shown as lines under Ice and Dhikr.

### Tests

- `test/stacks.mjs` rewritten for the slide (in `npm test`). Harness baseline re-recorded: with the new button and the
  row id stripped out, all 105 steps are byte-identical to the code before this day. In this sandbox `header-fit`
  skipped itself (web fonts are blocked here); the header was not touched.

## 2026-12-04 · Light eating days

Eat enough used to hold every day to one number. Now a day can be marked a light eating day and is held to a
lower one. Guide: `README.md`, "Light eating days". Live as artifact version `1796431151-5438`.

### Added

- **Two calorie targets.** `cal` 3,274 on a normal day, `calLight` 2,700 on a light eating day, up to
  `lightEatPerWeek` (2) a Monday-Sunday week. Protein stays 190g every day. A full week with both used averages
  about 3,110.
- **A "Light eating day" button on the Eat enough row**, today only. Tap it and the row reads 2,700+, the count
  of light days left goes down, and the button becomes "Undo light day". The toast has an Undo.
- **The Coach can mark one too**: `update_day` with `set {lightEat: true}` (false takes it off), with the same
  guards as the button. Its rules say when: only when he says the day is a light eating day, never to turn a
  short day into a pass. Its live data has today's target and how many are used.
- **Targets card** lists both numbers, the weekly average, and light-day carbs (about 330g).
- `test/light-eat.mjs`, in `npm test`: scoring in both orders (mark then log, log then mark), the weekly cap, a
  future date, the weekly review and the monthly rule on a week eaten to plan, the Coach's guards, the off
  switch, and the button and Targets card in a browser at phone width.

### Changed

- **Eat enough is scored against the day's own target.** 2,750 on a light eating day checks it; on a normal day
  it does not. Taking the mark off a day re-scores it at 3,274.
- **Weekly review**: the Calories and Carbs rows compare the average with the average of each logged day's own
  target, and the Calories row says how many light eating days the week had. With nothing marked the numbers are
  the same as before.
- **Monthly calorie rule**: "you averaged X against Y" uses the same per-day targets, and its button now moves
  `cal` and `calLight` by the same 200.
- `habitTarget(h, d)` takes the date. `set_targets` accepts `calLight` and `lightEatPerWeek`, and refuses a
  `calLight` at or over `cal`.
- `test/medical-rest.mjs`: the last check placed three Medical Rest days by counting back from today, which only
  landed in the same calendar month after the 20th, so it failed for the first three weeks of every month. It
  now places them inside today's month.
- The harness baseline was re-recorded for this release and the Photos one together. Step by step against `main`
  the differences are: the Photos tab, panel and its empty cache; the "Progress photos due" line on the watch
  list; the two new targets in settings; the light-days count and the button on the Eat enough row; and the
  Targets card. Nothing else moved.

### Not changed

- XP, streaks, clean sweeps, and Eat enough's one Life happens pass a week.
- Days already logged: nothing is marked retroactively, so every past day is still a 3,274 day.
- The protein, fiber and sodium targets.

### Known

- Light-day carbs (about 330g) are worked out, not set: the calories that come off are taken from carbs and fat
  in proportion, with protein held. There is no separate fat target for a light day on the page.
- The button is on today only. A light eating day he forgot to mark goes through the Coach.
- `test/header-fit.mjs` skips itself where the web fonts cannot load; it was skipped on the machine this release
  was tested on.

## 2026-11-29 · Progress photos

Live since Nov 29 (artifact version `1795953721-7e49`); in the repo with the Dec 4 release. Guide: `README.md`,
"Progress photos".

### Added

- **Body → Photos.** A timeline of photo sets (front, side, back, optional left side), a side-by-side compare of
  any two sets with the weigh-in and waist from those days, and a before/after export as a 4:5 or 9:16 JPEG.
- **Photo day**: the first Sunday of a month, 21 or more days after the last set. When one is due, the Body
  watch list says so.
- Coach: `navigate` can open the view, and the data export lists the photo sets.

### Known

- No test of its own yet; the harness covers the tab, the panel and the watch-list line.
- `photos.js` reads and writes its own collection and the asset store directly, outside `store.js`.

## 2026-11-27 · The backdrop charges up with your day

The backdrop used to look the same all day and turn gold on a clean sweep. Now it follows today's habits on the
way there. Guide: `README.md`, "Ambient charge".

### Added

- **Charge.** The backdrop reads today's habits done out of those due. Each check adds motes (26 at the top,
  where there were 16), brings meteors sooner (5 at the top, where there were 3), fades a second aurora in over
  the first and brightens the orbit rings. It follows today on every tab, whichever day is on screen.
- **The ring.** A habit that lands sends a ring from its emblem across the screen: one faint ring early in the
  day, two brighter ones once two thirds of the day is done, gold on the check that completes it. Unchecking
  sends none. When the habit lands without its own button being tapped, as with "In bed now", the ring starts
  where the finger went down.
- **Gold, cleaner.** On a clean sweep a gold aurora fades in and the neon one steps back. The gold sky from
  before is still there underneath.
- `test/ambient-charge.mjs`, in `npm test`: the levels, a real day from 6 of 9 to a clean sweep, where the ring
  starts, low charge, a past day, Calm mode, reduced motion, and "In bed now" as the last habit of the day.

### Changed

- **With nothing done yet the backdrop is calmer than it was**: 6 motes and 1 meteor, where there were always 16
  and 3, and dimmer orbit rings (.2, was .35). The 16 motes are back by half the day's habits and the 3 meteors
  by two thirds; past that it goes beyond the old look.
- The harness baseline was re-recorded. Against the old one, every step differs only by the charge value on its
  html line (checked by stripping it and comparing: 105 of 105 identical), and all twelve screenshots match.

### Not changed

- Calm mode and reduced motion still switch the whole backdrop off. The ring is a tap effect, like the emblem
  wave: Calm mode keeps it, reduced motion does not get one.
- Points, streaks, the clean-sweep confetti and toast, and everything on the cards.

### Known

- Published Nov 27 2026 in two steps: artifact version `1795837131-9d7b` (`css/fx.css`, `js/app.js`,
  `js/core/effects.js`, `js/core/render.js`, `js/features/today.js`), then `1795837446-2c82` (`js/core/effects.js`
  again, for the tap-point rule). `index.html` was not part of either, so the doctype check was not repeated.
  The live page was opened in desktop Chrome after each: it loads, and with 9 of 10 habits done that day the
  backdrop shows the charged look. No habit was tapped on the live page, so the ring has not been seen there.
- Before publishing it was looked at in desktop Chrome at phone size with a touch screen, in both looks. Not yet
  seen on an iPhone. The ring and the aurora layers move only transform and opacity, but the frame rate on a
  phone is not measured.
- A check on a past day sends a ring too, as strong as that day is full. It does not change the charge, which
  is today's.
- Found while in this code, and not changed: the floating "+XP" text after a check is placed at the top-left
  corner of the screen, not on the habit, because its anchor is read after the list has been redrawn. `main`
  did the same before this change.

## 2026-11-26 · Wind-down card moves under the habits

### Changed

- On Today the wind-down card ("In bed now") sits right under the habits and above the Tasks card. It was the
  first card on the screen. Order now: week strip, day score, Salah, calendar, habits, wind-down, Tasks.
- Only the card's place in `src/index.html` changed. When it shows, what it says and what its buttons do are the
  same.
- The baseline was re-recorded: every step differs only by where the card is (lifting it out of the old and new
  snapshots leaves all 105 identical).

### Known

- Published Nov 26 2026 (artifact version `1795734705-f94d`, one file: `index.html`, the complete document). The
  live page was read back and has the new order. Looked at in a phone-sized test build at 9 PM; not looked at on
  the live page with the card showing, and not on an iPhone.

## 2026-11-26 · Light/dark button in the header

A sun/moon button in the top bar, between Coach and settings, on every screen. One tap shows the other look at
once. Guide: `README.md`, "The light/dark button in the header".

### Added

- **The button** (`#btn-theme`). A moon while the page is light, a sun while it is dark: the icon shows where a
  tap goes.
- **A flip, not a setting.** The tap does not change the Theme setting. It lasts until the sun next crosses the
  horizon (sunrise or Maghrib, from the app's own prayer times), then the Theme setting decides again. With
  Auto · sun that means the page goes back to following the sun; with Light, Dark or System, that setting
  comes back.
- A toast says until when ("Dark until Maghrib, 6:29 PM"). While a flip is on, the button keeps an accent edge
  and the Theme row in Settings reads "Dark for now, until Maghrib, 6:29 PM. Then Auto · sun again."
- A second tap ends the flip ("Back to Auto · sun"). So does picking a Theme chip.
- The flip survives a reload (`localStorage` `gol-theme-flip`, this device only). If the browser refuses to
  save, it holds for the visit.
- `test/theme-flip.mjs` (day and night flips, reload, second tap, running out on the ticker and on wake-up,
  standing Light/Dark/System, blocked storage, junk in storage) and `test/header-fit.mjs` (the header at every
  width up to 600 px with the real fonts, as a phone and as a desktop browser with a scrollbar). Both run in
  `npm test`.

### Changed

- **The name is a little smaller on phones under 416 px wide**, to make room for a third button: 19.2 px on a
  390 px screen and 19.6 px on a 393 px one, where it was 22 px. From 416 px up it stays 22 px.
- At 460 px and below the header is tighter: 6 px between the buttons (it was 8), 8 px between the name and the
  buttons (it was 12), the Coach button 6 px narrower, and the name's letters a touch closer (.03em, was .04em).
- The Coach button drops its label at 371 px and below (it was 350 px). The "Mustafa" pill shows from 561 px (it
  was 441 px).
- On a desktop browser (mouse pointer) the name is sized as if a 17 px scrollbar were on screen, because the
  viewport width counts one: in a window 460 px wide or narrower it is about 2 px smaller than on a phone of the
  same width.
- The header's narrow-screen rules moved from `css/coach.css` to one block in `css/fx.css` ("header fit"), next
  to the rule that really sets the name's size. The `font-size:24px` rule that left `coach.css` never applied.
- The theme is checked when the app comes back to the foreground, not only every 30 seconds: a phone that slept
  through sunrise or Maghrib shows the right look at once.
- The baseline was re-recorded: against the old one, every step differs only by the new button's markup
  (checked by stripping it and comparing: 105 of 105 identical), and every screenshot differs only in the header
  band (compared with the same screens on `main`: no changed pixel below the top 90 px on any of the twelve, and
  page heights are unchanged).

### Fixed

- "GAME OF LIFE" wrapped onto two lines on screens 323 px wide and narrower, from 351 to 376 px (a 375 px
  iPhone) and from 441 to 471 px. It is one line at every width now.

### Not changed

- The Theme setting and its four choices, the colours of both looks, and everything below the header. With a
  flip never used, the page behaves as before.

### Known

- Published Nov 26 2026 (artifact version `1795733088-c2d9`, five files: `index.html`, `css/coach.css`,
  `css/fx.css`, `js/app.js`, `js/features/theme.js`). The live page starts with `<!doctype html>`. Checked on the
  live page with real data in desktop Chrome: one tap turned the dark page light ("Light until sunrise, 6:57 AM"),
  a second tap turned it back ("Back to Auto · sun").
- The page switches look in one step, with no fade. Only the button's icon animates (not with reduced motion).
- Before publishing it was checked in desktop Chrome with a phone-sized touch screen. The button has not been
  tried on an iPhone yet.
- The main harness lays text out in a fallback font because it blocks the network, so it cannot see text that
  does not fit. `test/header-fit.mjs` covers the header; the rest of the app has no such check.
- `test/header-fit.mjs` needs the real fonts (Google Fonts, or a stylesheet named in `GOL_FONT_CSS`). Without
  them it prints SKIPPED and checks nothing.

## 2026-11-26 · Art v1: holo emblems and the Salah sky

The first pictures in the app. Every emblem exists twice, as holographic glass (not earned yet) and as a solid
object (earned), and the page moves between the two. Guide: `docs/ASSETS.md`.

### Added

- **Today**
  - Each habit's check circle holds its emblem: glass until the habit is done, then a wave turns it solid and
    the check mark becomes a small badge on the corner.
  - The "Next:" trophy line shows that trophy, still glass.
  - The "Trophy unlocked" screen shows the trophy at full size as the wave turns it solid.
  - The Salah card's backdrop is the sky of the prayer window that is open: dawn, day, afternoon, sunset, night.
- **Every screen**: the belt card carries the belt of the overall rank. It loops glass → solid → glass every
  6 seconds.
- **Lifts**
  - The power level hexagon is replaced by the current form (seven crystal forms, one per rung), looping the
    same way, with the level on a plate under it.
  - The ladder is one column with each form's emblem: reached forms solid, the ones ahead glass.
  - Every logged exercise shows its equipment (dumbbell, rope, bench, plate, band and so on).
- **Progress**: the Trophy Room and the badges use the same emblems, glass until earned.
- `src/js/core/art.js`, `src/css/art.css`, `src/img/` (64 emblems, 5 skies, 203 files, 3.9 MB).
- `art/`: the manifest of every picture (prompt, Higgsfield job, settings), the generation and build scripts, and
  `art/gallery.html`, a page that shows every emblem in every state.
- `docs/ASSETS.md`, `docs/APP-RELEASE.md`, this file.

### Changed

- `tools/publish-prep.py` copies `src/img` into `dist/`; the artifact is published with `dist/img` as well.
- `test/harness.mjs` serves `.webp`. The baseline was re-recorded: against the old one, every step differs only
  by the emblem markup (checked by stripping it and comparing, 105 of 105 identical), and with the pictures
  removed every screenshot matches the old look.
- `nextTrophy()` in `xp.js` returns the trophy's key (`k`), so Today can show its emblem.

### Not changed

- Scoring, data, storage and the Coach. Tasks is untouched apart from the belt card every screen shares.
- With reduced motion nothing animates. Calm mode stops the loops and keeps the one wave on a tap.
- If a picture cannot load, the page shows what it showed before.

### Known

- Published Nov 26 2026 (artifact version `1795729657-6630`) and checked on the live page with real data: the
  belt, the power form, habit emblems, lift equipment and the Salah sky all load.
- The first publish of the page went out as `dist/index.html` through a tool that does not add the page skeleton,
  so for about a minute the live page had no doctype, viewport or base styles. Republished from `src/index.html`.
  The rule is now in `README.md` ("Rules for changes", rule 5).
- Test gap: the harness takes its Today screenshot on a day picked from the month view, which has no next-trophy
  line and no Salah sky. The next-trophy emblem made that line 5 px taller and the harness could not see it; it was
  found by measuring the page with and without the pictures and fixed the same day (commit 825c32e, whose message
  gives the wrong reason for the miss). Today's own Today screen still needs a screenshot in the harness.
- The motion was checked in desktop Chrome (60 fps) and on Mustafa's iPhone (Nov 26 2026: smooth). Battery use was
  not measured, and no Android phone has been tried.
- The Lifts tab still uses Dragon Ball names for forms and tiers. The new art does not depend on them.
  See `docs/APP-RELEASE.md`.
