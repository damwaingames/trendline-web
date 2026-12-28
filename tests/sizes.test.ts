import { readFileSync } from "node:fs";
import { expect, test } from "@playwright/test";
import type { Garment, Logged } from "../src/records";
import { sizeOn } from "../src/sizes";

/** Lengths at, just under and just over every edge of each chart. See scripts/body.py. */
interface Case {
  garment: Garment;
  system: string;
  taken: Logged;
  /** What the terminal app says, or null if something it needs wasn't measured. */
  size: string | null;
}

const file = new URL("body.json", import.meta.url);
const { charts }: { charts: Case[] } = JSON.parse(readFileSync(file, "utf8"));

for (const chart of new Set(charts.map((one) => `${one.garment} ${one.system}`))) {
  test(`a size matches the terminal app's for ${chart}`, () => {
    const cases = charts.filter((one) => `${one.garment} ${one.system}` === chart);
    const ours = cases.map((one) => ({
      ...one,
      size: sizeOn(one.taken, one.garment, one.system),
    }));
    expect(ours).toEqual(cases);
  });
}
