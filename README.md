# trendline-web

A web app that works out your trend weight, TDEE (the calories you burn in a day) and weekly calorie targets from your own weigh-ins and food totals. It isn't ready to use yet: there's no backup, and an update could lose what you've logged.

What you log is only saved in your browser. It never asks for your sex or gender.

The calculations come from [trendline-core](https://github.com/damwaingames/trendline-core), which [the terminal app](https://github.com/damwaingames/trendline-tui) uses too.

## Work on the code

You need [pnpm](https://pnpm.io/installation) and Node 26.

```sh
git clone https://github.com/damwaingames/trendline-web
cd trendline-web
pnpm install
pnpm prek install
pnpm dev
```

`pnpm test` builds the site and tests it in Chromium, Firefox and WebKit. Run `pnpm playwright install` first to download them. WebKit only starts on some Linux distributions, but GitHub Actions runs all three on every push. To test in one, run `pnpm test --project chromium`.

`tests/people.json` has what [the terminal app](https://github.com/damwaingames/trendline-tui) shows made-up people each day for 16 weeks, and the tests check that this app shows them the same. To change the people, edit `scripts/people.py` and write the file again, which needs [uv](https://docs.astral.sh/uv/getting-started/installation/):

```sh
uv run --locked --script scripts/people.py
```

When the checks pass on `main`, GitHub Actions puts that build on <https://trendline.damwaingames.co.uk>.

`src/model.ts` is the only module that uses trendline-core. `package.json` only accepts patch updates to trendline-core (`~1.0.0`), because a new minor version can change people's numbers. To change what's saved, add a step to `upgrade` in `src/storage.ts`, so nobody loses what they have.

The page's content security policy, in `vite.config.ts`, blocks requests to other sites.

## Licence

[AGPL-3.0](LICENSE)
