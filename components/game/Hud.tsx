"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { profile, resolveRef, world } from "@/lib/content";
import { useShopping } from "./buildings/shopping";
import { useGame } from "@/lib/store";
import { READ_TIME, TOUR_TIME } from "@/lib/tour";
import Resume from "@/components/Resume";
import TouchControls from "./TouchControls";
import DriveHud from "./DriveHud";
import Tour, { startTour } from "./Tour";
import credits from "./credits.json";
import StreetMap, { doorOf, siteNo } from "./StreetMap";
import { bikeOf, nameOf } from "./vehicles";
import { ISLAND } from "./islandChart";
import { cycleWeather, skipTime } from "./atmosphere";

/** A key cap: the letter in mono, drawn as an outline. */
export const Key = ({ k }: { k: string }) => <kbd className="key">{k}</kbd>;

/** How to do what a prompt offers: a key, or on a phone the button that has just appeared. */
function Press({ k }: { k: string }) {
  const [tap] = useState(() => document.documentElement.classList.contains("is-touch"));
  return tap ? <>Tap the button</> : <>Press <Key k={k} /></>;
}

function Intro() {
  const start = useGame((s) => s.start);
  const [touch, setTouch] = useState(false);
  useEffect(() => setTouch(window.matchMedia("(pointer: coarse)").matches), []);
  const sites = world.pois.length;
  return (
    <div className="intro">
      <div className="intro-card">
        <p className="eyebrow">
          {profile.identity.location} · {sites} sites
        </p>
        <h1>{profile.identity.name}</h1>
        <p className="intro-tag">{profile.identity.tagline}</p>
        <ul className="intro-ways">
          <li>
            <Link className="btn btn-primary" href="/resume">
              <b>Read the resume</b>
              <span>{READ_TIME}</span>
            </Link>
          </li>
          <li>
            <button className="btn" onClick={startTour}>
              <b>Take the guided tour</b>
              <span>{TOUR_TIME}, plays by itself</span>
            </button>
          </li>
          <li>
            <button className="btn" onClick={start}>
              <b>Explore the city</b>
              <span>Every building is a job or project</span>
            </button>
          </li>
        </ul>
        {touch && <p className="touch-note">Exploring: left thumb walks (push to the rim to run), right thumb looks. Walk in through a landmark's doors and tap Read at reception.</p>}
        <dl className="intro-keys" hidden={touch}>
          <div>
            <dt>
              <Key k="W" />
              <Key k="A" />
              <Key k="S" />
              <Key k="D" />
            </dt>
            <dd>move</dd>
          </div>
          <div>
            <dt>
              <Key k="Shift" />
            </dt>
            <dd>run</dd>
          </div>
          <div>
            <dt>
              <Key k="Space" />
            </dt>
            <dd>jump</dd>
          </div>
          <div>
            <dt>Mouse</dt>
            <dd>look</dd>
          </div>
          <div>
            <dt>
              <Key k="E" />
            </dt>
            <dd>read</dd>
          </div>
          <div>
            <dt>
              <Key k="M" />
            </dt>
            <dd>map</dd>
          </div>
          <div>
            <dt>
              <Key k="H" />
            </dt>
            <dd>all keys</dd>
          </div>
        </dl>
      </div>
    </div>
  );
}

/** The frame every panel and overlay shares: a kicker, a title row with Close, then the body. */
function Frame({
  kicker,
  closeKey,
  close,
  wide = false,
  children,
}: {
  kicker: string;
  closeKey: string;
  close: () => void;
  wide?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="panel-backdrop" onClick={close}>
      <div className={`panel${wide ? " panel-wide" : ""}`} onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label={kicker}>
        <div className="panel-head">
          <span className="panel-kicker">{kicker}</span>
          <button className="btn btn-ghost" onClick={close}>
            Close <Key k={closeKey} />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

function Contact({ close }: { close: () => void }) {
  return (
    <Frame kicker="Contact" closeKey="E" close={close}>
      <h2>{profile.identity.name}</h2>
      <p className="meta">{profile.identity.location}</p>
      <div className="contact-links">
        {profile.identity.links.map((l) => (
          <a key={l.url} className="btn" href={l.url} target="_blank" rel="noreferrer">
            {l.label} <span aria-hidden>↗</span>
          </a>
        ))}
      </div>
    </Frame>
  );
}

const SECTION: Record<string, string> = { experience: "Work", projects: "Project", leadership: "Leadership", education: "Education" };

function Panel({ refId }: { refId: string }) {
  const close = () => useGame.getState().open(null);
  if (refId === "contact") return <Contact close={close} />;
  const entry = refId === "resume" ? null : resolveRef(refId);
  const poi = world.pois.find((p) => p.ref === refId);
  const kicker = refId === "resume" ? "Resume" : `${SECTION[refId.split(":")[0]] ?? refId.split(":")[0]}${poi ? ` · Site ${siteNo(poi.id)}` : ""}`;
  return (
    <Frame kicker={kicker} closeKey="E" close={close}>
      {entry ? (
        <>
          <h2>{entry.heading}</h2>
          <p className="meta">{[entry.subheading, entry.dates, entry.meta].filter(Boolean).join(" · ")}</p>
          <ul className="bullets">
            {entry.bullets.map((b) => (
              <li key={b}>{b}</li>
            ))}
          </ul>
        </>
      ) : (
        <Resume />
      )}
    </Frame>
  );
}

const MINI_PX = 196; // rendered size
const MINI_SPAN = 120; // metres from the centre to the edge

function Minimap() {
  const p = useGame((s) => s.player);
  const visited = useGame((s) => s.visited);
  return (
    <figure className="minimap" aria-label="Minimap">
      <StreetMap cx={p.x} cz={p.z} span={MINI_SPAN} px={MINI_PX} player={p} visited={visited} label="Minimap, north up" />
      <span className="minimap-n" aria-hidden>
        N
      </span>
      <span className="minimap-scale" aria-hidden>
        <i style={{ width: (50 / (2 * MINI_SPAN)) * MINI_PX }} />
        50 m
      </span>
    </figure>
  );
}

export const SHORTCUTS: [string, string][] = [
  ["W A S D", "Move"],
  ["Shift", "Run"],
  ["Space", "Jump"],
  ["Mouse / ← →", "Look around"],
  ["E", "Read at a reception desk, open a door, buy at a shop counter, sit, or talk to someone nearby"],
  ["M", "Island map: click a site or a place to travel there"],
  ["J", "Journal: every site, visited or not"],
  ["R", "Read the resume"],
  ["C", "Camera: close or wide"],
  ["T", "Fast-forward to dawn, midday, sunset or night (a day lasts 24 minutes)"],
  ["Y", "Weather: clear, cloudy, overcast, rain, storm, fog, or auto"],
  ["F", "Get in a car or on a bike, and off again (its keys show while you drive)"],
  ["I", "Credits: where every asset comes from"],
  ["H", "This help"],
  ["Esc", "Close, or pause"],
];

function Overlay({ title, children, wide = false }: { title: string; children: React.ReactNode; wide?: boolean }) {
  return (
    <Frame kicker={title} closeKey="Esc" close={() => useGame.getState().setOverlay(null)} wide={wide}>
      {children}
    </Frame>
  );
}

function Help() {
  return (
    <Overlay title="Controls">
      <dl className="shortcuts">
        {SHORTCUTS.map(([k, v]) => (
          <div key={k}>
            <dt>
              {k.split(" ").map((p) => (p === "/" ? <span key={p} className="or">or</span> : <Key key={p} k={p} />))}
            </dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="credits-note">
        Walk through a landmark's doors and ask at reception, or read its walls. Press <Key k="R" /> to skip the city and read the resume.{" "}
        <button className="linkish" onClick={() => useGame.getState().setOverlay("credits")}>
          Credits
        </button>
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

function Journal() {
  const visited = useGame((s) => s.visited);
  const sections: [string, string][] = [
    ["experience", "Work"],
    ["projects", "Projects"],
    ["leadership", "Leadership"],
    ["education", "Education"],
  ];
  const seen = visited.filter((v) => v !== "home" && v !== "contact" && v !== "closet").length;
  return (
    <Overlay title="Journal">
      <p className="meta">
        {seen} of {world.pois.length} sites visited. Read here, or travel to one.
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
                <div key={p.id} className={`journal-row${done ? " is-done" : ""}`}>
                  <span className="site-no" aria-label={`Site ${siteNo(p.id)}`}>
                    {siteNo(p.id)}
                  </span>
                  <div className="journal-text">
                    <strong>{e?.heading}</strong> {done && <span className="done">Visited</span>}
                    <div className="meta">{[e?.subheading, e?.dates].filter(Boolean).join(" · ")}</div>
                  </div>
                  <button className="btn" onClick={() => useGame.getState().open(p.ref)}>
                    Read
                  </button>
                  <button className="btn" onClick={() => useGame.getState().travel(door.x, door.z + 3)}>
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
  return (
    <Overlay title="Island map" wide>
      <StreetMap className="bigmap" cx={ISLAND.x} cz={ISLAND.z} span={ISLAND.span} px={680} player={p} visited={visited} full label="Island map" />
      <div className="map-legend">
        <span>
          <i className="lg-site" /> Site, unread
        </span>
        <span>
          <i className="lg-done" /> Visited
        </span>
        <span>
          <i className="lg-you" /> You
        </span>
        <span className="map-legend-note">Click a site, a place or Home to travel there. North is up.</span>
      </div>
    </Overlay>
  );
}

function Pause() {
  const set = useGame((s) => s.setOverlay);
  const items: { label: string; k?: string; act: () => void }[] = [
    { label: "Continue", k: "Esc", act: () => set(null) },
    { label: "Read the resume", k: "R", act: () => useGame.getState().open("resume") },
    { label: "Guided tour", act: startTour },
    { label: "Island map", k: "M", act: () => set("map") },
    { label: "Journal", k: "J", act: () => set("journal") },
    { label: "Controls", k: "H", act: () => set("help") },
    { label: "Credits", k: "I", act: () => set("credits") },
  ];
  return (
    <div className="panel-backdrop pause-backdrop" onClick={() => set(null)}>
      <nav className="pause" onClick={(e) => e.stopPropagation()} role="dialog" aria-modal="true" aria-label="Paused">
        <h2>Paused</h2>
        <ul className="pause-menu">
          {items.map((it, i) => (
            <li key={it.label}>
              <button onClick={it.act} autoFocus={i === 0}>
                <span>{it.label}</span>
                {it.k && <Key k={it.k} />}
              </button>
            </li>
          ))}
          <li>
            <Link href="/resume">
              <span>Resume page</span>
              <span aria-hidden>↗</span>
            </Link>
          </li>
        </ul>
      </nav>
    </div>
  );
}

export default function Hud() {
  const shopping = useShopping((s) => s.shop !== null);
  const started = useGame((s) => s.started);
  const nearby = useGame((s) => s.nearby);
  const nearNpc = useGame((s) => s.nearNpc);
  const talking = useGame((s) => s.talk != null && s.talk.npc === s.nearNpc);
  const openRef = useGame((s) => s.openRef);
  const visited = useGame((s) => s.visited);
  const overlay = useGame((s) => s.overlay);
  const clock = useGame((s) => s.clock);
  const weather = useGame((s) => s.weather);
  const driving = useGame((s) => s.driving);
  const nearCar = useGame((s) => s.nearCar);
  const nearSeat = useGame((s) => s.nearSeat);
  const seated = useGame((s) => s.seated);
  const tour = useGame((s) => s.tour !== null);
  const total = world.pois.length;
  const seen = visited.filter((v) => v !== "home" && v !== "contact" && v !== "closet").length;

  if (!started) return <Intro />;
  return (
    <div className={`hud${tour ? " on-tour" : ""}`}>
      <div className="hud-brand">
        <strong>{profile.identity.name}</strong>
        <small>{profile.identity.location}</small>
      </div>
      <div className="hud-visited" aria-label={`Sites visited: ${seen} of ${total}`}>
        Sites visited <b>{seen}</b>/{total}
      </div>
      <nav className="hud-links" aria-label="Links">
        <button className="hud-resume" onClick={() => useGame.getState().open("resume")}>
          Resume <Key k="R" />
        </button>
        {!tour && <button onClick={startTour}>Tour</button>}
        {profile.identity.links.map((l) => (
          <a key={l.url} href={l.url} target="_blank" rel="noreferrer">
            {l.label}
          </a>
        ))}
        <button className="tod" onClick={skipTime} title="Fast-forward the clock (T)">
          {clock} <Key k="T" />
        </button>
        <button className="tod" onClick={cycleWeather} title="Weather (Y)">
          {weather} <Key k="Y" />
        </button>
      </nav>
      {tour && <Tour />}
      {!driving && nearCar && !nearby && !openRef && !overlay && (
        <div className="hud-prompt" role="status">
          <Press k="F" /> to {bikeOf(nearCar) ? "ride" : "drive"} the <b>{nameOf(nearCar)}</b>
        </div>
      )}
      <DriveHud />
      {!driving && nearby && !openRef && !overlay && !shopping && (
        <div className="hud-prompt" role="status">
          {nearby.action === "door" ? (
            <>
              <Press k="E" /> to open or shut <b>{nearby.title}</b>
            </>
          ) : nearby.action === "shop" ? (
            <>
              <Press k="E" /> to buy something at <b>{nearby.title}</b>
            </>
          ) : nearby.ref === "wardrobe" ? (
            <>
              <Press k="E" /> to open <b>{nearby.title}</b> and change outfit
            </>
          ) : (
            <>
              <Press k="E" /> to read <b>{nearby.title}</b>
            </>
          )}
        </div>
      )}
      {!driving && !nearby && nearNpc != null && !talking && !openRef && !overlay && (
        <div className="hud-prompt" role="status">
          <Press k="E" /> to talk
        </div>
      )}
      {!driving && !nearby && nearNpc == null && nearSeat && !seated && !openRef && !overlay && (
        <div className="hud-prompt" role="status">
          <Press k="E" /> to sit
        </div>
      )}
      {seated && !openRef && !overlay && (
        <div className="hud-prompt" role="status">
          <Press k="E" /> or move to stand up
        </div>
      )}
      <div className="hud-help" hidden={!!driving}>
        <span>
          <Key k="WASD" /> move
        </span>
        <span>
          <Key k="Shift" /> run
        </span>
        <span>
          <Key k="E" /> read / talk / sit
        </span>
        <span>
          <Key k="M" /> map
        </span>
        <span>
          <Key k="J" /> journal
        </span>
        <span>
          <Key k="T" /> time
        </span>
        <span>
          <Key k="H" /> all keys
        </span>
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
