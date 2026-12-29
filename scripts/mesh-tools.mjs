/** Shared by the pack scripts. */

/** Keep an even spread of the connected pieces (hair cards) until `ratio` of the triangles is left. */
export function thin(m, ratio) {
  const root = Int32Array.from({ length: m.position.length / 3 }, (_, i) => i);
  const find = (i) => {
    while (root[i] !== i) i = root[i] = root[root[i]];
    return i;
  };
  for (let t = 0; t < m.index.length; t += 3) for (const k of [1, 2]) root[find(m.index[t + k])] = find(m.index[t]);
  const pieces = new Map();
  for (let t = 0; t < m.index.length; t += 3) {
    const r = find(m.index[t]);
    if (!pieces.has(r)) pieces.set(r, []);
    pieces.get(r).push(m.index[t], m.index[t + 1], m.index[t + 2]);
  }
  const all = [...pieces.values()];
  const out = [];
  let want = 0;
  for (const p of all) {
    want += p.length * ratio;
    if (out.length < want) out.push(...p);
  }
  return Uint32Array.from(out);
}
