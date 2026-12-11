// Steps 4 and 5 of the check of the classification (task 5.2;
// specification 1.4, "The classification"): the content cut into
// sentences, the comparison, and which run of sentences a fact covers.
import { describe, expect, it } from "vitest";
import { cover as coverRuns, normalise, sentences } from "./sentences.js";

const cut = (content: string) =>
  sentences(content).map(({ start, end }) => content.slice(start, end));

describe("sentences", () => {
  it("cuts after . ! or ? followed by white space or the end", () => {
    expect(cut("We ship today. Lea agrees! Is it late?")).toEqual([
      "We ship today.",
      "Lea agrees!",
      "Is it late?",
    ]);
  });

  it("does not cut inside a word or a number", () => {
    expect(cut("See v1.2.3 and kp.example.org now.")).toEqual([
      "See v1.2.3 and kp.example.org now.",
    ]);
  });

  it("lets a number or a single letter keep only a dot open, not ! or ?", () => {
    expect(cut("Is it 3? Yes. Did you mean A? No! We go.")).toEqual([
      "Is it 3?",
      "Yes.",
      "Did you mean A?",
      "No!",
      "We go.",
    ]);
  });

  it("cuts after a closing quote or bracket that follows the end sign", () => {
    expect(
      cut(
        'He said "stop." Then he left. (It was late.) She said \u201Cgo!\u201D Fine.',
      ),
    ).toEqual([
      'He said "stop."',
      "Then he left.",
      "(It was late.)",
      "She said \u201Cgo!\u201D",
      "Fine.",
    ]);
  });

  it("cuts after a contraction, whose last letter is no word of its own", () => {
    expect(cut("We can't. Lea agrees. It\u2019s late. Go.")).toEqual([
      "We can't.",
      "Lea agrees.",
      "It\u2019s late.",
      "Go.",
    ]);
    expect(cut("Lea won\u2019t.\nTom can.")).toHaveLength(2);
  });

  it("cuts after a year, or the end of a date, a time or a version", () => {
    expect(
      cut(
        "Ship by 2026-12-18. Typical. We meet at 14:00. And then 0.9.2. Paid in March 2026. Sam agrees.",
      ),
    ).toEqual([
      "Ship by 2026-12-18.",
      "Typical.",
      "We meet at 14:00.",
      "And then 0.9.2.",
      "Paid in March 2026.",
      "Sam agrees.",
    ]);
  });

  it("keeps a number of one or two digits on its own open", () => {
    expect(
      cut("Wir treffen uns am 12. Dezember 2026. Danach gehen wir."),
    ).toEqual(["Wir treffen uns am 12. Dezember 2026.", "Danach gehen wir."]);
    expect(cut("We ship version 12. Next we rest.")).toEqual([
      "We ship version 12. Next we rest.",
    ]);
  });

  it("keeps a number open after an opening German quote", () => {
    expect(cut("Am \u00BB5. Dezember\u00AB fahren wir.")).toHaveLength(1);
    expect(cut("Am \u201A5. Dezember\u2018 fahren wir.")).toHaveLength(1);
  });

  it("cuts after a date without a year, also inside a sentence (a limit)", () => {
    expect(cut("Ich arbeite ab 01.01. nicht mehr bei Acme.")).toEqual([
      "Ich arbeite ab 01.01.",
      "nicht mehr bei Acme.",
    ]);
  });

  it("cuts after any other word, a short one too", () => {
    expect(cut("We are in. Lea agrees.")).toEqual([
      "We are in.",
      "Lea agrees.",
    ]);
  });

  it.each([
    ["a number", "The release is on 5. Dezember planned."],
    ["a single letter", "We take option A. B is too slow."],
    ["z. B.", "Etwas wie z. B. ein Test hilft."],
    ["e.g.", "Use a tool, e.g. vitest, here."],
    ["d. h.", "Er kommt, d. h. sie bleibt."],
    ["an abbreviation of the list, in any case", "Ask Dr. Weber or Prof. Kim."],
    ["bzw.", "Montag bzw. Dienstag passt."],
  ])("does not cut after %s", (_, content) => {
    expect(cut(content)).toEqual([content]);
  });

  it("cuts at a line break after . ! ? or :", () => {
    expect(cut("We decided:\nLea leads\nthe frontend.\nDone")).toEqual([
      "We decided:",
      "Lea leads\nthe frontend.",
      "Done",
    ]);
  });

  it("cuts at a line break before an empty line", () => {
    expect(cut("First part\n\nSecond part")).toEqual([
      "First part",
      "Second part",
    ]);
  });

  it("cuts before a list marker, which belongs to its sentence", () => {
    expect(
      cut("Todo\n- buy milk\n* call Lea\n\u2022 pay rent\n1. book\n2) pack"),
    ).toEqual([
      "Todo",
      "- buy milk",
      "* call Lea",
      "\u2022 pay rent",
      "1. book",
      "2) pack",
    ]);
  });

  it.each([
    ["\\r\\n", "One.\r\nTwo"],
    ["\\r", "One.\rTwo"],
    ["U+0085", "One.\u0085Two"],
    ["U+2028", "One:\u2028Two"],
    ["U+2029", "One\u2029\u2029Two"],
  ])("knows %s as a line break", (_, content) => {
    expect(cut(content)).toHaveLength(2);
  });

  it("keeps a line break inside a sentence otherwise", () => {
    expect(cut("We ship\ntoday")).toEqual(["We ship\ntoday"]);
  });

  it("drops what is only white space", () => {
    expect(cut("  One.   \n\n  ")).toEqual(["One."]);
  });
});

describe("normalise", () => {
  it("removes format characters, applies NFKC and lower case", () => {
    expect(normalise("\uFF2Cea\u200B AGREES")).toBe("lea agrees");
  });

  it("makes typographic quotes straight and collapses white space", () => {
    expect(normalise("Lea\u2019s  \u201Cplan\u201D\n\tworks")).toBe(
      `lea's "plan" works`,
    );
  });

  it("removes a leading list marker and . ! ; : , at the end, but keeps ?", () => {
    expect(normalise("- We ship today.")).toBe("we ship today");
    expect(normalise("12) We ship!;:,")).toBe("we ship");
    expect(normalise("Do we ship?")).toBe("do we ship?");
  });
});

// The words alone; where a run stands is tested once below.
const cover = (text: string, facts: string[]) => {
  const { found, rest } = coverRuns(text, facts);
  return {
    found: found.map((run) => run?.content ?? null),
    rest: rest.map(({ content, touched }) => ({ content, touched })),
  };
};

const content =
  "The release is planned for 3 March. Lena takes over the frontend from Monday. Coffee is good.";

describe("cover", () => {
  it("finds a fact that equals one sentence and keeps the words of the content", () => {
    const result = cover(content, ["the release is planned for 3 march"]);
    expect(result.found).toEqual(["The release is planned for 3 March."]);
  });

  it("finds a fact that equals a run of neighbouring sentences", () => {
    const result = cover(content, [
      "The release is planned for 3 March. Lena takes over the frontend from Monday.",
    ]);
    expect(result.found).toEqual([
      "The release is planned for 3 March. Lena takes over the frontend from Monday.",
    ]);
    expect(result.rest).toEqual([
      { content: "Coffee is good.", touched: false },
    ]);
  });

  it("does not find part of a sentence, or words not in the content", () => {
    const result = cover(content, [
      "The release is planned",
      "Lena leads the frontend.",
    ]);
    expect(result.found).toEqual([null, null]);
    expect(result.rest).toEqual([{ content, touched: true }]);
  });

  it("stores no character the model added", () => {
    const result = cover("We ship today.", ["We ship\u200B today."]);
    expect(result.found).toEqual(["We ship today."]);
  });

  it("does not find a second fact for the same sentences", () => {
    const result = cover(content, ["Coffee is good.", "Coffee is good."]);
    expect(result.found).toEqual(["Coffee is good.", null]);
  });

  it("does not find a run that shares a sentence with one covered before", () => {
    const result = cover(content, [
      "Lena takes over the frontend from Monday.",
      "The release is planned for 3 March. Lena takes over the frontend from Monday.",
    ]);
    expect(result.found).toEqual([
      "Lena takes over the frontend from Monday.",
      null,
    ]);
  });

  it("finds the same sentence a second time where the content repeats it", () => {
    const result = cover("Lea agrees. Tom agrees. Lea agrees.", [
      "Lea agrees.",
      "Lea agrees.",
    ]);
    expect(result.found).toEqual(["Lea agrees.", "Lea agrees."]);
    expect(result.rest).toEqual([{ content: "Tom agrees.", touched: false }]);
  });

  it("keeps a question a question", () => {
    expect(cover("Do we ship?", ["We ship."]).found).toEqual([null]);
  });

  it("returns every run not covered, in the order of the content", () => {
    const result = cover(content, [
      "Lena takes over the frontend from Monday.",
    ]);
    expect(result.rest).toEqual([
      { content: "The release is planned for 3 March.", touched: false },
      { content: "Coffee is good.", touched: false },
    ]);
  });

  it("marks every run not covered as touched when a fact was not found", () => {
    const result = cover(content, [
      "Lena takes over the frontend from Monday.",
      "Coffee is great.",
    ]);
    expect(result.rest).toEqual([
      { content: "The release is planned for 3 March.", touched: true },
      { content: "Coffee is good.", touched: true },
    ]);
  });

  it("says where each run stands in the content", () => {
    const result = coverRuns(content, ["Coffee is good."]);
    expect(result.found).toEqual([{ content: "Coffee is good.", start: 78 }]);
    expect(result.rest).toEqual([
      {
        content:
          "The release is planned for 3 March. Lena takes over the frontend from Monday.",
        start: 0,
        touched: false,
      },
    ]);
  });

  it("holds no run without a letter or a digit", () => {
    const result = cover("We ship today.\n\n---\n\n***", ["We ship today."]);
    expect(result.rest).toEqual([]);
  });

  it("finds no fact without a letter or a digit", () => {
    const result = cover("We ship.\n\n---", ["---"]);
    expect(result.found).toEqual([null]);
  });

  it("stays fast on a long content of many short sentences", () => {
    const long = Array.from({ length: 2000 }, (_, i) => `W${String(i)}.`).join(
      " ",
    );
    const facts = Array.from({ length: 20 }, (_, i) => `W${String(i * 99)}.`);
    const started = performance.now();
    const result = cover(long, facts);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result.found.every((f) => f !== null)).toBe(true);
  });

  it("stays fast when facts almost equal a long run of short sentences", () => {
    // Every sentence begins the fact, and each run fails only at its end.
    const note = "1! ".repeat(2666).trim();
    const fact = `${note.slice(0, -1)}?`;
    const started = performance.now();
    const result = cover(note, [fact, fact, fact, fact, fact]);
    expect(performance.now() - started).toBeLessThan(2000);
    expect(result.found).toEqual([null, null, null, null, null]);
  });

  it("finds a run whose last sentence is only an ending sign", () => {
    const result = cover("We ship. ! Then we rest.", ["We ship"]);
    expect(result.found).toEqual(["We ship."]);
  });
});
