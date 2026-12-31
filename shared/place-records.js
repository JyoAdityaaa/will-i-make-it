// The records of a partner site: one file per station, read only when it is asked for.
import { findPlaces } from "./places.js";

export class PlaceRecords {
  /** `stations` is data/stations.json, [[code, name]]. `readJson` reads one file by name. */
  constructor(stations, readJson) {
    this.stations = stations.map(([code, name]) => ({ code, name }));
    this.readJson = readJson;
    this.files = new Map();
  }

  /** The reader for files next to `base`. */
  static reader(base) {
    return async (name) => {
      const response = await fetch(new URL(`data/${name}.json`, base));
      if (!response.ok) throw new Error(`${name} answered ${response.status}.`);
      return response.json();
    };
  }

  static async load(base) {
    const readJson = PlaceRecords.reader(base);
    return new PlaceRecords(await readJson("stations"), readJson);
  }

  search(typed, limit) {
    return findPlaces(this.stations, typed, { limit });
  }

  /** The station a code or a typed name means, or undefined. */
  find(asked = "") {
    return this.stations.find(({ code }) => code === asked.trim().toUpperCase()) || this.search(asked, 1)[0];
  }

  /** The records at one station. Returns { ok: true, station, file } or a reason. */
  async at(asked) {
    const station = this.find(asked);
    if (!station) return { ok: false, reason: `No records for a station called "${asked}". Only stations in and near Andhra Pradesh with onward buses are covered.` };
    try {
      if (!this.files.has(station.code)) this.files.set(station.code, await this.readJson(station.code));
    } catch {
      return { ok: false, reason: "The records could not be read. Try again in a minute." };
    }
    return { ok: true, station, file: this.files.get(station.code) };
  }
}
