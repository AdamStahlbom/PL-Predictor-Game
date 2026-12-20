export type ChessSoundType =
  | "move"
  | "capture"
  | "check"
  | "castle"
  | "promote"
  | "game-end";

export interface SoundMoveMeta {
  san: string;
  flags: string;
  isCheck: boolean;
  isGameEnd: boolean;
}

let sharedAudioContext: AudioContext | null = null;
let sharedNoiseBuffer: AudioBuffer | null = null;

function getAudioContext(): AudioContext | null {
  if (typeof window === "undefined") return null;
  const AudioCtx =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext })
      .webkitAudioContext;
  if (!AudioCtx) return null;

  if (!sharedAudioContext) {
    sharedAudioContext = new AudioCtx();
  }
  return sharedAudioContext;
}

function getNoiseBuffer(ctx: AudioContext): AudioBuffer {
  if (sharedNoiseBuffer && sharedNoiseBuffer.sampleRate === ctx.sampleRate) {
    return sharedNoiseBuffer;
  }
  const length = Math.floor(ctx.sampleRate * 0.08);
  const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i++) {
    data[i] = (Math.random() * 2 - 1) * Math.exp(-i / (length * 0.22));
  }
  sharedNoiseBuffer = buffer;
  return buffer;
}

function playWoodClick(
  ctx: AudioContext,
  startTime: number,
  options: {
    gain: number;
    filterFreq: number;
    thumpStartFreq: number;
    thumpEndFreq: number;
    duration: number;
  },
) {
  // Short filtered noise transient for tactile wooden click
  const noise = ctx.createBufferSource();
  noise.buffer = getNoiseBuffer(ctx);

  const filter = ctx.createBiquadFilter();
  filter.type = "bandpass";
  filter.frequency.setValueAtTime(options.filterFreq, startTime);
  filter.Q.setValueAtTime(1.8, startTime);

  const noiseGain = ctx.createGain();
  noiseGain.gain.setValueAtTime(options.gain, startTime);
  noiseGain.gain.exponentialRampToValueAtTime(
    0.001,
    startTime + options.duration,
  );

  noise.connect(filter);
  filter.connect(noiseGain);
  noiseGain.connect(ctx.destination);
  noise.start(startTime);
  noise.stop(startTime + options.duration + 0.01);

  // Subtle low-end wooden body thump
  const osc = ctx.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(options.thumpStartFreq, startTime);
  osc.frequency.exponentialRampToValueAtTime(
    options.thumpEndFreq,
    startTime + options.duration,
  );

  const oscGain = ctx.createGain();
  oscGain.gain.setValueAtTime(options.gain * 0.65, startTime);
  oscGain.gain.exponentialRampToValueAtTime(
    0.001,
    startTime + options.duration,
  );

  osc.connect(oscGain);
  oscGain.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + options.duration + 0.01);
}

function playTone(
  ctx: AudioContext,
  startTime: number,
  options: {
    type: OscillatorType;
    startFreq: number;
    endFreq?: number;
    gain: number;
    duration: number;
  },
) {
  const osc = ctx.createOscillator();
  osc.type = options.type;
  osc.frequency.setValueAtTime(options.startFreq, startTime);
  if (options.endFreq !== undefined) {
    osc.frequency.exponentialRampToValueAtTime(
      options.endFreq,
      startTime + options.duration,
    );
  }

  const gainNode = ctx.createGain();
  gainNode.gain.setValueAtTime(0.001, startTime);
  gainNode.gain.linearRampToValueAtTime(options.gain, startTime + 0.008);
  gainNode.gain.exponentialRampToValueAtTime(
    0.001,
    startTime + options.duration,
  );

  osc.connect(gainNode);
  gainNode.connect(ctx.destination);
  osc.start(startTime);
  osc.stop(startTime + options.duration + 0.01);
}

/**
 * Determines which chess sound to play for a given move.
 * Priority: game-end > check > promote > castle > capture > move.
 */
export function getSoundForMove(move: SoundMoveMeta): ChessSoundType {
  if (move.isGameEnd || move.san.endsWith("#")) {
    return "game-end";
  }
  if (move.isCheck || move.san.endsWith("+")) {
    return "check";
  }
  if (move.flags.includes("p") || move.san.includes("=")) {
    return "promote";
  }
  if (
    move.flags.includes("k") ||
    move.flags.includes("q") ||
    move.san.startsWith("O-O")
  ) {
    return "castle";
  }
  if (
    move.flags.includes("c") ||
    move.flags.includes("e") ||
    move.san.includes("x")
  ) {
    return "capture";
  }
  return "move";
}

/**
 * Plays a lightweight, zero-latency synthesized chess sound via Web Audio API.
 * Silently ignores browser autoplay restrictions (NotAllowedError).
 */
export function playChessSound(type: ChessSoundType): void {
  const ctx = getAudioContext();
  if (!ctx) return;

  const trigger = () => {
    const now = ctx.currentTime;

    switch (type) {
      case "move":
        playWoodClick(ctx, now, {
          gain: 0.22,
          filterFreq: 850,
          thumpStartFreq: 185,
          thumpEndFreq: 95,
          duration: 0.045,
        });
        break;

      case "capture":
        playWoodClick(ctx, now, {
          gain: 0.34,
          filterFreq: 1350,
          thumpStartFreq: 250,
          thumpEndFreq: 90,
          duration: 0.065,
        });
        break;

      case "castle":
        playWoodClick(ctx, now, {
          gain: 0.22,
          filterFreq: 820,
          thumpStartFreq: 180,
          thumpEndFreq: 95,
          duration: 0.042,
        });
        playWoodClick(ctx, now + 0.075, {
          gain: 0.2,
          filterFreq: 960,
          thumpStartFreq: 205,
          thumpEndFreq: 105,
          duration: 0.045,
        });
        break;

      case "promote":
        playWoodClick(ctx, now, {
          gain: 0.18,
          filterFreq: 1000,
          thumpStartFreq: 210,
          thumpEndFreq: 120,
          duration: 0.04,
        });
        playTone(ctx, now + 0.02, {
          type: "triangle",
          startFreq: 523.25,
          gain: 0.12,
          duration: 0.09,
        });
        playTone(ctx, now + 0.09, {
          type: "triangle",
          startFreq: 783.99,
          gain: 0.13,
          duration: 0.14,
        });
        break;

      case "check":
        playWoodClick(ctx, now, {
          gain: 0.24,
          filterFreq: 1150,
          thumpStartFreq: 220,
          thumpEndFreq: 110,
          duration: 0.045,
        });
        playTone(ctx, now + 0.015, {
          type: "sine",
          startFreq: 660,
          endFreq: 520,
          gain: 0.14,
          duration: 0.12,
        });
        break;

      case "game-end":
        playWoodClick(ctx, now, {
          gain: 0.24,
          filterFreq: 900,
          thumpStartFreq: 190,
          thumpEndFreq: 95,
          duration: 0.05,
        });
        playTone(ctx, now + 0.03, {
          type: "triangle",
          startFreq: 440,
          gain: 0.13,
          duration: 0.24,
        });
        playTone(ctx, now + 0.11, {
          type: "triangle",
          startFreq: 659.25,
          gain: 0.13,
          duration: 0.3,
        });
        break;
    }
  };

  if (ctx.state === "suspended") {
    ctx
      .resume()
      .then(trigger)
      .catch(() => {
        // Ignore browser autoplay NotAllowedError silently
      });
  } else {
    try {
      trigger();
    } catch {
      // Ignore audio errors silently
    }
  }
}
