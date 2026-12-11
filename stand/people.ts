// Sets up the prepared people on the stand's Solid server (task A.5):
// accounts with passwords made at random, Pods, default agents. Safe to
// run again. It ends with what to run on each laptop; the passwords are
// never printed.
import { passwords, readServer, secrets, serverUrl } from "./files.ts";
import { theStand } from "./files.ts";
import { prepared, setUpPeople } from "./stand.ts";

const stand = theStand();
passwords();
await setUpPeople(stand);

const address = readServer();
if (address !== null) {
  const base = serverUrl(address);
  const lines = [
    "",
    "On each laptop, with its person (richard here, jonas on the second):",
  ];
  for (const person of prepared.people.slice(0, 2))
    lines.push(
      "",
      `  kp config set webid ${base}${person.pod}/profile/card#me`,
      `  kp config set pod ${base}${person.pod}/`,
      `  kp setup        (email ${person.email})`,
      // After the sign-in: these write the Pod's preferences too.
      `  kp config set classification.endpoint ${prepared.classification.endpoint}`,
      `  kp config set classification.model ${prepared.classification.model}`,
      `  kp config set chat.endpoint ${prepared.classification.endpoint}`,
      `  kp config set chat.model ${prepared.classification.model}`,
      "  kp app",
    );
  lines.push(
    "",
    `The passwords are in ${secrets}/passwords.json.`,
    "Then, once: pnpm run stand:reset -- --adopt",
  );
  console.log(lines.join("\n"));
}
