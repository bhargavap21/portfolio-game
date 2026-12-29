/** Downloads that wait until the first stage of the world has all of its own (Stages.tsx). */
const waiting: (() => void)[] = [];
let open = false;
export const later = (fetch: () => void) => (open ? fetch() : void waiting.push(fetch));
export function go() {
  open = true;
  waiting.splice(0).forEach((f) => f());
}
