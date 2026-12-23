/**
 * How long the short version of the resume takes, worked out from its words. No imports, so
 * scripts/check-content.mjs can run it too and refuse content that breaks the two-minute promise.
 */
type Entry = { highlight: string; dates: string; role?: string; org?: string; name?: string; subtitle?: string; school?: string; degree?: string; detail?: string; stack?: string[]; location?: string };
export type Profile = {
  identity: { name: string; tagline: string };
  experience: Entry[];
  projects: Entry[];
  leadership: Entry[];
  education: Entry[];
  skills: { group: string; items: string[] }[];
};

/** Both the highlights and the tour have to come in under this, in seconds. */
export const LIMIT = 120;
/** Average adult silent reading speed, words per minute (Brysbaert 2019). */
const WPM = 238;

const words = (...t: (string | undefined)[]) => t.join(" ").split(/\s+/).filter((w) => /\w/.test(w)).length;
const all = (p: Profile) => [...p.experience, ...p.projects, ...p.leadership, ...p.education];
const seconds = (n: number) => (n / WPM) * 60;

/** Everything the resume page shows before you open a "full detail". */
export function highlightsSeconds(p: Profile) {
  const n =
    words(p.identity.name, p.identity.tagline) +
    all(p).reduce((sum, e) => sum + words(e.org, e.name, e.subtitle, e.school, e.role, e.degree, e.detail, e.dates, e.location, e.stack?.join(" "), e.highlight), 0) +
    p.skills.reduce((sum, s) => sum + words(s.group, s.items.join(" ")), 0);
  return Math.round(seconds(n));
}

/** One tour stop: the time to read its card, and a moment to look at the building. */
export const stopSeconds = (e: Entry) => Math.round(seconds(words(e.org, e.name, e.subtitle, e.school, e.role, e.degree, e.dates, e.highlight)) + 2);
/** The tour's last card, skills and links. */
export const lastSeconds = (p: Profile) => Math.round(seconds(p.skills.reduce((s, g) => s + words(g.group, g.items.join(" ")), 0)));

export const tourSeconds = (p: Profile) => all(p).reduce((s, e) => s + stopSeconds(e), lastSeconds(p));

/** "1 min 40 s", rounded up to ten seconds. */
export function clock(s: number) {
  const t = Math.ceil(s / 10) * 10;
  return [t >= 60 && `${Math.floor(t / 60)} min`, t % 60 && `${t % 60} s`].filter(Boolean).join(" ");
}
