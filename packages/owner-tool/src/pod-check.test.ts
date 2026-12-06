// What the answer of a Pod's root says about it (kp owner login, step 6
// of specification 1.5): the status, the `Link` header of the Solid
// Protocol and the `WAC-Allow` header of Web Access Control, read as
// their grammars allow.
import { expect, test } from "vitest";
import { podRootVerdict } from "./pod-check.js";

const storage = "<http://www.w3.org/ns/pim/space#Storage>";
const mine = 'user="append control read write",public="read"';

test.each([
  ["the plain form", `${storage}; rel="type"`],
  ["rel after another parameter", `${storage}; title="x"; rel="type"`],
  ["spaces around the sign", `${storage} ; rel = "type"`],
  ["the name in capitals", `${storage}; REL="type"`],
  ["several relations in one value", `${storage}; rel="foo type"`],
  ["no quotes", `${storage}; rel=type`],
  [
    "among other links",
    `<http://www.w3.org/ns/ldp#Container>; rel="type", ${storage}; rel="type", <https://pod.example/.acl>; rel="acl"`,
  ],
])("a storage is recognised in %s", (_, link) => {
  expect(podRootVerdict(200, link, mine)).toEqual({ status: "ok" });
});

test.each([
  ["no storage type", '<http://www.w3.org/ns/ldp#Container>; rel="type"'],
  ["a relation that only starts like type", `${storage}; rel="types"`],
  ["the storage as another relation", `${storage}; rel="describedby"`],
  ["no Link header", null],
])("%s is no Pod's root", (_, link) => {
  expect(podRootVerdict(200, link, mine)).toEqual({ status: "pod-not-root" });
});

test.each([
  ["spaces around the sign", 'user = "read control"'],
  ["the name in capitals", 'User="read write control"'],
  ["modes in capitals", 'user="Read Control"'],
  ["public first", 'public="read", user="control"'],
])("control is recognised in WAC-Allow with %s", (_, allow) => {
  expect(podRootVerdict(200, `${storage}; rel="type"`, allow)).toEqual({
    status: "ok",
  });
});

test.each([
  ["read only", 'user="read",public="read"'],
  ["no user part", 'public="read"'],
  ["a group whose name ends in user", 'superuser="control"'],
])("a Pod with %s is not the person's", (_, allow) => {
  expect(podRootVerdict(200, `${storage}; rel="type"`, allow)).toEqual({
    status: "pod-not-yours",
  });
});

test("a server that sends no WAC-Allow is judged by status and type alone", () => {
  expect(podRootVerdict(200, `${storage}; rel="type"`, null)).toEqual({
    status: "ok",
  });
});

test.each([[401], [403], [303], [500]])(
  "a root that answers %s fails the check with its status",
  (status) => {
    expect(podRootVerdict(status, null, null)).toEqual({
      status: "login-check-failed",
      httpStatus: status,
    });
  },
);

test("a root that answers 404 is no Pod", () => {
  expect(podRootVerdict(404, null, null)).toEqual({ status: "pod-not-found" });
});
