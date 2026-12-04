import { describe, expect, it } from "vitest";

import { parsePack } from "../src/core/config";
import { GradeSheetSchema } from "../src/core/config/pack";
import lahanJson from "../../../packs/lahan-manakamana/pack.json";
import { bandFor, buildGradeSheet, buildLedger, underScale } from "../src/modules/results/gradesheet";
import type { CardBody, FinalCardBody, TerminalCardBody } from "../src/modules/results/schema";

/**
 * The first school's new grading (the PM, 2026-12-04, from the school's own 50-mark and 75 + 25 sheets): every part is graded
 * on a percentage of its own full marks, a mark on the line is in the higher grade, below 40 is NG, and a subject with
 * either part NG is NG. The student's overall grade, division and rank are worked out as before.
 */

const lahan = parsePack(lahanJson).school.gradeSheet!;
const school = { name: "School", address: "Here", contact: null, crest: null };
const ctx = (enrollmentId: string) => ({ school, cardId: "c", version: 1, enrollmentId, className: "Nine", dateOfBirthBs: null, rollNo: null, studentName: null, issuedOnBs: "2083/05/10" });

const part = (value: number | null, max: number) => ({ maxHundredths: max * 100, valueHundredths: value === null ? null : Math.round(value * 100), absent: value === null });
/** One paper: theory out of `tMax`, and a practical when given. `passed` is what an old card stored from typed pass marks. */
const paper = (name: string, theory: number | null, tMax: number, practical?: [number | null, number], passed: boolean | null = true) => {
  const t = part(theory, tMax);
  const p = practical ? part(practical[0], practical[1]) : null;
  const obtained = (t.valueHundredths ?? 0) + (p?.valueHundredths ?? 0);
  const full = t.maxHundredths + (p?.maxHundredths ?? 0);
  return { offeringId: name, name, theory: t, practical: p, obtainedHundredths: obtained, fullHundredths: full, percentHundredths: Math.round((obtained * 10_000) / full), scaledHundredths: 0, grade: null, passed };
};
const card = (...subjects: ReturnType<typeof paper>[]): TerminalCardBody => ({
  kind: "terminal",
  student: { name: "A", sid: "2083-00001", rollNo: 1 },
  class: { programmeName: "School", levelName: "Nine", label: "", sectionName: "School", yearLabel: "2083" },
  terminal: { name: "First", weight: 100 },
  graded: false,
  subjects,
  percentHundredths: 1,
  grade: null,
  outcome: "Pass",
  passed: true,
});
const subjectOf = (body: CardBody) => buildGradeSheet(lahan, ctx("e"), body, [{ enrollmentId: "e", body }]).subjects[0]!;
const result = (body: CardBody) => {
  const s = subjectOf(body);
  return [s.theoryGrade, s.practicalGrade, s.finalGrade, s.pointHundredths];
};

describe("Lahan's table", () => {
  it("is on in the school's file, and off unless a file says so", () => {
    expect(lahan.passFromScale).toBe(true);
    expect(GradeSheetSchema.parse({ address: "x", scale: [{ grade: "A", from: 50, pointHundredths: 400, remark: "r" }, { grade: "B", from: 0, pointHundredths: 200, remark: "r" }] }).passFromScale).toBe(false);
  });

  it("puts a mark on the line in the higher grade and has no D+: the school's 50-mark sheet", () => {
    const at = (got: number) => bandFor(lahan, got * 100, 5000).grade;
    expect([50, 45, 44.5, 44, 40, 39, 35, 34, 30, 29, 25, 24, 20, 19.5, 19, 18, 0].map(at)).toEqual(["A+", "A+", "A", "A", "A", "B+", "B+", "B", "B", "C+", "C+", "C", "C", "NG", "NG", "NG", "NG"]);
  });

  it("follows the same percentages out of any full marks: 75, 25, 60, 20", () => {
    for (const full of [75, 25, 60, 20, 100, 33]) {
      expect(bandFor(lahan, Math.ceil(full * 40), full * 100).grade, `40% of ${full}`).toBe("C");
      expect(bandFor(lahan, Math.ceil(full * 40) - 1, full * 100).grade, `below 40% of ${full}`).toBe("NG");
      expect(bandFor(lahan, full * 90, full * 100).grade, `90% of ${full}`).toBe("A+");
    }
  });
});

describe("a subject with a theory and a practical", () => {
  it("is NG when the practical is NG, whatever the total (45 and 19 of 50)", () => {
    expect(result(card(paper("s", 45, 50, [19, 50])))).toEqual(["A+", "NG", "NG", 0]);
  });

  it("is NG when the theory is NG (29.99 of 75, a full practical), even if an old card stored a pass", () => {
    expect(result(card(paper("s", 29.99, 75, [25, 25], true)))).toEqual(["NG", "A+", "NG", 0]);
  });

  it("passes at exactly 40 per cent in both, graded on the total", () => {
    expect(result(card(paper("s", 30, 75, [10, 25])))).toEqual(["C", "C", "C", 200]);
    expect(result(card(paper("s", 45, 50, [35, 50])))).toEqual(["A+", "B+", "A", 360]);
  });

  it("ignores a typed pass mark above 40 per cent that an old card failed it on", () => {
    expect(result(card(paper("s", 32, 75, [20, 25], false)))).toEqual(["C", "A", "C+", 240]);
  });

  it("is NG when the practical was missed", () => {
    expect(result(card(paper("s", 70, 75, [null, 25])))).toEqual(["A+", "NG", "NG", 0]);
  });

  it("with theory only is NG below 40 and C at 40", () => {
    expect(result(card(paper("s", 39.99, 100)))).toEqual(["NG", null, "NG", 0]);
    expect(result(card(paper("s", 40, 100)))).toEqual(["C", null, "C", 200]);
  });
});

describe("the student's overall figures", () => {
  // 83 of 100, 40 of 100 and 37 of 50; the third has full theory and a practical of 35 per cent, so only that subject is NG.
  const body = card(paper("eng", 62, 75, [21, 25]), paper("math", 40, 100), paper("comp", 30, 30, [7, 20]));

  it("keeps the overall grade, division and rank by the total marks; only the subject shows NG", () => {
    const sheet = buildGradeSheet(lahan, ctx("e"), body, [{ enrollmentId: "e", body }]);
    expect(sheet.subjects.map((s) => s.finalGrade)).toEqual(["A", "C", "NG"]);
    expect([sheet.percentHundredths, sheet.overallGrade, sheet.division, sheet.rank]).toEqual([6400, "B", "First Division", 1]);
  });

  it("is what the stored card reads as: the total's percentage and grade, and not passed", () => {
    const read = underScale(lahan, body) as TerminalCardBody;
    expect([read.graded, read.percentHundredths, read.grade, read.outcome, read.passed]).toEqual([true, 6400, "B", "B", false]);
    expect(read.subjects.map((s) => [s.grade, s.passed])).toEqual([["A", true], ["C", true], ["NG", false]]);
    expect(underScale(lahan, read)).toEqual(read);
  });

  it("leaves a card alone for a school without the rule", () => {
    expect(underScale({ ...lahan, passFromScale: false }, body)).toBe(body);
  });

  it("gives the ledger the same total and rank", () => {
    const ledger = buildLedger(lahan, { classId: "c", school, yearLabel: "2083", className: "Nine", examName: "First" }, [{ offeringId: "eng", name: "eng", code: null }], [{ enrollmentId: "e", name: "A", rollNo: 1, body }]);
    expect(ledger.students[0]!.percentHundredths).toBe(6400);
  });
});

describe("the final result", () => {
  const final = (finalH: number, theory: number, practical: number | null, passed: boolean): FinalCardBody => ({
    kind: "final",
    student: { name: "A", sid: "2083-00001", rollNo: 1 },
    class: { programmeName: "School", levelName: "Nine", label: "", sectionName: "School", yearLabel: "2083" },
    pattern: { graded: false, theoryMinPercent: 35, practicalMinPercent: 35, gradeBands: null, perSubject: true, terminals: [{ id: "t", name: "First", weight: 100 }] },
    subjects: [{ offeringId: "s", name: "s", terminals: [], finalHundredths: finalH, theoryPercentHundredths: theory, practicalPercentHundredths: practical, passed, grade: null }],
    percentHundredths: 1,
    passed,
    grade: null,
    outcome: "Pass",
  });

  it("checks the weighted theory and practical percentages each against 40", () => {
    expect(result(final(7000, 8000, 3999, true)).slice(2)).toEqual(["NG", 0]);
    expect(result(final(7000, 3999, 9000, true)).slice(2)).toEqual(["NG", 0]);
    expect(result(final(4000, 4000, 4000, false)).slice(2)).toEqual(["C", 200]);
    expect(result(final(8000, 8000, null, false)).slice(2)).toEqual(["A", 360]);
  });

  it("reads graded, with the total's percentage and grade", () => {
    const read = underScale(lahan, final(7000, 8000, 3000, true)) as FinalCardBody;
    expect([read.pattern.graded, read.pattern.perSubject, read.percentHundredths, read.grade, read.outcome, read.passed]).toEqual([true, true, 7000, "B+", "B+", false]);
    expect(read.subjects[0]!.grade).toBe("NG");
  });
});
