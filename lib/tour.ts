import { profile, world } from "./content";
import { clock, highlightsSeconds, lastSeconds, stopSeconds, tourSeconds } from "./pace";

export type Stop = {
  /** The site's id in world.json, or null for the last stop, at the house. */
  site: string | null;
  /** What "Full text" opens. */
  ref: string;
  /** Where you stand, in front of the building. */
  stand: [number, number];
  /** The building's centre. */
  at: [number, number];
  seconds: number;
};

/** The tour goes through the resume in the resume's order, then ends at home with skills and links. */
export const tourStops: Stop[] = [
  ...(["experience", "projects", "leadership", "education"] as const).flatMap((section) =>
    profile[section].flatMap((e) => {
      const poi = world.pois.find((p) => p.ref === `${section}:${e.id}`);
      if (!poi) return [];
      const [x, , z] = poi.position;
      return [{ site: poi.id, ref: poi.ref, stand: [x + 3, z + 17] as [number, number], at: [x, z] as [number, number], seconds: stopSeconds(e) }];
    }),
  ),
  { site: null, ref: "resume", stand: [world.spawn[0], world.spawn[2]], at: [0, 0], seconds: lastSeconds(profile) },
];

export const READ_TIME = clock(highlightsSeconds(profile));
export const TOUR_TIME = clock(tourSeconds(profile));
