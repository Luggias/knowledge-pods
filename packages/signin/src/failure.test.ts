// How a failed sign-in is read, with errors shaped like those of
// openid-client 5 and Node (review of PR #131, second round).
import { expect, test } from "vitest";
import { clean, failure } from "./failure.js";

test("text from a server loses control characters before it is shown", () => {
  expect(clean("bad\u001b[31m red\u0007 line\nnext")).toBe(
    "bad[31m red line next",
  );
});

test("text from a server loses direction and invisible format characters", () => {
  // Built from code points, so that no invisible character stands in
  // the source: right-to-left override, pop, zero width space, isolate.
  const [rlo, pdf, zwsp, lri, pdi] = [
    0x202e, 0x202c, 0x200b, 0x2066, 0x2069,
  ].map((point) => String.fromCodePoint(point));
  expect(
    clean(`https://evil${rlo}gro.elpmaxe${pdf}/${zwsp}${lri}x${pdi}`),
  ).toBe("https://evilgro.elpmaxe/x");
});

// openid-client's OPError: the server's OAuth error code in `error`.
const oauthError = (code: string) =>
  Object.assign(new Error(code), { name: "OPError", error: code });

test("credentials the server rejects are refused", () => {
  for (const code of ["invalid_client", "unauthorized_client", "invalid_grant"])
    expect(failure(oauthError(code)), code).toBe("refused");
});

test("a temporary fault of the server is no refusal", () => {
  for (const code of ["server_error", "temporarily_unavailable"])
    expect(failure(oauthError(code)), code).toBe("no-answer");
  expect(failure(oauthError("invalid_request"))).toBe("other");
});

test("an unexpected HTTP status is no refusal", () => {
  expect(failure(oauthError("expected 200 OK, got: 404 Not Found"))).toBe(
    "other",
  );
});

test("no connection and a timeout are no answer", () => {
  const refused = Object.assign(new Error("connect ECONNREFUSED 127.0.0.1:1"), {
    code: "ECONNREFUSED",
  });
  expect(failure(refused)).toBe("no-answer");
  const timeout = Object.assign(
    new Error("outgoing request timed out after 3500ms"),
    { name: "RPError" },
  );
  expect(failure(timeout)).toBe("no-answer");
  expect(
    failure(new TypeError("fetch failed", { cause: new Error("x") })),
  ).toBe("no-answer");
});

test("anything else is a failure of its own", () => {
  expect(failure(new Error('"exp" claim timestamp check failed'))).toBe(
    "other",
  );
  expect(failure("a string")).toBe("other");
});
