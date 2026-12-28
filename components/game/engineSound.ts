/**
 * Synthesised car sounds (Web Audio, no samples): an engine whose pitch follows the revs, a turbo
 * whistle under boost, tyre squeal while drifting, and a two-tone horn. Started on getting in (a key
 * press, so browsers allow audio) and silenced on getting out or pausing.
 */
type Nodes = {
  ctx: AudioContext;
  master: GainNode;
  engA: OscillatorNode;
  engB: OscillatorNode;
  engGain: GainNode;
  filter: BiquadFilterNode;
  whistle: OscillatorNode;
  whistleGain: GainNode;
  squeal: AudioBufferSourceNode;
  squealGain: GainNode;
  hornA: OscillatorNode;
  hornB: OscillatorNode;
  hornGain: GainNode;
};

let n: Nodes | null = null;
let muted = false;
let note = 1;

function build(): Nodes | null {
  const AC = typeof window !== "undefined" ? window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext : undefined;
  if (!AC) return null;
  const ctx = new AC();
  const master = ctx.createGain();
  master.gain.value = 0;
  master.connect(ctx.destination);

  // Engine: two detuned saws through a low-pass that opens with throttle.
  const filter = ctx.createBiquadFilter();
  filter.type = "lowpass";
  filter.frequency.value = 600;
  filter.Q.value = 4;
  const engGain = ctx.createGain();
  engGain.gain.value = 0.18;
  const engA = ctx.createOscillator();
  engA.type = "sawtooth";
  const engB = ctx.createOscillator();
  engB.type = "square";
  engA.connect(filter);
  engB.connect(filter);
  filter.connect(engGain).connect(master);

  const whistle = ctx.createOscillator();
  whistle.type = "sine";
  const whistleGain = ctx.createGain();
  whistleGain.gain.value = 0;
  whistle.connect(whistleGain).connect(master);

  // Tyres: band-passed noise.
  const buf = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const squeal = ctx.createBufferSource();
  squeal.buffer = buf;
  squeal.loop = true;
  const band = ctx.createBiquadFilter();
  band.type = "bandpass";
  band.frequency.value = 1400;
  band.Q.value = 6;
  const squealGain = ctx.createGain();
  squealGain.gain.value = 0;
  squeal.connect(band).connect(squealGain).connect(master);

  const hornGain = ctx.createGain();
  hornGain.gain.value = 0;
  const hornA = ctx.createOscillator();
  hornA.type = "square";
  hornA.frequency.value = 415;
  const hornB = ctx.createOscillator();
  hornB.type = "square";
  hornB.frequency.value = 523;
  const hornFilter = ctx.createBiquadFilter();
  hornFilter.type = "lowpass";
  hornFilter.frequency.value = 1800;
  hornA.connect(hornFilter);
  hornB.connect(hornFilter);
  hornFilter.connect(hornGain).connect(master);

  [engA, engB, whistle, squeal, hornA, hornB].forEach((o) => o.start());
  return { ctx, master, engA, engB, engGain, filter, whistle, whistleGain, squeal, squealGain, hornA, hornB, hornGain };
}

export const engineSound = {
  /** `engine` is the pitch against a car's; 0 is a bicycle: no engine, and a bell for a horn. */
  start(engine = 1) {
    note = engine;
    if (!n) n = build();
    if (!n) return;
    void n.ctx.resume();
    n.hornA.frequency.value = engine ? 415 * (0.6 + engine * 0.4) : 2093;
    n.hornB.frequency.value = engine ? 523 * (0.6 + engine * 0.4) : 2637;
    n.master.gain.setTargetAtTime(muted ? 0 : 0.5, n.ctx.currentTime, 0.2);
  },
  stop() {
    if (!n) return;
    n.master.gain.setTargetAtTime(0, n.ctx.currentTime, 0.15);
  },
  /** Pause silences without forgetting state. */
  setMuted(m: boolean) {
    muted = m;
    if (n) n.master.gain.setTargetAtTime(m ? 0 : 0.5, n.ctx.currentTime, 0.1);
  },
  /** rev: rpm / redline (0..1); throttle 0..1; squeal 0..1. */
  update(rev: number, throttle: number, boost: boolean, squeal: number, horn: boolean) {
    if (!n || muted) return;
    const t = n.ctx.currentTime;
    // A four-cylinder fires twice a revolution: at 900-7000 rpm that's 30-230 Hz.
    const f = (28 + rev * 200) * (note || 1);
    n.engA.frequency.setTargetAtTime(f, t, 0.03);
    n.engB.frequency.setTargetAtTime(f * 0.5, t, 0.03);
    n.filter.frequency.setTargetAtTime(400 + throttle * 1800 + rev * 1200, t, 0.05);
    n.engGain.gain.setTargetAtTime(note ? 0.1 + throttle * 0.12 : 0, t, 0.05);
    n.whistle.frequency.setTargetAtTime(2200 + rev * 1800, t, 0.1);
    n.whistleGain.gain.setTargetAtTime(boost && note ? 0.035 : 0, t, 0.08);
    n.squealGain.gain.setTargetAtTime(squeal * 0.16, t, 0.06);
    n.hornGain.gain.setTargetAtTime(horn ? 0.12 : 0, t, 0.02);
  },
};
