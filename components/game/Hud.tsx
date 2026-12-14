"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { profile, resolveRef, world } from "@/lib/content";
import { useGame } from "@/lib/store";
import Resume from "@/components/Resume";
import { CHUNK, interactables } from "./shared";
import TouchControls from "./TouchControls";
import DriveHud from "./DriveHud";
import credits from "./credits.json";

function Intro() {
  const start = useGame((s) => s.start);
  const [touch, setTouch] = useState(false);
  useEffect(() => setTouch(window.matchMedia("(pointer: coarse)").matches), []);
  return (
    <div className="intro">
      <div>
        <h1>{profile.identity.name}</h1>
        <p>{profile.identity.tagline}</p>
        <p>Every building in this city is something I built or am building. Walk up to one and read it.</p>
        {touch && <p className="touch-note">Left thumb walks (push to the rim to run), right thumb looks. Walk onto a glowing marker to read a building.</p>}
        <button className="play" onClick={start}>
          Enter the city
        </button>
        <p className="controls">
          <span className="key">W</span>
          <span className="key">A</span>
          <span className="key">S</span>
          <span className="key">D</span> move · <span className="key">Shift</span> run · <span className="key">Space</span> jump · mouse
          to look · <span className="key">E</span> read · <span className="key">M</span> map ·{" "}
          <span className="key">H</span> all keys
          <br />
          <Link href="/resume">Or skip the game and read the plain resume →</Link>
        </p>
      </div>
    </div>
  );
}

function Contact({ close }: { close: () => void }) {
  return (
    <div className="panel-backdrop" onClick={close}>
      <div className="panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="panel-head">
          <span className="panel-kicker">Contact</span>
          <button className="chip" onClick={close}>
            Close <span className="key">E</span>
          </button>
        </div>
        <h2>{profile.identity.name}</h2>
        <p className="meta">{profile.identity.location}</p>
        <div className="contact-links">
          {profile.identity.links.map((l) => (
            <a key={l.url} className="chip" href={l.url} target="_blank" rel="noreferrer">
              {l.label}
            </a>
          ))}
        </div>
      </div>
    </div>
  );
}

function Panel({ refId }: { refId: string }) {
  const close = () => useGame.getState().open(null);
  if (refId === "contact") return <Contact close={close} />;
  const entry = refId === "resume" ? null : resolveRef(refId);
  return (
    <div className="panel-backdrop" onClick={close}>
      <div className="panel" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="panel-head">
          <span className="panel-kicker">{refId === "resume" ? "Your desk" : refId.split(":")[0]}</span>
          <button className="chip" onClick={close}>
            Close <span className="key">E</span>
          </button>
        </div>
        {entry ? (
          <>
            <h2>{entry.heading}</h2>
            <p className="meta">{[entry.subheading, entry.dates, entry.meta].filter(Boolean).join(" · ")}</p>
            <ul>
              {entry.bullets.map((b) => (
                <li key={b}>{b}</li>
              ))}
            </ul>
          </>
        ) : (
          <Resume />
        )}
      </div>
    </div>
  );
}

const MAP_R = 95; // px radius
const SCALE = 0.42; // px per metre

function Minimap() {
  const p = useGame((s) => s.player);
  const visited = useGame((s) => s.visited);
  const toMap = (x: number, z: number) => {
    let dx = (x - p.x) * SCALE;
    let dz = (z - p.z) * SCALE;
    const d = Math.hypot(dx, dz);
    const edge = MAP_R - 9;
    const clamped = d > edge;
    if (clamped) {
      dx = (dx / d) * edge;
      dz = (dz / d) * edge;
    }
    return { x: MAP_R + dx, y: MAP_R + dz, clamped };
  };
  // Road lines within view.
  const roads: number[] = [];
  const span = MAP_R / SCALE;
  for (let k = Math.floor((p.x - span) / CHUNK); k <= Math.ceil((p.x + span) / CHUNK); k++) roads.push((k + 0.5) * CHUNK);
  const roadsZ: number[] = [];
  for (let k = Math.floor((p.z - span) / CHUNK); k <= Math.ceil((p.z + span) / CHUNK); k++) roadsZ.push((k + 0.5) * CHUNK);
  const home = toMap(0, 0);
  return (
    <svg className="minimap" viewBox={`0 0 ${MAP_R * 2} ${MAP_R * 2}`} aria-label="Map">
      {roads.map((x) => {
        const sx = MAP_R + (x - p.x) * SCALE;
        return <line key={`x${x}`} x1={sx} x2={sx} y1={0} y2={MAP_R * 2} stroke="#3a3d44" strokeWidth={10 * SCALE} />;
      })}
      {roadsZ.map((z) => {
        const sy = MAP_R + (z - p.z) * SCALE;
        return <line key={`z${z}`} y1={sy} y2={sy} x1={0} x2={MAP_R * 2} stroke="#3a3d44" strokeWidth={10 * SCALE} />;
      })}
      {world.pois.map((poi) => {
        const m = toMap(poi.position[0], poi.position[2]);
        const done = visited.includes(poi.id);
        return (
          <g key={poi.id}>
            <circle cx={m.x} cy={m.y} r={m.clamped ? 4 : 6} fill={poi.color} stroke="#000" strokeWidth={1.5} opacity={done ? 0.55 : 1} />
            {done && !m.clamped && <path d={`M${m.x - 3} ${m.y} l2 2.5 l4 -5`} stroke="#fff" strokeWidth={1.6} fill="none" />}
          </g>
        );
      })}
      <rect x={home.x - 5} y={home.y - 5} width={10} height={10} fill="#ffb347" stroke="#000" strokeWidth={1.5} />
      {/* Player arrow, pointing where the character faces (map north is -z). */}
      <g transform={`translate(${MAP_R} ${MAP_R}) rotate(${180 - (p.heading * 180) / Math.PI})`}>
        <path d="M0 -8 L6 6 L0 3 L-6 6 Z" fill="#fff" stroke="#000" strokeWidth={1.5} />
      </g>
    </svg>
  );
}

export const SHORTCUTS: [string, string][] = [
  ["W A S D", "Move"],
  ["Shift", "Run"],
  ["Space", "Jump"],
  ["Mouse / ← →", "Look around"],
  ["E", "Read the site you're standing at, or talk to someone nearby"],
  ["M", "City map, click a site to travel there"],
  ["J", "Journal: every site, visited or not"],
  ["R", "Open the full resume"],
  ["C", "Camera: close or wide"],
  ["T", "Time of day: day, sunset, night"],
  ["F", "Get in or out of a car (driving keys show while you drive)"],
  ["I", "Credits: where every asset comes from"],
  ["H", "This help"],
  ["Esc", "Close, or pause"],
];

function Overlay({ title, children, wide = false }: { title: string; children: React.ReactNode; wide?: boolean }) {
  const close = () => useGame.getState().setOverlay(null);
  return (
    <div className="panel-backdrop" onClick={close}>
      <div className={`panel${wide ? " panel-wide" : ""}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true">
        <div className="panel-head">
          <span className="panel-kicker">{title}</span>
          <button className="chip" onClick={close}>
            Close <span className="key">Esc</span>
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Help() {
  return (
    <Overlay title="Controls">
      <dl className="shortcuts">
        {SHORTCUTS.map(([k, v]) => (
          <div key={k}>
            <dt>
              {k.split(" ").map((p) => (
                <span key={p} className="key">
                  {p}
                </span>
              ))}
            </dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="credits-note">
        Walk onto a glowing marker to open a building. Press <span className="key">R</span> to skip the city and read the
        whole resume. <button className="linkish" onClick={() => useGame.getState().setOverlay("credits")}>Credits</button>
      </p>
    </Overlay>
  );
}

function Credits() {
  return (
    <Overlay title="Credits" wide>
      <p className="credits-note">
        Scanned skies, surfaces, facades, trees and props from <a href="https://polyhaven.com" target="_blank" rel="noreferrer">Poly Haven</a>{" "}
        (CC0), rebuilt and baked in Blender for the browser. The cars are by Daniel Zhabotinsky on{" "}
        <a href="https://sketchfab.com/DanielZhabotinsky" target="_blank" rel="noreferrer">Sketchfab</a> (CC BY 4.0), adapted
        for the game. People and their clips from Adobe Mixamo. Everything else is
        modelled by the scripts in the repo.
      </p>
      <ul className="credits">
        {credits.map((c) => (
          <li key={c.id + c.use}>
            <a href={c.url} target="_blank" rel="noreferrer">
              {c.name}
            </a>{" "}
            <small>
              {c.authors.join(", ")} · {c.license} · {c.use}
            </small>
          </li>
        ))}
      </ul>
    </Overlay>
  );
}

/** Where to stand to read a site: its marker. */
const doorOf = (poiId: string) => interactables.find((i) => i.id === poiId)!;

function Journal() {
  const visited = useGame((s) => s.visited);
  const sections: [string, string][] = [
    ["experience", "Work"],
    ["projects", "Projects"],
    ["leadership", "Leadership"],
    ["education", "Education"],
  ];
  return (
    <Overlay title="Journal">
      <p className="meta">
        {visited.filter((v) => v !== "home" && v !== "contact").length} of {world.pois.length} sites visited. Read here, or travel to one.
      </p>
      {sections.map(([key, label]) => {
        const pois = world.pois.filter((p) => p.ref.startsWith(`${key}:`));
        if (!pois.length) return null;
        return (
          <section key={key} className="journal-section">
            <h3>{label}</h3>
            {pois.map((p) => {
              const e = resolveRef(p.ref);
              const done = visited.includes(p.id);
              const door = doorOf(p.id);
              return (
                <div key={p.id} className="journal-row">
                  <span className="dot" style={{ background: p.color }} />
                  <div className="journal-text">
                    <strong>{e?.heading}</strong> {done && <span className="done">✓ visited</span>}
                    <div className="meta">{[e?.subheading, e?.dates].filter(Boolean).join(" · ")}</div>
                  </div>
                  <button className="chip" onClick={() => useGame.getState().open(p.ref)}>
                    Read
                  </button>
                  <button className="chip" onClick={() => useGame.getState().travel(door.x, door.z + 3)}>
                    Travel
                  </button>
                </div>
              );
            })}
          </section>
        );
      })}
    </Overlay>
  );
}

function BigMap() {
  const p = useGame((s) => s.player);
  const visited = useGame((s) => s.visited);
  const R = 5 * CHUNK; // shows ±240 m around the centre of the city
  const size = 600;
  const k = size / (2 * R);
  const toX = (x: number) => (x + R) * k;
  const toY = (z: number) => (z + R) * k;
  const roads: number[] = [];
  for (let i = -5; i < 5; i++) roads.push((i + 0.5) * CHUNK);
  return (
    <Overlay title="City map" wide>
      <svg className="bigmap" viewBox={`0 0 ${size} ${size}`} aria-label="City map">
        <rect width={size} height={size} fill="#22301f" />
        {roads.map((r) => (
          <g key={r}>
            <line x1={toX(r)} x2={toX(r)} y1={0} y2={size} stroke="#45484f" strokeWidth={10 * k} />
            <line y1={toY(r)} y2={toY(r)} x1={0} x2={size} stroke="#45484f" strokeWidth={10 * k} />
          </g>
        ))}
        <g className="map-home" onClick={() => useGame.getState().travel(0, 12)}>
          <rect x={toX(0) - 8} y={toY(0) - 8} width={16} height={16} fill="#ffb347" stroke="#000" strokeWidth={2} />
          <text x={toX(0)} y={toY(0) + 24} textAnchor="middle">
            Home
          </text>
        </g>
        {world.pois.map((poi) => {
          const x = toX(poi.position[0]);
          const y = toY(poi.position[2]);
          const door = doorOf(poi.id);
          const done = visited.includes(poi.id);
          return (
            <g key={poi.id} className="map-poi" onClick={() => useGame.getState().travel(door.x, door.z + 3)}>
              <circle cx={x} cy={y} r={11} fill={poi.color} stroke="#000" strokeWidth={2} />
              {done && <path d={`M${x - 5} ${y} l3.5 4 l6.5 -8`} stroke="#fff" strokeWidth={2.4} fill="none" />}
              <text x={x} y={y + 27} textAnchor="middle">
                {poi.title}
              </text>
            </g>
          );
        })}
        <g transform={`translate(${toX(p.x)} ${toY(p.z)}) rotate(${180 - (p.heading * 180) / Math.PI})`}>
          <path d="M0 -11 L8 8 L0 4 L-8 8 Z" fill="#fff" stroke="#000" strokeWidth={2} />
        </g>
      </svg>
      <p className="meta">Click a site or Home to travel there. North is up.</p>
    </Overlay>
  );
}

function Pause() {
  const set = useGame((s) => s.setOverlay);
  return (
    <Overlay title="Paused">
      <div className="pause-menu">
        <button className="play" onClick={() => set(null)}>
          Resume
        </button>
        <button className="chip" onClick={() => set("map")}>
          Map <span className="key">M</span>
        </button>
        <button className="chip" onClick={() => set("journal")}>
          Journal <span className="key">J</span>
        </button>
        <button className="chip" onClick={() => useGame.getState().open("resume")}>
          Resume <span className="key">R</span>
        </button>
        <button className="chip" onClick={() => set("help")}>
          Controls <span className="key">H</span>
        </button>
        <Link className="chip" href="/resume">
          Plain resume page
        </Link>
      </div>
    </Overlay>
  );
}

export default function Hud() {
  const started = useGame((s) => s.started);
  const nearby = useGame((s) => s.nearby);
  const nearNpc = useGame((s) => s.nearNpc);
  const talking = useGame((s) => s.talk != null && s.talk.npc === s.nearNpc);
  const openRef = useGame((s) => s.openRef);
  const visited = useGame((s) => s.visited);
  const overlay = useGame((s) => s.overlay);
  const tod = useGame((s) => s.tod);
  const driving = useGame((s) => s.driving);
  const nearCar = useGame((s) => s.nearCar);
  const cycleTod = useGame((s) => s.cycleTod);
  const total = world.pois.length;

  if (!started) return <Intro />;
  return (
    <div className="hud">
      <div className="hud-brand">
        {profile.identity.name}
        <small>{profile.identity.location}</small>
      </div>
      <div className="hud-visited">
        Sites visited: {visited.filter((v) => v !== "home" && v !== "contact").length} / {total}
      </div>
      <div className="hud-links">
        {profile.identity.links.map((l) => (
          <a key={l.url} className="chip" href={l.url} target="_blank" rel="noreferrer">
            {l.label}
          </a>
        ))}
        <Link className="chip" href="/resume">
          Plain resume
        </Link>
        <button className="chip tod" onClick={cycleTod} title="Time of day (T)">
          {tod[0].toUpperCase() + tod.slice(1)}
        </button>
      </div>
      {!driving && nearCar && !nearby && !openRef && !overlay && (
        <div className="hud-prompt">
          Press <span className="key">F</span> to drive
        </div>
      )}
      <DriveHud />
      {!driving && nearby && !openRef && !overlay && (
        <div className="hud-prompt">
          Press <span className="key">E</span> or step onto the marker to read {nearby.title}
        </div>
      )}
      {!driving && !nearby && nearNpc != null && !talking && !openRef && !overlay && (
        <div className="hud-prompt">
          Press <span className="key">E</span> to talk
        </div>
      )}
      <div className="hud-help" hidden={!!driving}>
        WASD move · Shift run · E read / talk · <span className="key">M</span> map · <span className="key">J</span> journal ·{" "}
        <span className="key">T</span> time · <span className="key">H</span> all keys
      </div>
      <Minimap />
      <TouchControls />
      {openRef && <Panel refId={openRef} />}
      {!openRef && overlay === "help" && <Help />}
      {!openRef && overlay === "credits" && <Credits />}
      {!openRef && overlay === "journal" && <Journal />}
      {!openRef && overlay === "map" && <BigMap />}
      {!openRef && overlay === "pause" && <Pause />}
    </div>
  );
}
