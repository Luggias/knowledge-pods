import { describe, expect, it } from "vitest";
import { density, dots, onTrack } from "./density.js";

// The points a curve is drawn at, 0 to 1 in steps of 0.001.
const grid = Array.from({ length: 1001 }, (_, i) => i / 1000);
const at = (values: number[], x: number) => density(values, [x])[0] ?? NaN;
// The area from 0 to 1, by the trapezoid rule.
const area = (values: number[]) => {
  const ys = density(values, grid);
  return ys.reduce(
    (sum, y, i) => sum + (i === 0 ? 0 : (y + (ys[i - 1] ?? 0)) / 2000),
    0,
  );
};

describe("density", () => {
  it("is zero everywhere without items", () => {
    expect(density([], [0, 0.5, 1])).toEqual([0, 0, 0]);
  });

  it("peaks at a single item and falls off alike on both sides", () => {
    const one = [0.5];
    expect(at(one, 0.5)).toBeGreaterThan(at(one, 0.45));
    expect(at(one, 0.4)).toBeCloseTo(at(one, 0.6), 10);
  });

  it("keeps every item between 0 and 1, also one at the edge", () => {
    expect(area([0.98, 0.99, 0.95, 0.9])).toBeCloseTo(1, 2);
    expect(area([0.02])).toBeCloseTo(1, 2);
  });

  it("has a width also when all items are equal", () => {
    const same = [0.9, 0.9, 0.9, 0.9];
    expect(Number.isFinite(at(same, 0.9))).toBe(true);
    expect(at(same, 0.93)).toBeGreaterThan(0);
  });

  it("shows two groups as two hills, not as one bell", () => {
    const two = [0.3, 0.31, 0.29, 0.3, 0.32, 0.9, 0.91, 0.89, 0.9, 0.88];
    expect(at(two, 0.6)).toBeLessThan(at(two, 0.3) / 4);
    expect(at(two, 0.6)).toBeLessThan(at(two, 0.9) / 4);
  });
});

describe("dots", () => {
  it("stacks memories of one percent on each other", () => {
    const stacked = dots([0.9, 0.9, 0.6], 0.7);
    expect(stacked.map((d) => d.up)).toEqual([0, 1, 0]);
    expect(stacked.map((d) => d.under)).toEqual([false, false, true]);
  });

  it("stacks what lies beyond the slider's ends where it is drawn, at the end", () => {
    const top = dots([0.96, 0.98, 1, 0.95], 0.7);
    expect(top.every((d) => d.left === onTrack(0.95))).toBe(true);
    expect(top.map((d) => d.up)).toEqual([0, 1, 2, 3]);
  });

  it("gives a stack its full height of levels, however many meet", () => {
    // A model says 0.9 more often than anything else.
    const many = dots(
      Array.from({ length: 20 }, () => 0.9),
      0.7,
    );
    expect(Math.max(...many.map((d) => d.up))).toBe(19);
  });
});
