// The invented people of the story (ADR-0033; specification "Demo and
// interface design"): their names, initials and colour family. Colour
// means a person (Principle 2).
import { personOf } from "./adapter.ts";

export interface Person {
  handle: "richard" | "jonas" | "lea";
  name: string;
  first: string;
  initials: string;
  colour: "warm" | "cool" | "violet";
}

export const people: Record<Person["handle"], Person> = {
  richard: {
    handle: "richard",
    name: "Richard Brandt",
    first: "Richard",
    initials: "RB",
    colour: "warm",
  },
  jonas: {
    handle: "jonas",
    name: "Jonas Gruber",
    first: "Jonas",
    initials: "JG",
    colour: "cool",
  },
  lea: {
    handle: "lea",
    name: "Lea Hofmann",
    first: "Lea",
    initials: "LH",
    colour: "violet",
  },
};

/** The person of a WebID, if it is one of the story's. */
export const personByWebId = (webId: string): Person | undefined =>
  Object.values(people).find((p) => personOf(p.handle) === webId);
