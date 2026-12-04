import { parsePack } from "../src/core/config";
import type { GradeSheetConfig } from "../src/core/config/pack";
import lahanJson from "../../../packs/lahan-manakamana/pack.json";

/**
 * The table the first school's file carried until D-201, read off its old paper cards: a mark on a band's number stays in
 * the band below (`above`), a D+ from 35, and pass marks typed on each subject. The format still allows all of it, so the
 * tests of those readings keep it here instead of the school's file, which now carries the new table.
 */
const file = parsePack(lahanJson).school.gradeSheet!;
export const firstPapers: GradeSheetConfig = {
  ...file,
  boundary: "above",
  passFromScale: false,
  scale: [...file.scale.slice(0, -1), { grade: "D+", from: 35, pointHundredths: 160, remark: "Partially Acceptable" }, file.scale[file.scale.length - 1]!],
};
