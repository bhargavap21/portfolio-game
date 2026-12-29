/** Run a long job a few milliseconds at a time (it stops at each `yield`), so frames are drawn in between. */
export function inSlices<T>(job: Generator<void, T>, ms = 6): Promise<T> {
  return new Promise((done, fail) => {
    const go = () => {
      const until = performance.now() + ms;
      try {
        for (;;) {
          const r = job.next();
          if (r.done) return done(r.value);
          if (performance.now() > until) return void setTimeout(go, 4);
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
