import { expect, test } from 'vitest';
import { readStatus } from './index.js';

test('library works on a given fetch', async () => {
  const fake = (() => Promise.resolve(new Response(null, { status: 204 }))) as typeof fetch;
  expect(await readStatus(fake, 'http://x.test/')).toBe(204);
});
