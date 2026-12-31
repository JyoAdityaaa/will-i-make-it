# Where the data comes from

The files in `sites/railway/data`, `sites/bus/data` and `sites/main/places.json` are made from
open data by `tools/make-real-data.py`. They are unofficial. They are not live. Check official
times before you travel.

| Data | Source | Licence |
| --- | --- | --- |
| Train arrivals, day by day | [pjay-in/indian-railways-delays](https://huggingface.co/datasets/pjay-in/indian-railways-delays) on Hugging Face, collected from NTES | CC BY 4.0 |
| APSRTC timetable, stops and GPS leaving times (3 to 10 Nov 2026) | [reclaimchennai/apsrtc](https://github.com/reclaimchennai/apsrtc), credit [reclaim.city](https://reclaim.city) | ODbL 1.0 |
| Station names and places | [datameet/railways](https://github.com/datameet/railways) | See that repository |

What was changed: only trains and buses that meet near a station are kept, names are tidied,
and times are turned into one small file per station.

The files in `sites/bus/data`, and the bus parts of `sites/main/places.json`, are a derived
database and are offered under the [Open Database License 1.0](https://opendatacommons.org/licenses/odbl/1-0/).
The files in `sites/railway/data` are offered under
[CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). The code is Apache 2.0.

This project is not run by, or connected to, Indian Railways or APSRTC.
