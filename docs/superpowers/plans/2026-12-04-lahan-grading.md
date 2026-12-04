# Lahan new grading Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: superpowers:executing-plans. Native execution (the PM said "implement the change").

**Goal:** Lahan's results follow the school's new percentage rules everywhere they are read.
**Architecture:** `gradeSheet.passFromScale` in the pack; pure `underScale(config, body)` in `results/gradesheet.ts`, applied where cards are made and read.
**Tech Stack:** TypeScript, Hono, D1, Next static export, vitest.
**Spec:** docs/superpowers/specs/2026-12-04-lahan-grading-design.md

## Global Constraints
Other schools unchanged. No migration. One database round trip per request. Tests before code. No deploy.

## Review Focus
- A part exactly at 40% passes; one hundredth below fails.
- An absent practical makes the subject NG.
- A card published before the change reads NG on the card, ledger and results screen alike.
- A typed pass mark above or below 40% changes nothing.
- A school without the setting reads exactly as before.

### Task 1: the rule (pure)
Files: `core/config/pack.ts`, `modules/results/gradesheet.ts`, test `test/grade-scale-rule.test.ts`.
Produces: `GradeSheetConfig.passFromScale: boolean`; `underScale(config, body: CardBody): CardBody` (returns `body` unchanged when off; idempotent). `buildGradeSheet` and `buildLedger` apply it.

### Task 2: made and read
Files: `results/publish.ts` (HEAD_COLUMNS adds `grade_sheet_json`; `terminalCard`/`finalCard` apply it), `results/views.ts` (`ownResults`, `studentResults`, `staffCard`, `classSheet`), test `test/grade-scale-rule-flow.test.ts`.

### Task 3: pack and screens
Files: `packs/lahan-manakamana/pack.json`, `core/config/read.ts`, `modules/config/routes.ts`, `openapi.json`, web `schema.d.ts`, `setup/CurriculumScreen.tsx`, `setup/TerminalsScreen.tsx`, `i18n/messages.ts`; tests `lahan-pack`, `grade-sheet*`, a web markup test; refresh the Lahan freeze fingerprint.

### Task 4: checks, browser, DECISIONS.md D-201.
