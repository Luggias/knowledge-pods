// The endpoint rule stands twice: in signin for the start values and in
// core for the Pod (used by owner-tool), since the libraries may not
// depend on signin (ADR-0027, ADR-0034). The command line uses both, so
// this test holds them to one table: an edit to one copy alone fails.
import { setClassification } from "@knowledge-pods/owner-tool";
import { checkAddress } from "@knowledge-pods/signin";
import { expect, test } from "vitest";

const inputs = [
  "https://classifier.example/v1",
  "https://classifier.example",
  " https://classifier.example/v1 ",
  "HTTPS://Classifier.Example:443/v1",
  "http://localhost:8080/v1",
  "http://127.0.0.1/v1",
  "http://[::1]/v1",
  "http://classifier.example/v1",
  "ftp://classifier.example/v1",
  "file:///tmp/c",
  "https://me@classifier.example/v1",
  "https://me:pw@classifier.example/v1",
  "https://classifier.example/v1?key=sk-1",
  "https://classifier.example/v1?",
  "https://classifier.example/v1#x",
  "https://classifier.example/v1#",
  "https://classifier.example/a|b",
  "https://classifier.example/a^b",
  "https://classifier.example/a b",
  "https://classifier.example/a\\b",
  "https://classifier.example/a`b",
  "https://classifier.example/%3Fkey",
  "not an address",
  "",
];

async function ownerToolAccepts(value: string): Promise<boolean> {
  // Refused before anything is sent; accepted, it reads the document,
  // which this fetch reports missing.
  const missing: typeof fetch = () =>
    Promise.resolve(new Response(null, { status: 404 }));
  try {
    await setClassification(missing, {
      kp: "https://pod.example/julia/knowledge-pods/",
      key: "endpoint",
      value,
    });
    return true;
  } catch (error) {
    if (error instanceof TypeError) return false;
    throw error;
  }
}

function signinAccepts(value: string): boolean {
  try {
    checkAddress("classification.endpoint", value);
    return true;
  } catch {
    return false;
  }
}

test.each(inputs)(
  "both copies of the endpoint rule agree on %j",
  async (value) => {
    expect(await ownerToolAccepts(value)).toBe(signinAccepts(value));
  },
);
