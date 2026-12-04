# Lahan: new grading rules (design)

Approved by the PM in chat, 2026-12-04, from the school's own sheets (a handwritten 50-mark table and a 75 + 25 table).

## Intent
Lahan grades every subject by percentage of its own full marks. The marks card, the ledger and the results screen must agree.

## Rules
- Grades: 90 A+ 4.0, 80 A 3.6, 70 B+ 3.2, 60 B 2.8, 50 C+ 2.4, 40 C 2.0, below 40 NG 0. A mark on the line is in the higher grade. No D+.
- Theory and practical are each graded on their own full marks. If either is below the lowest passing grade (40%), the subject is NG, 0. Otherwise the total decides. A theory-only subject is NG below 40%.
- Pass marks come from the table (40% of each part). Typed pass marks are not used and not asked for.
- Final result: the weighted theory and practical percentages are each checked against 40%.
- The student's overall grade, remark, division and rank stay as they are (only the subject becomes NG), now on the new table.
- Applies to results already published (approach A). Stored cards are not rewritten; they are read under the rules.

## Non-goals
Other schools do not change. No migration. No deploy without the PM's word.

## Approaches
- A (picked): a school setting `gradeSheet.passFromScale`, one pure function that reads any stored card under the table; also applied when a card is made, so new rows are stored right.
- B: each publication remembers its rules. Old cards stay as issued; more code. Not picked.
- Settings only (type 40% pass marks into every subject): the part rule could not apply to published cards and one wrong entry would go unseen. Not picked.

## Left as it is
The dashboard's pass count for finals published before this change stays as stored.
