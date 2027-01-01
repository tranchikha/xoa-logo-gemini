# Status

Done: PNG core, logo detection and removal, page, ZIP download, video cleaning (Mediabunny), tests, licenses. v1.2 was checked by eye on 53 real
1344x756 images and in Edge. Other image sizes are covered by synthetic tests only.

Video: checked by eye on 27 real clips (1920x1080 and 1280x720; 24 with a logo, 3 without); other sizes only with synthetic
tests. The browser part (`video.js`) has no automatic test. Manual test: drop an original Gemini clip into the page;
expected: a `_clean.mp4` without logo, same size, length, colours and sound; dropping that result again says "no logo".
For B15 also compare the last second with the source: same sharpness. Measured on the 27 clips in Edge: the picture outside
the logo changes by 0.3-1.1 of 255 levels on average (at most 1.5 in any frame; before, up to 2.9). Files get about 3 times larger.

Known limits (video): a very faint thin line can stay at hard shadow edges (C2_S06, C2_S08), a soft smudge in single blurred
frames (C2_S06), slightly paler colour on bright soil (C2_S07, C2_S09A).

Remaining: repeat `/code-security-check` before a release (last run 2026-12-29 on v1.2; S1 and S2 fixed since); deployed on Cloudflare Workers from `main` (see README).

Current version: 2.3 (2027-01-02 00:37:22). Every published change must update the version line in `index.html` and this one.

## Fixed bugs (tests in `test/clean.test.mjs`; B8-B11 in `test/videologo.test.mjs`; B12-B15 in `test/videofine.test.mjs`)

| Id | In | Symptom | Test |
|---|---|---|---|
| B1 | v1.0 | "No logo found" on textured ground such as soil or grass | `B1: finds a logo ... on rough ground` |
| B2 | v1.0 | Faint logos (30% opacity) were reported as removed but left a dark star | `removes a faint ...` |
| B3 | v1.0 | Strong logos brighter than expected left a pale star | `removes an extra bright ...` |
| B4 | v1.0 | Images edited twice in Gemini carry two logos; only one was removed | `B4: removes both logos ...` |
| B5 | v1.1 | A second logo of unusual size and place (39 px, resized with the image) was left behind | `B5: removes a second logo ...` |
| B6 | v1.1 | A chance bright patch at a logo place was changed (about 1 in 800 random crops) | `B6: blotchy ground ...` |
| B7 | v2.0 | "No logo found" on enlarged 2720x1530 images (102 px logo, 204 px from the edges); checked by eye on 5 real images | `B7: removes the 102 px logo ...` |
| B8 | v2.0 | Video: a black star was left when something bright, such as clock digits, was behind the logo | `B8: ...` |
| B9 | v2.0 | Video: a smudged star was left in clips with little movement | `B9: ...` |
| B10 | v2.0 | Video: "no logo found" for a logo on bright rough soil | `B10: ...` |
| B11 | v2.0 | Video: all colours shifted a little, because the file was labelled BT.709 | `B11: ...` |
| B12 | v2.2 | Video: a pale star was left when the scene itself contains a second star (made from a picture with a logo) | `B12: ...` |
| B13 | v2.2 | Video: a coloured star was left for some frames in fast camera moves | `B13: ...` |
| B14 | v2.2 | Video: a thin line was left where the logo outline meets the edge of an object | `B14: ...` |
| B15 | v2.2 | Video: the whole picture got coarser after about 20 frames, since the encoder used less than the bit rate | `B15: ...` and the manual test above |
| S1 | v1.3 | A manipulated PNG could claim a huge size and freeze the browser tab | `S1: ...` in `test/safety.test.mjs` |
| S2 | v1.3 | No Content-Security-Policy | `S2: ...` in `test/safety.test.mjs` |
