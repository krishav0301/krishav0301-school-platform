import { beforeAll, describe, expect, it } from "vitest";

import { parsePack } from "../src/core/config";
import lahanJson from "../../../packs/lahan-manakamana/pack.json";
import { call, db, person, seedSections, type Person } from "./academics-helpers";
import { addSubject, examTerm, pattern, resultsClass, runTerminal } from "./results-helpers";
import type { ClassFixture } from "./schoolday-helpers";

/**
 * The first school's new grading through the real routes (the PM, 2026-12-04): the marks card, the results screens and the
 * stored rows agree, and a card published before the change reads under the new rules too.
 */

const lahan = parsePack(lahanJson).school.gradeSheet!;
const on = JSON.stringify(lahan);
const off = JSON.stringify({ ...lahan, passFromScale: false });
const setSchool = (layout: string) =>
  db.prepare("INSERT INTO school (id, name, short_name, grade_sheet_json, pass_marks_per_subject) VALUES (1, 'Test school', 'Test', ?1, 1) ON CONFLICT (id) DO UPDATE SET grade_sheet_json = excluded.grade_sheet_json, pass_marks_per_subject = 1").bind(layout).run();

let coordinator: Person;

/** Two students, a 75 + 25 subject and a theory subject. Pupil 0: practical 36 per cent. Pupil 1: 40 per cent everywhere. */
async function published(layout: string): Promise<{ fixture: ClassFixture; terminalId: string }> {
  await setSchool(layout);
  const term = await examTerm(pattern(false, [{ name: "First", weight: 100, hasPractical: true }]));
  const fixture = await resultsClass("plus2", 2, term);
  const science = await addSubject(fixture, { full: 100, practical: 25 });
  const nepali = await addSubject(fixture, { full: 100 });
  const response = await runTerminal(fixture, [science, nepali], term.terminals[0]!, (pupil, part, subject) => (pupil === 1 ? 40 : subject === 1 ? 80 : part === 0 ? 90 : 36), coordinator);
  expect(response.status).toBe(201);
  return { fixture, terminalId: term.terminals[0]! };
}

interface Row {
  percentHundredths: number;
  passed: boolean | null;
  outcome: string;
  cardId: string;
  subjects: { grade: string | null; passed: boolean | null }[];
}
const sheet = async (fixture: ClassFixture, path: string) => (await (await call(`/api/results/classes/${fixture.classId}/${path}`, { cookie: coordinator.cookie })).json()) as { graded: boolean; students: Row[] };
const byPercent = (rows: Row[]) => [...rows].sort((a, b) => b.percentHundredths - a.percentHundredths);

async function check(fixture: ClassFixture, terminalId: string) {
  for (const path of [`terminals/${terminalId}/sheet`, "final/sheet"]) {
    const read = await sheet(fixture, path);
    expect(read.graded, path).toBe(true);
    const [first, second] = byPercent(read.students);
    expect([first!.percentHundredths, first!.outcome, first!.passed], path).toEqual([7825, "B+", false]);
    expect(first!.subjects.map((s) => s.grade).sort(), path).toEqual(["A", "NG"]);
    expect([second!.percentHundredths, second!.outcome, second!.passed], path).toEqual([4000, "C", true]);
    expect(second!.subjects.map((s) => [s.grade, s.passed]), path).toEqual([["C", true], ["C", true]]);
  }
  const first = byPercent((await sheet(fixture, "final/sheet")).students)[0]!;
  const card = (await (await call(`/api/results/cards/${first.cardId}`, { cookie: coordinator.cookie })).json()) as { body: { outcome: string; passed: boolean } };
  expect([card.body.outcome, card.body.passed]).toEqual(["B+", false]);
  const gradeSheet = (await (await call(`/api/results/grade-sheets/${first.cardId}`, { cookie: coordinator.cookie })).json()) as { percentHundredths: number; overallGrade: string; subjects: { finalGrade: string }[] };
  expect([gradeSheet.percentHundredths, gradeSheet.overallGrade]).toEqual([7825, "B+"]);
  expect(gradeSheet.subjects.map((s) => s.finalGrade).sort()).toEqual(["A", "NG"]);
}

const stored = async (fixture: ClassFixture) =>
  (
    await db
      .prepare("SELECT mc.percent_hundredths AS p, mc.outcome AS o, mc.passed AS s FROM marks_cards mc JOIN result_publications rp ON rp.id = mc.publication_id JOIN classes c ON c.id = rp.class_id WHERE c.public_id = ?1 AND rp.terminal_id IS NULL ORDER BY mc.percent_hundredths DESC")
      .bind(fixture.classId)
      .all<{ p: number; o: string; s: number }>()
  ).results;

beforeAll(async () => {
  await seedSections();
  coordinator = await person("coordinator", "institution");
});

describe("published under the new rules", () => {
  it("stores the card as it reads, and every screen agrees", async () => {
    const { fixture, terminalId } = await published(on);
    expect(await stored(fixture)).toEqual([{ p: 7825, o: "B+", s: 0 }, { p: 4000, o: "C", s: 1 }]);
    await check(fixture, terminalId);
  });
});

describe("published before the change", () => {
  it("reads under the new rules once the school's file says so, without rewriting the stored rows", async () => {
    const { fixture, terminalId } = await published(off);
    const before = await stored(fixture);
    await setSchool(on);
    await check(fixture, terminalId);
    expect(await stored(fixture)).toEqual(before);
  });
});
