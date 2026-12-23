let context = null;

function audioContext() {
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  if (!context) context = new Ctor();
  return context;
}

function tone(ctx, { frequency, duration, type = "sine", gain = 0.04, delay = 0 }) {
  const osc = ctx.createOscillator();
  const amp = ctx.createGain();
  osc.type = type;
  osc.frequency.value = frequency;
  amp.gain.value = 0.0001;
  osc.connect(amp);
  amp.connect(ctx.destination);
  const start = ctx.currentTime + delay;
  amp.gain.setValueAtTime(0.0001, start);
  amp.gain.exponentialRampToValueAtTime(gain, start + 0.012);
  amp.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export function cuesAvailable() {
  return typeof window !== "undefined" && Boolean(window.AudioContext || window.webkitAudioContext);
}

export async function playCue(kind) {
  const ctx = audioContext();
  if (!ctx) return;
  if (ctx.state === "suspended") {
    try {
      await ctx.resume();
    } catch {
      return;
    }
  }
  if (kind === "wicket") {
    tone(ctx, { frequency: 180, duration: 0.16, type: "triangle", gain: 0.05 });
    tone(ctx, { frequency: 120, duration: 0.18, type: "sine", gain: 0.035, delay: 0.08 });
    return;
  }
  if (kind === "boundary") {
    tone(ctx, { frequency: 520, duration: 0.1, type: "sine", gain: 0.04 });
    tone(ctx, { frequency: 740, duration: 0.12, type: "sine", gain: 0.035, delay: 0.08 });
    return;
  }
  tone(ctx, { frequency: 340, duration: 0.07, type: "triangle", gain: 0.03 });
}

export function cueKind(ball) {
  if (!ball) return "bat";
  if (ball.wicketType) return "wicket";
  if (ball.runsOffBat === 4 || ball.runsOffBat === 6) return "boundary";
  return "bat";
}
