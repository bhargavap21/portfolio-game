"use client";
import { Suspense, memo, useCallback, useEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";
import { useFrame, useThree } from "@react-three/fiber";
import { Html, useGLTF } from "@react-three/drei";
import { CuboidCollider, RigidBody } from "@react-three/rapier";
import { mulberry32 } from "@/lib/rng";
import { useGame } from "@/lib/store";
import Door from "../Door";
import { light, unregisterGlow } from "../Lighting";
import Human, { HUMANS, type HumanHandle, type Variant } from "../Human";
import { ownLines } from "../npcTalk";
import { variantFor } from "../Pedestrians";
import { occupied, registerSeats, unregisterSeats, type Seat } from "../seats";
import { MOBILE, crowd, interactables, live } from "../shared";
import { shopGain, shopGlass } from "./glass";
import { DOOR_H, ROOM_H, doorX, type Spot } from "./fitout";
import { LEAF_W, frontage, madeFrontage } from "./frontage";
import { FRONT_H, ROOM_D, type ShopUnit } from "./plan";
import { buildRoom, loadShopKit, type ShopKit, type ShopRoom } from "./room";
import { shopRooms } from "./rooms";
import { staffed, useShopping } from "./shopping";
import { signMaterial } from "./signs";
import { storeOf, type Store } from "./stores";
import { TRADES } from "./trades";
import { queueWork, useWork } from "./work";

/**
 * The shops at street level. Every one has its own front. The nearest few are open: the real room is
 * there, you can walk in, sit, talk and buy. Further off, the glass shows a photograph of the same room,
 * taken once by rendering it into a sheet, so what you see from across the road is what you find inside.
 */
const KIT = "/models/shopkit.glb";
const PAVE = 0.11;
const FLOOR = 0.128;
const OPEN = MOBILE ? { n: 1, r: 13 } : { n: 3, r: 26 };
/** How far off shops have their picture taken, and signs are lettered. */
const PICTURE = MOBILE ? 45 : 95;
const LETTERED = MOBILE ? 60 : 120;
/** The sheet of photographs: 32 shops. */
const SHEET = { w: MOBILE ? 1024 : 2048, cols: 4, rows: 8 };
const EYE = 4;

const roomMaterials = new WeakMap<THREE.Texture, { live: THREE.MeshBasicMaterial; still: THREE.MeshBasicMaterial }>();
function roomMaterial(kit: ShopKit) {
  let m = roomMaterials.get(kit.map);
  if (!m) {
    kit.map.anisotropy = 4;
    m = { live: new THREE.MeshBasicMaterial({ map: kit.map, vertexColors: true }), still: new THREE.MeshBasicMaterial({ map: kit.map, vertexColors: true, fog: false, toneMapped: false }) };
    roomMaterials.set(kit.map, m);
  }
  return m;
}
const caseGlass = new THREE.MeshStandardMaterial({ color: "#dfeaee", roughness: 0.03, transparent: true, opacity: 0.13, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.2 });
const clearGlass = new THREE.MeshStandardMaterial({ color: "#c7d8dc", roughness: 0.03, transparent: true, opacity: 0.16, depthWrite: false, side: THREE.DoubleSide, envMapIntensity: 1.5 });
const joinery = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.55, metalness: 0.02, side: THREE.DoubleSide });

const built = new Map<string, ShopRoom>();
function forget(id: string) {
  const r = built.get(id);
  r?.geometry.dispose();
  r?.glass?.dispose();
  built.delete(id);
}

/** From the shop's frame to the world. */
const world = (s: Store, x: number, z: number) => ({ x: s.x + x * Math.cos(s.rot) + z * Math.sin(s.rot), z: s.z - x * Math.sin(s.rot) + z * Math.cos(s.rot) });

type Sheet = { target: THREE.WebGLRenderTarget; glass: THREE.MeshStandardMaterial; cells: Map<string, number> };
function makeSheet(): Sheet {
  const target = new THREE.WebGLRenderTarget(SHEET.w, SHEET.w, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, magFilter: THREE.LinearFilter, depthBuffer: true });
  target.scissorTest = true;
  return { target, glass: shopGlass(target.texture, [SHEET.cols, SHEET.rows], ROOM_H, ROOM_D, EYE), cells: new Map() };
}

type FrontProps = { s: Store; open: boolean; sheet: Sheet; letters: boolean };
const Front = memo(function Front(p: FrontProps) {
  const f = useWork(p.s, () => madeFrontage(p.s), () => frontage(p.s));
  return f && <Joinery {...p} f={f} />;
});

function Joinery({ s, open, sheet, letters, f }: FrontProps & { f: ReturnType<typeof frontage> }) {
  const glass = useMemo(() => {
    const g = f.glass.clone();
    const n = g.getAttribute("position").count;
    g.setAttribute("aCell", new THREE.BufferAttribute(new Float32Array(n * 4), 4));
    return g;
  }, [f]);
  const cell = useRef(-2);
  const [sign, setSign] = useState<THREE.Material | null>(null);
  useEffect(() => {
    if (!letters) return;
    let m: THREE.MeshStandardMaterial | null = null;
    const cancel = queueWork(s, () => setSign((m = signMaterial(s, MOBILE ? 0.5 : 1))));
    return () => {
      cancel();
      if (!m) return;
      unregisterGlow(m);
      m.map?.dispose();
      m.dispose();
      setSign(null);
    };
  }, [s, letters]);
  useEffect(() => () => glass.dispose(), [glass]);
  useFrame(() => {
    const c = sheet.cells.get(s.id) ?? -1;
    if (c === cell.current) return;
    cell.current = c;
    const a = glass.getAttribute("aCell") as THREE.BufferAttribute;
    for (let i = 0; i < a.count; i++) a.setXYZW(i, (Math.max(0, c) % SHEET.cols) / SHEET.cols, Math.floor(Math.max(0, c) / SHEET.cols) / SHEET.rows, c < 0 ? 0 : 1, s.size - 0.3);
    a.needsUpdate = true;
  });
  return (
    <group position={[s.x, PAVE, s.z]} rotation-y={s.rot}>
      <mesh geometry={f.front} material={joinery} castShadow={letters} receiveShadow />
      {!open && <mesh geometry={f.leaf} material={joinery} receiveShadow />}
      <mesh geometry={open ? f.open : glass} material={open ? clearGlass : sheet.glass} />
      {sign && <mesh geometry={f.sign} material={sign} />}
    </group>
  );
}

/** The front as something to walk into: solid either side of the door, and across it while the shop is shut. */
function FrontCollider({ s, open }: { s: Store; open: boolean }) {
  const dx = doorX(s);
  const S = s.size / 2;
  const seg = (a: number, b: number) => <CuboidCollider args={[(b - a) / 2, FRONT_H / 2, 0.1]} position={[(a + b) / 2, FRONT_H / 2, -0.06]} />;
  return (
    <RigidBody type="fixed" colliders={false} position={[s.x, 0, s.z]} rotation={[0, s.rot, 0]}>
      {seg(-S, dx - LEAF_W / 2)}
      {seg(dx + LEAF_W / 2, S)}
      <CuboidCollider args={[LEAF_W / 2, (FRONT_H - DOOR_H) / 2, 0.1]} position={[dx, DOOR_H + (FRONT_H - DOOR_H) / 2, -0.06]} />
      {!open && <CuboidCollider args={[LEAF_W / 2, DOOR_H / 2, 0.1]} position={[dx, DOOR_H / 2, -0.06]} />}
    </RigidBody>
  );
}

const angle = (from: number, to: number) => Math.atan2(Math.sin(to - from), Math.cos(to - from));

/** Someone in a shop: behind the counter, sitting down, or looking at the shelves. Turns to you when you are close. */
function Inside({ s, at, npc, role }: { s: Store; at: Spot; npc: number; role: "keeper" | "sit" | "browse" }) {
  const human = useRef<HumanHandle>(null);
  const group = useRef<THREE.Group>(null);
  const who = useMemo(() => {
    const r = mulberry32(s.seed + npc * 7919);
    return { id: HUMANS[Math.floor(r() * HUMANS.length)], variant: variantFor(r) as Variant, t: r() * 20 };
  }, [s, npc]);
  const w = useMemo(() => world(s, at.x, at.z), [s, at]);
  const home = s.rot + at.rot;
  const st = useRef({ yaw: home, sat: false, talking: false, busy: 0 });
  const said = useGame((g) => (g.talk?.npc === npc ? g.talk.text : null));

  useEffect(() => {
    const t = TRADES[s.brand.trade];
    const lines = role === "keeper" ? [...t.hello, ...t.chat] : role === "sit" ? ["Oh, hello. This seat's taken, that one isn't.", "I come here most days.", t.chat[0]] : ["Just looking.", "Have you seen the prices? Not bad.", t.chat[t.chat.length - 1]];
    let i = Math.floor(Math.random() * lines.length);
    ownLines.set(npc, () => lines[i++ % lines.length]);
    return () => {
      ownLines.delete(npc);
      delete crowd[npc];
      if (useGame.getState().talk?.npc === npc) useGame.getState().say(null);
    };
  }, [s, npc, role]);

  useFrame((_, dt) => {
    const h = human.current;
    const g = group.current;
    if (!h || !g) return;
    const me = st.current;
    const dx = live.pos.x - w.x;
    const dz = live.pos.z - w.z;
    const d = Math.hypot(dx, dz);
    const to = Math.atan2(dx, dz);
    const talking = said !== null;
    if (role === "sit" && !me.sat) {
      me.sat = true;
      h.play("Sit", { loop: true, fade: 0.01 });
    }
    if (role !== "sit") {
      if (talking && !me.talking) h.play(h.has("Talk") ? "Talk" : "Wave", { loop: true });
      if (!talking && me.talking) h.release();
      me.talking = talking;
      // A browser now and then folds their arms or checks their phone.
      if (role === "browse" && !talking && live.t > me.busy) {
        me.busy = live.t + 9 + Math.random() * 8;
        const what = ["FoldArms", "PhoneTalk", null][Math.floor(Math.random() * 3)];
        h.phone(what === "PhoneTalk");
        if (what) h.play(what, { loop: true, fade: 0.5 });
        else h.release(0.5);
      }
      const want = talking || (role === "keeper" && d < 4.5) ? to : home;
      me.yaw += angle(me.yaw, want) * Math.min(1, dt * 4);
    }
    g.rotation.y = me.yaw;
    const rel = angle(me.yaw, to);
    crowd[npc] = { x: w.x, z: w.z, on: true };
    h.update(Math.min(dt, 0.05), 0, d < 5 && Math.abs(rel) < 1.7 ? rel : 0);
  });

  return (
    <group ref={group} position={[w.x, FLOOR, w.z]} rotation-y={home}>
      <Suspense fallback={null}>
        <Human ref={human} id={who.id} variant={who.variant} />
      </Suspense>
      {said && (
        <Html position={[0, role === "sit" ? 1.6 : 2.05, 0]} center zIndexRange={[20, 0]} style={{ pointerEvents: "none" }}>
          <div className="npc-bubble">{said}</div>
        </Html>
      )}
    </group>
  );
}

let nextNpc = 200;

/** One open shop: the room, its door, what you bump into, where you can sit, and who is in. */
function OpenShop({ s, kit, room }: { s: Store; kit: ShopKit; room: ShopRoom }) {
  const f = room.fitout;
  const base = useMemo(() => (nextNpc += 8), []);
  const people = useMemo(() => {
    const r = mulberry32(s.seed + 5);
    const list: { role: "sit" | "browse"; at: Spot; seat?: number }[] = [];
    if (MOBILE) return list;
    const seats = f.seats.map((_, i) => i).sort(() => r() - 0.5);
    if (seats.length > 1 && s.brand.trade !== "hardware") list.push({ role: "sit", at: f.seats[seats[0]], seat: seats[0] });
    if (seats.length > 6 && r() < 0.7) list.push({ role: "sit", at: f.seats[seats[1]], seat: seats[1] });
    if (f.browse.length) list.push({ role: "browse", at: f.browse[Math.floor(r() * f.browse.length)] });
    return list;
  }, [s, f]);

  useEffect(() => {
    const owner = `shop:${s.id}`;
    const seats: Seat[] = f.seats.map((q, i) => ({ id: `${owner}:${i}`, ...world(s, q.x, q.z), y: FLOOR, yaw: s.rot + q.rot }));
    registerSeats(owner, seats);
    people.forEach((p, i) => p.seat !== undefined && occupied.set(`${owner}:${p.seat}`, `npc:${base + 1 + i}`));
    const till = world(s, f.till.x, f.till.z);
    const it = { id: owner, title: s.brand.name, ref: s.id, action: "shop" as const, ...till };
    interactables.push(it);
    staffed.set(s.id, { store: s, npc: base });
    const a = world(s, -f.w / 2, 0);
    const b = world(s, f.w / 2, -ROOM_D);
    shopRooms.set(s.id, { x0: Math.min(a.x, b.x), x1: Math.max(a.x, b.x), z0: Math.min(a.z, b.z), z1: Math.max(a.z, b.z), y1: ROOM_H + FLOOR });
    return () => {
      unregisterSeats(owner);
      people.forEach((p) => p.seat !== undefined && occupied.delete(`${owner}:${p.seat}`));
      interactables.splice(interactables.indexOf(it), 1);
      staffed.delete(s.id);
      shopRooms.delete(s.id);
      if (useShopping.getState().shop?.store.id === s.id) useShopping.setState({ shop: null });
    };
  }, [s, f, people, base]);

  const dw = world(s, f.doorX, 0);
  return (
    <>
      <group position={[s.x, FLOOR, s.z]} rotation-y={s.rot}>
        <mesh geometry={room.geometry} material={roomMaterial(kit).live} />
        {room.glass && <mesh geometry={room.glass} material={caseGlass} />}
        <Door id={`shop:${s.id}`} world={[dw.x, dw.z]} position={[f.doorX, 0, -0.06]} width={LEAF_W} height={DOOR_H - 0.02} kind="swing" auto />
      </group>
      <RigidBody type="fixed" colliders={false} position={[s.x, 0, s.z]} rotation={[0, s.rot, 0]}>
        <CuboidCollider args={[f.w / 2, 0.06, ROOM_D / 2]} position={[0, FLOOR - 0.06, -ROOM_D / 2]} />
        {f.rects.map((r, i) => (
          <CuboidCollider key={i} args={[(r.x1 - r.x0) / 2, r.h / 2, (r.z1 - r.z0) / 2]} position={[(r.x0 + r.x1) / 2, FLOOR + r.h / 2, (r.z0 + r.z1) / 2]} />
        ))}
      </RigidBody>
      <Inside s={s} at={f.keeper} npc={base} role="keeper" />
      {people.map((p, i) => (
        <Inside key={i} s={s} at={p.at} npc={base + 1 + i} role={p.role} />
      ))}
    </>
  );
}

/**
 * Furnishes rooms a few milliseconds a frame: first the shops about to open, which open once theirs is
 * done, then the nearest ones without a photograph, which is taken and the room put away again.
 */
function Rooms({ stores, open, sheet, onReady }: { stores: Store[]; open: string[]; sheet: Sheet; onReady: (ids: string[]) => void }) {
  const gltf = useGLTF(KIT);
  const kit = useMemo(() => loadShopKit(gltf.scene), [gltf]);
  const { gl } = useThree();
  const studio = useMemo(() => {
    const scene = new THREE.Scene();
    const mesh = new THREE.Mesh(new THREE.BufferGeometry(), roomMaterial(kit).still);
    mesh.frustumCulled = false;
    scene.add(mesh);
    return { scene, mesh, cam: new THREE.PerspectiveCamera(), wait: 0, job: null as { id: string; cancel: () => void } | null };
  }, [kit]);

  useFrame(() => {
    // Rooms are painted at the light they'd have on their own; what you make of that depends on where you stand.
    const inside = shopRooms.size && [...shopRooms.values()].some((r) => live.pos.x > r.x0 && live.pos.x < r.x1 && live.pos.z > r.z0 && live.pos.z < r.z1);
    const m = roomMaterial(kit).live.color;
    const want = inside ? 0.95 / Math.max(0.3, light.exposure) : shopGain();
    m.setScalar(m.r + (want - m.r) * 0.08);

    // Open shops come first; the room in hand is dropped if you have walked off to somewhere else.
    const byId = (id: string) => stores.find((s) => s.id === id);
    const urgent = open.find((id) => !built.has(id) && byId(id));
    if (studio.job && urgent && !open.includes(studio.job.id)) {
      studio.job.cancel();
      studio.job = null;
    }
    if (studio.job) return;
    const furnish = (s: Store) => {
      const cancel = queueWork(s, function* () {
        built.set(s.id, yield* buildRoom(s, kit));
        studio.job = null;
        if (wanted.current.includes(s.id)) settle();
      });
      studio.job = { id: s.id, cancel };
    };
    if (urgent) return furnish(byId(urgent)!);

    if (performance.now() < studio.wait) return;
    const max = SHEET.cols * SHEET.rows;
    const near = stores.map((s) => ({ s, d: Math.hypot(s.x - live.pos.x, s.z - live.pos.z) })).filter((e) => e.d < PICTURE).sort((a, b) => a.d - b.d).slice(0, max);
    const next = near.find((e) => !sheet.cells.has(e.s.id))?.s;
    if (!next) return void (studio.wait = performance.now() + 250);
    const room = built.get(next.id);
    if (!room) return furnish(next);
    // Sending a new room to the graphics card takes a moment too: not on every frame.
    studio.wait = performance.now() + (MOBILE ? 400 : 120);
    let cell = -1;
    const used = new Set(sheet.cells.values());
    for (let i = 0; i < max && cell < 0; i++) if (!used.has(i)) cell = i;
    if (cell < 0) {
      const keep = new Set(near.map((e) => e.s.id));
      const old = [...sheet.cells].find(([id]) => !keep.has(id));
      if (!old) return;
      sheet.cells.delete(old[0]);
      cell = old[1];
    }
    studio.mesh.geometry = room.geometry;
    const cam = studio.cam;
    cam.fov = THREE.MathUtils.radToDeg(2 * Math.atan(ROOM_H / 2 / EYE));
    cam.aspect = (next.size - 0.3) / ROOM_H;
    cam.near = EYE - 0.02;
    cam.far = EYE + ROOM_D + 1;
    cam.position.set(0, ROOM_H / 2, EYE);
    cam.updateProjectionMatrix();
    cam.updateMatrixWorld();
    const cw = SHEET.w / SHEET.cols;
    const ch = SHEET.w / SHEET.rows;
    const box = [(cell % SHEET.cols) * cw, Math.floor(cell / SHEET.cols) * ch, cw, ch] as const;
    sheet.target.viewport.set(...box);
    sheet.target.scissor.set(...box);
    const before = { target: gl.getRenderTarget(), auto: gl.autoClear, tone: gl.toneMapping };
    gl.autoClear = true;
    gl.toneMapping = THREE.NoToneMapping;
    gl.setRenderTarget(sheet.target);
    gl.render(studio.scene, cam);
    gl.setRenderTarget(before.target);
    gl.autoClear = before.auto;
    gl.toneMapping = before.tone;
    sheet.cells.set(next.id, cell);
    if (!open.includes(next.id)) forget(next.id);
  });

  const wanted = useRef(open);
  const [rooms, setRooms] = useState<string[]>([]);
  const settle = useCallback(() => {
    const have = wanted.current.filter((id) => built.has(id));
    setRooms(have);
    onReady(have);
  }, [onReady]);
  useEffect(() => {
    wanted.current = open;
    settle();
    for (const id of [...built.keys()]) if (!open.includes(id)) forget(id);
  }, [open, settle]);
  useEffect(
    () => () => {
      studio.job?.cancel();
      onReady([]);
    },
    [studio, onReady],
  );

  return (
    <>
      {stores.filter((s) => rooms.includes(s.id) && built.has(s.id)).map((s) => (
        <OpenShop key={s.id} s={s} kit={kit} room={built.get(s.id)!} />
      ))}
    </>
  );
}

export default function Shops({ shops }: { shops: ShopUnit[] }) {
  const stores = useMemo(() => shops.flatMap((u) => storeOf(u) ?? []), [shops]);
  const sheet = useMemo(makeSheet, []);
  useEffect(() => () => sheet.target.dispose(), [sheet]);
  const [view, setView] = useState({ open: [] as string[], near: [] as string[], letters: [] as string[] });
  /** Shops whose room is standing: only these are open. */
  const [ready, setReady] = useState<string[]>([]);
  const last = useRef(-9);

  useFrame(() => {
    if (Math.abs(live.t - last.current) < 0.25) return;
    last.current = live.t;
    const by = stores.map((s) => ({ id: s.id, d: Math.hypot(s.x + Math.sin(s.rot) * -2 - live.pos.x, s.z + Math.cos(s.rot) * -2 - live.pos.z) })).sort((a, b) => a.d - b.d);
    // A shop that is open stays open a little further than it took to open it.
    const open = by.filter((e, i) => i < OPEN.n && e.d < OPEN.r + (view.open.includes(e.id) ? 4 : 0)).map((e) => e.id).sort();
    const near = by.filter((e) => e.d < 45).map((e) => e.id).sort();
    const letters = by.filter((e) => e.d < LETTERED).map((e) => e.id).sort();
    if (open.join() !== view.open.join() || near.join() !== view.near.join() || letters.join() !== view.letters.join()) setView({ open, near, letters });
  });

  const isOpen = (id: string) => ready.includes(id);
  return (
    <>
      {stores.map((s) => (
        <Front key={s.id} s={s} open={isOpen(s.id)} sheet={sheet} letters={view.letters.includes(s.id)} />
      ))}
      {stores.filter((s) => view.near.includes(s.id)).map((s) => (
        <FrontCollider key={s.id} s={s} open={isOpen(s.id)} />
      ))}
      <Suspense fallback={null}>
        <Rooms stores={stores} open={view.open} sheet={sheet} onReady={setReady} />
      </Suspense>
      <Held />
    </>
  );
}

/** What you bought, in your right hand for a while. The hand bone is in centimetres. */
function Held() {
  const holding = useShopping((s) => s.holding);
  useFrame(() => {
    const h = useShopping.getState().holding;
    if (h && live.t > h.until) useShopping.setState({ holding: null });
  });
  useEffect(() => {
    const hand = (window as unknown as { __playerBody?: THREE.Object3D }).__playerBody?.getObjectByName("RightHand");
    if (!holding || !hand) return;
    const paint = new THREE.MeshStandardMaterial({ color: holding.color, roughness: 0.7 });
    const paper = new THREE.MeshStandardMaterial({ color: holding.kind === "bag" ? "#b48a5c" : "#efeadf", roughness: 0.85 });
    const g = new THREE.Group();
    const add = (geo: THREE.BufferGeometry, m: THREE.Material, y: number) => {
      const o = new THREE.Mesh(geo, m);
      o.position.y = y;
      o.castShadow = true;
      g.add(o);
    };
    if (holding.kind === "cup") {
      add(new THREE.CylinderGeometry(4.2, 3.1, 11, 16), paper, 0);
      add(new THREE.CylinderGeometry(4.3, 3.7, 5, 16), paint, 0.3);
      add(new THREE.CylinderGeometry(4.4, 4.4, 1, 16), paint, 5.8);
      g.position.set(0, 9, 4);
      g.rotation.x = Math.PI / 2;
    } else if (holding.kind === "bag") {
      add(new THREE.BoxGeometry(22, 26, 10), paper, 20);
      add(new THREE.BoxGeometry(11, 7, 10.4), paint, 21);
      g.position.set(0, 9, 2);
    } else {
      add(holding.kind === "book" ? new THREE.BoxGeometry(14, 21, 3) : new THREE.BoxGeometry(14, 12, 12), paint, 6);
      g.position.set(0, 7, 3);
    }
    hand.add(g);
    return () => {
      hand.remove(g);
      g.traverse((o) => (o as THREE.Mesh).geometry?.dispose());
      paint.dispose();
      paper.dispose();
    };
  }, [holding]);
  return null;
}
