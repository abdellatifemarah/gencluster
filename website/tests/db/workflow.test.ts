import { beforeAll, describe, expect, it } from "vitest";
import { starCoordinates } from "@/lib/star";
import { createDb, errorOf, USERS } from "./harness";

type Ctx = Awaited<ReturnType<typeof createDb>>;
let ctx: Ctx;

const profilePayload = (over: Record<string, unknown> = {}) => ({
  name_original: "Тестова Особа",
  birth: { year: null, month: null, day: null },
  death: { year: 2023, month: null, day: null },
  region_code: "UA-32",
  translations: {
    uk: {
      display_name: "Тестова Особа",
      summary: "Вигаданий тестовий запис.",
      biography: "Лише для автоматичних тестів.",
    },
  },
  sources: [{ title: "Тестове джерело", url: "https://example.test/source", type: "other" }],
  evidence_note: "PRIVATE-EVIDENCE-MARKER",
  ...over,
});

const saveDraft = (
  q: Ctx["owner"],
  kind: string,
  target: string | null,
  payload: unknown,
  rights = true,
  id: string | null = null,
) =>
  q<{ id: string }>("select public.save_draft($1, $2::public.submission_kind, $3, $4::jsonb, $5) as id", [
    id,
    kind,
    target,
    JSON.stringify(payload),
    rights,
  ]).then((r) => r[0].id);

const slugId = async (slug: string) =>
  (await ctx.owner<{ id: string }>("select id from public.profiles where slug = $1", [slug]))[0].id;

beforeAll(async () => {
  ctx = await createDb({ seed: true });
});

describe("public reads", () => {
  it("shows the seeded demo heritage catalog and an empty memorial", async () => {
    const rows = await ctx.as("anon", (q) => q("select slug, category, is_demo from public.profiles order by slug"));
    expect(rows).toHaveLength(5);
    expect(rows.every((r) => r.category === "heritage" && r.is_demo === true)).toBe(true);
    const memorial = await ctx.as("anon", (q) => q("select * from public.search_profiles('memorial')"));
    expect(memorial).toHaveLength(0);
  });

  it("refuses every direct write from anon and from a signed-in contributor", async () => {
    for (const actor of ["anon", "alice"] as const) {
      expect(
        await errorOf(
          ctx.as(actor, (q) =>
            q(
              "insert into public.profiles (slug, category, name_original, star_x, star_y, star_z) values ('x-y', 'memorial', 'X', 0, 0, 0)",
            ),
          ),
        ),
      ).toMatch(/permission denied/);
      expect(await errorOf(ctx.as(actor, (q) => q("update public.profiles set name_original = 'hacked'")))).toMatch(
        /permission denied/,
      );
      expect(await errorOf(ctx.as(actor, (q) => q("delete from public.profiles")))).toMatch(/permission denied/);
      expect(await errorOf(ctx.as(actor, (q) => q("update public.user_profiles set role = 'admin'")))).toMatch(
        /permission denied/,
      );
      expect(
        await errorOf(ctx.as(actor, (q) => q("insert into public.audit_log (action, entity_type) values ('x', 'y')"))),
      ).toMatch(/permission denied/);
    }
  });

  it("hides private tables from anon entirely", async () => {
    for (const table of ["submissions", "submission_notes", "audit_log", "user_profiles", "rate_limits"]) {
      expect(await errorOf(ctx.as("anon", (q) => q(`select * from public.${table}`)))).toMatch(/permission denied/);
    }
    expect(
      await errorOf(ctx.as("anon", (q) => q("select public.save_draft(null, 'profile', null, '{}'::jsonb, true)"))),
    ).toMatch(/permission denied/);
  });

  it("searches by name, region and year, without wildcard injection", async () => {
    const names = (rows: Record<string, unknown>[]) => rows.map((r) => r.slug);
    await ctx.as("anon", async (q) => {
      expect(names(await q("select * from public.search_profiles('heritage', 'франк')"))).toEqual(["ivan-franko"]);
      expect(names(await q("select * from public.search_profiles('heritage', 'українка')"))).toEqual([
        "lesya-ukrainka",
      ]);
      expect(names(await q("select * from public.search_profiles('heritage', 'franko')"))).toEqual(["ivan-franko"]);
      const en = await q(
        "select display_name, translation_locale, portrait_alt from public.search_profiles('heritage', 'Stus', null, null, null, 'en')",
      );
      expect(en[0]).toMatchObject({ display_name: "Vasyl Stus", translation_locale: "en" });
      expect(String(en[0].portrait_alt)).toMatch(/illustrative artwork/);
      expect(names(await q("select * from public.search_profiles('heritage', '%')"))).toEqual([]);
      expect(names(await q("select * from public.search_profiles('heritage', '_')"))).toEqual([]);
      expect(names(await q("select * from public.search_profiles('heritage', null, 'UA-46')"))).toEqual([
        "ivan-franko",
      ]);
      expect(names(await q("select * from public.search_profiles('heritage', null, null, 1920, 1990)"))).toEqual([
        "vasyl-stus",
        "mykhailo-hrushevsky",
      ]);
    });
  });

  it("falls back to the other language when a translation is not reviewed", async () => {
    const id = await slugId("vasyl-stus");
    await ctx.owner(
      "insert into public.profile_translations (profile_id, locale, display_name, reviewed) values ($1, 'ru', 'Unreviewed draft', false)",
      [id],
    );
    const rows = await ctx.as("anon", (q) => q("select public.get_profile('vasyl-stus', 'ru') as p"));
    expect((rows[0].p as { translation: { locale: string } }).translation.locale).toBe("uk");
    const direct = await ctx.as("anon", (q) =>
      q("select locale from public.profile_translations where profile_id = $1", [id]),
    );
    expect(direct.map((r) => r.locale).sort()).toEqual(["en", "uk"]); // the unreviewed row stays hidden
    await ctx.owner("update public.profile_translations set reviewed = true where profile_id = $1", [id]);
  });
});

describe("star coordinates", () => {
  it("match the TypeScript implementation and stay inside [-1, 1)", async () => {
    const rows = await ctx.owner<{ id: string; star_x: number; star_y: number; star_z: number }>(
      "select id, star_x, star_y, star_z from public.profiles",
    );
    for (const r of rows) {
      const ts = starCoordinates(r.id);
      expect(r.star_x).toBeCloseTo(ts.x, 12);
      expect(r.star_y).toBeCloseTo(ts.y, 12);
      expect(r.star_z).toBeCloseTo(ts.z, 12);
      for (const v of [r.star_x, r.star_y, r.star_z]) expect(v >= -1 && v < 1).toBe(true);
    }
  });

  it("never move, even for the database owner", async () => {
    const id = await slugId("ivan-franko");
    expect(await errorOf(ctx.owner("update public.profiles set star_x = 0.5 where id = $1", [id]))).toMatch(
      /profile_identity_is_immutable/,
    );
    const before = await ctx.owner("select star_x, star_y, star_z from public.profiles where id = $1", [id]);
    await ctx.owner("update public.profiles set name_original = name_original || ' ', birth_day = 28 where id = $1", [
      id,
    ]);
    await ctx.owner("update public.profiles set name_original = btrim(name_original), birth_day = 27 where id = $1", [
      id,
    ]);
    expect(await ctx.owner("select star_x, star_y, star_z from public.profiles where id = $1", [id])).toEqual(before);
  });

  it("retries deterministically on a collision", async () => {
    const id = "e0000000-0000-4000-8000-00000000000e";
    const first = starCoordinates(id, 0);
    // Occupy the first-choice coordinates with another row by pre-computing them.
    await ctx.owner("alter table public.profiles disable trigger profiles_assign_star");
    await ctx.owner(
      "insert into public.profiles (slug, category, name_original, star_x, star_y, star_z) values ('collision-holder', 'heritage', 'Holder', $1, $2, $3)",
      [first.x, first.y, first.z],
    );
    await ctx.owner("alter table public.profiles enable trigger profiles_assign_star");
    await ctx.owner(
      "insert into public.profiles (id, slug, category, name_original) values ($1, 'collision-second', 'heritage', 'Second')",
      [id],
    );
    const row = (
      await ctx.owner<{ star_x: number; star_y: number }>("select star_x, star_y from public.profiles where id = $1", [
        id,
      ])
    )[0];
    const second = starCoordinates(id, 1);
    expect(row.star_x).toBeCloseTo(second.x, 12);
    expect(row.star_y).toBeCloseTo(second.y, 12);
    await ctx.owner("delete from public.profiles where slug in ('collision-holder', 'collision-second')");
  });
});

describe("date rules", () => {
  it("keeps unknown and partial dates, rejects impossible ones", async () => {
    const ins = (cols: string, vals: string) =>
      ctx.owner(
        `insert into public.profiles (slug, category, name_original, ${cols}) values ('date-test', 'heritage', 'D', ${vals})`,
      );
    expect(await errorOf(ins("birth_precision, birth_year, birth_month", "'year', 1900, 5"))).toMatch(
      /profiles_birth_shape/,
    );
    expect(
      await errorOf(ins("birth_precision, birth_year, death_precision, death_year", "'year', 1950, 'year', 1900")),
    ).toMatch(/profiles_chronology/);
    await ins(
      "birth_precision, birth_year, death_precision, death_year, death_month",
      "'year', 1950, 'month', 1950, 3",
    );
    await ctx.owner("delete from public.profiles where slug = 'date-test'");
  });
});

describe("contributor workflow and isolation", () => {
  let draft: string;

  it("lets a contributor keep a private draft nobody else can read or change", async () => {
    draft = await ctx.as("alice", (q) => saveDraft(q, "profile", null, profilePayload(), false));
    expect(await ctx.as("alice", (q) => q("select id from public.submissions"))).toHaveLength(1);
    expect(await ctx.as("bob", (q) => q("select id from public.submissions"))).toHaveLength(0);
    expect(
      await errorOf(ctx.as("bob", (q) => saveDraft(q, "profile", null, { name_original: "stolen" }, true, draft))),
    ).toMatch(/not_editable/);
    expect(await errorOf(ctx.as("bob", (q) => q("select public.submit_submission($1)", [draft])))).toMatch(
      /not_editable/,
    );
    expect(await errorOf(ctx.as("bob", (q) => q("select public.delete_draft($1)", [draft])))).toMatch(/not_editable/);
  });

  it("requires the rights declaration, a name and some evidence before submitting", async () => {
    expect(await errorOf(ctx.as("alice", (q) => q("select public.submit_submission($1)", [draft])))).toMatch(
      /rights_not_declared/,
    );
    await ctx.as("alice", (q) => saveDraft(q, "profile", null, profilePayload({ name_original: " " }), true, draft));
    expect(await errorOf(ctx.as("alice", (q) => q("select public.submit_submission($1)", [draft])))).toMatch(
      /name_required/,
    );
    await ctx.as("alice", (q) =>
      saveDraft(q, "profile", null, profilePayload({ sources: [], evidence_note: "" }), true, draft),
    );
    expect(await errorOf(ctx.as("alice", (q) => q("select public.submit_submission($1)", [draft])))).toMatch(
      /evidence_required/,
    );
    await ctx.as("alice", (q) => saveDraft(q, "profile", null, profilePayload({ category: "heritage" }), true, draft));
    expect(await errorOf(ctx.as("alice", (q) => q("select public.submit_submission($1)", [draft])))).toMatch(
      /not_authorized/,
    );
    await ctx.as("alice", (q) => saveDraft(q, "profile", null, profilePayload(), true, draft));
    await ctx.as("alice", (q) => q("select public.submit_submission($1)", [draft]));
    const row = await ctx.as("alice", (q) => q("select status from public.submissions where id = $1", [draft]));
    expect(row[0].status).toBe("submitted");
  });

  it("locks a submitted entry and keeps it out of public view", async () => {
    expect(await errorOf(ctx.as("alice", (q) => saveDraft(q, "profile", null, profilePayload(), true, draft)))).toMatch(
      /not_editable/,
    );
    const pub = await ctx.as("anon", (q) => q("select * from public.search_profiles(null, 'Тестова')"));
    expect(pub).toHaveLength(0);
  });

  it("refuses moderation and role changes from contributors", async () => {
    for (const sql of [
      "select public.moderate_approve_profile($1, 'testova-osoba')",
      "select public.moderate_reject($1, 'no')",
      "select public.moderate_request_revision($1, 'fix')",
      "select public.add_submission_note($1, 'note')",
    ]) {
      expect(await errorOf(ctx.as("alice", (q) => q(sql, [draft])))).toMatch(/not_authorized/);
    }
    expect(await errorOf(ctx.as("alice", (q) => q("select public.set_user_role($1, 'admin')", [USERS.alice])))).toMatch(
      /not_authorized/,
    );
    expect(
      await errorOf(ctx.as("moderator", (q) => q("select public.set_user_role($1, 'moderator')", [USERS.bob]))),
    ).toMatch(/not_authorized/);
    expect(await errorOf(ctx.as("alice", (q) => q("select public.write_audit('x', 'y', null)")))).toMatch(
      /permission denied/,
    );
    expect(
      await errorOf(
        ctx.as("alice", (q) => q("select public.apply_profile_fields($1, '{}'::jsonb, $1)", [USERS.alice])),
      ),
    ).toMatch(/permission denied/);
  });

  it("supports request-revision, resubmission, approval and publication", async () => {
    await ctx.as("moderator", (q) => q("select public.add_submission_note($1, 'MODERATOR-ONLY-NOTE')", [draft]));
    await ctx.as("moderator", (q) => q("select public.moderate_request_revision($1, 'Додайте джерело')", [draft]));
    const seen = await ctx.as("alice", (q) =>
      q("select status, moderator_message from public.submissions where id = $1", [draft]),
    );
    expect(seen[0]).toMatchObject({ status: "needs_revision", moderator_message: "Додайте джерело" });
    expect(await ctx.as("alice", (q) => q("select * from public.submission_notes"))).toHaveLength(0);
    expect(await ctx.as("alice", (q) => q("select * from public.audit_log"))).toHaveLength(0);

    await ctx.as("alice", (q) => saveDraft(q, "profile", null, profilePayload(), true, draft));
    await ctx.as("alice", (q) => q("select public.submit_submission($1)", [draft]));
    await ctx.as("moderator", (q) => q("select public.moderate_approve_profile($1, 'testova-osoba')", [draft]));
    expect(
      await errorOf(
        ctx.as("moderator", (q) => q("select public.moderate_approve_profile($1, 'testova-osoba-2')", [draft])),
      ),
    ).toMatch(/invalid_state/);

    const pub = await ctx.as("anon", (q) => q("select public.get_profile('testova-osoba', 'uk') as p"));
    const p = pub[0].p as Record<string, unknown>;
    expect(p).toMatchObject({
      category: "memorial",
      birth_precision: "unknown",
      birth_year: null,
      death_precision: "year",
      death_year: 2023,
      death_month: null,
      is_demo: false,
    });
    expect(JSON.stringify(p)).not.toContain("PRIVATE-EVIDENCE-MARKER");
    expect((p.sources as unknown[]).length).toBe(1);

    const audit = await ctx.as("moderator", (q) => q("select action from public.audit_log order by id"));
    expect(audit.map((a) => a.action)).toEqual(
      expect.arrayContaining([
        "submission.create",
        "submission.submit",
        "submission.request_revision",
        "submission.approve_profile",
      ]),
    );
  });

  it("removes an unpublished profile from every public path", async () => {
    const id = await slugId("testova-osoba");
    await ctx.as("moderator", (q) => q("select public.set_profile_status($1, 'unpublished')", [id]));
    await ctx.as("anon", async (q) => {
      expect((await q("select public.get_profile('testova-osoba', 'uk') as p"))[0]?.p ?? null).toBeNull();
      expect(await q("select * from public.search_profiles(null, 'Тестова')")).toHaveLength(0);
      expect(await q("select id from public.profiles where id = $1", [id])).toHaveLength(0);
      expect(await q("select * from public.profile_translations where profile_id = $1", [id])).toHaveLength(0);
      expect(await q("select * from public.sources where profile_id = $1", [id])).toHaveLength(0);
    });
    expect(await errorOf(ctx.as("alice", (q) => q("select public.set_profile_status($1, 'published')", [id])))).toMatch(
      /not_authorized/,
    );
    await ctx.as("moderator", (q) => q("select public.set_profile_status($1, 'published')", [id]));
  });
});

describe("relationships and corrections", () => {
  it("publishes a link only after approval and only between published people", async () => {
    const lesya = await slugId("lesya-ukrainka");
    const stus = await slugId("vasyl-stus");
    const testova = await slugId("testova-osoba");
    const relCount = async () =>
      (
        (await ctx.as("anon", (q) => q("select public.get_profile('testova-osoba', 'uk') as p")))[0].p as {
          relations: unknown[];
        }
      ).relations.length;

    expect(
      await errorOf(
        ctx.as("alice", (q) =>
          saveDraft(q, "relationship", "f0000000-0000-4000-8000-00000000dead", {
            other_profile_id: lesya,
            type: "friend",
          }),
        ),
      ),
    ).toMatch(/target_not_found/);
    const self = await ctx.as("alice", (q) =>
      saveDraft(q, "relationship", testova, { other_profile_id: testova, type: "friend" }),
    );
    expect(await errorOf(ctx.as("alice", (q) => q("select public.submit_submission($1)", [self])))).toMatch(
      /target_not_found/,
    );

    const rel = await ctx.as("alice", (q) =>
      saveDraft(q, "relationship", testova, { other_profile_id: stus, type: "friend", evidence_note: "test" }),
    );
    await ctx.as("alice", (q) => q("select public.submit_submission($1)", [rel]));
    expect(await relCount()).toBe(0);
    await ctx.as("moderator", (q) => q("select public.moderate_approve_relationship($1)", [rel]));
    expect(await relCount()).toBe(1);

    const dup = await ctx.as("bob", (q) =>
      saveDraft(q, "relationship", stus, { other_profile_id: testova, type: "friend" }),
    );
    await ctx.as("bob", (q) => q("select public.submit_submission($1)", [dup]));
    expect(
      await errorOf(ctx.as("moderator", (q) => q("select public.moderate_approve_relationship($1)", [dup]))),
    ).toMatch(/relationship_exists/);

    await ctx.as("moderator", (q) => q("select public.set_profile_status($1, 'unpublished')", [stus]));
    expect(await relCount()).toBe(0);
    expect(
      await ctx.as("anon", (q) => q("select id from public.relationships where from_id = $1 or to_id = $1", [stus])),
    ).toHaveLength(0);
    await ctx.as("moderator", (q) => q("select public.set_profile_status($1, 'published')", [stus]));
    expect(await relCount()).toBe(1);

    const relId = (
      await ctx.owner<{ id: string }>("select id from public.relationships where from_id = $1 or to_id = $1", [testova])
    )[0].id;
    await ctx.as("moderator", (q) => q("select public.set_relationship_status($1, 'rejected')", [relId]));
    expect(await relCount()).toBe(0);
    expect(
      await errorOf(
        ctx.owner("insert into public.relationships (from_id, to_id, type) values ($1, $1, 'friend')", [lesya]),
      ),
    ).toMatch(/relationships_no_self/);
  });

  it("applies an approved correction without moving the star", async () => {
    const id = await slugId("testova-osoba");
    const before = (await ctx.owner("select star_x, star_y, star_z from public.profiles where id = $1", [id]))[0];
    const c = await ctx.as("bob", (q) =>
      saveDraft(q, "correction", id, {
        description: "Уточнення дати",
        changes: {
          birth: { year: 1980, month: 5 },
          translations: { uk: { display_name: "Тестова Особа (уточнено)" } },
        },
      }),
    );
    await ctx.as("bob", (q) => q("select public.submit_submission($1)", [c]));
    const still = (await ctx.as("anon", (q) => q("select public.get_profile('testova-osoba', 'uk') as p")))[0]
      .p as Record<string, unknown>;
    expect(still.birth_year).toBeNull();
    await ctx.as("moderator", (q) => q("select public.moderate_approve_correction($1)", [c]));
    const after = (await ctx.as("anon", (q) => q("select public.get_profile('testova-osoba', 'uk') as p")))[0]
      .p as Record<string, unknown>;
    expect(after).toMatchObject({
      birth_precision: "month",
      birth_year: 1980,
      birth_month: 5,
      birth_day: null,
      star_x: before.star_x,
      star_y: before.star_y,
      star_z: before.star_z,
    });
    expect((after.translation as { display_name: string }).display_name).toBe("Тестова Особа (уточнено)");
  });

  it("lets a moderator reject with a message and flag duplicates", async () => {
    const id = await slugId("testova-osoba");
    const c = await ctx.as("bob", (q) => saveDraft(q, "correction", id, { description: "spam" }));
    await ctx.as("bob", (q) => q("select public.submit_submission($1)", [c]));
    expect(await errorOf(ctx.as("moderator", (q) => q("select public.moderate_reject($1, ' ')", [c])))).toMatch(
      /message_required/,
    );
    await ctx.as("moderator", (q) => q("select public.moderate_reject($1, 'Недостатньо даних')", [c]));
    expect((await ctx.as("bob", (q) => q("select status from public.submissions where id = $1", [c])))[0].status).toBe(
      "rejected",
    );
    const stus = await slugId("vasyl-stus");
    await ctx.as("moderator", (q) => q("select public.flag_duplicate($1, $2)", [id, stus]));
    expect(await errorOf(ctx.as("bob", (q) => q("select public.flag_duplicate($1, null)", [id])))).toMatch(
      /not_authorized/,
    );
  });
});

describe("roles and limits", () => {
  it("lets only an admin change roles, never their own", async () => {
    expect(
      await errorOf(ctx.as("admin", (q) => q("select public.set_user_role($1, 'contributor')", [USERS.admin]))),
    ).toMatch(/cannot_change_own_role/);
    await ctx.as("admin", (q) => q("select public.set_user_role($1, 'moderator')", [USERS.bob]));
    expect((await ctx.as("bob", (q) => q("select public.is_moderator() as m")))[0].m).toBe(true);
    await ctx.as("admin", (q) => q("select public.set_user_role($1, 'contributor')", [USERS.bob]));
    expect((await ctx.as("bob", (q) => q("select public.is_moderator() as m")))[0].m).toBe(false);
  });

  it("rate-limits submissions per user", async () => {
    const fresh = await createDb();
    let last = "";
    for (let i = 0; i < 11; i++) {
      const id = await fresh.as("alice", (q) => saveDraft(q, "profile", null, profilePayload()));
      const p = fresh.as("alice", (q) => q("select public.submit_submission($1)", [id]));
      if (i < 10) await p;
      else last = await errorOf(p);
    }
    expect(last).toMatch(/rate_limited/);
    await fresh.db.close();
  });

  it("refuses a submission that points at a file outside the author's own upload folder", async () => {
    const fresh = await createDb();
    const key = (owner: string) => `${owner}/11111111-2222-4333-8444-555555555555.webp`;
    for (const bad of [key(USERS.bob), "../secret.webp", `${USERS.alice}/x.png`, ""]) {
      const id = await fresh.as("alice", (q) =>
        saveDraft(q, "profile", null, profilePayload({ media: [{ key: bad, alt: "a" }] })),
      );
      expect(await errorOf(fresh.as("alice", (q) => q("select public.submit_submission($1)", [id])))).toMatch(
        /invalid_payload/,
      );
    }
    const ok = await fresh.as("alice", (q) =>
      saveDraft(q, "profile", null, profilePayload({ media: [{ key: key(USERS.alice), alt: "a" }] })),
    );
    await fresh.as("alice", (q) => q("select public.submit_submission($1)", [ok]));
    await fresh.as("moderator", (q) => q("select public.moderate_approve_profile($1, 'with-photo')", [ok]));
    // The photo exists as a pending row and is invisible to the public until cleared.
    expect(await fresh.owner("select status from public.media")).toEqual([{ status: "pending" }]);
    expect(await fresh.as("anon", (q) => q("select * from public.media"))).toHaveLength(0);
    await fresh.db.close();
  });

  it("caps open drafts and payload size", async () => {
    const fresh = await createDb();
    for (let i = 0; i < 20; i++) await fresh.as("bob", (q) => saveDraft(q, "profile", null, { n: i }));
    expect(await errorOf(fresh.as("bob", (q) => saveDraft(q, "profile", null, {})))).toMatch(/too_many_drafts/);
    expect(await errorOf(fresh.as("alice", (q) => saveDraft(q, "profile", null, { big: "x".repeat(70000) })))).toMatch(
      /payload_too_large/,
    );
    await fresh.db.close();
  });
});
