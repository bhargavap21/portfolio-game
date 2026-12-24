import profile from "@/content/profile.json";
import world from "@/content/world.json";

export type Entry = {
  id: string;
  heading: string;
  subheading?: string;
  dates?: string;
  meta?: string;
  /** The entry in one or two lines, for skimming; `**bold**` marks the part to catch. */
  highlight: string;
  bullets: string[];
};

export type Poi = (typeof world.pois)[number];

export { profile, world };

/** Resolve a world ref like "experience:mobius" to a display entry. */
export function resolveRef(ref: string): Entry | null {
  const [section, id] = ref.split(":");
  switch (section) {
    case "experience": {
      const e = profile.experience.find((x) => x.id === id);
      return !e ? null : { id, heading: e.org, subheading: e.role, dates: e.dates, meta: e.location, highlight: e.highlight, bullets: e.bullets };
    }
    case "projects": {
      const p = profile.projects.find((x) => x.id === id);
      return !p ? null : { id, heading: p.name, subheading: p.subtitle, dates: p.dates, meta: p.stack.join(" · "), highlight: p.highlight, bullets: p.bullets };
    }
    case "leadership": {
      const l = profile.leadership.find((x) => x.id === id);
      return !l ? null : { id, heading: l.org, subheading: l.role, dates: l.dates, highlight: l.highlight, bullets: l.bullets };
    }
    case "education": {
      const ed = profile.education.find((x) => x.id === id);
      return !ed ? null : { id, heading: ed.school, subheading: ed.degree, dates: ed.dates, meta: ed.detail, highlight: ed.highlight, bullets: ed.bullets };
    }
    default:
      return null;
  }
}
