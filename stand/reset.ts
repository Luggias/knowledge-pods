// The reset between visitors (task A.5; ADR-0064, "The reset"): restores
// the prepared state in every Pod of the stand and checks it. It runs
// only against the stand's own server, signed in with the stand's
// accounts. A reset whose check fails ends with exit code 1 and is run
// again.
//
// --adopt, once after `kp setup` on both laptops: records the client
// credentials that exist now as the stand's own; every later reset
// deletes the others.
import { theStand, writeOwn } from "./files.ts";
import { check, ownCredentials, reset } from "./stand.ts";

let stand = theStand();
if (process.argv.includes("--adopt")) {
  const own = await ownCredentials(stand);
  writeOwn(own);
  stand = { ...stand, own };
  console.log(
    `Recorded the stand's own client credentials: ${Object.entries(own)
      .map(([pod, ids]) => `${pod} ${ids.length.toString()}`)
      .join(", ")}.`,
  );
  // A laptop that is set up later would lose its sign-in at the next
  // reset, which deletes what is not recorded here.
  const none = Object.entries(own)
    .filter(([, ids]) => ids.length === 0)
    .map(([pod]) => pod);
  if (none.length > 0)
    console.log(
      `No client credentials yet for ${none.join(", ")}. If kp setup still has to run for one of them, run it and then this again with --adopt, before any other reset.`,
    );
}

for (const report of await reset(stand))
  for (const fact of report.stored)
    console.log(
      `- ${report.pod}: "${fact.content}" in ${fact.topic ?? "no topic"}, ${fact.memoryType}, ${fact.state}`,
    );

const problems = await check(stand);
if (problems.length === 0) console.log("The check passed: the prepared state.");
else {
  console.error(
    ["The check failed; run the reset again:", ...problems].join("\n- "),
  );
  process.exitCode = 1;
}
