# Lessons

- Check a detection or opacity change by eye on many real images, dark, bright and textured, before calling it done; a high match score does not prove a clean removal.
- Sample colours at least 3 px away from the logo outline: closer pixels carry compression halos.
- Do not verify removal only with the tool's own detector: it misses what it cannot see. Look at the whole corner of every image.
- Never pass video frames through a canvas: it changed the brightness by 10 levels. Edit the Y, U and V planes, then compare output and source with numbers.
- Learn a fixed overlay from many clips, not from one: in a still scene the background gets into the mask. Judge the result before/after in real colours at 3x zoom, on all clips.
- After encoding a video, compare the colour label (matrix, transfer) with the source too, not only the pixel values.
- Look at every frame of a video, not at a few moments: errors in fast moves last only some frames. Measure the bit rate and the change per frame over the whole clip too.
- Run each new regression test on the old code first; if it passes there, measure closer to the place of the bug.
