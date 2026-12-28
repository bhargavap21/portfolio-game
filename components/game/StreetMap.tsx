"use client";
import { memo } from "react";
import { world } from "@/lib/content";
import { useGame } from "@/lib/store";
import { chunkData } from "./City";
import { BLOCK, CHUNK, interactables } from "./shared";
import { entranceOf, poiById } from "./sites";
import { H } from "./house";
import { ALL_CHUNKS, BRIDGES, COUNTRY_ROADS, PATHS, PIER, PLACES, isUrban, roadX, roadZ } from "./layout";
import { CHART, islandChart } from "./islandChart";

/**
 * The island drawn as a street atlas, from the same layout the game builds: the lie of the land underneath
 * (islandChart.ts), then streets, bridges and country roads, kerbed blocks with every building's footprint,
 * the house and the numbered sites. The SVG works in metres (its viewBox is the area shown), so the minimap
 * and the city map are one drawing at two scales.
 */

/** Site numbers, in the order world.json lists them: the same number on the map, the journal and a panel. */
export const siteNo = (id: string) => String(world.pois.findIndex((p) => p.id === id) + 1).padStart(2, "0");


/** Just outside a site's front door: where the map and the journal send you. */
export const doorOf = (poiId: string) => {
  const poi = poiById(poiId);
  return poi ? entranceOf(poi) : interactables.find((i) => i.id === poiId)!;
};

const C = {
  asphalt: "#4b4840",
  lane: "#77726a",
  kerb: "#1d1c19",
  building: "#33322d",
  edge: "#4a4841",
  park: "#252c1e",
  bone: "#e9e4d8",
  ink: "#0f0f0e",
  dim: "#8a867b",
  amber: "#e0a43a",
  sea: "#132128",
  path: "#7d745c",
};

/** Avenues run north-south, streets east-west; the map names both so a route can be read off it. */
const ORD = ["1st", "2nd", "3rd", "4th", "5th", "6th", "7th", "8th", "9th", "10th", "11th", "12th"];
const avenueName = (k: number) => `${ORD[(((k + 6) % 12) + 12) % 12]} Ave`;
const streetName = (k: number) => `${"ABCDEFGHJKLM"[(((k + 6) % 12) + 12) % 12]} St`;

/** One chunk's ground: kerbed block, park lawn or buildings. Memoised: it never changes. */
const Chunk = memo(function Chunk({ cx, cz }: { cx: number; cz: number }) {
  const d = chunkData(cx, cz);
  const ox = cx * CHUNK;
  const oz = cz * CHUNK;
  const h = BLOCK / 2;
  return (
    <g>
      <rect x={ox - h} y={oz - h} width={BLOCK} height={BLOCK} fill={d.park ? C.park : C.kerb} />
      {d.buildings.map((b, i) => (
        <rect key={i} x={b.x - b.w / 2} y={b.z - b.d / 2} width={b.w} height={b.d} fill={C.building} stroke={C.edge} strokeWidth={0.6} />
      ))}
      {d.homes.map((h, i) => {
        const cx = h.x + (h.kind === "C" ? (h.yaw === 0 ? 2.1 : -2.1) : 0);
        return <rect key={`h${i}`} x={cx - h.w / 2} y={h.z - h.d / 2} width={h.w} height={h.d} fill={C.building} stroke={C.edge} strokeWidth={0.6} />;
      })}
      {cx === 0 && cz === 0 && (
        <path d={`M${H.X0} ${H.Z0} H${H.X1} V${H.GZ0} H${H.GX1} V${H.Z1} H${H.X0} Z`} fill={C.building} stroke={C.edge} strokeWidth={0.6} />
      )}
    </g>
  );
});

/** Every street as one straight run: from the first junction it meets to the last. */
type Run = { axis: "x" | "z"; at: number; from: number; to: number };
const RUNS: Run[] = [];
for (const axis of ["x", "z"] as const) {
  for (let line = -9; line <= 8; line++) {
    let start: number | null = null;
    for (let k = -9; k <= 9; k++) {
      const on = k < 9 && (axis === "x" ? roadX(line, k) : roadZ(k, line));
      if (on && start === null) start = k;
      if (!on && start !== null) {
        RUNS.push({ axis, at: (line + 0.5) * CHUNK, from: (start - 0.5) * CHUNK - 5, to: (k - 0.5) * CHUNK + 5 });
        start = null;
      }
    }
  }
}
/** Each avenue and street is named once, at the end of its longest run. */
const NAMED = RUNS.filter((r) => r.to - r.from > 3 * CHUNK && !RUNS.some((o) => o !== r && o.axis === r.axis && o.at === r.at && o.to - o.from > r.to - r.from));
const line = (pts: { x: number; z: number }[], closed = false) => pts.map((p, i) => `${i ? "L" : "M"}${p.x.toFixed(1)} ${p.z.toFixed(1)}`).join("") + (closed ? "Z" : "");
const COUNTRY = COUNTRY_ROADS.map((r) => ({ d: line(r.points.filter((_, i, a) => i % 3 === 0 || i === a.length - 1)), w: 2 * r.half }));
const WALKS = PATHS.map((p) => line(p.points.filter((_, i, a) => i % 3 === 0 || i === a.length - 1), p.closed));

/** Everything that never changes, drawn once. */
const Ground = memo(function Ground({ full }: { full: boolean }) {
  return (
    <>
      <image href={islandChart()} x={CHART.x} y={CHART.z} width={CHART.size} height={CHART.size} preserveAspectRatio="none" />
      <g fill="none" stroke={C.path} strokeWidth={2.2}>
        {WALKS.map((d, i) => (
          <path key={i} d={d} />
        ))}
      </g>
      <g fill="none" stroke={C.asphalt} strokeLinecap="round" strokeLinejoin="round">
        {COUNTRY.map((r, i) => (
          <path key={i} d={r.d} strokeWidth={r.w + (full ? 1.5 : 0)} />
        ))}
      </g>
      <g fill={C.asphalt}>
        {RUNS.map((r, i) => (r.axis === "x" ? <rect key={i} x={r.at - 5} y={r.from} width={10} height={r.to - r.from} /> : <rect key={i} x={r.from} y={r.at - 5} width={r.to - r.from} height={10} />))}
        {BRIDGES.map((b) => (
          <g key={b.j}>
            <rect x={b.x - CHUNK / 2 - 1} y={b.z - 5} width={CHUNK + 2} height={10} />
            <path d={`M${b.x - b.len / 2} ${b.z - 5.4} h${b.len} M${b.x - b.len / 2} ${b.z + 5.4} h${b.len}`} stroke={C.dim} strokeWidth={1} />
          </g>
        ))}
        <path d={`M${PIER.x - PIER.half} ${PIER.z0} V${PIER.z1} H${PIER.x - 7.5} v10 h15 v-10 H${PIER.x + PIER.half} V${PIER.z0} Z`} fill={C.path} />
      </g>
      {ALL_CHUNKS.filter(([i, j]) => isUrban(i, j)).map(([i, j]) => (
        <Chunk key={`${i},${j}`} cx={i} cz={j} />
      ))}
      {/* Centre lines. */}
      <g stroke={C.lane} strokeWidth={0.5} strokeDasharray="3 3" fill="none">
        {RUNS.map((r, i) => (r.axis === "x" ? <line key={i} x1={r.at} x2={r.at} y1={r.from} y2={r.to} /> : <line key={i} y1={r.at} y2={r.at} x1={r.from} x2={r.to} />))}
        {COUNTRY.map((r, i) => (
          <path key={`c${i}`} d={r.d} />
        ))}
      </g>
    </>
  );
});

/* Site names on the city map: over or under the marker, on one line or two, whichever way fewest write over each other. */
type NamePlace = { above: boolean; lines: string[] };
let names: Map<string, NamePlace> | null = null;

/** A name split at the space (or the bracket) nearest its middle. */
function halves(title: string) {
  const cuts = [...title].flatMap((c, i) => (c === " " ? [i] : []));
  const bracket = title.indexOf(" (");
  const cut = bracket > 0 ? bracket : cuts.sort((a, b) => Math.abs(a - title.length / 2) - Math.abs(b - title.length / 2))[0];
  return cut === undefined ? [title] : [title.slice(0, cut), title.slice(cut + 1)];
}

/** `m` is metres per screen pixel; the sizes below are in pixels, matching how the names are drawn. */
function placeNames(m: number) {
  if (names) return names;
  type Box = [x: number, y: number, halfW: number, halfH: number];
  const over = (a: Box, b: Box) => Math.max(0, a[2] + b[2] - Math.abs(a[0] - b[0])) * Math.max(0, a[3] + b[3] - Math.abs(a[1] - b[1]));
  const at = (x: number, z: number) => [x / m, z / m];
  const fixed: Box[] = [
    ...world.pois.map((p): Box => [...(at(p.position[0], p.position[2]) as [number, number]), 12, 12]),
    ...PLACES.map((p): Box => [p.x / m, p.z / m + 6, p.name.length * 3.2 + 2, 12]),
    [0, 6, 16, 18],
  ];
  const options = world.pois.map((p) => {
    const [x, y] = at(p.position[0], p.position[2]);
    const one = [p.title];
    const two = halves(p.title);
    return [one, two].flatMap((lines, i) =>
      [false, true].map((above) => {
        const box: Box = [x, y + (above ? -1 : 1) * (19 + (lines.length - 1) * 6), Math.max(...lines.map((l) => l.length)) * 3.2 + 2, lines.length * 6];
        // All else equal: one line, underneath.
        return { above, lines, box, cost: fixed.reduce((sum, f) => sum + over(box, f), 0) + i * 4 + (above ? 2 : 0) };
      }),
    );
  });
  // Take turns moving to the best place given where the others are, until nobody moves.
  const pick = options.map(() => 0);
  for (let pass = 0, moved = true; moved && pass < 20; pass++) {
    moved = false;
    options.forEach((o, i) => {
      const cost = (k: number) => o[k].cost + options.reduce((sum, other, j) => (j === i ? sum : sum + over(o[k].box, other[pick[j]].box)), 0);
      const best = o.map((_, k) => k).reduce((a, b) => (cost(b) < cost(a) ? b : a), pick[i]);
      if (best !== pick[i]) moved = true;
      pick[i] = best;
    });
  }
  names = new Map(world.pois.map((p, i) => [p.id, options[i][pick[i]]]));
  return names;
}

type Props = {
  /** Centre of the view, in world metres. */
  cx: number;
  cz: number;
  /** Half the width shown, in metres. */
  span: number;
  /** Rendered width in px, to size text and markers in screen terms. */
  px: number;
  player: { x: number; z: number; heading: number };
  visited: string[];
  /** The city map: street names, site names, click to travel. */
  full?: boolean;
  className?: string;
  label: string;
};

export default function StreetMap({ cx, cz, span, px, player, visited, full = false, className, label }: Props) {
  const m = (2 * span) / px; // metres per screen pixel
  // Sites outside the view sit on its edge, so the way to them is still shown.
  const pin = (x: number, z: number) => {
    const edge = span - 9 * m;
    const dx = x - cx;
    const dz = z - cz;
    const over = Math.max(Math.abs(dx), Math.abs(dz)) / edge;
    return over > 1 ? { x: cx + dx / over, y: cz + dz / over, off: true } : { x, y: z, off: false };
  };
  const travel = (x: number, z: number) => full && useGame.getState().travel(x, z);
  const font = (size: number) => ({ fontSize: size * m });

  const marks = (
    <svg className={className} viewBox={`${cx - span} ${cz - span} ${2 * span} ${2 * span}`} role="img" aria-label={label}>
      {full && <rect x={cx - span} y={cz - span} width={2 * span} height={2 * span} fill={C.sea} />}
      {full && <Ground full />}

      {full && (
        <g className="map-street" style={font(8)}>
          {NAMED.map((r) =>
            r.axis === "x" ? (
              <text key={`x${r.at}`} transform={`translate(${r.at + 1.4 * m} ${r.from - 4 * m}) rotate(-90)`}>
                {avenueName(Math.floor(r.at / CHUNK))}
              </text>
            ) : (
              <text key={`z${r.at}`} x={r.to + 4 * m} y={r.at + 2.6 * m}>
                {streetName(Math.floor(r.at / CHUNK))}
              </text>
            ),
          )}
        </g>
      )}
      {full &&
        PLACES.map((p) => {
          const go = () => useGame.getState().travel(p.x, p.z, undefined, p.yaw);
          return (
            <g key={p.name} className="map-place" onClick={go} role="button" tabIndex={0} aria-label={`Travel to ${p.name}`} onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && go()}>
              <rect x={p.x - 34 * m} y={p.z - 7 * m} width={68 * m} height={26 * m} fill="transparent" />
              <circle cx={p.x} cy={p.z} r={4.5 * m} fill={C.ink} stroke={C.bone} strokeWidth={1.4 * m} />
              <text className="map-site-name" x={p.x} y={p.z + 16 * m} textAnchor="middle" style={font(10.5)}>
                {p.name}
              </text>
            </g>
          );
        })}

      {/* The house. */}
      {(() => {
        const p = pin(0, 0);
        const s = (full ? 9 : p.off ? 4 : 6) * m;
        return (
          <g
            className={full ? "map-home" : undefined}
            onClick={() => travel(0, 12)}
            role={full ? "button" : undefined}
            tabIndex={full ? 0 : undefined}
            aria-label={full ? "Travel home" : undefined}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && travel(0, 12)}
          >
            <path
              d={`M${p.x - s} ${p.y + s} V${p.y - s * 0.2} L${p.x} ${p.y - s} L${p.x + s} ${p.y - s * 0.2} V${p.y + s} Z`}
              fill={C.ink}
              stroke={C.bone}
              strokeWidth={1.5 * m}
            />
            {full && (
              <text className="map-site-name" x={p.x} y={p.y + s + 13 * m} textAnchor="middle" style={font(11)}>
                Home
              </text>
            )}
          </g>
        );
      })()}

      {world.pois.map((poi) => {
        const p = pin(poi.position[0], poi.position[2]);
        const done = visited.includes(poi.id);
        const s = (full ? 10 : p.off ? 3.5 : 7.5) * m;
        const door = doorOf(poi.id);
        const name = full ? placeNames(m).get(poi.id)! : null;
        const go = () => travel(door.x, door.z + 3);
        return (
          <g
            key={poi.id}
            className={full ? "map-poi" : undefined}
            onClick={go}
            role={full ? "button" : undefined}
            tabIndex={full ? 0 : undefined}
            aria-label={full ? `Travel to ${poi.title}${done ? " (visited)" : ""}` : undefined}
            onKeyDown={(e) => (e.key === "Enter" || e.key === " ") && go()}
          >
            <rect
              x={p.x - s}
              y={p.y - s}
              width={2 * s}
              height={2 * s}
              fill={done ? C.ink : C.bone}
              stroke={done ? C.dim : C.ink}
              strokeWidth={1.2 * m}
            />
            {!(p.off && !full) && (
              <text className="map-site-no" x={p.x} y={p.y} dy="0.36em" textAnchor="middle" fill={done ? C.dim : C.ink} style={font(full ? 11 : 8.5)}>
                {siteNo(poi.id)}
              </text>
            )}
            {name?.lines.map((l, i) => (
              <text key={l} className="map-site-name" x={p.x} y={name.above ? p.y - s - (5 + 12 * (name.lines.length - 1 - i)) * m : p.y + s + (13 + 12 * i) * m} textAnchor="middle" style={font(11)}>
                {l}
              </text>
            ))}
          </g>
        );
      })}

      {/* You: an amber arrow pointing where the character faces (north is -z, up). */}
      <g transform={`translate(${player.x} ${player.z}) rotate(${180 - (player.heading * 180) / Math.PI}) scale(${m * (full ? 1.3 : 1)})`}>
        <path d="M0 -8 L6 6 L0 2.5 L-6 6 Z" fill={C.amber} stroke={C.ink} strokeWidth={1.5} strokeLinejoin="round" />
      </g>
    </svg>
  );
  if (full) return marks;
  // The minimap moves with you many times a second: the ground is drawn once, on a sheet that slides under the marks.
  const size = CHART.size / m;
  return (
    <div className="minimap-view" style={{ background: C.sea }}>
      <svg className="minimap-ground" viewBox={`${CHART.x} ${CHART.z} ${CHART.size} ${CHART.size}`} aria-hidden style={{ width: size, height: size, transform: `translate(${(CHART.x - cx + span) / m}px, ${(CHART.z - cz + span) / m}px)` }}>
        <Ground full={false} />
      </svg>
      {marks}
    </div>
  );
}
