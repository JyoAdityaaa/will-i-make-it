#!/usr/bin/env python3
"""Turns the downloaded open data into the small files the three sites publish.

Usage: python3 tools/make-real-data.py <folder>

The folder holds what tools/get-real-data.sh downloads:
  trains/DATE.parquet   one day of train runs (pjay-in/indian-railways-delays, CC BY 4.0)
  buses/DATE.csv.gz     one day of bus times from GPS (reclaimchennai/apsrtc, ODbL)
  gtfs/*.txt            the APSRTC timetable (reclaimchennai/apsrtc, ODbL)
  stations.json         station names and places (datameet/railways)

It writes sites/railway/data/CODE.json, sites/bus/data/CODE.json and sites/main/places.json.
A record that looks wrong is left out. Nothing is ever filled in.
"""
import collections
import csv
import datetime as dt
import glob
import gzip
import json
import math
import os
import re
import statistics
import sys

import pyarrow.parquet as pq

SRC = sys.argv[1]
ROOT = os.path.join(os.path.dirname(os.path.abspath(__file__)), "..")
RECENT_DAYS = 30          # train days kept, besides the days that have bus records
NEAR_KM = 6               # a bus stop this near the station can be used to change
FAR_KM = 8                # a bus must go at least this far from the station
SAME_TIME = 10            # minutes a listed time may have moved and still be the same service
BUS_LATE = (-30, 180)     # minutes; a GPS time outside this belongs to another trip
CITY = {"City Ordinary", "Metro Express", "Green Metro Ac", "Metro Luxury A/C", "Parking", "Y"}
TRAIN_CREDIT = "pjay-in/indian-railways-delays on Hugging Face, CC BY 4.0, collected from NTES. Unofficial."
BUS_CREDIT = "APSRTC open data by reclaim.city, ODbL 1.0. Unofficial."


def km(a, b):
    return math.hypot((a[0] - b[0]) * 111, (a[1] - b[1]) * 111 * math.cos(math.radians(a[0])))


def plain(stamp):
    return stamp.replace(tzinfo=None)


def hhmm(minutes):
    return f"{minutes // 60:02d}:{minutes % 60:02d}"


def since(day, moment):
    """Minutes from midnight of `day`, or None when a past-runs time can't say it."""
    minutes = int((moment - dt.datetime.combine(day, dt.time())).total_seconds() // 60)
    if -60 <= minutes < 0:
        return 0    # early, just before midnight
    return minutes if 0 <= minutes < 48 * 60 else None


def tidy(name):
    name = re.sub(r"\s+", " ", name.replace("_", " ")).strip().title()
    name = re.sub(r"\bJn\b\.?", "Junction", name)
    return re.sub(r"\bRd\b\.?", "Road", name)


# Names people use now, where the station list has an old or odd spelling.
NAMES = {"SBC": "KSR Bengaluru (Bangalore City)", "BNC": "Bengaluru Cantonment", "YPR": "Yesvantpur Junction (Bengaluru)",
         "VSKP": "Visakhapatnam Junction", "HX": "Kadapa Junction", "RJP": "Rajampet", "HWH": "Howrah Junction (Kolkata)",
         "MAS": "Chennai Central", "TPTY": "Tirupati", "KHT": "Srikalahasti", "ARK": "Araku", "RJY": "Rajahmundry",
         "PGTN": "Palakkad Town", "TVC": "Thiruvananthapuram Central", "NZM": "Hazrat Nizamuddin (Delhi)",
         "LTT": "Lokmanya Tilak Terminus (Mumbai)", "CSMT": "Mumbai CSMT", "BAY": "Ballari Junction", "MYS": "Mysuru Junction",
         "UBL": "Hubballi Junction", "SC": "Secunderabad Junction (Hyderabad)", "KCG": "Kacheguda (Hyderabad)",
         "CHZ": "Charlapalli (Hyderabad)", "LPI": "Lingampalli (Hyderabad)"}
PLACE_NAMES = {"sri kala hasthi": "Srikalahasti"}


# Stations and stops ----------------------------------------------------------------------
stations = {}
for feature in json.load(open(f"{SRC}/stations.json", encoding="utf-8"))["features"]:
    if feature["geometry"] and feature["properties"]["name"]:
        lon, lat = feature["geometry"]["coordinates"][:2]
        code = feature["properties"]["code"]
        stations[code] = (NAMES.get(code) or tidy(feature["properties"]["name"]), (lat, lon))

# Short forms in train names, such as "GNT KCG EXP". Station codes become station names.
WORDS = {"EXP": "Express", "EX": "Express", "EXPRES": "Express", "SF": "Superfast", "SPL": "Special", "PASS": "Passenger",
         "PAS": "Passenger", "PGRSP": "Passenger Special", "SUP": "Superfast", "SMVB": "Bengaluru SMVT", "DMU": "DMU", "MEMU": "MEMU", "AC": "AC", "AP": "AP",
         "TOD": "Special", "BI": "Bi", "RAIL": "Rail", "MAIL": "Mail", "S": "S", "F": "F"}


def train_name(name):
    def full(match):
        word = match[0].upper()
        if word in WORDS:
            return WORDS[word]
        if len(word) <= 5 and word in stations:
            short = re.sub(r" \(.*\)| Junction| City| Central$", "", stations[word][0])
            return "Bengaluru" if word == "SBC" else short
        return match[0].title()
    return re.sub(r"\s+", " ", re.sub(r"[A-Za-z]+", full, name.replace("_", " "))).strip()


def bus_kind(name):
    name = re.sub(r"\(.*\)", "", tidy(name)).strip()
    name = re.sub(r"\bAc\b", "AC", name)
    return {"Pkg Sup Lux": "Super Luxury", "Ultra Deluxe-Ten": "Ultra Deluxe", "Other": "APSRTC"}.get(name, name)


stops = {r["stop_id"]: (tidy(r["stop_name"]), (float(r["stop_lat"]), float(r["stop_lon"])))
         for r in csv.DictReader(open(f"{SRC}/gtfs/stops.txt", encoding="utf-8"))}
kinds = {r["trip_id"]: r["trip_type"] for r in csv.DictReader(open(f"{SRC}/gtfs/trips.txt", encoding="utf-8"))}
trips = collections.defaultdict(list)
for r in csv.DictReader(open(f"{SRC}/gtfs/stop_times.txt", encoding="utf-8")):
    if kinds[r["trip_id"]] not in CITY:
        clock = r["departure_time"] or r["arrival_time"]   # a few stops have no listed time
        minutes = int(clock[:-6]) * 60 + int(clock[-5:-3]) if clock else None
        trips[r["trip_id"]].append((int(r["stop_sequence"]), r["stop_id"], minutes))
for calls in trips.values():
    calls.sort()

# Trains ------------------------------------------------------------------------------------
files = sorted(glob.glob(f"{SRC}/trains/*.parquet"))
bus_days = {dt.date.fromisoformat(os.path.basename(f)[:10]) for f in glob.glob(f"{SRC}/buses/*.csv.gz")}
last = dt.date.fromisoformat(os.path.basename(files[-1])[:10])
first_recent = last - dt.timedelta(days=RECENT_DAYS)

grid = collections.defaultdict(list)
for stop, (_, at) in stops.items():
    grid[(int(at[0] * 10), int(at[1] * 10))].append(stop)


def stops_near(at):
    cells = [(int(at[0] * 10) + i, int(at[1] * 10) + j) for i in (-1, 0, 1) for j in (-1, 0, 1)]
    found = {s: km(at, stops[s][1]) for c in cells for s in grid[c]}
    return {s: d for s, d in found.items() if d <= NEAR_KM}


near = {code: found for code, (_, at) in stations.items() if (found := stops_near(at))}

columns = ["train_number", "train_name", "start_date", "status", "seq", "station_code",
           "scheduled_arrival", "scheduled_departure", "actual_arrival", "arrival_reported"]
arrivals = collections.defaultdict(lambda: collections.defaultdict(list))
line = {}      # train -> its latest list of calls, for the stations before the change
names = {}
speeds = collections.defaultdict(list)
for file in files:
    day = dt.date.fromisoformat(os.path.basename(file)[:10])
    if day < first_recent and not any(abs((day - d).days) <= 3 for d in bus_days):
        continue
    table = pq.read_table(file, columns=columns)
    runs = collections.defaultdict(list)
    for row in zip(*[table.column(c).to_pylist() for c in columns]):
        runs[(row[0], row[2])].append(row)
    for (train, start), calls in runs.items():
        calls.sort(key=lambda c: c[4])
        if not any(c[5] in near for c in calls):
            continue
        names[train] = calls[0][1]
        timed = [(c[5], plain(c[7] or c[6])) for c in calls if c[7] or c[6]]
        line[train] = timed
        for (a, ta), (b, tb) in zip(timed, timed[1:]):
            hours = (tb - ta).total_seconds() / 3600
            if a in stations and b in stations and hours > 0:
                speed = km(stations[a][1], stations[b][1]) / max(hours, 1 / 12)
                speeds[a].append(speed)
                speeds[b].append(speed)
        for c in calls:
            code, planned, actual = c[5], c[6], c[8]
            if code not in near or not planned:
                continue
            planned = plain(planned)
            if c[3] == "cancelled":
                real = "cancelled"
            elif actual and c[9]:
                minutes = since(planned.date(), plain(actual))
                if minutes is None:
                    continue
                real = hhmm(minutes)
            else:
                continue
            arrivals[code][train].append((planned, real))

# A station placed wrongly on the map would send people to the wrong bus stand.
misplaced = {c for c, v in speeds.items() if statistics.median(v) > 130}

# Buses ---------------------------------------------------------------------------------------
wanted = collections.defaultdict(dict)   # station -> trip -> (km, stop, position)
around = collections.defaultdict(list)   # stop -> the stations near it
for code, found in near.items():
    if code not in misplaced and len(arrivals[code]) >= 3:
        for stop, distance in found.items():
            around[stop].append((code, distance))
for trip, calls in trips.items():
    for i, (_, stop, minutes) in enumerate(calls[:-1]):
        if minutes is None:
            continue
        for code, distance in around[stop]:
            if trip not in wanted[code] or distance < wanted[code][trip][0]:
                wanted[code][trip] = (distance, stop, i)

needed = {(trip, stop) for found in wanted.values() for trip, (_, stop, _) in found.items()}
left = collections.defaultdict(dict)
for file in sorted(glob.glob(f"{SRC}/buses/*.csv.gz")):
    for r in csv.DictReader(gzip.open(file, "rt", encoding="utf-8")):
        key = (r["service"], r["place_id"])
        if key not in needed or not r["dep"] or not r["sched"]:
            continue
        planned = dt.datetime.fromisoformat(r["sched"][:19])
        real = dt.datetime.fromisoformat(r["dep"][:19])
        if BUS_LATE[0] <= (real - planned).total_seconds() / 60 <= BUS_LATE[1]:
            minutes = since(planned.date(), real)
            if minutes is not None:
                left[key][planned.date().isoformat()] = (planned.hour * 60 + planned.minute, hhmm(minutes))

use = collections.Counter(s for calls in trips.values() for _, s, _ in calls)
ends = {calls[-1][1] for calls in trips.values()}


# One name per place. Stops with the same name count as one place when they are close.
place_of = {}
places = []
by_name = collections.defaultdict(list)
for stop in sorted(use, key=lambda s: -use[s]):
    name, at = stops[stop]
    name = re.sub(r"[ -]+(T|Mrk|Bs|Bus Stand|Busstand|Bus Station)$", "", name)
    name = PLACE_NAMES.get(name.lower(), name)
    for index in by_name[name.lower()]:
        if km(places[index][1], at) < 6:
            place_of[stop] = index
            break
    else:
        if use[stop] >= 4 or stop in ends:
            place_of[stop] = len(places)
            by_name[name.lower()].append(len(places))
            places.append([name, at])


def change_minutes(distance):
    """Ten minutes to get off and find the bus, then a walk, or an auto when it is far."""
    road = distance * 1.3
    return int(5 * math.ceil((10 + 13 * road if road <= 1.2 else 15 + 3 * road) / 5))


def gap(a, b):
    apart = abs(a - b) % 1440
    return min(apart, 1440 - apart)


for folder in ("railway", "bus"):
    os.makedirs(f"{ROOT}/sites/{folder}/data", exist_ok=True)
    for old in glob.glob(f"{ROOT}/sites/{folder}/data/*.json"):
        os.remove(old)


def write(path, data):
    with open(f"{ROOT}/sites/{path}", "w", encoding="utf-8", newline="\n") as out:
        json.dump(data, out, ensure_ascii=False, separators=(",", ":"))
        out.write("\n")


changes = {}
origins = collections.defaultdict(set)
reach = collections.defaultdict(dict)
for code in sorted(wanted):
    here = stations[code]
    trains = []
    for train, runs in arrivals[code].items():
        runs.sort()
        planned = runs[-1][0].hour * 60 + runs[-1][0].minute
        days = {p.date().isoformat(): real for p, real in runs if gap(p.hour * 60 + p.minute, planned) <= SAME_TIME}
        recent = [d for d in days if d >= first_recent.isoformat()]
        week = collections.Counter(dt.date.fromisoformat(d).isoweekday() for d in recent)
        before = []
        arrive = next((t for c, t in line[train] if c == code), None)
        for c, t in line[train]:
            if c == code:
                break
            if c in stations and arrive:
                before.append([c, int((arrive - t).total_seconds() // 60)])
        if len(recent) < 3 or not before:
            continue
        trains.append({"service": train, "name": train_name(names[train]), "scheduled": hhmm(planned),
                       "on": "".join(str(d) for d in sorted(week)), "from": before, "days": dict(sorted(days.items()))})
    buses = []
    local = {}
    for trip, (distance, stop, position) in wanted[code].items():
        planned = trips[trip][position][2] % 1440
        to = []
        for _, s, _ in trips[trip][position + 1:]:
            index = place_of.get(s)
            if index is not None and km(here[1], places[index][1]) >= FAR_KM:
                index = local.setdefault(index, len(local))
                if index not in to:
                    to.append(index)
        if not to:
            continue
        days = {d: real for d, (listed, real) in left[(trip, stop)].items() if gap(listed, planned) <= SAME_TIME}
        buses.append({"service": trip, "name": bus_kind(kinds[trip]), "scheduled": hhmm(planned), "stop": stops[stop][0],
                      "km": round(distance, 1), "change": change_minutes(distance), "to": to, "days": dict(sorted(days.items()))})
    if len(trains) < 3 or len(buses) < 10:
        continue
    trains.sort(key=lambda t: t["scheduled"])
    buses.sort(key=lambda b: b["scheduled"])
    changes[code] = len(changes)
    for t in trains:
        for c, _ in t["from"]:
            origins[c].add(code)
    counts = collections.Counter(index for b in buses for index in b["to"])
    for index, position in local.items():
        reach[index][code] = counts[position]
    about = {"version": 2, "sample": False, "place": code, "placeName": here[0], "updated": last.isoformat()}
    write(f"railway/data/{code}.json", {**about, "mode": "train", "event": "arrival", "source": TRAIN_CREDIT,
          "names": {c: stations[c][0] for train in trains for c, _ in train["from"]}, "services": trains})
    write(f"bus/data/{code}.json", {**about, "mode": "bus", "event": "departure", "source": BUS_CREDIT,
          "places": [index for index in local], "services": buses})

kept = [index for index in range(len(places)) if reach.get(index)]
repeated = collections.Counter(places[i][0] for i in kept)
new = {index: i for i, index in enumerate(kept)}
listed = []
for index in kept:
    name, at = places[index]
    if repeated[name] > 1:
        nearest = stations[min(changes, key=lambda c: km(stations[c][1], at))][0]
        if not nearest.lower().startswith(name.lower()):
            name += f" (near {nearest})"
    listed.append([name, round(at[0], 3), round(at[1], 3), {str(changes[c]): n for c, n in reach[index].items()}])
for code in changes:
    path = f"{ROOT}/sites/bus/data/{code}.json"
    data = json.load(open(path, encoding="utf-8"))
    data["places"] = [listed[new[index]][0] for index in data["places"]]
    write(f"bus/data/{code}.json", data)
write("main/places.json", {
    "updated": last.isoformat(), "busDays": sorted(d.isoformat() for d in bus_days),
    "changes": [[code, stations[code][0], *[round(x, 3) for x in stations[code][1]]] for code in changes],
    "stations": [[code, stations[code][0], sorted(changes[c] for c in origins[code])] for code in sorted(origins)],
    "destinations": listed,
})
for folder in ("railway", "bus"):
    write(f"{folder}/data/stations.json", [[code, stations[code][0]] for code in changes])
print(f"{len(changes)} change stations, {len(origins)} starting stations, {len(listed)} bus destinations")
print("left out as misplaced on the map:", len(misplaced))
