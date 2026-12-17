/* ═══════════════════════════════════════════════
   MEMBER — Year recap, the music (Web Audio; no audio files, nothing downloaded)

   A slow loop in D: soft pads, a round bass and plucked notes from a five-note
   scale, so any two notes sit well together. Each slide sets how busy it is.
   Starts only after a tap inside the recap, stops when it closes, pauses when the
   tab is hidden. The sound button's choice is remembered on the device.
   ═══════════════════════════════════════════════ */
const RecapSound = (() => {
  const BPM = 84, BEAT = 60 / BPM, BAR = BEAT * 4, LEVEL = 0.8;
  // Dmaj9 · Bm7 · Gmaj9 · A6sus, as MIDI notes: [bass, pad…]
  const CHORDS = [[38, 57, 61, 64, 66], [35, 54, 57, 62, 66], [31, 55, 59, 62, 66], [33, 57, 59, 64, 66]];
  const SCALE = [62, 64, 66, 69, 71, 74, 76, 78, 81];
  // how much plays on each slide: notes 0–1 = chance of a pluck per half beat, beat = soft kick + shaker
  const MOOD = { intro: [.35, 0], meals: [.5, 1], rhythm: [.7, 1], bazar: [.55, 1], money: [.4, 1], ahead: [.45, 1], title: [.75, 1], steps: [.35, 0], finale: [.75, 1] };
  const hz = (n) => 440 * Math.pow(2, (n - 69) / 12);

  /* The instrument: works on a live or an offline context (the test renders it offline). */
  function build(ctx) {
    const master = ctx.createGain(), comp = ctx.createDynamicsCompressor(), room = ctx.createConvolver(), wet = ctx.createGain();
    master.gain.value = 0; wet.gain.value = 0.32;
    const len = Math.floor(ctx.sampleRate * 2.2), ir = ctx.createBuffer(2, len, ctx.sampleRate);
    for (let c = 0; c < 2; c++) { const d = ir.getChannelData(c); for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3); }
    room.buffer = ir;
    const bus = ctx.createGain();
    bus.connect(master); bus.connect(room); room.connect(wet); wet.connect(master);
    master.connect(comp); comp.connect(ctx.destination);
    const noise = ctx.createBuffer(1, Math.floor(ctx.sampleRate * 0.06), ctx.sampleRate);
    { const d = noise.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; }

    function tone(type, note, t, dur, peak, attack, cutoff) {
      const o = ctx.createOscillator(), g = ctx.createGain(), f = ctx.createBiquadFilter();
      o.type = type; o.frequency.value = hz(note);
      f.type = "lowpass"; f.frequency.value = cutoff;
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(peak, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(f); f.connect(g); g.connect(bus);
      o.start(t); o.stop(t + dur + 0.05);
    }
    const pluck = (note, t, peak = 0.16) => { tone("triangle", note, t, 1.3, peak, 0.006, 2600); tone("sine", note + 12, t, 0.5, peak * 0.3, 0.004, 5000); };
    function kick(t) {
      const o = ctx.createOscillator(), g = ctx.createGain();
      o.frequency.setValueAtTime(110, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
      g.gain.setValueAtTime(0.26, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.28);
      o.connect(g); g.connect(master); o.start(t); o.stop(t + 0.3);
    }
    function shaker(t, peak) {
      const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
      s.buffer = noise; f.type = "highpass"; f.frequency.value = 6500;
      g.gain.setValueAtTime(peak, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.05);
      s.connect(f); f.connect(g); g.connect(master); s.start(t);
    }
    function bar(n, t, mood) {
      const [notes, beat] = MOOD[mood] || MOOD.meals, [bass, ...pad] = CHORDS[n % CHORDS.length];
      pad.forEach(p => tone("sawtooth", p, t, BAR * 1.25, 0.028, BAR * 0.35, 900));
      tone("sine", bass + 12, t, BAR * 0.9, 0.2, 0.04, 400);
      for (let i = 0; i < 8; i++) {
        const at = t + i * BEAT / 2;
        if (i === 0 || Math.random() < notes) pluck(SCALE[(n * 2 + i * 3 + Math.floor(Math.random() * 3)) % SCALE.length], at, i % 2 ? 0.09 : 0.14);
        if (beat) { if (i === 0 || i === 4) kick(at); shaker(at, i % 2 ? 0.05 : 0.025); }
      }
    }
    return { master, bar, pluck };
  }

  let ctx = null, inst = null, timer = null, nextBar = 0, barNo = 0, mood = "intro", muted = null;

  function isOn() {
    if (muted === null) { try { muted = _recapStore().getItem("mm_recap_sound") === "off"; } catch (_) { muted = false; } }
    return !muted;
  }
  function schedule() {
    if (!ctx || ctx.state !== "running") return;
    if (nextBar < ctx.currentTime) nextBar = ctx.currentTime + 0.05;      // back from a paused tab
    while (nextBar < ctx.currentTime + BAR) { inst.bar(barNo++, nextBar, mood); nextBar += BAR; }
  }
  const fadeTo = (v, s) => { const g = inst.master.gain, t = ctx.currentTime; g.cancelScheduledValues(t); g.setValueAtTime(g.value, t); g.linearRampToValueAtTime(v, t + s); };

  /* Call from a tap or key press: browsers refuse sound otherwise. */
  function start() {
    if (ctx || !isOn()) return;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return;
    try {
      ctx = new AC(); inst = build(ctx);
      barNo = 0; nextBar = ctx.currentTime + 0.06;
      fadeTo(LEVEL, 1.5);
      ctx.resume().then(schedule, () => {});
      schedule(); timer = setInterval(schedule, 500);
      document.addEventListener("visibilitychange", onHide);
    } catch (e) { console.warn("[recap sound]", e); stop(); }
  }
  function stop() {
    clearInterval(timer); timer = null;
    document.removeEventListener("visibilitychange", onHide);
    const c = ctx;
    if (c) { try { fadeTo(0, 0.5); } catch (_) {} setTimeout(() => c.close().catch(() => {}), 600); }
    ctx = inst = null;
  }
  function onHide() { if (ctx) (document.hidden ? ctx.suspend() : ctx.resume()).catch(() => {}); }

  /* Slide change: a two-note chime, rising run for the title and the finale. */
  function slide(key, forward) {
    mood = key;
    if (!ctx || ctx.state !== "running") return;
    const t = ctx.currentTime + 0.02;
    if (key === "title" || key === "finale") [62, 66, 69, 74, 78, 81].forEach((n, i) => inst.pluck(n, t + i * 0.09, 0.2));
    else (forward ? [69, 74] : [74, 69]).forEach((n, i) => inst.pluck(n, t + i * 0.1, 0.15));
  }
  function toggle() {
    muted = isOn();
    try { _recapStore().setItem("mm_recap_sound", muted ? "off" : "on"); } catch (_) { /* this visit only */ }
    if (muted) stop(); else start();
    return !muted;
  }
  return { start, stop, slide, toggle, isOn, build, BAR, LEVEL, playing: () => !!ctx && ctx.state === "running" };
})();
