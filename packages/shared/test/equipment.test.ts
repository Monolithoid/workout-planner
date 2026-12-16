import { describe, expect, it } from "vitest";
import { equipmentSchema, feasibleSideLoads } from "../src/index";

describe("feasibleSideLoads", () => {
  it("uses plates in pairs, one of each pair per side", () => {
    expect(feasibleSideLoads([{ kg: 5, count: 4 }, { kg: 2, count: 2 }])).toEqual([0, 2, 5, 7, 10, 12]);
  });
  it("ignores a single odd plate", () => {
    expect(feasibleSideLoads([{ kg: 5, count: 3 }])).toEqual([0, 5]);
  });
  it("handles fractional plates without float drift", () => {
    expect(feasibleSideLoads([{ kg: 0.5, count: 4 }, { kg: 1.25, count: 2 }])).toEqual([0, 0.5, 1, 1.25, 1.75, 2.25]);
  });
  it("is just zero without plates", () => {
    expect(feasibleSideLoads([])).toEqual([0]);
  });
  it("tops out at half of the total plate weight", () => {
    const plates = [{ kg: 10, count: 2 }, { kg: 5, count: 4 }, { kg: 1, count: 4 }];
    expect(feasibleSideLoads(plates).at(-1)).toBe(10 + 10 + 2);
  });
});

describe("equipmentSchema", () => {
  it("accepts a plain home", () => {
    const r = equipmentSchema.safeParse({ barKg: 7, plates: [{ kg: 5, count: 4 }], items: [{ name: "Bench", category: "bench_support", quantity: 1 }] });
    expect(r.success).toBe(true);
  });
  it("rejects an unknown category and a zero quantity", () => {
    expect(equipmentSchema.safeParse({ plates: [], items: [{ name: "x", category: "magic", quantity: 1 }] }).success).toBe(false);
    expect(equipmentSchema.safeParse({ plates: [], items: [{ name: "x", category: "other", quantity: 0 }] }).success).toBe(false);
  });
});
