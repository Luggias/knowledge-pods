import { describe, expect, it } from "vitest";
import { handleProblem, identifierOf, nameProblem } from "./topic-name.ts";

describe("identifierOf", () => {
  it("spells out umlauts, also typed as a letter and its dots", () => {
    expect(identifierOf("Größe Übung")).toBe("groesse-uebung");
    expect(identifierOf("Grösse")).toBe("groesse");
  });
  it("drops accents and makes everything else a hyphen", () => {
    expect(identifierOf("Café & Crème!")).toBe("cafe-creme");
  });
  it("starts with a letter and keeps at most 40", () => {
    expect(identifierOf("2026 Plans")).toBe("plans");
    expect(identifierOf("a".repeat(50))).toHaveLength(40);
    expect(identifierOf("123")).toBe("");
  });
});

describe("nameProblem", () => {
  const existing = ["work", "food"];
  it("has none for an empty name or a new identifier", () => {
    expect(nameProblem("", existing)).toBeNull();
    expect(nameProblem("Travel", existing)).toBeNull();
  });
  it("names a name without a letter, private and one that exists", () => {
    expect(nameProblem("42", existing)).toBe(
      "Use the letters a to z, starting with one",
    );
    expect(nameProblem("Олег", existing)).toBe(
      "Use the letters a to z, starting with one",
    );
    expect(nameProblem("Private", existing)).toBe(
      "private is kept for memories no one reads",
    );
    expect(nameProblem("Work", existing)).toBe("work exists already");
  });
});

describe("handleProblem", () => {
  const taken = ["lea", "richard"];
  it("has none for an empty handle or one that is free", () => {
    expect(handleProblem("", taken)).toBeNull();
    expect(handleProblem("@Jonas Müller", taken)).toBeNull();
    expect(identifierOf("@Jonas Müller")).toBe("jonas-mueller");
  });
  it("names a handle without a letter, private and one that is taken", () => {
    expect(handleProblem("@ 42", taken)).toBe(
      "Use the letters a to z, starting with one",
    );
    expect(handleProblem("Олег", taken)).toBe(
      "Use the letters a to z, starting with one",
    );
    expect(handleProblem("Private", taken)).toBe("private cannot be a handle");
    expect(handleProblem("@Lea", taken)).toBe("lea is taken already");
  });
});
