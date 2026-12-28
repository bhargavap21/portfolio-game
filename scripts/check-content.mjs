// Checks the world's content before it ships: every site points at a real entry,
// and nothing private (phone numbers, personal email) made it into public content.
import { readFileSync } from "node:fs";
import { LIMIT, highlightsSeconds, tourSeconds } from "../lib/pace.ts";

const profile = JSON.parse(readFileSync(new URL("../content/profile.json", import.meta.url)));
const world = JSON.parse(readFileSync(new URL("../content/world.json", import.meta.url)));
const errors = [];

for (const poi of world.pois) {
  const [section, id] = poi.ref.split(":");
  const list = profile[section];
  if (!Array.isArray(list) || !list.some((x) => x.id === id)) errors.push(`${poi.id}: ref ${poi.ref} does not resolve`);
}
const ids = world.pois.map((p) => p.id);
if (new Set(ids).size !== ids.length) errors.push("duplicate POI ids");
const cells = new Set();
for (const p of world.pois) {
  const key = `${Math.round(p.position[0] / world.chunkSize)},${Math.round(p.position[2] / world.chunkSize)}`;
  if (key === "0,0" || cells.has(key)) errors.push(`${p.id}: shares a city block with another site`);
  cells.add(key);
}

const text = JSON.stringify(profile) + JSON.stringify(world);
if (/\(?\d{3}\)?[ .-]\d{3}[ .-]\d{4}/.test(text)) errors.push("looks like a phone number");
if (/[\w.+-]+@[\w-]+\.[\w.]+/.test(text)) errors.push("looks like an email address");
if (/\bMRR\b|\bMAU\b/.test(JSON.stringify(profile.experience.find((e) => e.id === "mobius") ?? {})))
  errors.push("Mobius revenue or user numbers are private");

// The resume has to be readable in under two minutes, both as highlights and as the guided tour.
for (const section of ["experience", "projects", "leadership", "education"])
  for (const e of profile[section]) if (!e.highlight) errors.push(`${section}:${e.id} has no highlight`);
const read = highlightsSeconds(profile);
const tour = tourSeconds(profile);
if (read >= LIMIT) errors.push(`the highlights take ${read} s to read; keep them under ${LIMIT}`);
if (tour >= LIMIT) errors.push(`the tour takes ${tour} s; keep it under ${LIMIT}`);

if (errors.length) {
  console.error(errors.map((e) => `✗ ${e}`).join("\n"));
  process.exit(1);
}
console.log(`✓ content ok: ${world.pois.length} sites, ${profile.experience.length} roles, ${profile.projects.length} projects, highlights ${read} s, tour ${tour} s`);
