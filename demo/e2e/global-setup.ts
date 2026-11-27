import { seed } from "../scripts/seed.ts";

// The test accounts exist before the first test; seeding again changes
// nothing.
export default async function globalSetup(): Promise<void> {
  await seed();
}
