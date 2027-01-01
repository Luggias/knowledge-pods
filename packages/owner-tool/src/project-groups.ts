// The shared groups of a Project Pod (task P.3; specification "Shared
// group documents" and "Shared groups of a Project Pod"; ADR-0003,
// ADR-0079). A group of the Project Pod is managed by its owners: its
// document lies in `<kp>groups/`, its ACL names them in `#pod-owners`.
// An addition writes the group document before the blocks, a removal
// the blocks before the document, so that a stop leaves too few
// readers, never too many. A group of an organisation Pod is task P.12.
import {
  groupName,
  isTopicIdentifier,
  sameGroupName,
} from "@knowledge-pods/core";
import type { Quad } from "n3";
import { printable } from "./account.js";
import { CommandError, type CommandResult } from "./commands.js";
import {
  deleteGroupAt,
  tiedTo,
  withMember,
  writeGroupAt,
  type GroupDocument,
} from "./groups.js";
import {
  agentsIn,
  blockQuads,
  hasBlock,
  readAcl,
  withAgents,
  writeAcl,
} from "./project-acl.js";
import {
  checkProjectRole,
  groupBlocks,
  noContainerYet,
  prepareProject,
  projectKp,
  rewriteAcl,
  shellWord,
  takeOutOfGroup,
  unknownMember,
  withOpen,
  writeGroupMember,
  type ConfirmedPerson,
  type ProjectContext,
  type ProjectGroup,
  type ProjectQuestions,
  type ProjectState,
} from "./project.js";

function checkId(id: string): string {
  if (!isTopicIdentifier(id))
    throw new CommandError(
      "usage",
      "A group identifier has the characters of a topic: lowercase letters, digits and hyphens.",
      2,
    );
  return id;
}

function checkGroupLevel(level: string): "contributor" | "reader" {
  if (level === "contributor" || level === "reader") return level;
  if (level === "owner")
    throw new CommandError(
      "project-group-owner",
      "A group is never an owner of a Project Pod (ADR-0079); its level is contributor or reader.",
    );
  throw new CommandError(
    "project-level-invalid",
    "A level is owner, contributor or reader.",
    2,
  );
}

const finished = (
  status: string,
  fields: Record<string, unknown>,
  notInEffect: string[],
  reported: string[],
): CommandResult => ({
  result: { status, ...fields, notInEffect, reported },
  exit: notInEffect.length > 0 ? 3 : 0,
});

const unwritable = (state: ProjectState) =>
  state.unwritable.map((r) => `${r} (no ACL that can be written)`);

/** A group of this Project Pod by its identifier. */
function groupById(state: ProjectState, id: string): ProjectGroup {
  const group = state.groups.find((g) => g.id === id);
  if (group === undefined)
    throw new CommandError(
      "group-unknown",
      `The Project Pod has no group ${id}. Create it with kp project group add.`,
    );
  return group;
}

/** The identifier in a `<group-url>` of this Project Pod, or null. */
function localGroupId(kp: string, value: string): string | null {
  const folder = `${kp}groups/`;
  const id = /^([a-z0-9-]+)\.ttl(#group)?$/.exec(
    value.startsWith(folder) ? value.slice(folder.length) : "",
  )?.[1];
  return id !== undefined && isTopicIdentifier(id) ? id : null;
}

/** The group a `<group-url>` names, which must be one of this Project Pod. */
function groupByUrl(
  ctx: ProjectContext,
  state: ProjectState,
  value: string,
  gone = false,
): ProjectGroup {
  const folder = `${state.kp}groups/`;
  const id = localGroupId(state.kp, value);
  if (id !== null) {
    // `leave` also finds the blocks of a group whose document is gone,
    // by the IRI they name: otherwise nothing could take them out.
    if (gone && !state.groups.some((g) => g.id === id))
      return {
        id,
        doc: `${folder}${id}.ttl`,
        iri: `${folder}${id}.ttl#group`,
        read: { status: "none" },
        acl: null,
      };
    return groupById(state, id);
  }
  if (ctx.ownPod !== undefined && value.startsWith(ctx.ownPod))
    throw new CommandError(
      "group-not-shared",
      "That group document lies in your own Pod: a personal group is readable by you only (ADR-0003), so it cannot be a member of a Project Pod.",
    );
  throw new CommandError(
    "org-groups-later",
    "Only a group of this Project Pod (<project>knowledge-pods/groups/<id>.ttl#group) can be a member for now; a group of an organisation Pod comes with task P.12 (#289, point 16).",
  );
}

function groupDocument(group: ProjectGroup): GroupDocument & { etag: string } {
  if (group.read.status !== "ok" || group.read.etag === null)
    throw new CommandError(
      "group-invalid",
      `The group document ${group.doc} ${group.read.status === "ok" ? "came without a version" : group.read.status === "invalid" ? "is not in the form of a group" : `cannot be read (${group.read.status})`}; nothing was changed.`,
    );
  return { ...group.read.group, etag: group.read.etag };
}

/**
 * `kp project group add <id> --name <text>`: the group document with
 * `If-None-Match: *`, then its ACL with `#pod-owners`, each read back. A
 * group whose document exists without an ACL of its own gets the ACL.
 */
export async function projectGroupAdd(
  ctx: ProjectContext,
  id: string,
  typed: string,
  questions: ProjectQuestions = {},
): Promise<CommandResult> {
  checkId(id);
  const checked = groupName(typed);
  if (checked.status !== "ok")
    throw new CommandError(
      checked.status,
      checked.status === "group-name-empty"
        ? "A group needs a name. Give one with --name."
        : "A group name may not hold quotation marks or control characters, and has at most 100 characters.",
    );
  const { state, notInEffect } = await prepareProject(ctx, questions);
  const taken = state.groups.some(
    (g) =>
      g.id !== id &&
      g.read.status === "ok" &&
      sameGroupName(g.read.group.name, checked.name),
  );
  if (taken)
    throw new CommandError(
      "group-name-taken",
      `A group named ${printable(checked.name)} exists in this Project Pod already. Choose another name.`,
    );
  const doc = `${state.kp}groups/${id}.ttl`;
  const existing = state.groups.find((g) => g.id === id);
  if (existing !== undefined && existing.acl !== null)
    throw new CommandError(
      "group-exists",
      `A group ${id} exists already; choose another identifier.`,
    );
  if (existing === undefined) {
    const written = await writeGroupAt(
      ctx.fetch,
      doc,
      { id, name: checked.name, members: [], actsFor: {} },
      "none",
    );
    if (written.status === "changed-elsewhere")
      throw new CommandError(
        "group-exists",
        `A group ${id} exists already; choose another identifier.`,
      );
    if (written.status !== "written")
      return finished(
        "not-in-effect",
        { group: id },
        [
          ...notInEffect,
          ...unwritable(state),
          `${doc} (${written.status}); run the command again`,
        ],
        state.reported,
      );
  }
  // Until its ACL is written the document inherits that of
  // `<kp>groups/`, which grants the owners only.
  const place = await readAcl(ctx.fetch, doc);
  // The document's own ACL is reported below.
  const missing = [
    ...notInEffect,
    ...unwritable({
      ...state,
      unwritable: state.unwritable.filter((r) => r !== doc),
    }),
  ];
  if (place.status === "none") {
    const acl = await writeAcl(
      ctx.fetch,
      place.url,
      blockQuads(place.url, {
        fragment: "pod-owners",
        agents: state.owners,
        modes: ["Read", "Write", "Control"],
        resource: doc,
        inherited: false,
      }),
      "none",
    );
    if (acl.status !== "written")
      missing.push(`the ACL of ${doc} (${acl.status}); run the command again`);
  } else if (place.status !== "ok")
    missing.push(`the ACL of ${doc} (${place.status}); run the command again`);
  return finished(
    "added",
    { group: id, iri: `${doc}#group`, name: checked.name },
    missing,
    state.reported,
  );
}

/**
 * `kp project group member add <id> <webid>`: the person and their
 * default agent into the group document first, then into every block
 * that names the group, the read block before the append block.
 */
export async function projectGroupMemberAdd(
  ctx: ProjectContext,
  id: string,
  who: ConfirmedPerson,
  options: { everyRole: boolean; role?: string },
  questions: ProjectQuestions = {},
): Promise<CommandResult> {
  checkId(id);
  checkProjectRole(options);
  const { state, notInEffect } = await prepareProject(ctx, questions, {
    except: { group: id, person: who.person },
  });
  const group = groupById(state, id);
  const doc = groupDocument(group);
  const next = withMember(doc, who);
  const missing = [...notInEffect, ...unwritable(state)];
  // Who an agent acts for counts too: member remove goes by that tie.
  if (
    JSON.stringify([next.members, next.actsFor]) !==
    JSON.stringify([doc.members, doc.actsFor])
  ) {
    const written = await writeGroupAt(ctx.fetch, group.doc, next, {
      etag: doc.etag,
    });
    if (written.status !== "written")
      return finished(
        "not-in-effect",
        { group: id, person: who.person },
        [
          ...missing,
          `${group.doc} (${written.status}); nothing else was written`,
        ],
        state.reported,
      );
  }
  missing.push(
    ...(await writeGroupMember(ctx, state, group, tiedTo(next, who.person))),
  );
  return finished(
    "added",
    { group: id, person: who.person, agent: who.agent },
    missing,
    state.reported,
  );
}

/**
 * `kp project group member remove <id> <webid>`: the person's WebIDs
 * out of every block that names the group first, read back, then out of
 * the group document.
 */
export async function projectGroupMemberRemove(
  ctx: ProjectContext,
  id: string,
  person: string,
): Promise<CommandResult> {
  checkId(id);
  // A removal that stopped looks like an addition that stopped; it is
  // this command's to complete, not to ask about.
  const { state, notInEffect, open } = await prepareProject(
    ctx,
    {},
    {
      except: { group: id, person },
      removal: true,
    },
  );
  const group = groupById(state, id);
  const doc = groupDocument(group);
  if (!doc.members.includes(person))
    throw unknownMember(
      state,
      `${printable(person)} is no member of the group ${id}.`,
    );
  const missing = [
    ...notInEffect,
    ...unwritable(state),
    ...(await takeOutOfGroup(ctx, state, group, person)),
  ];
  return withOpen(
    finished("removed", { group: id, person }, missing, state.reported),
    open,
  );
}

// A fragment no block of the ACL uses yet: the name, or with -2, -3 and
// so on appended (specification "A memory container").
function freeFragment(quads: Quad[], url: string, base: string): string {
  for (let n = 1; ; n++) {
    const fragment = n === 1 ? base : `${base}-${n.toString()}`;
    if (!hasBlock(quads, `${url}#${fragment}`)) return fragment;
  }
}

// The blocks of a group at a level in one container ACL: two for a
// contributor (read, inherited; append, not inherited), one for a reader.
function groupBlockQuads(
  quads: Quad[],
  url: string,
  container: string,
  group: ProjectGroup,
  level: "contributor" | "reader",
  agents: string[],
): Quad[] {
  const base = `group-${group.id}`;
  const spec = { agents, resource: container, seeAlso: group.iri };
  if (level === "reader")
    return blockQuads(url, {
      ...spec,
      fragment: freeFragment(quads, url, base),
      modes: ["Read"],
      inherited: true,
    });
  const read = blockQuads(url, {
    ...spec,
    fragment: freeFragment(quads, url, `${base}-read`),
    modes: ["Read"],
    inherited: true,
  });
  return [
    ...read,
    ...blockQuads(url, {
      ...spec,
      fragment: freeFragment([...quads, ...read], url, `${base}-append`),
      modes: ["Append"],
      inherited: false,
    }),
  ];
}

const withoutGroup = (
  quads: Quad[],
  url: string,
  a: { resource: string },
  group: ProjectGroup,
) => {
  const subjects = new Set(
    groupBlocks({ resource: a.resource, url, quads, etag: "" }, group.iri).map(
      (b) => b.subject,
    ),
  );
  return quads.filter((q) => !subjects.has(q.subject.value));
};

const levelOf = (blocks: { append: boolean }[]) =>
  blocks.length === 0
    ? null
    : blocks.some((b) => b.append)
      ? "contributor"
      : "reader";

/**
 * `kp project group join <group-url> --level`: the group's blocks into
 * every memory container, with every WebID its document lists. A group
 * that is a member at that level already is completed where it stopped.
 */
export async function projectGroupJoin(
  ctx: ProjectContext,
  groupUrl: string,
  given: { level: string },
  questions: ProjectQuestions = {},
): Promise<CommandResult> {
  const level = checkGroupLevel(given.level);
  const { state, notInEffect, declined } = await prepareProject(ctx, questions);
  const group = groupByUrl(ctx, state, groupUrl);
  // Without who was answered no just now: the document still lists them
  // when they could not be taken out of it (ADR-0042).
  const members = groupDocument(group).members.filter(
    (w) => !declined.has(`${group.iri} ${w}`),
  );
  for (const a of state.containers) {
    const now = levelOf(groupBlocks(a, group.iri));
    if (now !== null && now !== level)
      throw new CommandError(
        "project-member-exists",
        `The group ${group.id} is a ${now} already; change its level with kp project group level.`,
      );
  }
  const missing = [...notInEffect, ...unwritable(state)];
  for (const a of state.containers) {
    const r = await rewriteAcl(ctx.fetch, a, (quads, url) => {
      const blocks = groupBlocks({ ...a, url, quads }, group.iri);
      if (blocks.length === 0)
        return [
          ...quads,
          ...groupBlockQuads(quads, url, a.resource, group, level, members),
        ];
      let next = quads;
      for (const b of blocks) next = withAgents(next, b.subject, members);
      return next;
    });
    if (r.status === "not-in-effect")
      missing.push(`${a.resource} (${r.reason})`);
  }
  if (state.containers.length === 0) ctx.report(noContainerYet("group"));
  return finished(
    "joined",
    {
      group: group.id,
      iri: group.iri,
      level,
      containers: state.containers.length,
    },
    missing,
    state.reported,
  );
}

/**
 * `kp project group level <group-url> --level`: the group's blocks of
 * the old level replaced by those of the new one, with the WebIDs in
 * effect, one write per container.
 */
export async function projectGroupLevel(
  ctx: ProjectContext,
  groupUrl: string,
  given: { level: string },
  questions: ProjectQuestions = {},
): Promise<CommandResult> {
  const level = checkGroupLevel(given.level);
  const { state, notInEffect, declined } = await prepareProject(ctx, questions);
  const group = groupByUrl(ctx, state, groupUrl);
  if (state.containers.every((a) => groupBlocks(a, group.iri).length === 0))
    throw new CommandError(
      "project-member-unknown",
      `The group ${group.id} is no member of this Project Pod; make it one with kp project group join.`,
    );
  const missing = [
    ...notInEffect,
    ...unwritable(state),
    // A `join` that stopped: this command changes blocks, it adds none.
    ...state.containers
      .filter((a) => groupBlocks(a, group.iri).length === 0)
      .map(
        (a) =>
          `${a.resource} (the group is no member there; complete it with kp project group join ${shellWord(group.iri)} --level ${level} --project ${shellWord(state.root)})`,
      ),
  ];
  for (const a of state.containers) {
    const r = await rewriteAcl(ctx.fetch, a, (quads, url) => {
      const blocks = groupBlocks({ ...a, url, quads }, group.iri);
      if (blocks.length === 0 || levelOf(blocks) === level) return quads;
      // The WebIDs in effect: those of the read block, which both levels
      // have, without who was answered no just now.
      const read = blocks.find((b) => !b.append);
      const agents = (
        read === undefined ? [] : agentsIn(quads, read.subject)
      ).filter((w) => !declined.has(`${group.iri} ${w}`));
      const rest = withoutGroup(quads, url, a, group);
      return [
        ...rest,
        ...groupBlockQuads(rest, url, a.resource, group, level, agents),
      ];
    });
    if (r.status === "not-in-effect")
      missing.push(`${a.resource} (${r.reason})`);
  }
  return finished(
    "changed",
    { group: group.id, level },
    missing,
    state.reported,
  );
}

/** `kp project group leave <group-url>`: the group's blocks out of every container. */
export async function projectGroupLeave(
  ctx: ProjectContext,
  groupUrl: string,
): Promise<CommandResult> {
  const leaving = localGroupId(projectKp(ctx.project), groupUrl);
  const { state, notInEffect, open } = await prepareProject(
    ctx,
    {},
    // Its own open additions go with its blocks.
    {
      removal: true,
      ...(leaving === null ? {} : { except: { group: leaving } }),
    },
  );
  const group = groupByUrl(ctx, state, groupUrl, true);
  // An ACL that cannot be read may still name it: then the command goes
  // on and says so.
  if (
    !state.unwritable.some(
      (r) => r.startsWith(`${state.kp}memory/`) && r !== `${state.kp}memory/`,
    ) &&
    state.containers.every((a) => groupBlocks(a, group.iri).length === 0)
  )
    throw new CommandError(
      "project-member-unknown",
      `The group ${group.id} is no member of this Project Pod.`,
    );
  const missing = [...notInEffect, ...unwritable(state)];
  for (const a of state.containers) {
    const r = await rewriteAcl(ctx.fetch, a, (quads, url) =>
      withoutGroup(quads, url, a, group),
    );
    if (r.status === "not-in-effect")
      missing.push(`${a.resource} (${r.reason})`);
  }
  return withOpen(
    finished("left", { group: group.id }, missing, state.reported),
    open,
  );
}

/**
 * `kp project group remove <id>`: deletes the group document on the
 * version read; refused with `group-has-topics` while a block names it,
 * or while the ACL of a memory container cannot be read.
 */
export async function projectGroupRemove(
  ctx: ProjectContext,
  id: string,
  questions: ProjectQuestions = {},
): Promise<CommandResult> {
  checkId(id);
  const { state, notInEffect } = await prepareProject(ctx, questions);
  const group = groupById(state, id);
  // A container whose ACL cannot be read may name the group: deleting
  // the document then would leave its blocks with no way to find them.
  const naming = [
    ...state.containers
      .filter((a) => groupBlocks(a, group.iri).length > 0)
      .map((a) => a.resource),
    ...state.unwritable.filter(
      (r) => r.startsWith(`${state.kp}memory/`) && r !== `${state.kp}memory/`,
    ),
  ];
  if (naming.length > 0)
    throw new CommandError(
      "group-has-topics",
      `The group ${id} is, or may be, a member of ${naming.join(", ")} (an ACL that cannot be read may name it); take it out with kp project group leave first.`,
    );
  if (group.read.status !== "ok" || group.read.etag === null)
    throw new CommandError(
      "group-invalid",
      `The group document ${group.doc} cannot be read with its version; nothing was deleted.`,
    );
  const gone = await deleteGroupAt(ctx.fetch, group.doc, group.read.etag);
  return finished(
    "removed",
    { group: id },
    gone.status === "written"
      ? notInEffect
      : [...notInEffect, `${group.doc} (${gone.status})`],
    state.reported,
  );
}
