# Lessons

- Check a detection or opacity change by eye on many real images, dark, bright and textured, before calling it done; a high match score does not prove a clean removal.
- Sample colours at least 3 px away from the logo outline: closer pixels carry compression halos.
- Do not verify removal only with the tool's own detector: it misses what it cannot see. Look at the whole corner of every image.
- Never pass video frames through a canvas: it changed the brightness by 10 levels. Edit the Y, U and V planes, then compare output and source with numbers.
