"use client";
import { memo } from "react";
import { world } from "@/lib/content";
import { useGame } from "@/lib/store";
import { chunkData } from "./City";
import { BLOCK, CHUNK, interactables } from "./shared";
import { entranceOf, poiById } from "./sites";
import { H } from "./house";

/**
 * The city drawn as a street atlas, from the same seeded layout City.tsx builds: asphalt, kerbed blocks,
 * every building's footprint, parks, lane lines, the house and the numbered sites. The SVG works in
 * metres (its viewBox is the area shown), so the minimap and the city map are one drawing at two scales.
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
  const k0x = Math.floor((cx - span) / CHUNK) - 1;
  const k1x = Math.ceil((cx + span) / CHUNK) + 1;
  const k0z = Math.floor((cz - span) / CHUNK) - 1;
  const k1z = Math.ceil((cz + span) / CHUNK) + 1;
  const chunks: [number, number][] = [];
  for (let i = k0x; i <= k1x; i++) for (let j = k0z; j <= k1z; j++) chunks.push([i, j]);
  const roadsX: number[] = [];
  for (let i = k0x; i < k1x; i++) roadsX.push((i + 0.5) * CHUNK);
  const roadsZ: number[] = [];
  for (let j = k0z; j < k1z; j++) roadsZ.push((j + 0.5) * CHUNK);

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

  return (
    <svg className={className} viewBox={`${cx - span} ${cz - span} ${2 * span} ${2 * span}`} role="img" aria-label={label}>
      <rect x={cx - span} y={cz - span} width={2 * span} height={2 * span} fill={C.asphalt} />
      {chunks.map(([i, j]) => (
        <Chunk key={`${i},${j}`} cx={i} cz={j} />
      ))}
      {/* Centre lines on every road. */}
      <g stroke={C.lane} strokeWidth={0.5} strokeDasharray="3 3">
        {roadsX.map((x) => (
          <line key={`x${x}`} x1={x} x2={x} y1={cz - span} y2={cz + span} />
        ))}
        {roadsZ.map((z) => (
          <line key={`z${z}`} y1={z} y2={z} x1={cx - span} x2={cx + span} />
        ))}
      </g>

      {full && (
        <g className="map-street" style={font(10)}>
          {roadsX.map((x, i) => (
            <text key={x} transform={`translate(${x + 1.6 * m} ${cz - span + 14 * m}) rotate(90)`}>
              {avenueName(k0x + i)}
            </text>
          ))}
          {roadsZ.map((z, j) => (
            <text key={z} x={cx - span + 8 * m} y={z - 2.5 * m}>
              {streetName(k0z + j)}
            </text>
          ))}
        </g>
      )}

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
            {full && (
              <text className="map-site-name" x={p.x} y={p.y + s + 13 * m} textAnchor="middle" style={font(11)}>
                {poi.title}
              </text>
            )}
          </g>
        );
      })}

      {/* You: an amber arrow pointing where the character faces (north is -z, up). */}
      <g transform={`translate(${player.x} ${player.z}) rotate(${180 - (player.heading * 180) / Math.PI}) scale(${m * (full ? 1.3 : 1)})`}>
        <path d="M0 -8 L6 6 L0 2.5 L-6 6 Z" fill={C.amber} stroke={C.ink} strokeWidth={1.5} strokeLinejoin="round" />
      </g>
    </svg>
  );
}
