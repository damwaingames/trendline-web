# trendline-web

[trendline.damwaingames.co.uk](https://trendline.damwaingames.co.uk) is a web app that works out your trend weight, TDEE (the calories you burn in a day) and weekly calorie targets from your own weigh-ins and food totals.

What you log is only saved on your device, so save a backup now and then. It never asks for your sex or gender.

It works without a connection after your first visit, and you can install it. On an iPhone, iPad or Mac, the installed app doesn't share entries with Safari, so the app has steps for moving them.

With each weekly target, it can show protein, fat and carbs. You can set a goal weight, BMI or body fat.

You can have more calories on some days, such as training days, and plan breaks from losing weight. After an import, it asks about times when you may have had a break.

It has a chart for everything you can log and everything it works out, and you choose which ones are on the main screen.

It shows how your measurements have changed, and how your scale's body fat compares with the app's own estimate. If you choose a size system for a garment, it works out your size from your measurements.

On a wide screen, or in a window that fills half of one, there's a menu down the side and everything uses the full width.

You can log weight, calories, macros, fibre, body fat and measurements, or import them from MacroFactor and Cronometer. You can also move them, and your breaks, to and from [the terminal app](https://github.com/damwaingames/trendline-tui) in a CSV file. The two trendline apps don't sync.

It has everything that the terminal app has, except its commands and the starting guess it makes from someone's height, age and activity.

The calculations come from [trendline-core](https://github.com/damwaingames/trendline-core), which the terminal app uses too.

## Work on the code

You need [pnpm](https://pnpm.io/installation) and Node 26.

```sh
git clone https://github.com/damwaingames/trendline-web
cd trendline-web
pnpm install
pnpm prek install
pnpm dev
```

`pnpm dev` has no service worker. To try the app offline or install it, run `pnpm preview` and open <http://localhost:4173>.

`pnpm test` builds the site and tests it in Chromium, Firefox and WebKit. Run `pnpm playwright install` first to download them. WebKit only starts on some Linux distributions, but GitHub Actions runs all three on every push. To test in one, run `pnpm test --project chromium`.

`tests/people.json` has what [the terminal app](https://github.com/damwaingames/trendline-tui) shows made-up people each day for 16 weeks, and the tests check that this app shows them the same. It comes from version 0.5.1, the last one that did its own calculations. That version never stops using a first guess, so the script makes it stop after eight weeks of food. To change the people, edit `scripts/people.py` and write the file again, which needs [uv](https://docs.astral.sh/uv/getting-started/installation/):

```sh
uv run --locked --script scripts/people.py
```

`tests/history.csv` is a file of made-up entries that the terminal app exported, and `tests/history.json` has what it shows for them. `scripts/history.py` writes both, in the same way. It only opens a temporary folder, never your own data.

`tests/macros.json` has the macros and goals that the terminal app shows made-up people, as they log more and change their settings. `scripts/macros.py` writes it, in the same way.

`tests/past.json` has made-up histories, and what the terminal app's `trendline targets --from` says about each week when it's run in order. `scripts/past.py` writes it, in the same way.

`tests/plan.json` has made-up people who use day types, breaks and past weeks, and what the terminal app shows them after each change. `scripts/plan.py` writes it, in the same way.

Version 0.5.1 takes nothing off carbs for fibre, so `scripts/macros.py` and `scripts/plan.py` do that themselves. The weeks in `tests/charts.json` are like ones accepted before 1.2.0, with nothing taken off.

Version 0.5.1 goes by the newest DEXA or estimate, then the scale. `scripts/people.py` has the order that both apps use now, and the other scripts get it from there.

`tests/charts.json` has every chart that the terminal app draws for made-up people, over each length of time, and what its Home screen says about their rate, breaks and missing days. `scripts/charts.py` writes it, in the same way.

`tests/body.json` has what the terminal app's Body screen shows made-up people, and the clothing size for lengths on, just under and just over every edge of its charts. `scripts/body.py` writes it, in the same way.

`tests/feedback.json` has made-up people's weights and calories, and the file that the terminal app's `trendline feedback` writes for each of them. `scripts/feedback.py` writes it, in the same way.

`tests/macrofactor.xlsx` is a made-up file like the ones MacroFactor exports, and `tests/macrofactor.json` has what the terminal app reads from it. `scripts/macrofactor.py` writes both, in the same way.

When the checks pass on `main`, GitHub Actions puts that build on <https://trendline.damwaingames.co.uk>.

`src/model.ts` is the only module that uses trendline-core. `package.json` only accepts patch updates to trendline-core (`~1.0.0`), because a new minor version can change people's numbers. To change what's saved, add a step to `upgrade` in `src/storage.ts`, so nobody loses what they have.

`public/icon.svg` is the icon. If you change it, run `node scripts/icons.ts` to draw the sizes that phones need.

The page's content security policy, in `vite.config.ts`, blocks requests to other sites.

## Version number

The version is at the bottom of every page, and it's only written in `package.json`. Every merge to `main` goes live, so raise it whenever a branch changes `src/`, `offline/`, `public/`, `index.html`, `vite.config.ts` or `dependencies` in `package.json`. GitHub Actions runs `scripts/check-version.ts` on every branch, which fails if it isn't higher than when the branch left `main`. Changes to only tests, scripts, docs or development tools don't need a new number.

New features raise the middle number, and fixes raise the last one.

## Logging by hand

The main screen asks for today's weight and yesterday's calories. "More" adds boxes for yesterday's macros and fibre, and today's body fat and measurements. It's still there once both are saved and the form is one line. "Another day" and each day in "Logged days" have the same boxes for one day. If someone types something and then chooses a day that already has it, the form says what's saved there before they replace it.

Body fat has a box for the scale used most recently, one for a DEXA and two for an estimate, which can be a range. "Another scale" adds one with its own name, and the Body page can rename it. If a day has readings from other scales, they have boxes too.

Settings has the unit for measurements. Everything is saved in kg and cm, and boxes show two decimals. What's saved only changes if what's in its box does, so opening a day or changing units never rounds anything.

"Logged days" also shows days with nothing logged, back to the first entry, except in gaps of over a year. "Go to a date" works for any day from 1950 on.

`src/boxes.ts` has what each box shows and reads what's typed in them. `src/EntryForm.svelte` is the form, and `src/MoreFields.svelte` has the boxes that "More" adds.

## The desktop layout

From 56em wide, which is 896 px with the usual text size, the app has a menu on the left, tables and keyboard shortcuts. That's narrow enough for a window that fills half of a 1920 px screen. From 75em, which is 1,200 px, there's also room for something beside the main thing on a page:

| | From 56em | From 75em |
|---|---|---|
| Main screen | The target, TDEE and goals are in a row under the graph | They're beside the graph |
| Logged days | A day opens over the table | A day is open beside the table |
| Charts | Menus above the graph choose the chart and time | A list of every chart is beside the graph |
| Day types and breaks | The week has four days in a row | It has all seven |

The widths are in em so that someone who's made their text very large gets the phone layout, with its single column.

All of these have the same pages and components. The three `desktop` files in `src/styles` have nearly all of the difference. `src/app.css` only uses them from 56em, and what's different below 75em is in `@media (width < 75em)` in them. `src/wide.ts` has the same two widths, as `wide` and `roomBeside`, for the few things that CSS can't do. For example, "Logged days" is a list on a phone and a table from 56em. The other files in `src/styles` are for every width. Nothing that's been typed is lost when the window changes size.

With room beside the table, "Logged days" always has one day open there, in the same form that opens over the page on a phone. If something there isn't saved, it asks before it opens another day. It's still there after a look at another page, until the app is closed. The table has less space between its columns up to 84em, so that they all fit beside the day.

Without that room, clicking a day or pressing Enter opens it over the table, and so does "Go to a date". Closing it goes back to its row.

L goes to today's weight, and 1 to 6 open the pages in the menu. They do nothing while someone's typing, in a dialog, or with Ctrl, Alt or Meta. Settings can turn them off. That's only saved in this browser, so it isn't in backups. In a table or the list of charts, Tab goes to one row, and the arrow keys, Home and End go to the others. "Skip the menu" shows when the keyboard gets to it.

`src/pages.ts` has every page's name and what's in the menu, and `src/Menu.svelte` is the menu. `tests/desktop.test.ts` has the tests for the desktop layout. The other tests use the phone layout.

## The first guess at TDEE

"Roughly what you burn a day", in setup and settings, is only for when someone starts logging. The app stops using it once they've logged 56 days of food. It counts days with calories, from their first weigh-in up to the day before their last one, as those are the days that TDEE comes from. A weigh-in that's left out of the trend can still be the first or last.

From then on, everything is worked out as if they'd never given one, including their first weeks. TDEE can move a little that day. The guess stays in settings and backups, and the box says that it isn't used. For a past date, only what was logged by then counts, so a week from before the 56 days still uses it.

Without a guess, targets start after three weeks of logging weight and food. Someone who rarely weighs in can take longer than 56 days of food to get there. The wait ends at the 56 days for everyone, so nobody's targets go away when their guess stops being used.

The terminal app stops using its own guess at the same point. It has no wait for targets.

`src/guess.ts` has the count.

## Macros and goals

A weekly target comes with grams of protein, fat and carbs once there's something to work them out from. The app uses the first of these it finds:

1. The latest DEXA, however old it is.
2. The average from the scale used most recently, over 7 days. Settings can turn this off, for anyone who trusts their own eye more than their scale.
3. The latest estimate made by eye.
4. The goal weight, or the goal BMI if there's no goal weight.

After a DEXA or an estimate, it follows the weight lost or gained since. Estimates by eye come last because they tend to move in steps of about 5 points. Before 1.3.0, the latest DEXA or estimate came first and the scale second.

Protein and fat are per kg of fat-free mass, or of the goal weight. Carbs are the calories left. Each has a starting value in settings, the same as the terminal app's: 1.8 g of protein, at least 0.6 g of fat, and 15 to 25% of any weight lost or gained not being fat. A fibre target only shows if someone sets one. Fat and fibre show as the least to have, such as "42 g or more". Carbs show as the most, such as "at most 250 g", as anyone who eats more fat than the least has fewer calories left for them.

On UK and EU food labels, fibre is separate from carbs and has about 2 kcal a gram. Carbs have 4, so the app takes half a gram off carbs for each gram of fibre:

- Once someone has logged fibre on 7 days, it uses the average of the latest 28 days that have it. If that's below the least fibre in their settings, it uses the setting. A day logged as 0 g counts, and a day with none logged doesn't.
- Before that, it allows for 1 g of fibre with every 10 g of carbs, which is roughly what people in the UK eat. The setting makes no difference to carbs yet.

Only days before the one the target was given on count. The same fibre comes off every day of the week, and carbs never go below 0. If that leaves none, the main screen says what used up the calories.

US labels count fibre as part of carbs, and someone in the UK can use a food app that does too. Settings asks how someone's labels or app do it, and starts on "UK and EU". With "US", nothing comes off. The app never works this out from a country, a language or what's been logged.

An accepted week keeps the macros it was accepted with, whatever is set or logged afterwards. If those would now be different, the main screen shows the new ones under the week's target with a button to use them. The calories stay the same. It doesn't offer new ones when only the scale's average has moved or a different scale was used, as that can happen most days, or when only the average fibre has. If a week was accepted with an estimate and there's now a DEXA or a scale to go by, it says so. Weeks accepted before 0.9.0 have no macros until someone presses the button. Ones accepted before 1.2.0 keep the carbs they had, with nothing off for fibre, and the main screen offers new ones for the current week in the same way.

"Based on your TDEE", under the target, opens to show the TDEE that the target came from, its likely range and the last weigh-in it used. If something from before then has changed since, or their first guess has stopped being used, it leaves out the range, as that would be different now. With no macros, it says what to log or set to get them.

Goals show on the main screen as weights. None of them change the calories. With a goal body fat set, a goal weight or BMI is called a milestone.

People on a medically supervised diet see no macros or goals. Any they had set are kept, and come back if they untick the box.

The numbers match the terminal app's, with these differences:

- The terminal app works out macros again each time it's opened, so they can change during a week. That includes carbs, if someone logs fibre for a day before the week's target. Updating it to 1.2.0 also changes the carbs for past weeks.
- In the terminal app, people choose which scale to use. This one goes by the latest reading. For a week before someone changed scales, this app uses the old scale's average. The terminal app looks for the new one's, and if there are none it goes by the latest estimate.

`leanMass` in `src/model.ts` has the order for body fat, and everything that uses body fat goes through it. `src/basis.ts` works out what macros and goals are based on, and `src/fibre.ts` has the rule for fibre. `src/extras.ts` reads the boxes in settings, and `src/ExtraFields.svelte` shows them. `src/MacroList.svelte` and `src/Goals.svelte` are on the main screen.

## Day types and breaks

This page is linked from settings, and from the main screen once someone has a day type or a break. People with neither see nothing about them on the main screen, apart from a suggested break when one is due.

A day type is a name and some extra calories, such as 300 more on training days. People choose which weekdays it's usually on, and can change any single date. The week still averages the same, so the other days get less. A new target never puts a day below the calorie floor. Protein, fat and the fibre allowed for are the same every day, and only carbs change with the calories. The exception is until fibre is logged on 7 days, when it's a share of each day's carbs.

A break is time at someone's TDEE, at the calories that should keep their weight about the same. It can be planned, or added after it's happened. If one starts or ends partway through a week, the main screen has a new target to accept that day. After 12 weeks of losing weight without a break, the main screen suggests having one before week 16. From then on, it suggests having one now. "No break for now" hides that until they've had a break and are due another.

An accepted week keeps its calories and types for each day, whatever is changed afterwards. If a change would make the rest of this week different, the main screen shows a new target, and nothing changes until they accept it. The days before that keep what they had.

People on a medically supervised diet can't open this page or see any breaks. Anything they had set is kept, and comes back if they untick the box.

The numbers match the terminal app's, with these differences:

- The terminal app keeps suggesting a break until there is one. This one stops when someone presses "No break for now".
- As above, accepted weeks keep their macros here.
- Extra calories are whole numbers here.

`src/calendar.ts` works out what kind of day each one is. `src/Plan.svelte` is the page. Its three dialogs share `src/ChangeDialog.svelte` with the one for renaming a scale.

## Likely past breaks

Files from MacroFactor and Cronometer don't say when someone had a break, so after an import it can look like they've been losing weight the whole time. The app then suggests a break too early. To avoid that, it looks for times when they probably had one, and asks.

It asks on the import page once a file has been imported, and under "Breaks" on the page for day types and breaks. The main screen never asks. If it's suggesting a break and they may have had one already, it links to the question. People who imported a file before 0.13.0 get the same link and question.

They can say yes, give other dates, or say no. If there's more than one time, they're in one list to tick, with a button for "None of them". Before they answer, it says when the next break would be suggested. A yes saves a break and nothing else. Accepted weeks, targets and TDEE stay the same.

It never asks again about a time they've said no to, or a break they've removed or moved. Those times are in backups. Restoring an older backup keeps the ones in the browser too, so it doesn't start asking again. It also never asks:

- people on a medically supervised diet, or whose goal isn't to lose weight
- about time that overlaps a break that's saved or planned, including one from a file
- about time when they'd accepted a target to stay the same or gain weight
- about anything that ended more than a year ago, as that can't change when a break is suggested
- while they're waiting for targets without a first guess, as there's no TDEE to compare with

It looks for 6 to 42 days when they ate more than in the four weeks on each side. On average, it has to be at least 60% of the way from what they usually ate up to their TDEE, and stand out from how much their food varies anyway. At least half of the days have to be both logged and clearly higher, so a few big days with nothing logged between them don't count. The weeks just before and after have to be clearly lower, so slowly raising calories doesn't count. If what they've logged ends before they go back to eating less, it can be up to 21 days.

`scripts/breaks.ts` measures this on made-up people. Run it with `node scripts/breaks.ts`. These are from 300 of each kind, none of them used to choose the rules. "Steady" people's food varies by about 80 to 300 kcal from day to day, and they weigh themselves on at least half of days. "Varied" people's food varies by 200 to 450 kcal, and they weigh themselves less often.

| Had a break | Found, steady | Both ends within 3 days | Found, varied | Both ends within 3 days |
|---|---|---|---|---|
| 1 week | 52% | 98% | 19% | 93% |
| 2 weeks | 82% | 93% | 48% | 86% |
| 3 weeks | 90% | 93% | 56% | 80% |
| 5 to 8 weeks | 48% | 92% | 36% | 74% |
| 1 to 3 weeks, a bit under TDEE | 56% | 93% | 23% | 75% |
| Two or three breaks | 79% | 95% | 48% | 85% |
| Then lost weight at a different rate | 74% | 92% | 37% | 86% |
| Food missing on 1 day in 4 | 68% | 91% | 38% | 91% |
| A whole week missing beside it | 85% | 89% | 48% | 78% |
| Still on it | 82% | 98% | 52% | 91% |
| A holiday, eating more than their TDEE | 85% | 96% | 62% | 85% |

Between 0% and 4% of these people were also asked about a time that wasn't a break. It doesn't look for anything longer than six weeks, which is why it finds so few of the longest ones.

| Had no break | Asked, steady | Asked, varied |
|---|---|---|
| A few big days | 9% | 10% |
| Some weeks looser than others | 7% | 10% |
| Slowly raises calories | 4% | 2% |
| Slows down, with no break | 1% | 3% |
| Big weekends, some working weeks missing | 1% | 2% |
| Eats the same all year | 2% | 1% |
| Loses weight the whole time | 1% | 1% |
| Finishes losing, then stays the same | 0% | 2% |
| Bulk between cuts | 0% | 1% |
| Illness | 0% | 0% |
| Big weekends every week | 0% | 0% |
| Whole weeks missing | 0% | 0% |
| Never cuts, slowly gains | 0% | 0% |

These tables are from looking once, at the end of what each person logged. Someone who opens the page every week is asked more often. `node scripts/breaks.ts --weekly` measures that for people who had no break, looking every week and saying no each time. From 40 of each kind, so roughly:

- People who stop losing weight for good are often asked once, as the first few weeks look the same as a break: 90% of steady people who finish losing, 95% who bulk and 65% who slowly raise their calories, and 65%, 78% and 30% of varied people. It stops asking once their goal isn't to lose weight.
- It asked 20% of steady people with a few big days, 18% who slow down and 15% with looser weeks, and 38%, 13% and 30% of varied people.
- It asked 0% to 3% of steady people of every other kind, and 0% to 15% of varied people.

No kind of person was asked more than once on average.

The terminal app doesn't do any of this.

`src/likely.ts` finds the times and works out what an answer changes. `src/LikelyBreaks.svelte` is the question.

## Charts and the main screen

The Charts page has weight, TDEE, calories, each macro, fibre, body fat, every measurement, waist to hip, waist to height and BMI. Each can show 1, 2 or 4 weeks, 1, 3 or 6 months, 1 year or everything. It's linked from the main screen and from settings. From 75em wide, it lists every chart with its latest number, or the average of the last 4 weeks for food.

"Show as a table" under each graph has the same numbers. The arrow keys move from one day with something on it to the next, and a screen reader says what's there. Breaks are hatched, a likely range has dotted edges, targets are a stepped line and weigh-ins left out of the trend are crosses, so nothing depends on colour. When there are too many days for a bar each, a bar is the average of a few days. The table still has each day.

The main screen starts with one number and one graph, the trend weight. "Choose what's on the main screen", on the Charts page and in settings, can add any chart, and these, which are only words:

- How fast their weight is changing.
- Why their target changed.
- Breaks.
- Days not logged in the last week.

Buttons move each one up or down, or remove it. The first is at the top with a large number, and the rest go below the week's target. At least one has to stay.

The body fat chart only draws the source that's in use now, as a DEXA, a scale and an estimate by eye can be a long way apart. It has gaps where that source has nothing. If a DEXA or a scale is in use, the latest estimate by eye is written beside the number, with its date, to compare.

Food charts say how many days were above and below the target, and by how much on average. For carbs they only count days above, and for fat and fibre only days below, as the other side isn't missing the target. People on a medically supervised diet see no targets or breaks on any chart.

The numbers match the terminal app's, with these differences:

- A chart starts at the first day with anything logged, instead of leaving a space before it.
- The terminal app works out macros again each time it's opened. Here, past targets are the ones that were accepted.

`src/charts.ts` works out what's on each chart, `src/Graph.svelte` draws it and `src/GraphTable.svelte` is the table. `src/home.ts` has what can be on the main screen, and `src/why.ts` works out why a target changed.

## Body

This page is linked from settings, and from the main screen once someone has logged a measurement or any body fat. It has four parts:

- The latest of each measurement, and how much it's changed since the time before and since the first time.
- Waist to hip, waist to height and BMI, with the same changes. BMI uses the trend, not a single weigh-in. The last two need a height, which is in settings.
- Clothing sizes for dresses, bras, trousers, shirts and jackets. Each one is off until someone chooses a size system for it in settings, and nothing about sizes shows until then. Past either end of a chart, it says "No size".
- How each scale's body fat compares with an estimate that starts from the latest DEXA, or the latest estimate by eye if there's no DEXA, and follows their weight. It also compares the scale with each DEXA that has a reading from less than 7 days before or after.

It doesn't call any of them normal, healthy or ideal, and there are no targets on it. People on a medically supervised diet see all of it.

Renaming a scale there changes its name on past readings too. A scale can't have a name that another one has, whatever the capitals, as that would mix their readings. Accepted weeks keep the name the scale had then. Importing a file with the old name in it adds those readings as another scale, as it does in the terminal app.

The app keeps a list of every rename, in backups too. It has two uses. If someone uses two scales on the same day, the list keeps the same one in use for macros after a rename. If another tab was open before a rename, what's typed there still goes to the right scale.

The numbers match the terminal app's, but it lists the measurements that have nothing logged in one line instead of a row each.

`src/measured.ts` works out the measurements, ratios and sizes, and `src/sizes.ts` has the size charts. The terminal app's `sizes.py` says where each chart was published. `src/compare.ts` compares the scales, `src/scales.ts` has what renaming one changes, and `src/Body.svelte` is the page.

## Working out a past week

This page is linked from "Logged days". It works out the target for one week from a past date, as if someone had asked that day, and saves it if they accept. It uses only what was logged by then, with the goal, rate and floor in settings now. Like the terminal app's `trendline targets --from`, it needs food on each of the 28 days before and a weigh-in that day or the day before. Without a first guess at TDEE, the wait for targets has to be over by then too, which the terminal app doesn't ask for.

With the target, it says what else was true by then: the TDEE it came from, their goals as weights, and any break they were on, had planned or were due.

A saved past week can change other things, as it does in the terminal app. It can end the week before it early, replace one that starts in the same seven days, or become this week's target. The next target can also change, because it can only move by 150 kcal a week. The page lists everything that would change before they accept.

`src/earlier.ts` does this, and `src/EarlierWeek.svelte` is the page.

## Importing and exporting

The import page reads these files:

- the `.xlsx` file from MacroFactor's More > Data Management > Data Export > Granular Export
- the CSV files from "Export Daily Nutrition" and "Export Biometrics", in cronometer.com's Settings > Account > Account Data > Export Data
- the CSV file that the terminal app's `trendline export history.csv` writes
- a CSV file made from [the terminal app's template](https://github.com/damwaingames/trendline-tui#csv-template)

It goes by what's in a file, not its name. It takes weight, calories, protein, fat, carbs, fibre, body fat and 19 measurements. It fills in what's missing, and asks before it replaces anything. Before 0.7.0 it only kept weights and calories, so importing the same file again adds the rest. If someone chooses a backup there, or one of these files under "Restore a backup", the app says which page it's for. It keeps every decimal, so both trendline apps work from the same numbers. The app only shows whole calories, except in the box for changing them.

In a trendline CSV file, it refuses a column it doesn't know. It skips the ones that the terminal app works out from the others, such as `waist_to_hip_ratio`.

Body fat has to say where it came from, as readings from a DEXA, a scale and an estimate can be a long way apart. If the file doesn't say, the app asks. It asks about one stretch of dates at a time, in case the scale changed. A day can have one reading from each source.

From MacroFactor, it reads the "Calories & Macros", "Micronutrients", "Scale Weight", "Measurements" and "Body Metrics" sheets, and any one of them is enough. From "Micronutrients" it only takes fibre and the macros. It never reads MacroFactor's trend or expenditure. Weights can be in kg or lb, and measurements in cm or in, but calories have to be in kcal. It can't read a Quick Export.

In "Body Metrics", people can fill in a bust and a chest. Then the bust is saved as `chest_cm` and the chest as `underbust_cm`. If there's never a bust, the chest is saved as `chest_cm`. That sheet's body fat is an estimate made by eye, and the app asks before it adds any. The terminal app does the same.

From Cronometer, food comes from the daily nutrition file, and weight, body fat and sizes from the biometrics file. People import them one at a time, in any order. In the daily file, it only reads `Date`, `Energy (kcal)`, `Protein (g)`, `Fat (g)`, `Carbs (g)` and `Fiber (g)`. If there's a row for each meal, it only uses the ones called "Total". It ignores `Completed`, as many people may never use it. In the biometrics file, it reads "Weight", "Body Fat" and sizes such as "Waist Size", and treats a bust and a chest as it does for MacroFactor. If a day has more than one of something, it keeps the earliest, or the first in the file if there are no times, and says how many it left out. Cronometer doesn't say which side an arm or leg is, so the app asks. For Cronometer's other files, such as `servings.csv`, it names the two to export instead. All this comes from other projects that read these files. Nobody has tried a real one here yet.

Some of the food from MacroFactor and Cronometer is left out, and the page says which before anything is imported:

- Any from the day of the export onwards, as that day may not have been over and later days are only planned. If the app can't tell which day that was, or it's after today, it leaves out food from today onwards instead. The page names the first day it leaves out, so people can log that day's calories themselves if it was over.
- Any of 0 on a day with no calories, as that could be a day that wasn't logged.

MacroFactor puts the time of the export in the file's name, like `MacroFactor-20261219091755.xlsx`, unless someone changes it. The name doesn't say which time zone it uses. If it isn't local time, the day left out could be one off, so an unfinished day could be imported or a finished one left out. For Cronometer, the app uses the day the file was last changed. Editing the file, or some ways of copying it, can make that later than the export, and then an unfinished day could be imported.

Everything else on those days is kept, but anything other than food that's more than two days ahead is refused, along with the whole file.

"Export as CSV" on the backup page writes `trendline-<date>.csv` with the same columns as the terminal app's `trendline export`, and one row for each logged day. A day with more than one body fat reading has a row for each. `trendline import` reads it. Either app can import what the other exports without anything changing.

### Breaks in a CSV file

If someone has any breaks, the file has one more column at the end, `break_until`. On the row for a break's first day, it has the last day. People can add it to the template by hand too:

```csv
date,weight_kg,kcal,break_until
2026-01-05,74.6,2210,2026-01-18
2026-02-02,,,2026-02-15
```

That's a break from 5 to 18 January, and another from 2 to 15 February. The first day has a row even if nothing was logged then. A row with only a break on it can be in the future, and doesn't count as a logged day.

Version 0.6.0 and older of the terminal app refuse a file with this column, so it's only there if there are breaks. The backup page says so.

Importing a break does what adding it by hand does. Accepted weeks stay as they are, and if someone's on the break now, the main screen has a new target to accept. It never changes or removes a break that's here. The page says which breaks it adds, and leaves out any that:

- overlap one that's here, unless they're the same
- have the same dates as a time they've said wasn't a break, or as a break they've removed or moved

They can still add or change breaks by hand. If a break in the file ends before it starts, or overlaps another in the file, nothing is imported.

People on a medically supervised diet can import and export breaks, but they don't show or change anything until the box is unticked.

### The code for files

`src/history.ts` works out which app a file is from, and picks what reads it. `src/rows.ts` has the rules for rows, and refuses a file if anything in them is wrong. `src/csv.ts` turns the text of any CSV file into numbered rows, and writes the one for the terminal app. `src/cronometer.ts` turns Cronometer's CSV files into tables for them. `src/macrofactor.ts` reads MacroFactor's file with them, using `src/spreadsheet.ts` and `src/zip.ts` to open it. `src/unfinished.ts` leaves out the food that may not be a whole day's. `src/sources.ts` adds what people answer about the body fat and sizes in a file. `src/merge.ts` works out what would change, and `src/file-breaks.ts` does that for breaks. `src/Import.svelte` is the import page.

## What trendline would have said

This page is linked from "Logged days" and from the message after an import. It works out the target for each finished week from only what was logged by that morning, and puts it next to what they ate. Before it shows any, people say what goal, rate and floor they had and when those changed. Nothing on it is saved, and it doesn't change real targets. It leaves out day types and the breaks people have planned. To save a week, use "Work out a past week" instead.

The numbers match `trendline targets --from` in the terminal app, run in order, with these differences:

- `--from` needs food on each of the 28 days before a week. This page starts after three weeks of weight and food. The main screen does too without a first guess, unless they reach eight weeks of food sooner. After that, a week needs some food in the week before it, and a weigh-in then or that morning. An extra week at the start can change the ones just after it, as a target can only move by 150 kcal a week.
- It never uses a first guess at TDEE, as someone could base one on what they've learned since. `--from` uses one if height, age, activity and formula are set, for weeks before there were eight weeks of food.
- A break is a stretch with the goal "Stay about the same", which gives the same targets.
- A medically supervised stretch has no targets. The terminal app doesn't have those.

`src/past.ts` does this, and `src/Past.svelte` is the page.

## Backup files

A backup is a JSON file with the settings, every logged day, every accepted weekly target, the day types and breaks, the times they've said weren't breaks, the scales that have been renamed, and what's on the main screen. Weights are in kg, measurements in cm and food in g, all with every decimal. It isn't encrypted.

`src/backup.ts` makes and checks them. To change what's in one, add 1 to `FORMAT` and keep reading the older formats. `tests/backup-1.json` to `tests/backup-10.json` are files in each format so far, and every later version has to be able to restore them. In format 2, a day can have part of a calorie. In format 3, it can also have macros, fibre, body fat and measurements. In format 4, the settings have a unit for measurements. In format 5, they also have goals and what macros are worked out with, and an accepted week can have its macros. In format 6, there are also day types, changed dates and breaks, and an accepted week can have the type of each day. In format 7, the settings also have a size system for each garment, and there's a list of renamed scales. In format 8, there's also what's on the main screen, in order. In format 9, there are also the times they've said weren't breaks. In format 10, the settings also have how someone's food labels count carbs, and an accepted week's macros can have that and the fibre that came off its carbs.

## The feedback file

This page is linked from settings, and nothing else in the app mentions it. It makes a short text file with scores for how well trendline predicted someone's next weigh-in, and their weight 4 weeks ahead. It has them for the settings trendline-core uses now, and with some of them a bit lower or higher. Scores from many people, compared in groups with similar results, could show which settings to change.

The app doesn't send it anywhere, and there's nowhere to send it yet. The page shows the whole file, and it's only saved if they press "Save the file".

It needs about four months of weighing in at least twice a week and logging food on at least half of days. Times when what they eat changes a lot don't count, and neither do times when a weigh-in is left out of the trend. The page says so if there isn't enough yet.

The file doesn't have their weights, calories, TDEE, dates, body fat or measurements in it. It does say roughly how many weeks they've logged, and how many days a week they usually weigh in and log food. From the scores, someone who knows how trendline works could also make a rough guess at whether they eat more on days they don't log, and maybe at their weight, if it varies more from day to day than most people's. Two files from the same person can be matched.

It's the same as the file from `trendline feedback` in the terminal app for the same entries, apart from the `version` line, which has `trendline-web` in it here. Only weight and calories count. A first guess at TDEE, breaks, targets and a medically supervised diet don't change it.

`src/feedback.ts` works it out, and `src/Feedback.svelte` is the page. It pauses between settings, so that years of entries don't freeze the page. If a new version of trendline-core has different settings, change `NOW` to match. A test checks that.

## Updates and offline use

`offline/worker.ts` is the service worker. It saves every file from one build and serves only those, so a page never mixes two versions. When there's a new build, the browser saves it in the background. The app moves to it the next time it's opened or out of sight, but not while someone is typing, saving, restoring, importing, reading a feedback file they've made or has a dialog open in any tab.

### Turn the service worker off

If a broken one ever goes out:

1. Set `OFFLINE` to `false` in `offline/switch.ts`, and merge that to `main`.
2. Once it's deployed, open the site and reload it. The footer and entries should be there, and your browser's developer tools should list no service worker for the site.

That build puts a different worker at `/sw.js`. It takes over from the broken one, deletes the files that one saved and removes itself. It doesn't touch anyone's entries. Browsers look for it when someone opens the site, so each person gets it on their next visit, and may have to reload once. Don't delete `sw.js` instead, as browsers can keep using the one they have.

Leave it off until the worker is fixed, then set `OFFLINE` back to `true`. `tests/offline.test.ts` tests this with a working worker and with one that answers everything with an error.

## Licence

[AGPL-3.0](LICENSE)
