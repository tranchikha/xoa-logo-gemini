# Status

Done: PNG core, logo detection and removal, page, tests, licenses. v1.1 was checked by eye on 53 real
1344x756 images and in Edge. Other image sizes are covered by synthetic tests only.

Remaining: run `/code-security-check` before any release (never run so far); no remote repository yet.

## Fixed bugs (tests in `test/clean.test.mjs`)

| Id | In | Symptom | Test |
|---|---|---|---|
| B1 | v1.0 | "No logo found" on textured ground such as soil or grass | `B1: finds a logo ... on rough ground` |
| B2 | v1.0 | Faint logos (30% opacity) were reported as removed but left a dark star | `removes a faint ...` |
| B3 | v1.0 | Strong logos brighter than expected left a pale star | `removes an extra bright ...` |
| B4 | v1.0 | Images edited twice in Gemini carry two logos; only one was removed | `B4: removes both logos ...` |
