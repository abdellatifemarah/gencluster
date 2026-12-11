import fs from "node:fs";
import path from "node:path";
import { beforeAll, describe, expect, it } from "vitest";
import { starCoordinates } from "@/lib/star";
import { createDb, dir, errorOf, USERS } from "./harness";

type Ctx = Awaited<ReturnType<typeof createDb>>;
let ctx: Ctx;
let spaceA: string; // alice's family
let spaceB: string; // bob's family
type Q = Ctx["owner"];

const one = async <T>(q: Q, sql: string, params: unknown[] = []) => (await q<{ v: T }>(sql, params))[0].v;
const flags = (on: boolean, keys = ["family_spaces", "threads_of_life"]) =>
  ctx.owner("update public.feature_flags set enabled = $1 where key = any($2)", [on, keys]);
const person = (q: Q, space: string, p: Record<string, unknown>, id: string | null = null) =>
  one<string>(q, "select public.save_family_person($1, $2, $3::jsonb) as v", [space, id, JSON.stringify(p)]);
const invite = async (q: Q, space: string, role = "viewer") =>
  (
    await q<{ invitation_id: string; token: string }>("select * from public.create_family_invitation($1, $2)", [
      space,
      role,
    ])
  )[0];

const col = (table: string) => (table === "family_spaces" ? "id" : "space_id");
const FAMILY_TABLES = [
  "family_spaces",
  "family_members",
  "family_invitations",
  "family_persons",
  "family_relations",
  "family_stories",
  "family_story_persons",
  "family_media",
  "family_audit",
];

beforeAll(async () => {
  ctx = await createDb({ seed: true });
});

describe("feature flag", () => {
  it("is off by default and closes every entry point, not just the interface", async () => {
    expect(await ctx.owner("select key from public.feature_flags where enabled")).toEqual([]);
    expect(await errorOf(ctx.as("alice", (q) => q("select public.create_family_space('X')")))).toMatch(
      /feature_disabled/,
    );
    expect(await errorOf(ctx.as("alice", (q) => q("select public.accept_family_invitation('x')")))).toMatch(
      /feature_disabled/,
    );
    expect(await errorOf(ctx.as("anon", (q) => q("select public.create_family_space('X')")))).toMatch(
      /permission denied/,
    );
  });

  it("can be switched only by an admin", async () => {
    for (const actor of ["alice", "moderator"] as const) {
      expect(await errorOf(ctx.as(actor, (q) => q("select public.set_feature_flag('family_spaces', true)")))).toMatch(
        /not_authorized/,
      );
    }
    expect(await errorOf(ctx.as("alice", (q) => q("update public.feature_flags set enabled = true")))).toMatch(
      /permission denied/,
    );
    await ctx.as("admin", (q) => q("select public.set_feature_flag('family_spaces', true)"));
    await ctx.as("admin", (q) => q("select public.set_feature_flag('threads_of_life', true)"));
    expect(await ctx.as("anon", (q) => one<boolean>(q, "select public.feature_enabled('family_spaces') as v"))).toBe(
      true,
    );
  });
});

describe("spaces, invitations and roles", () => {
  it("creates a space with its creator as owner", async () => {
    spaceA = await ctx.as("alice", (q) => one<string>(q, "select public.create_family_space('Родина А') as v"));
    spaceB = await ctx.as("bob", (q) => one<string>(q, "select public.create_family_space('Family B') as v"));
    expect(await ctx.as("alice", (q) => q("select name from public.family_spaces"))).toEqual([{ name: "Родина А" }]);
    expect(await ctx.as("alice", (q) => q("select role from public.family_members"))).toEqual([{ role: "owner" }]);
    expect(await errorOf(ctx.as("alice", (q) => q("select public.create_family_space('  ')")))).toMatch(
      /name_required/,
    );
  });

  it("invites by single-use, expiring token; only the hash is stored and nobody can read it", async () => {
    const inv = await ctx.as("alice", (q) => invite(q, spaceA, "editor"));
    expect(inv.token).toMatch(/^[0-9a-f]{64}$/);
    const stored = await ctx.owner<{ token_hash: string }>(
      "select token_hash from public.family_invitations where id = $1",
      [inv.invitation_id],
    );
    expect(stored[0].token_hash).not.toBe(inv.token);
    expect(await errorOf(ctx.as("alice", (q) => q("select token_hash from public.family_invitations")))).toMatch(
      /permission denied/,
    );

    expect(await errorOf(ctx.as("carol", (q) => q("select public.accept_family_invitation('wrong')")))).toMatch(
      /invitation_invalid/,
    );
    expect(
      await ctx.as("carol", (q) => one<string>(q, "select public.accept_family_invitation($1) as v", [inv.token])),
    ).toBe(spaceA);
    expect(await errorOf(ctx.as("bob", (q) => q("select public.accept_family_invitation($1)", [inv.token])))).toMatch(
      /invitation_invalid/,
    ); // used
    expect(await ctx.as("carol", (q) => one<string>(q, "select public.family_role($1) as v", [spaceA]))).toBe("editor");

    const expired = await ctx.as("alice", (q) => invite(q, spaceA));
    await ctx.owner("update public.family_invitations set expires_at = now() - interval '1 minute' where id = $1", [
      expired.invitation_id,
    ]);
    expect(
      await errorOf(ctx.as("bob", (q) => q("select public.accept_family_invitation($1)", [expired.token]))),
    ).toMatch(/invitation_invalid/);

    const revoked = await ctx.as("alice", (q) => invite(q, spaceA));
    expect(
      await errorOf(ctx.as("carol", (q) => q("select public.revoke_family_invitation($1)", [revoked.invitation_id]))),
    ).toMatch(/not_authorized/);
    await ctx.as("alice", (q) => q("select public.revoke_family_invitation($1)", [revoked.invitation_id]));
    expect(
      await errorOf(ctx.as("bob", (q) => q("select public.accept_family_invitation($1)", [revoked.token]))),
    ).toMatch(/invitation_invalid/);
    expect(
      await errorOf(ctx.as("alice", (q) => q("select * from public.create_family_invitation($1, 'owner')", [spaceA]))),
    ).toMatch(/invalid_role/);
  });

  it("only owners manage members, and the last owner cannot be removed or demoted", async () => {
    expect(
      await errorOf(ctx.as("carol", (q) => q("select * from public.create_family_invitation($1, 'viewer')", [spaceA]))),
    ).toMatch(/not_authorized/);
    expect(
      await errorOf(
        ctx.as("carol", (q) => q("select public.set_family_member_role($1, $2, 'owner')", [spaceA, USERS.carol])),
      ),
    ).toMatch(/not_authorized/);
    expect(
      await errorOf(
        ctx.as("alice", (q) => q("select public.set_family_member_role($1, $2, 'viewer')", [spaceA, USERS.alice])),
      ),
    ).toMatch(/last_owner/);
    expect(
      await errorOf(ctx.as("alice", (q) => q("select public.remove_family_member($1, $2)", [spaceA, USERS.alice]))),
    ).toMatch(/last_owner/);
    await ctx.as("alice", (q) => q("select public.set_family_member_role($1, $2, 'viewer')", [spaceA, USERS.carol]));
    expect(await errorOf(ctx.as("carol", (q) => person(q, spaceA, { full_name: "X" })))).toMatch(/not_authorized/); // viewer
    await ctx.as("alice", (q) => q("select public.set_family_member_role($1, $2, 'editor')", [spaceA, USERS.carol]));
  });
});

describe("people, consent and relations", () => {
  let grandma: string;
  let mum: string;
  let me: string;

  it("records a living person only with consent, and keeps the star fixed", async () => {
    expect(
      await errorOf(ctx.as("alice", (q) => person(q, spaceA, { full_name: "Жива Людина", is_living: true }))),
    ).toMatch(/consent_required/);
    expect(
      await errorOf(
        ctx.as("alice", (q) =>
          person(q, spaceA, { full_name: "Жива Людина", is_living: true, consent_given: true, consent_note: " " }),
        ),
      ),
    ).toMatch(/consent_required/);
    me = await ctx.as("alice", (q) =>
      person(q, spaceA, {
        full_name: "LIVING-PERSON-MARKER",
        is_living: true,
        consent_given: true,
        consent_note: "Agreed in person",
        birth_year: 1990,
      }),
    );
    grandma = await ctx.as("carol", (q) =>
      person(q, spaceA, {
        full_name: "Бабуся",
        is_living: false,
        birth_year: 1930,
        death_year: 2001,
        note: "PRIVATE-NOTE-MARKER",
      }),
    );
    mum = await ctx.as("alice", (q) => person(q, spaceA, { full_name: "Мама", is_living: false, birth_year: 1958 }));

    const row = (
      await ctx.owner<{ star_x: number; star_y: number; star_z: number; consent_status: string }>(
        "select * from public.family_persons where id = $1",
        [me],
      )
    )[0];
    expect([row.star_x, row.star_y, row.star_z]).toEqual(Object.values(starCoordinates(me)));
    expect(row.consent_status).toBe("given");
    await ctx.as("alice", (q) =>
      person(
        q,
        spaceA,
        {
          full_name: "LIVING-PERSON-MARKER (renamed)",
          is_living: true,
          consent_given: true,
          consent_note: "Agreed in person",
        },
        me,
      ),
    );
    const after = (
      await ctx.owner<{ star_x: number }>("select star_x from public.family_persons where id = $1", [me])
    )[0];
    expect(after.star_x).toBe(row.star_x);
    expect(await errorOf(ctx.owner("update public.family_persons set star_x = 0 where id = $1", [me]))).toMatch(
      /person_identity_is_immutable/,
    );
    expect(await errorOf(ctx.as("alice", (q) => person(q, spaceA, { full_name: "X", birth_month: 5 })))).toMatch(
      /invalid_date/,
    );
    // A living person can never be tied to a public page.
    expect(
      await errorOf(
        ctx.as("alice", (q) =>
          person(q, spaceA, {
            full_name: "X",
            is_living: true,
            consent_given: true,
            consent_note: "ok",
            linked_slug: "ivan-franko",
          }),
        ),
      ),
    ).toMatch(/invalid_payload/);
  });

  it("stores relations as stated, never across families, never contradictory", async () => {
    const rel = (q: Q, from: string, to: string, type: string, space = spaceA) =>
      one<string>(q, "select public.save_family_relation($1, $2, $3, $4) as v", [space, from, to, type]);
    await ctx.as("alice", (q) => rel(q, grandma, mum, "parent"));
    await ctx.as("carol", (q) => rel(q, mum, me, "parent"));
    expect(await errorOf(ctx.as("alice", (q) => rel(q, mum, grandma, "parent")))).toMatch(/relationship_exists/);
    expect(await errorOf(ctx.as("alice", (q) => rel(q, grandma, mum, "parent")))).toMatch(/relationship_exists/);
    expect(await errorOf(ctx.as("alice", (q) => rel(q, me, me, "sibling")))).toMatch(/invalid_payload/);
    const bobPerson = await ctx.as("bob", (q) => person(q, spaceB, { full_name: "Bob's father" }));
    expect(await errorOf(ctx.as("alice", (q) => rel(q, me, bobPerson, "sibling")))).toMatch(/target_not_found/);
    expect(await errorOf(ctx.as("bob", (q) => rel(q, me, bobPerson, "sibling", spaceB)))).toMatch(/target_not_found/);
    // Two people sharing a surname get no automatic link.
    await ctx.as("alice", (q) => person(q, spaceA, { full_name: "Бабуся" }));
    expect(
      await one<string>(ctx.owner, "select count(*)::text as v from public.family_relations where space_id = $1", [
        spaceA,
      ]),
    ).toBe("2");
  });

  it("saves the family's own layout for its constellation", async () => {
    await ctx.as("alice", (q) =>
      q("select public.set_family_layout($1, $2::jsonb)", [
        spaceA,
        JSON.stringify([
          { id: grandma, x: 0.25, y: 0.1 },
          { id: me, x: 7, y: -3 },
        ]),
      ]),
    );
    const rows = await ctx.owner<{ layout_x: number; layout_y: number }>(
      "select layout_x, layout_y from public.family_persons where id = any($1) order by layout_x",
      [[grandma, me]],
    );
    expect(rows).toEqual([
      { layout_x: 0.25, layout_y: 0.1 },
      { layout_x: 1, layout_y: 0 },
    ]);
    const bobPerson = (
      await ctx.owner<{ id: string }>("select id from public.family_persons where space_id = $1", [spaceB])
    )[0].id;
    await ctx.as("alice", (q) =>
      q("select public.set_family_layout($1, $2::jsonb)", [
        spaceA,
        JSON.stringify([{ id: bobPerson, x: 0.5, y: 0.5 }]),
      ]),
    );
    expect(
      (
        await ctx.owner<{ layout_x: number | null }>("select layout_x from public.family_persons where id = $1", [
          bobPerson,
        ])
      )[0].layout_x,
    ).toBeNull();
    expect(
      await errorOf(ctx.as("alice", (q) => q("select public.set_family_layout($1, '{}'::jsonb)", [spaceA]))),
    ).toMatch(/invalid_payload/);
  });

  it("keeps stories separate from relations and limits them to the space's own people", async () => {
    const bobPerson = (
      await ctx.owner<{ id: string }>("select id from public.family_persons where space_id = $1", [spaceB])
    )[0].id;
    const story = await ctx.as("carol", (q) =>
      one<string>(q, "select public.save_family_story($1, null, $2::jsonb) as v", [
        spaceA,
        JSON.stringify({
          kind: "letter",
          title: "Лист",
          body: "STORY-BODY-MARKER",
          event_year: 1975,
          person_ids: [grandma, mum, bobPerson],
        }),
      ]),
    );
    const linked = await ctx.owner<{ person_id: string }>(
      "select person_id from public.family_story_persons where story_id = $1",
      [story],
    );
    expect(linked.map((r) => r.person_id).sort()).toEqual([grandma, mum].sort());
    expect(
      await one<string>(ctx.owner, "select count(*)::text as v from public.family_relations where space_id = $1", [
        spaceA,
      ]),
    ).toBe("2");
    expect(
      await errorOf(
        ctx.as("carol", (q) =>
          q("select public.save_family_story($1, null, $2::jsonb)", [
            spaceA,
            JSON.stringify({ kind: "poem", title: "x" }),
          ]),
        ),
      ),
    ).toMatch(/invalid_payload/);

    const key = `${spaceA}/11111111-2222-4333-8444-555555555555.mp3`;
    const add = (q: Q, k: string, original: boolean, space = spaceA) =>
      q("select public.add_family_media($1, $2, 'audio', 'Voice', null, $3, $4)", [space, k, story, original]);
    expect(await errorOf(ctx.as("alice", (q) => add(q, key, false)))).toMatch(/original_required/); // no synthetic audio
    expect(
      await errorOf(ctx.as("alice", (q) => add(q, `${spaceB}/11111111-2222-4333-8444-555555555555.mp3`, true))),
    ).toMatch(/invalid_payload/);
    expect(
      await errorOf(ctx.as("bob", (q) => add(q, `${spaceB}/11111111-2222-4333-8444-555555555555.mp3`, true, spaceB))),
    ).toMatch(/target_not_found/);
    await ctx.as("alice", (q) => add(q, key, true));
  });

  it("is invisible and unreachable from outside the family, moderators and admins included", async () => {
    for (const actor of ["bob", "moderator", "admin"] as const) {
      for (const table of FAMILY_TABLES) {
        const rows = await ctx
          .as(actor, (q) => q(`select * from public.${table} where ${col(table)} = $1`, [spaceA]))
          .catch((e) => String(e));
        expect(rows, `${actor} reads ${table}`).toSatisfy(
          (r: unknown) => (Array.isArray(r) && r.length === 0) || /permission denied/.test(String(r)),
        );
      }
      const calls: [string, unknown[]][] = [
        ["select public.rename_family_space($1, 'x')", [spaceA]],
        ["select public.delete_family_space($1)", [spaceA]],
        ["select * from public.create_family_invitation($1, 'viewer')", [spaceA]],
        ["select public.set_family_member_role($1, $2, 'owner')", [spaceA, USERS[actor]]],
        ["select public.remove_family_member($1, $2)", [spaceA, USERS.carol]],
        ["select public.set_family_notify($1, true)", [spaceA]],
        ["select public.set_family_display_name($1, 'x')", [spaceA]],
        ['select public.save_family_person($1, null, \'{"full_name":"x"}\'::jsonb)', [spaceA]],
        ['select public.save_family_person($1, $2, \'{"full_name":"x"}\'::jsonb)', [spaceA, me]],
        ["select public.delete_family_person($1)", [me]],
        ["select public.withdraw_family_consent($1)", [me]],
        ["select public.save_family_relation($1, $2, $3, 'other')", [spaceA, me, grandma]],
        ["select public.set_family_layout($1, '[]'::jsonb)", [spaceA]],
        ['select public.save_family_story($1, null, \'{"kind":"story","title":"x"}\'::jsonb)', [spaceA]],
      ];
      for (const [sql, params] of calls) {
        expect(await errorOf(ctx.as(actor, (q) => q(sql, params))), `${actor}: ${sql}`).toMatch(
          /not_found|not_authorized/,
        );
      }
    }
    for (const table of [...FAMILY_TABLES]) {
      expect(await errorOf(ctx.as("anon", (q) => q(`select * from public.${table}`)))).toMatch(/permission denied/);
    }
    for (const table of FAMILY_TABLES) {
      expect(await errorOf(ctx.as("alice", (q) => q(`delete from public.${table}`))), table).toMatch(
        /permission denied/,
      );
    }
  });

  it("never leaks into any public read path", async () => {
    const markers = /LIVING-PERSON-MARKER|PRIVATE-NOTE-MARKER|STORY-BODY-MARKER|Бабуся|Мама/;
    for (const actor of ["anon", "bob"] as const) {
      const dump = await ctx.as(actor, async (q) =>
        JSON.stringify([
          await q("select * from public.search_profiles(null, null, null, null, null, 'uk', 500, 0)"),
          await q("select * from public.search_profiles(null, 'MARKER')"),
          await q("select public.get_profile('ivan-franko', 'uk')"),
          await q("select * from public.profiles"),
          await q("select * from public.profile_translations"),
          await q("select * from public.relationships"),
          await q("select * from public.media"),
          await q("select * from public.sources"),
        ]),
      );
      expect(dump).not.toMatch(markers);
    }
    expect(await one<string>(ctx.owner, "select count(*)::text as v from public.profiles")).toBe("5"); // untouched
  });

  it("withdrawing consent removes the living person entirely; the log keeps no names", async () => {
    expect(await errorOf(ctx.as("alice", (q) => q("select public.withdraw_family_consent($1)", [grandma])))).toMatch(
      /not_found/,
    ); // not living
    await ctx.as("carol", (q) => q("select public.withdraw_family_consent($1)", [me]));
    expect(await ctx.owner("select 1 from public.family_persons where id = $1", [me])).toEqual([]);
    expect(
      await ctx.owner("select 1 from public.family_relations where from_person = $1 or to_person = $1", [me]),
    ).toEqual([]);
    const log = JSON.stringify(
      await ctx.as("alice", (q) => q("select action, detail from public.family_audit where space_id = $1", [spaceA])),
    );
    expect(log).toMatch(/consent_withdrawn_person_removed/);
    expect(log).not.toMatch(/MARKER|Бабуся|Мама|Лист/);
    expect(await ctx.as("carol", (q) => q("select * from public.family_audit"))).toEqual([]); // owners only
  });

  it("turning the flag off hides everything at once", async () => {
    await flags(false, ["threads_of_life"]);
    expect(await ctx.as("alice", (q) => q("select * from public.family_stories"))).toEqual([]);
    expect(await ctx.as("alice", (q) => q("select id from public.family_persons"))).not.toEqual([]);
    await flags(false);
    expect(await ctx.as("alice", (q) => q("select id from public.family_persons"))).toEqual([]);
    expect(await ctx.as("alice", (q) => q("select id from public.family_spaces"))).toEqual([]);
    expect(await errorOf(ctx.as("alice", (q) => person(q, spaceA, { full_name: "x" })))).toMatch(/feature_disabled/);
    await flags(true);
  });

  it("deleting a space removes its data and reports the files to delete", async () => {
    const keys = await ctx.as("alice", (q) => one<string[]>(q, "select public.delete_family_space($1) as v", [spaceA]));
    expect(keys).toEqual([`${spaceA}/11111111-2222-4333-8444-555555555555.mp3`]);
    for (const table of FAMILY_TABLES.filter((t) => t !== "family_audit")) {
      expect(await ctx.owner(`select 1 from public.${table} where ${col(table)} = $1`, [spaceA]), table).toEqual([]);
    }
    expect(await ctx.owner("select 1 from public.family_persons where space_id = $1", [spaceB])).not.toEqual([]);
  });
});

describe("an owner's account is deleted", () => {
  it("hands the space to the longest-standing editor, or removes it when nobody is left", async () => {
    const fresh = await createDb();
    await fresh.owner("update public.feature_flags set enabled = true where key = 'family_spaces'");
    const space = await fresh.as("alice", (q) => one<string>(q, "select public.create_family_space('Heirs') as v"));
    for (const [who, role] of [
      ["bob", "viewer"],
      ["carol", "editor"],
    ] as const) {
      const token = (
        await fresh.as("alice", (q) =>
          q<{ token: string }>("select * from public.create_family_invitation($1, $2)", [space, role]),
        )
      )[0].token;
      await fresh.as(who, (q) => q("select public.accept_family_invitation($1)", [token]));
    }
    await fresh.owner("delete from auth.users where id = $1", [USERS.alice]);
    expect(
      await fresh.owner("select user_id, role from public.family_members where space_id = $1 order by role", [space]),
    ).toEqual([
      { user_id: USERS.carol, role: "owner" },
      { user_id: USERS.bob, role: "viewer" },
    ]);
    expect(
      await fresh.owner(
        "select action from public.family_audit where space_id = $1 and action = 'ownership_inherited'",
        [space],
      ),
    ).toHaveLength(1);
    await fresh.owner("delete from auth.users where id = any($1)", [[USERS.carol]]);
    expect(await fresh.owner("select user_id, role from public.family_members where space_id = $1", [space])).toEqual([
      { user_id: USERS.bob, role: "owner" },
    ]);
    await fresh.owner("delete from auth.users where id = $1", [USERS.bob]);
    expect(await fresh.owner("select 1 from public.family_spaces where id = $1", [space])).toEqual([]);
    expect(
      await fresh.owner(
        "select action from public.family_audit where space_id = $1 and action = 'space_removed_no_members'",
        [space],
      ),
    ).toHaveLength(1);
    await fresh.db.close();
  });
});

describe("migration rollback", () => {
  it("applies, rolls back and applies again without touching Phase 1 data", async () => {
    const fresh = await createDb({ seed: true });
    const sql = (f: string) => fs.readFileSync(path.join(dir, f), "utf8");
    await fresh.db.exec(sql("rollback/0007_family_down.sql"));
    expect(
      await fresh.owner(
        "select 1 from pg_tables where schemaname = 'public' and (tablename like 'family_%' or tablename = 'feature_flags')",
      ),
    ).toEqual([]);
    expect(
      await fresh.owner(
        "select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname like '%family%'",
      ),
    ).toEqual([]);
    expect((await fresh.as("anon", (q) => q("select * from public.search_profiles('heritage')"))).length).toBe(5);
    await fresh.db.exec(sql("migrations/0007_family.sql"));
    expect(await fresh.owner("select count(*)::int as n from public.feature_flags")).toEqual([{ n: 4 }]);
    await fresh.db.close();
  });
});
