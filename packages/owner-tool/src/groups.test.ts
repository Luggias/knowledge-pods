// The owner's group documents (ADR-0003, ADR-0006, ADR-0044;
// specification 1.2, "Group documents" and "Names"): one per group under
// owner/groups/, readable by the owner only, written on the version read
// and read back; a document that is not valid, or a name two documents
// share, makes a group invalid.
import { afterAll, beforeAll, expect, inject, test } from "vitest";
import { signedIn } from "../../../test/signed-in.js";
import { enterAgent } from "./agent.js";
import {
  listGroups,
  peopleOf,
  readGroup,
  withMember,
  withoutMembers,
  writeGroup,
  type GroupDocument,
} from "./groups.js";
import { setUpPod } from "./pod-setup.js";

const base = inject("solidServerUrl");
const accounts = inject("solidAccounts");
const agents = inject("solidAgents");
type Session = Awaited<ReturnType<typeof signedIn>>;
let owner: Session;
let ownerAgent: Session;

beforeAll(async () => {
  owner = await signedIn(accounts.owner);
  ownerAgent = await signedIn(agents.owner);
});

afterAll(async () => {
  await owner.close();
  await ownerAgent.close();
});

async function appFolder(): Promise<string> {
  const pod = `${base}owner/groups-${crypto.randomUUID()}/`;
  expect(
    (await setUpPod(owner.fetch, { pod, owner: accounts.owner.webId })).status,
  ).toBe("set-up");
  const kp = `${pod}knowledge-pods/`;
  expect((await enterAgent(owner.fetch, kp, agents.owner.webId)).status).toBe(
    "entered",
  );
  return kp;
}

const team: GroupDocument = {
  id: "team",
  name: "Team",
  members: [],
  actsFor: {},
};

test("a new group is written, read back, and readable by the owner only", async () => {
  const kp = await appFolder();
  expect(await readGroup(owner.fetch, kp, "team")).toEqual({ status: "none" });
  expect(await writeGroup(owner.fetch, kp, team, "none")).toEqual({
    status: "written",
  });
  expect(await readGroup(owner.fetch, kp, "team")).toMatchObject({
    status: "ok",
    group: team,
  });
  // Written again on "none", it is refused: the identifier exists.
  expect(await writeGroup(owner.fetch, kp, team, "none")).toEqual({
    status: "changed-elsewhere",
  });
  const asAgent = await ownerAgent.fetch(`${kp}owner/groups/team.ttl`);
  await asAgent.body?.cancel();
  expect(asAgent.status).toBe(403);
});

test("a member enters with their WebID and agent, the agent acting for them, and leaves with every agent tied to them", async () => {
  const kp = await appFolder();
  const amelia = { person: accounts.reader.webId, agent: agents.reader.webId };
  const joined = withMember(team, amelia);
  expect(joined).toEqual({
    ...team,
    members: [accounts.reader.webId, agents.reader.webId].sort(),
    actsFor: { [agents.reader.webId]: accounts.reader.webId },
  });
  expect(peopleOf(joined)).toEqual([accounts.reader.webId]);
  await writeGroup(owner.fetch, kp, joined, "none");
  const read = await readGroup(owner.fetch, kp, "team");
  expect(read).toMatchObject({ status: "ok", group: joined });
  const body = await (await owner.fetch(`${kp}owner/groups/team.ttl`)).text();
  expect(body).toContain("actedOnBehalfOf");
  expect(withoutMembers(joined, [accounts.reader.webId])).toEqual(team);
});

test.each([
  ["no name", "<#group> a vcard:Group ."],
  ["two names", '<#group> a vcard:Group ; vcard:fn "Team", "Other" .'],
  [
    "a name not in its stored form",
    '<#group> a vcard:Group ; vcard:fn " Team" .',
  ],
  [
    "a name with a quotation mark",
    '<#group> a vcard:Group ; vcard:fn "Say \\"hi\\"" .',
  ],
  [
    "a member that is text",
    '<#group> a vcard:Group ; vcard:fn "Team" ; vcard:hasMember "amelia" .',
  ],
  [
    "an agent acting for no member",
    '<#group> a vcard:Group ; vcard:fn "Team" ; vcard:hasMember <https://a.example/agent#id> .\n<https://a.example/agent#id> prov:actedOnBehalfOf <https://a.example/card#me> .',
  ],
  [
    "an agent acting for two members",
    '<#group> a vcard:Group ; vcard:fn "Team" ; vcard:hasMember <https://a.example/agent#id>, <https://a.example/card#me>, <https://b.example/card#me> .\n<https://a.example/agent#id> prov:actedOnBehalfOf <https://a.example/card#me>, <https://b.example/card#me> .',
  ],
  [
    "an agent acting for another agent",
    '<#group> a vcard:Group ; vcard:fn "Team" ; vcard:hasMember <https://a.example/agent#id>, <https://a.example/two#id>, <https://a.example/card#me> .\n<https://a.example/agent#id> prov:actedOnBehalfOf <https://a.example/two#id> .\n<https://a.example/two#id> prov:actedOnBehalfOf <https://a.example/card#me> .',
  ],
  ["no Turtle", "<<"],
])("a group document with %s is invalid", async (_, statements) => {
  const kp = await appFolder();
  const put = await owner.fetch(`${kp}owner/groups/team.ttl`, {
    method: "PUT",
    headers: { "content-type": "text/turtle" },
    body: [
      "@prefix vcard: <http://www.w3.org/2006/vcard/ns#> .",
      "@prefix prov: <http://www.w3.org/ns/prov#> .",
      statements,
    ].join("\n"),
  });
  await put.body?.cancel();
  expect(await readGroup(owner.fetch, kp, "team")).toEqual({
    status: "invalid",
  });
  expect(await listGroups(owner.fetch, kp)).toMatchObject({
    status: "ok",
    groups: [{ id: "team", status: "invalid", problem: "not-valid" }],
  });
});

test("two groups whose names are the same caselessly are both invalid; others stay valid", async () => {
  const kp = await appFolder();
  expect(await listGroups(owner.fetch, kp)).toEqual({
    status: "ok",
    groups: [],
  });
  await writeGroup(owner.fetch, kp, team, "none");
  await writeGroup(
    owner.fetch,
    kp,
    { ...team, id: "devs", name: "Devs" },
    "none",
  );
  expect(await listGroups(owner.fetch, kp)).toMatchObject({
    status: "ok",
    groups: [
      { id: "devs", status: "valid", group: { name: "Devs" } },
      { id: "team", status: "valid", group: { name: "Team" } },
    ],
  });
  // A hand edit gives a third group the name "TEAM".
  await writeGroup(
    owner.fetch,
    kp,
    { ...team, id: "other", name: "TEAM" },
    "none",
  );
  expect(await listGroups(owner.fetch, kp)).toMatchObject({
    status: "ok",
    groups: [
      { id: "devs", status: "valid" },
      { id: "other", status: "invalid", problem: "name-taken", name: "TEAM" },
      { id: "team", status: "invalid", problem: "name-taken", name: "Team" },
    ],
  });
});
