#!/bin/sh
# Downloads the open data that tools/make-real-data.py reads.
# Usage: sh tools/get-real-data.sh <folder> [first train day, such as 2026-11-01]
# A file that is already there is not downloaded again, so a daily run asks for one new day.
set -eu
folder=$1
first=${2:-$(date -u -d "60 days ago" +%F)}
trains=https://huggingface.co/datasets/pjay-in/indian-railways-delays/resolve/main/data
buses=https://raw.githubusercontent.com/reclaimchennai/apsrtc/main/data
mkdir -p "$folder/trains" "$folder/buses" "$folder/gtfs"

get() {
  [ -s "$2" ] && return 0
  if curl -sSfL --retry 2 -o "$2.part" "$1"; then mv "$2.part" "$2"; else rm -f "$2.part"; echo "missing: $1"; fi
}

day=$first
while [ "$(date -u -d "$day" +%s)" -lt "$(date -u -d "$(date -u +%F)" +%s)" ]; do
  get "$trains/$(date -u -d "$day" +%Y/%m)/$day.parquet" "$folder/trains/$day.parquet"
  day=$(date -u -d "$day + 1 day" +%F)
done
for day in 03 04 05 06 07 08 09 10; do
  get "$buses/punctuality/2026-11-$day.csv.gz" "$folder/buses/2026-11-$day.csv.gz"
done
get "$buses/apsrtc-gtfs.zip" "$folder/gtfs.zip"
unzip -oq "$folder/gtfs.zip" -d "$folder/gtfs"
get https://raw.githubusercontent.com/datameet/railways/master/stations.json "$folder/stations.json"
