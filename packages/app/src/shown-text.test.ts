import { expect, it } from "vitest";
import { shownText } from "./shown-text.ts";

it("shows a sign for every character of a note that shows nothing (#308)", () => {
  const hidden =
    "\u200b\u202e\u3164\u034f\u00ad\u0007\u001b\u{e0041}\ue000\u2800\u{1107f}\u{16fe4}\ud800\u2028";
  expect(shownText(`Dinner was good.${hidden}`)).toBe(
    `Dinner was good.${"\ufffd".repeat([...hidden].length)}`,
  );
  // Several joiners in a row can carry a hidden text, one cannot.
  expect(shownText("a\u200d\u200db\u200c\u200c\u200cc")).toBe(
    "a\ufffd\ufffdb\ufffd\ufffd\ufffdc",
  );
});

it("leaves a text without them as it is", () => {
  for (const text of [
    "Zoë paid 5 €.\n\n\tThen we left.\r\n",
    "❤\ufe0f 👩\u200d💻 ❤\ufe0f\u200d🔥 👍🏽",
    "می\u200cخواهم",
    "食べる",
  ])
    expect(shownText(text)).toBe(text);
});
