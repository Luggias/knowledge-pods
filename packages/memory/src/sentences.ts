// Steps 4 and 5 of the check of the classification (task 5.2;
// specification 1.4, "The classification"): every fact must be one or
// more whole sentences of the content, word for word, so that text
// inside the content cannot steer a model to store a fact nobody said,
// and a fact cut out of a sentence cannot lose a "not" or an "if".

/** Where a sentence stands in the content, white space around it left out. */
export interface Sentence {
  start: number;
  end: number;
}

/** Words after which a dot does not end a sentence, compared without case. */
export const abbreviations = new Set([
  "bzw",
  "ca",
  "dr",
  "etc",
  "evtl",
  "fr",
  "ggf",
  "hr",
  "inkl",
  "mr",
  "mrs",
  "ms",
  "nr",
  "prof",
  "st",
  "usw",
  "vgl",
  "vs",
]);

// U+0085 is no white space for `\s`, but a line break here.
const space = /[\s\u0085]/u;
const lineBreak = /[\n\r\u0085\u2028\u2029]/u;
const marker = /^(?:[-*\u2022]|\d+[.)])\s/u;
const letterOrDigit = /[\p{L}\p{N}]/u;

// What may close a quote or a bracket after the end sign of a sentence.
const closing = /["')\]}\u2019\u201D\u00BB]/u;

/** Whether the word right before `index` keeps a sentence open. */
function keepsOpen(content: string, index: number): boolean {
  let start = index;
  while (start > 0 && /[\p{L}\p{N}]/u.test(content.charAt(start - 1)))
    start -= 1;
  const word = content.slice(start, index);
  const before = content.charAt(start - 1);
  // The end of a contraction ("can't.", "it\u2019s.") is no single letter.
  const contraction = /['\u2019]/u.test(before);
  // A number keeps it open only as a word of its own of one or two
  // digits ("3.", "5. Dezember"); a year, or the end of a date, a time
  // or a version ("2026-12-18.", "14:00.", "0.9.2."), ends a sentence.
  const alone =
    start === 0 ||
    space.test(before) ||
    /[(["'\u2018\u201A\u201C\u201E\u00AB\u00BB]/u.test(before);
  return (
    (/^\p{Nd}{1,2}$/u.test(word) && alone) ||
    (/^\p{L}$/u.test(word) && !contraction) ||
    abbreviations.has(word.toLowerCase())
  );
}

/** The line that begins at `start`, without its line break. */
function lineAt(content: string, start: number): string {
  let end = start;
  while (end < content.length && !lineBreak.test(content.charAt(end))) end += 1;
  return content.slice(start, end);
}

/**
 * Cuts `content` into sentences as it stands: after `.`, `!` or `?`,
 * and any closing quotes or brackets right after it, followed by white
 * space or the end, except a dot after a number, a single letter or a
 * word of the list; and at a line break where the line ends with `.`,
 * `!`, `?` or `:`, an empty line follows, or the next line begins with
 * a list marker.
 */
export function sentences(content: string): Sentence[] {
  const cuts: number[] = [];
  let lineStart = 0;
  for (let i = 0; i < content.length; i += 1) {
    const char = content.charAt(i);
    if (/[.!?]/.test(char)) {
      let end = i + 1;
      while (closing.test(content.charAt(end))) end += 1;
      const next = content.charAt(end);
      if (
        (next === "" || space.test(next)) &&
        (char !== "." || !keepsOpen(content, i))
      )
        cuts.push(end);
    } else if (lineBreak.test(char)) {
      const line = content.slice(lineStart, i).trimEnd();
      // \r\n is one line break.
      const after =
        char === "\r" && content.charAt(i + 1) === "\n" ? i + 2 : i + 1;
      const next = lineAt(content, after);
      if (
        /[.!?:]$/.test(line) ||
        next.trim() === "" ||
        marker.test(next.trimStart())
      )
        cuts.push(i);
      i = after - 1;
      lineStart = after;
    }
  }
  cuts.push(content.length);

  const found: Sentence[] = [];
  let from = 0;
  for (const to of cuts) {
    let start = from;
    let end = to;
    while (start < end && space.test(content.charAt(start))) start += 1;
    while (end > start && space.test(content.charAt(end - 1))) end -= 1;
    if (start < end) found.push({ start, end });
    from = to;
  }
  return found;
}

// The comparison without the parts that depend on where a run begins or
// ends: format characters removed, NFKC, lower case, typographic quotes
// straight, white space collapsed.
function core(text: string): string {
  return text
    .replace(/\p{Cf}/gu, "")
    .normalize("NFKC")
    .toLowerCase()
    .replace(/[\u2018-\u201B]/g, "'")
    .replace(/[\u201C-\u201F]/g, '"')
    .replace(/[\s\u0085]+/gu, " ")
    .trim();
}

const withoutMarker = (text: string) => text.replace(marker, "");
const withoutEnd = (text: string) => text.replace(/[\s.!;:,]+$/u, "");

/**
 * A text as it is compared: `core`, then a list marker at the start and
 * `.`, `!`, `;`, `:`, `,` at the end removed (a `?` stays).
 */
export const normalise = (text: string): string =>
  withoutEnd(withoutMarker(core(text)));

/** The words of a text, compared as `normalise` compares. */
export const wordsOf = (text: string): string[] =>
  core(text)
    .split(/[^\p{L}\p{N}]+/u)
    .filter((word) => word !== "");

/** A run of sentences: its words as they stand in the content, and where. */
export interface Run {
  content: string;
  start: number;
}

export interface Coverage {
  /** Per fact, in order: the run it covers, or null when it was not found. */
  found: (Run | null)[];
  /**
   * Every run of neighbouring sentences no found fact covers, in the
   * order of the content. `touched` is true when a fact of the answer
   * was not found: where it lay cannot be told (a part of a sentence,
   * or words not in the content), so every such run counts as touched
   * (`not-in-content`), and only when every fact was found as left out
   * (`left-out`).
   */
  rest: (Run & { touched: boolean })[];
}

/**
 * Finds each fact in `content` (step 4) and returns what no found fact
 * covers (step 5). A fact is found when it equals a run of one or more
 * neighbouring sentences, compared normalised; it covers the first such
 * run of which no sentence an earlier fact covers. A text without a
 * letter or a digit is no fact.
 */
export function cover(content: string, facts: readonly string[]): Coverage {
  const all = sentences(content);
  const cores = all.map(({ start, end }) => core(content.slice(start, end)));
  const covered = all.map(() => false);

  const found = facts.map((fact): Run | null => {
    const target = normalise(fact);
    if (!letterOrDigit.test(target)) return null;
    for (let i = 0; i < all.length; i += 1) {
      if (covered[i] === true) continue;
      // The run joined so far equals the target, once `withoutEnd`, when
      // it is the target followed by nothing but ending characters (the
      // target ends with none). Each sentence is compared where it would
      // stand in the target, so that a run costs its length once.
      let at = 0;
      for (let j = i; j < all.length && covered[j] !== true; j += 1) {
        const part =
          j === i
            ? withoutMarker(cores[i] ?? "")
            : cores[j] === ""
              ? ""
              : ` ${cores[j] ?? ""}`;
        const inside = Math.min(part.length, Math.max(target.length - at, 0));
        // A longer run only adds to what no longer matches.
        if (
          !target.startsWith(part.slice(0, inside), at) ||
          !/^[\s.!;:,]*$/u.test(part.slice(inside))
        )
          break;
        at += part.length;
        if (at >= target.length) {
          for (let k = i; k <= j; k += 1) covered[k] = true;
          const start = all[i]?.start ?? 0;
          return { content: content.slice(start, all[j]?.end), start };
        }
      }
    }
    return null;
  });

  const touched = found.includes(null);
  const rest: Coverage["rest"] = [];
  let runStart: number | null = null;
  for (let i = 0; i <= all.length; i += 1) {
    if (i < all.length && covered[i] !== true) {
      runStart ??= i;
      continue;
    }
    if (runStart !== null) {
      const start = all[runStart]?.start ?? 0;
      const text = content.slice(start, all[i - 1]?.end);
      if (letterOrDigit.test(text))
        rest.push({ content: text, start, touched });
      runStart = null;
    }
  }
  return { found, rest };
}
