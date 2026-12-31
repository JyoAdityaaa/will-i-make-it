// The railway demo's data. The page, the assistant and other sites all use this class.
import { summarise } from "../shared/past-runs.js";
import { clock } from "../shared/dates.js";

const DATA = new URL("../", import.meta.url);

export class RailRecords {
  constructor(services, pastRuns) {
    this.services = services;
    this.pastRuns = pastRuns;
  }

  static async load() {
    const read = async (name) => {
      const response = await fetch(new URL(name, DATA));
      if (!response.ok) throw new Error(`${name} answered ${response.status}.`);
      return response.json();
    };
    return new RailRecords(await read("services.json"), await read("past-runs.json"));
  }

  ids() {
    return this.services.services.map(({ service }) => service);
  }

  findTrains() {
    const { from, to, source, services } = this.services;
    return {
      sampleData: source,
      from,
      to,
      trains: services.map(({ service, name, departs, arrives }) =>
        ({ train: service, name, leaves: clock(departs), due: clock(arrives), runs: "every day" })),
    };
  }

  /** The recorded days of one train, for the page's table. */
  days(train) {
    return this.pastRuns.runs.filter((run) => run.service === train);
  }

  pastArrivals(train) {
    const { name } = this.services.services.find(({ service }) => service === train);
    const summary = summarise(this.pastRuns.runs, train);
    const warnings = ["Invented sample data, not real train times."];
    if (summary.cancelled) warnings.push(`Cancelled on ${summary.cancelled} of ${summary.days} recorded days.`);
    return { recordSet: train, name, place: this.services.to, ...summary, warnings };
  }
}
