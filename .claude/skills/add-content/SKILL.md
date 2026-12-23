---
name: add-content
description: Add or change what the site says (a job, project, role, school, skill) or where a building stands. Use when the resume changes or a new site should appear in the city.
---
# Add or change content

Two files, joined by `ref`:

- `content/profile.json` holds the words: `experience`, `projects`, `leadership`, `education`, `skills`.
- `content/world.json` holds the city: each entry in `pois` has `id`, `ref` (which profile entry it
  shows), `title`, `kind` (the building shape `Pois.tsx` draws), `position`, `color`.

Steps:
1. Take the text from the current resume or the resume-bank fact bank. Copy claims as stated; do not round
   up, merge or add a metric. No source, no sentence.
2. Leave out the phone number, personal email and any Mobius internal figure.
3. A new site needs a free chunk: positions are multiples of 48 m, one site per chunk, not the house's.
   Reuse an existing `kind` unless the building really needs a new shape (then add it in `Pois.tsx`).
   Every entry also needs a `highlight`: its bullets in one or two lines, adding nothing they don't say.
4. `npm run check:content` must pass (it also fails if the highlights or the tour reach two minutes), then `npm run build`.
5. Playtest `/?at=<id>`, press `e`, and compare the panel against the source line by line. Check `/resume`
   shows the same entry.

The journal, map and minimap read `world.json`, so a new site appears in all three with no other change.
