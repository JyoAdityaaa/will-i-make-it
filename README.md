# Will I Make That Bus?

Tells you, while you are still planning, whether you will catch your bus after your train. Type
any start and destination. It replays the trip on real past days and counts how often you would
have caught the bus. If the trip is risky, it finds a safer one.

**The times are real past records from open data, not live times.** They are unofficial. See
[DATA.md](DATA.md) for sources and licences.

It covers trips of one direct train, then one direct APSRTC bus: trains from 2,042 stations to
385 stations in and near Andhra Pradesh, and buses from there to 7,734 places.

## The three sites

| Site | Agents | What it does |
| --- | --- | --- |
| `sites/main` | `trip_guide`, `trip_checker` | The trip form, the answer and the chat |
| `sites/railway` (Rail Records) | `rail_records` | When trains really arrived at a station |
| `sites/bus` (Bus Records) | `bus_desk` | Bus times near a station, real leaving times and an optional practice seat hold |

Each site needs its own address (origin). The main site asks before it contacts a partner. Its
page then reads one small file per partner, for one station, and counts the days in plain code.
The agents see only the counts.

After the answer, a visitor can also try a practice seat hold. It happens in the bus site's own
window and is kept in that browser. No real seat is kept. A name typed there never reaches the
chat, the AI or the main site.

## Run it (Node 22 or later)

    npm run build && npm run serve

Then open http://127.0.0.1:8090/. The form needs no AI key. The chat needs your own.

    npm test                                      # build, then the unit tests
    npm run check-data                            # check the format of every record file
    npm install && node tests/browser.mjs shots   # the full trip in Chrome, with screenshots
    node tools/try-trips.mjs "Guntur > Srisailam" "Vijayawada > Tirumala > 16:30 > last"

The last one answers real trips from the files on your computer, with no web request.

## Refresh the records

Needs Python 3 with `pyarrow`.

    sh tools/get-real-data.sh ../open-data
    python3 tools/make-real-data.py ../open-data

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

## How the answer is made

For each past day with a record of the train, the real arrival time plus the time to change is
compared with the time the bus left. A cancelled train counts as missed.

Real bus leaving times are known only for 3 to 10 November 2026. On other days the page uses the
bus's usual leaving time if it was recorded on at least 3 days, or else its timetable. The page
marks those days and says how many there are.

| Days caught | Answer |
| --- | --- |
| At least 9 of every 10 | Safe |
| 6 to 8 of every 10 | Risky |
| Fewer than 6 of every 10 | Don't plan on it |
| Fewer than 7 days of records | Not enough records |

## Shared code

- `shared/past-runs.js`: the record format and its checker, for any scheduled transport.
- `shared/replay.js`: counts the days caught, gives the verdict and finds a safer trip.
- `shared/places.js`: finds a place by how its name sounds, or despite a typing slip.
- `vendor/agentify-website`: the challenge organisers' runtime and build script, unchanged (Apache 2.0).
- `common/fonts`: Barlow (SIL Open Font License).
