# Will I Make That Bus?

Tells you, while you are still planning, whether you will catch your onward bus. It replays
your trip on past days and counts how often you would have caught it.

**All times here are invented demo data. Do not travel with them.**

## The three sites

| Site | Agents | What it does |
| --- | --- | --- |
| `sites/main` | `trip_guide`, `trip_checker` | The trip form, the answer and the chat |
| `sites/railway` | `rail_records` | Planned times and past arrivals |
| `sites/bus` | `bus_desk` | Bus times, past departures and an optional demo seat hold |

Each site needs its own address (origin). The main site asks before it contacts a partner.
Its page then reads the partner's `past-runs.json` and counts the days in plain code. The
agents see only the count.

After the answer, a visitor can also try a demo seat hold. It happens in the bus site's own
window and is kept in that browser. A name typed there never reaches the chat, the AI or the
main site.

## Run it (Node 22 or later)

    npm run build && npm run serve

Then open http://127.0.0.1:8090/. The form needs no AI key. The chat needs your own.

    npm test                                      # build, then the unit tests
    npm install && node tests/browser.mjs shots   # the full trip in Chrome, with screenshots

## Put it online

The three sites are three Cloudflare Workers with static files only, built from this one
repository. Each uses the build command `npm run build:live` and its own deploy command:

| Site | Worker name | Deploy command |
| --- | --- | --- |
| Main | `will-i-make-it` | `npx wrangler deploy -c hosting/main.jsonc` |
| Railway | `demo-railway-records` | `npx wrangler deploy -c hosting/railway.jsonc` |
| Bus | `demo-bus-stand` | `npx wrangler deploy -c hosting/bus.jsonc` |

Their addresses are in the `live` block of `sites.config.json`, because each site names the
others. If an address changes, change it there and push.

## Shared code

- `shared/past-runs.js`: the `past-runs.json` format and its checker, for any scheduled transport.
  Check your own file with `node tools/check-past-runs.mjs <file>`.
- `shared/replay.js`: counts the days caught, gives the verdict and finds a safer trip.
- `tools/make-sample-data.mjs`: writes the invented records.
- `vendor/agentify-website`: the challenge organisers' runtime and build script, unchanged (Apache 2.0).
- `common/fonts`: Barlow (SIL Open Font License).

## Verdicts

| Days caught out of the last 10 | Answer |
| --- | --- |
| 9 or 10 | Safe |
| 6 to 8 | Risky |
| 0 to 5 | Don't plan on it |
| Fewer than 7 days of records | Not enough records |

With 7 to 9 days of records, the same shares apply: 90% for Safe, 60% for Risky.
A cancelled train or bus counts as missed. A day with no record is left out.
