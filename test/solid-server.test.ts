import { expect, inject, test } from "vitest";

const base = inject("solidServerUrl");

test("a fresh Solid server answers", async () => {
  const response = await fetch(base);
  expect(response.status).toBe(200);
});

test("the test accounts have a Pod with a profile", async () => {
  for (const name of ["owner", "reader", "member"]) {
    const response = await fetch(`${base}${name}/profile/card`);
    expect(response.status, name).toBe(200);
  }
});

test("a Pod is not writable without sign-in", async () => {
  const response = await fetch(`${base}owner/unsigned.txt`, {
    method: "PUT",
    body: "x",
  });
  expect(response.status).toBe(401);
});
