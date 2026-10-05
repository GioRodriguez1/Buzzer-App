# Project 2: Buzzer

**Score: 79.0 / 90.0**

Graded: 2026-10-05 06:17 UTC

---

## ✓ R1 — 6.0 / 6.0

All three audits report no shortfalls: B1–B5 are met, while B6 is only not assessable rather than a deficiency. Therefore, no counted MAJOR or MINOR shortfalls apply, satisfying L6.

**Where to look:**

- `merges.txt:1` — This supports the presence of a branch-based workflow and merged student work.
  > `The merge log records 12 student branch merges into `main``
- `commit_sizes.txt:27` — This supports meeting the commit-message criterion; no audit identified a consensus shortfall.
  > `The substantive commit subjects are generally clear and consistently formatted`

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
| every merge into main was approved by a teammate or staff | ✓ passed | 11 merged MR(s) checked |
| member grodriguez34: review duty -0 (max -2) | — skipped | no missed reviews |
| member yli2544: review duty -0 (max -2) | — skipped | no missed reviews |

---

## ✓ R3 — 4.0 / 4.0

2/2 tests passed

| Test | Status | Message |
|------|--------|---------|
| logging verified before code work (T0) | ✓ passed | R3 is scored for each member separately; this report shows the highest member score. |
| session logs on at least 50% of the days with code commits | ✓ passed |  |
| member grodriguez34: R3 4/4 | — skipped | first session log 2026-09-19, first code commit 2026-09-20 (log within 24 hours after it); you committed code on 6 da... |
| member yli2544: R3 4/4 | — skipped | first session log 2026-09-19, first code commit 2026-09-19 (log within 24 hours after it); you committed code on 6 da... |
| roster source | — skipped | enrolled team from automation ($SELECTED_TEAM_KEY): grodriguez34, yli2544 |

---

## ✓ R4 — 14.0 / 15.0

The only counted shortfall is H5 at MINOR severity: all three audits cite the unresolved possibility of a room/game course mismatch. P2 and S1 are reported as met, so neither cap applies; therefore the score is L14 for one MINOR shortfall.

**Where to look:**

- `docs/plans/t4-ui-restructuring.md:396` — Room creation can still accept a course ID that does not match the game’s attached course, leaving H5 partially unmet.
  > `nothing today stops a mismatched pair from being submitted`
  - *Fix:* Validate the game’s attached course against the submitted room course ID in the room-creation endpoint, and reject mismatches.

---

## ✓ R5 — 7.0 / 10.0

The three audits agree that I1 is a MAJOR shortfall because no new tests cover the required T4 host capabilities. They also agree that I4 is a MINOR shortfall because behavioral/error assertions exist but unauthorized or access-control cases are missing; therefore the count is one MAJOR and one MINOR, matching L7. I6 is not assessable and does not count.

**Where to look:**

- `test_integrity.txt:21` — The reported new test files do not include coverage for T4 host capabilities such as downloads, roster management, game management, or course attachment.
  > `tests/integration/test_image_questions.py and tests/unit/test_question_validation.py`
  - *Fix:* Add integration tests covering each required T4 host capability, including successful behavior and relevant failure or permission cases.
- `tests/integration/test_image_questions.py` — The new API tests use admin authentication and do not demonstrate unauthorized-user or access-control behavior.
  > `_admin_headers(admin_token)`
  - *Fix:* Add tests using unauthorized, non-admin, or otherwise restricted users to verify that protected operations are correctly denied.

---

## ✓ R6 — 4.0 / 4.0

No shortfall is reported by at least two audits for the strongest member, grodriguez34; graders 1 and 2 report no shortfalls, while grader 3's only shortfall applies to yli2544. The strongest member meets all four criteria, so the result is L4.

**Where to look:**

- `computer_hardware.json:5` — The classroom game has a clear educational theme.
  > `Computer Hardware Fundamentals`
- `sports_challenge.json:5` — The second game has a distinct sports-party theme, supporting the required classroom/party split.
  > `Sports Challenge`

**Feedback:** The weaker member's placeholder-image questions should be replaced with real, finalized visual-question assets before use.

---

## ✓ R7 — 13.0 / 13.0

No shortfall is reported by at least two audits. N4 is marked not assessable by only grader 1, while graders 2 and 3 mark it met, so it does not count; all other criteria are consistently marked met. Therefore there are zero counted MINOR or MAJOR shortfalls.

**Where to look:**

- `question_type_evidence.txt:3` — The audits consistently identify two distinct implemented question types.
  > `"click_region" and "numeric_estimate"`
- `tests/integration/engine/scoring.py:2686` — Graders 2 and 3 both cite backend-side scoring for both types, outweighing grader 1's single not-assessable report.
  > `implements numeric and click-region distance scoring`

---

## ✓ R8 — 11.0 / 11.0

No shortfall counts because M1 was reported as a shortfall by only one of the three audits; the other two audits marked it MET, and all audits reported M2–M7 as MET or only partly met without identifying a counted shortfall. Therefore, there are zero counted MAJOR or MINOR shortfalls, matching L11.

**Where to look:**

- `backend/app/models/game.py:83` — Two audits treated this database-backed image persistence as satisfying M1; the contrary M1 finding appeared in only one audit and therefore does not count.
  > `prompt_image ... mapped_column(JSON)`
- `frontend/admin/src/pages/QuestionEditorPage.tsx:1874` — The audits consistently found an implemented image-selection/upload path for M2.
  > `reads selected image files`

---

## ✓ R9 — 2.0 / 9.0

Three shortfalls count by consensus, each reported by all three audits with citations: K1 is MAJOR for extensive raw palette usage and no token layer, K3 is MAJOR because toggle/persistence/OS preference are absent, and K6 is MAJOR because no screenshots were committed. Three counted MAJOR shortfalls correspond to L2.

**Where to look:**

- `theme_report.txt:5` — K1: extensive raw palette utilities remain outside token-definition files.
  > `host: starter 164 -> now 395 (395 outside token-definition files)`
  - *Fix:* Replace raw palette utilities with semantic CSS custom-property tokens and update components to consume the tokens.
- `theme_report.txt:41` — K3: the required visible theme toggle is absent; the audits also report persistence and OS-preference defaults as absent.
  > `THEME TOGGLE: ABSENT`
  - *Fix:* Add a visible theme toggle with OS-preference initialization and persisted user selection.
- `ui_samples.txt:3` — K6: no required screenshots were committed.
  > `Screenshots committed under docs/ui: 0`
  - *Fix:* Commit the required before/after screenshots for both themes and the specified app surfaces under docs/ui.

---

## ✓ R10 — 10.0 / 10.0

The strongest member, Leo Li, has all four required sections present and substantive, and all three audits report no shortfalls for that member. Therefore, no shortfalls count for the assessed work; Giovanny Rodriguez’s missing document is a weaker-member gap and does not affect this level.

**Where to look:**

- `individual_docs_report.txt:7` — The deterministic report confirms that Leo’s document contains all four required sections.
  > `sections: repository, design process, ai tools, best practices — present`
- `individual_docs_report.txt:6` — Giovanny Rodriguez’s individual document is missing, but the rubric directs grading based on the strongest member’s work.
  > `grodriguez34: MISSING (docs/grodriguez34.md not found)`
  - *Fix:* Add and commit docs/grodriguez34.md with all four required sections, including project-specific evidence and valid AI-session-log references.

**Feedback:** Leo’s submission meets the assessed criteria. The weaker member should complete the missing individual document before submission.

---

## ✓ R11 — 4.0 / 4.0

1/1 test passed

| Test | Status | Message |
|------|--------|---------|
| contribution share (team of 2, floor 30%) | ✓ passed | R11 is scored for each member separately; this report shows the highest member score. |
| member grodriguez34: R11 4/4 | — skipped | at or above the floor: lines 7503 (50%), files 84 (46%), commits 35, counted on main at the graded commit; share floo... |
| member yli2544: R11 4/4 | — skipped | at or above the floor: lines 7471 (50%), files 99 (54%), commits 33, counted on main at the graded commit; share floo... |
| roster source | — skipped | enrolled team from automation ($SELECTED_TEAM_KEY): grodriguez34, yli2544 |

---


---

## Individual results within your team

The scores above are the team's. Some items are scored for each member separately, and a member's review duty and share of the work can also change their own grade. The members below have an individual score that differs from the team score, for the reasons listed. Each of them also receives a private email with their own individual score. These individual results are provisional until your TA code review, where you can raise a specific correction with evidence.

### grodriguez34

- **Individual Markdown Documents (R10):** docs/grodriguez34.md not found on main at the graded commit.

### The rules

- **Individual Markdown Documents (R10):** Scored for each member separately. Your document docs/<your-netid>.md must exist on main, have at least 300 words, and have headings covering at least 3 of the 4 required sections. A missing or shorter document caps your R10 at 0; otherwise you receive the team's rating for this item.
