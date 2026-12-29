/**
 * Run a long job a few milliseconds at a time (it stops at each `yield`), so frames are drawn in between. Where frames
 * are long anyway (a slow computer) it takes a share of that time instead, or it would hardly get a turn.
 */
export function inSlices<T>(job: Generator<void, T>, ms = 6): Promise<T> {
  return new Promise((done, fail) => {
    let left = performance.now();
    const go = () => {
      const now = performance.now();
      const until = now + Math.max(ms, Math.min(100, (now - left) * 0.2));
      try {
        for (;;) {
          const r = job.next();
          if (r.done) return done(r.value);
          if (performance.now() > until) {
            left = performance.now();
            return void setTimeout(go, 4);
          }
        }
      } catch (e) {
        fail(e);
      }
    };
    go();
  });
}

/** Or all at once, where it can't wait. */
export function atOnce<T>(job: Generator<void, T>): T {
  for (;;) {
    const r = job.next();
    if (r.done) return r.value;
  }
}
