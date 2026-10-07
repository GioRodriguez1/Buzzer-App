# Project 2: Buzzer

**Score: 90.0 / 90.0**

Graded: 2026-10-07 07:57 UTC

---

## ✓ R1 — 6.0 / 6.0

All three audits report no shortfalls: B1–B5 are MET, and B6 is NOT ASSESSABLE rather than a deficiency. Therefore, there are no counted MAJOR or MINOR shortfalls, matching L6.

**Where to look:**

- `merges.txt:2` — Evidence of task-specific branch work being merged into main.
  > `Merge branch 'feature/t5-integration-tests' into 'main'`
- `merges.txt:4` — Further evidence of an independent feature branch merged into main; all audits treated the branch workflow criterion as met.
  > `Merge branch 'feature/t9-ui-theming' into 'main'`

---

## ✓ R2 — 4.0 / 4.0

6/6 tests passed

| Test | Status | Message |
|------|--------|---------|
| .gitlab-ci.yml present and unmodified | ✓ passed |  |
| frontend/host/tsconfig.json type-checking strictness unchanged | ✓ passed |  |
| frontend/player/tsconfig.json type-checking strictness unchanged | ✓ passed |  |
| frontend/admin/tsconfig.json type-checking strictness unchanged | ✓ passed |  |
| main history is merge-based (no direct pushes of work) | ✓ passed |  |
| every merge into main was approved by a teammate or staff | ✓ passed | 15 merged MR(s) checked |
| member grodriguez34: review duty -0 (max -2) | — skipped | no missed reviews |
| member yli2544: review duty -0 (max -2) | — skipped | no missed reviews |

---

## ✓ R3 — 4.0 / 4.0

2/2 tests passed

| Test | Status | Message |
|------|--------|---------|
| logging verified before code work (T0) | ✓ passed | R3 is scored for each member separately; this report shows the highest member score. |
| session logs on at least 50% of the days with code commits | ✓ passed |  |
| member grodriguez34: R3 4/4 | — skipped | first session log 2026-09-19, first code commit 2026-09-20 (log within 24 hours after it); you committed code on 10 d... |
| member yli2544: R3 4/4 | — skipped | first session log 2026-09-19, first code commit 2026-09-19 (log within 24 hours after it); you committed code on 7 da... |
| roster source | — skipped | enrolled team from automation ($SELECTED_TEAM_KEY): grodriguez34, yli2544 |

---

## ✓ R4 — 15.0 / 15.0

No shortfalls count because all three audits report SHORTFALLS: none, and the required process, design, backend capability, permission, and course-scoping criteria are consistently marked MET. Therefore, the work has no counted major or minor shortfalls and matches L15.

**Where to look:**

- `RESTRUCTURING EVIDENCE REPORT:31` — All audits cite this as evidence that the design preceded implementation, so P2 does not count as a shortfall.
  > `Design doc committed before implementation: yes`
- `RESTRUCTURING EVIDENCE REPORT:19` — This supports that the required context and process artifacts were present; no audit identified a P1 shortfall.
  > `ALL ASSIGNED CONTEXT FILES PRESENT: yes`
- `backend/app/routers/game.py` — The audits consistently identify the host session-report capability as implemented, so H1 does not count as a shortfall.
  > `GET /game/sessions/{session_id}/report`

---

## ✓ R5 — 10.0 / 10.0

All three audits agree that I1–I5 are met and identify no shortfalls; I6 is not assessable because the Docker stack failed to provision, rather than because of a test-quality deficiency. Therefore, no counted shortfalls apply and the work matches L10.

**Where to look:**

- `test_integrity.txt:23` — All audits cite this conclusion, so I5 does not count as a shortfall.
  > `VERDICT: no weakening detected; starter tests are intact or purely extended`
- `pytest_output.txt:14` — All audits identify this as an environmental/provisioning failure that makes I6 not assessable, not a counted test shortfall.
  > `STACK VERDICT: SCHEMA MIGRATION FAILED after 5 attempts`

---

## ✓ R6 — 4.0 / 4.0

The strongest member, grodriguez34, is reported by all three audits as meeting G1–G4, with no cited shortfalls. The only proposed shortfall appears in one audit for the weaker member and therefore does not meet the two-audit consensus rule; thus there are zero counted MAJOR or MINOR shortfalls.

**Where to look:**

- `grodriguez34_computer_hardware.json:5` — This supports the strongest member's clear classroom-oriented purpose.
  > `An introductory classroom quiz`
- `grodriguez34_sports_challenge.json:5` — This supports the strongest member's clear party-oriented purpose and separation of use cases.
  > `a fun, fast sports trivia game for parties`

**Feedback:** No weaker-member gaps need to be addressed because the consensus shortfall rule excludes the single-audit G3 concern.

---

## ✓ R7 — 13.0 / 13.0

No shortfalls are reported by any of the three audits, so no criterion meets the two-audit threshold for counting. The evidence supports two distinct implemented types, canvas-based answer capture, shared architecture, and update validation.

**Where to look:**

- `backend/app/schemas/admin.py:583` — Type-specific validation is implemented for click-region coordinates.
  > `target.x and target.y must be numbers in [0, 1]`
- `frontend/player/src/pages/game/QuestionPage.tsx:3541` — The click-region canvas interaction produces the submitted answer.
  > `computes normalized `x` and `y` from the pointer event and calls `onTap``

---

## ✓ R8 — 11.0 / 11.0

All three audits agree that M1–M7 are met, so there are no counted shortfalls. The implementation provides database-backed image storage, upload and rendering paths, image-option and click-region support, deletion, and validation; therefore neither storage cap applies.

**Where to look:**

- `backend/app/models/game.py:83` — Images are stored in a database JSON column rather than on disk or through an external reference.
  > `prompt_image ... mapped_column(JSON, nullable=True)`
- `QuestionEditorPage.tsx:1958` — The editor provides an upload path that converts selected image files into image data.
  > `reader.readAsDataURL(file)`
- `backend/app/services/game_service.py:1458` — The update path supports writing the image field, including clearing it when the request supplies null.
  > `question.prompt_image = body.prompt_image`

---

## ✓ R9 — 9.0 / 9.0

No shortfall is reported by at least two audits with supporting citations. Although grader 2 identifies a MINOR K4 contrast issue, graders 1 and 3 do not count it as a confirmed shortfall, so it is excluded by the consensus rule.

**Where to look:**

- `theme_report.txt:4` — All three audits agree K1 is met; no token-layer shortfall counts.
  > `raw Tailwind palette utilities are `now 0` for host, player, and admin.`
- `theme_report.txt:31` — This supports grader 2's K4 concern, but only one audit counts it as a shortfall; the other two treat it as advisory or met.
  > `flags four disabled-foreground/surface pairs below 4.5:1`

---

## ✓ R10 — 10.0 / 10.0

No counted shortfalls: all three audits agree that the strongest member, yli2544, meets W1–W4, and no criterion-level deficiency is reported by at least two audits. The weaker member, grodriguez34, is also reported as meeting all four criteria, so there are no weaker-member gaps to note.

**Where to look:**

- `individual_docs_report.txt:7` — The deterministic report confirms that yli2544's document contains all four required sections.
  > `sections: repository, design process, ai tools, best practices — present`
- `docs/yli2544.md:19` — The audits consistently identify specific codebase organization and an end-to-end game-flow explanation for the strongest member.
  > `It gives a detailed end-to-end game-round trace covering room creation, socket authentication, question advancement, answer submission, scoring, and result delivery`
- `docs/yli2544.md:76` — The AI-use account includes concrete shortcomings, satisfying the requirement for an honest account rather than creating a shortfall.
  > `stale context reliance, missed formatting checks, over-engineered designs, and bugs found only through real application testing`

---

## ✓ R11 — 4.0 / 4.0

1/1 test passed

| Test | Status | Message |
|------|--------|---------|
| contribution share (team of 2, floor 30%) | ✓ passed | R11 is scored for each member separately; this report shows the highest member score. |
| member grodriguez34: R11 4/4 | — skipped | at or above the floor: lines 17040 (68%), files 309 (75%), commits 61, counted on main at the graded commit; share fl... |
| member yli2544: R11 4/4 | — skipped | at or above the floor: lines 7947 (32%), files 101 (25%), commits 37, counted on main at the graded commit; share flo... |
| roster source | — skipped | enrolled team from automation ($SELECTED_TEAM_KEY): grodriguez34, yli2544 |

---

