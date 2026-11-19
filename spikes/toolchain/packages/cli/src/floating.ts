// Deliberate bug: a write to a Pod without await. The linter must report it.
import { writeResource } from '@spike/core';

export function forgetAwait(f: typeof fetch): void {
  writeResource(f, 'http://x.test/a', 'x');
}
