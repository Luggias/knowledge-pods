import { expect, test } from 'vitest';
import { readStatus } from '@spike/core';

test('entry package imports the library across the workspace', async () => {
  const fake = (() => Promise.resolve(new Response('', { status: 200 }))) as typeof fetch;
  expect(await readStatus(fake, 'http://x.test/')).toBe(200);
});
