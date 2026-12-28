import { world } from "@/lib/content";
import { useGame } from "@/lib/store";
import { CHUNK, POI_DOOR_OFFSET, crowd, live } from "./shared";

/**
 * What pedestrians say. Everything here is either small talk or true about the city: directions are
 * computed from world.json, counts from what you have visited. Nobody states a fact about Bhargava's
 * work: that is what the buildings are for, and it comes from content/profile.json.
 */

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];

const GREETING = {
  day: ["Hey.", "Hi there.", "Morning... or is it afternoon already?", "Nice day for a walk.", "Oh, hello."],
  sunset: ["Evening.", "Hey. Love this light.", "Hi. Golden hour, huh?", "Oh, hey there."],
  night: ["Evening.", "Hey. Quiet tonight.", "Oh! You startled me.", "Late one, huh?"],
};

const BUMP = ["Whoa, easy!", "Watch it!", "Somebody's in a hurry.", "Hey, careful!", "Jeez, slow down."];

const SMALL_TALK = [
  "Every building with a marker out front is a stop on Bhargava's resume.",
  "The resume's on the desk in the house in the middle of town, if you want it all at once.",
  "The phone booth by the house has Bhargava's GitHub and LinkedIn.",
  "Press M for the map. Saved me plenty of wrong turns.",
  "Wait, aren't you the one this whole city is about?",
];

const compass = (dx: number, dz: number) => {
  // Map north is -z, east is +x.
  const a = (Math.atan2(dx, -dz) * 180) / Math.PI;
  const names = ["north", "north-east", "east", "south-east", "south", "south-west", "west", "north-west"];
  return names[(Math.round(a / 45) + 8) % 8];
};

const blocks = (d: number) => {
  const n = Math.max(1, Math.round(d / CHUNK));
  return n === 1 ? "about a block" : `about ${["", "", "two", "three", "four", "five", "six", "seven", "eight"][n] ?? n} blocks`;
};

/** Directions from where this person stands to the nearest site you have not been to yet. */
function directions(x: number, z: number) {
  const { visited } = useGame.getState();
  const left = world.pois.filter((p) => !visited.includes(p.id));
  if (!left.length) return `You've been to all ${world.pois.length} sites? Respect.`;
  const door = (p: (typeof world.pois)[number]) => [p.position[0], p.position[2] + POI_DOOR_OFFSET] as const;
  const near = left.reduce((a, b) => (Math.hypot(door(a)[0] - x, door(a)[1] - z) < Math.hypot(door(b)[0] - x, door(b)[1] - z) ? a : b));
  const [px, pz] = door(near);
  const d = Math.hypot(px - x, pz - z);
  if (d < 30) return `${near.title}? It's right here. Look for the marker out front.`;
  const seen = world.pois.length - left.length;
  const lead = seen ? `${seen} of ${world.pois.length} sites down. ` : "";
  return `${lead}Closest one you haven't seen is ${near.title}, ${blocks(d)} ${compass(px - x, pz - z)} of here.`;
}

/** A line for pedestrian `i` when you talk to them; `again` is true when you just did. */
export function lineFor(i: number, again: boolean) {
  const me = crowd[i] ?? { x: live.pos.x, z: live.pos.z };
  const { tod } = useGame.getState();
  if (again) return Math.random() < 0.6 ? directions(me.x, me.z) : pick(SMALL_TALK);
  const info = Math.random() < 0.55 ? directions(me.x, me.z) : pick(SMALL_TALK);
  return `${pick(GREETING[tod])} ${info}`;
}

export const bumpLine = () => pick(BUMP);

/** People with something of their own to say (shopkeepers and their customers), by crowd index. */
export const ownLines = new Map<number, (again: boolean) => string>();

/** Start (or carry on) a conversation with pedestrian `i`: they stop, turn to you and say a line. */
export function talkTo(i: number) {
  const s = useGame.getState();
  const text = (ownLines.get(i) ?? ((again: boolean) => lineFor(i, again)))(s.talk?.npc === i);
  s.say({ npc: i, text, until: live.t + 2.5 + text.length * 0.055 });
}
