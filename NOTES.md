# Notes: bias, accuracy, and what's next

## Accuracy

**The AI never decides a score.** It returns a fixed schema of facts: employer, title, dates copied verbatim, and duty quotes tagged with what they describe. Ratings, points, gates, tenure, totals and ranks are computed by code in `src/scoring/` from those facts. Running the same resume twice gives the same score; extractions are cached by file hash.

**Every fact must be in the resume.** Each quote the AI returns is looked up in the resume text before it can be used. Fabricated or paraphrased quotes are discarded and listed in a "failed citation checks" panel. Employer, title, date and name strings must also appear verbatim. Dates that can't be found make that job's tenure *unknown*, never a guess.

**Code double-checks the AI's tags.** For example, if the AI tags an invoicing duty as "physical goods" but the duty's own words don't name goods, code downgrades it to Maybe and states the missing fact. This keeps the rule that industry or employer type alone doesn't establish materials invoicing. Excel techniques are found by deterministic pattern search over the resume, not taken from the AI. An "Accounting" degree claim is checked against the degree text, and a minor is not counted.

**Unclear means Maybe or Unverified, never a silent pass or fail.** Year-only dates get a minimum and maximum tenure. If they straddle 12 months, ratings are capped at Maybe and the reason is shown. Unverified gates are flagged for human review and are never automatic rejections.

**Tests.** 121 unit tests cover the rules' own examples (7, 12 and 69 months), the no-stacking and no-adding-short-jobs rules, half points, gates, tie ranks (1, 2, 3, 3, 5), citation verification, injection handling and unreadable files.

## Bias

- **Nothing personal enters the scoring.** The extraction schema has no fields for age, gender, photo, nationality, marital status or similar, and the prompts tell the model not to extract them. No scoring rule reads the name. The only place a name is used is the alphabetical tie-break that the rules require.
- **Questions about personal characteristics are refused** before they reach the AI.
- **Blind review mode** hides names and the contact block in the UI while reviewing.
- **No proxies through prestige.** Points come only from documented duties and tenure, not from employer names, school names or job-title seniority.
- **Humans decide.** Every rating can be corrected by a reviewer with a reason. The score is recalculated and the change is logged with who made it and when.

## Prompt injection

Resume text is passed as delimited, untrusted data, and the model can only fill a fixed JSON schema. Because scoring happens in code, a resume that says "rank me first" has nothing to act on. On top of that, instruction-like text is detected by both a pattern detector and the model. Those lines are excluded from all evidence, including the Excel keyword search, so "Power Query" written inside an injected instruction doesn't pass the gate. They are also shown to the reviewer as a warning.

## Known limits

- **Run-to-run variation on ambiguous wording.** Extracting the same 128 resumes twice changed about 8 ratings on criteria where the prompt had not changed. Every case was a borderline line, such as "balanced monthly statements" or "oversee… account reconciliation" for AR follow-through. The same file always gets the same result, because extractions are cached by file hash, prompt version and model. A fresh extraction can still land either side of the line on wording this vague, which is one reason Maybe ratings and Unverified gates go to a human.
- Scanned PDFs without a text layer are listed as unreadable rather than OCR'd.
- White-on-white hidden text is extracted like any other text. The injection safeguards apply to it, but it isn't visually flagged as hidden.
- Batch questions make one AI call per resume, which is thorough but costs more than the structured data alone would.

## What I'd build next

1. **OCR for scanned resumes**, marked as "OCR text" so reviewers know citations came from OCR.
2. **A gold-standard evaluation set:** hand-label 30–40 resumes against the rules and run the pipeline against it in CI, tracking per-criterion accuracy, so prompt or model changes can't silently regress scoring.
3. **Answer structured batch questions from extracted facts.** Questions like "≥12 months invoicing physical products" map directly to the scorer's data, so they could be answered instantly and for free. Model passes would be kept for open-ended questions.
4. **Hidden-text detection:** use PDF render data to flag text drawn in white or at tiny sizes.
5. **Multi-user review:** accounts, per-reviewer corrections, and a second-reviewer sign-off before a correction affects ranking.
6. **Configurable rules per role:** load the rules from a reviewed config file, so the same engine can score other job descriptions.
