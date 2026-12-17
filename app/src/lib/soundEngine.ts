// 瀏覽器原生 Web Audio API 程序化音效合成引擎（零外部音檔，支援手機首次觸控自動解鎖）

let audioCtx: AudioContext | null = null;
let muted = false;

const NOTE_FREQ: Record<string, number> = {
  C4: 261.63,
  D4: 293.66,
  E4: 329.63,
  F4: 349.23,
  G4: 392.0,
  A4: 440.0,
  B4: 493.88,
  C5: 523.25,
  D5: 587.33,
  E5: 659.25,
  F5: 698.46,
  G5: 783.99,
  A5: 880.0,
  B5: 987.77,
  C6: 1046.5,
};

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  const Ctor =
    window.AudioContext ||
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return null;
  if (!audioCtx) {
    audioCtx = new Ctor();
  }
  return audioCtx;
}

/** 必須在使用者點擊／觸控事件中呼叫，解鎖手機瀏覽器自動播放限制 */
export function unlockAudio(): void {
  const ctx = getContext();
  if (ctx && ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }
}

export function setAudioMuted(nextMuted: boolean): void {
  muted = nextMuted;
}

export function isAudioMuted(): boolean {
  return muted;
}

/** 播放單音 */
export function playTone(
  freq = 440,
  durationMs = 100,
  wave: OscillatorType = 'sine',
  volume = 0.25,
  delaySec = 0,
): void {
  if (muted) return;
  const ctx = getContext();
  if (!ctx) return;
  if (ctx.state === 'suspended') {
    void ctx.resume().catch(() => {});
  }

  const f = Math.max(40, Math.min(8000, Number(freq) || 440));
  const dur = Math.max(0.02, Math.min(3, (Number(durationMs) || 100) / 1000));
  const vol = Math.max(0.01, Math.min(0.6, Number(volume) || 0.25));
  const startAt = ctx.currentTime + Math.max(0, delaySec);

  const osc = ctx.createOscillator();
  const gain = ctx.createGain();
  osc.type = (['sine', 'square', 'triangle', 'sawtooth'].includes(wave) ? wave : 'sine') as OscillatorType;
  osc.frequency.setValueAtTime(f, startAt);

  gain.gain.setValueAtTime(0.001, startAt);
  gain.gain.exponentialRampToValueAtTime(vol, startAt + 0.008);
  gain.gain.exponentialRampToValueAtTime(0.0008, startAt + dur);

  osc.connect(gain);
  gain.connect(ctx.destination);
  osc.start(startAt);
  osc.stop(startAt + dur + 0.01);
}

/** 播放內建經典互動音效 */
export function playSfx(name: string): void {
  if (muted) return;
  const key = String(name || 'click')
    .toLowerCase()
    .trim();
  switch (key) {
    case 'woodfish': {
      // 空靈木魚雙頻共鳴敲擊音
      playTone(420, 95, 'sine', 0.35, 0);
      playTone(840, 65, 'triangle', 0.16, 0);
      playTone(210, 140, 'sine', 0.2, 0.01);
      break;
    }
    case 'coin': {
      playTone(987.77, 70, 'square', 0.14, 0);
      playTone(1318.51, 180, 'square', 0.14, 0.07);
      break;
    }
    case 'jump': {
      playTone(280, 70, 'triangle', 0.22, 0);
      playTone(520, 110, 'triangle', 0.2, 0.05);
      break;
    }
    case 'powerup': {
      playTone(523.25, 70, 'triangle', 0.2, 0);
      playTone(659.25, 70, 'triangle', 0.2, 0.06);
      playTone(783.99, 70, 'triangle', 0.2, 0.12);
      playTone(1046.5, 160, 'triangle', 0.22, 0.18);
      break;
    }
    case 'hit': {
      playTone(150, 90, 'sawtooth', 0.22, 0);
      playTone(95, 130, 'square', 0.18, 0.04);
      break;
    }
    case 'win': {
      playTone(523.25, 90, 'triangle', 0.22, 0);
      playTone(659.25, 90, 'triangle', 0.22, 0.09);
      playTone(783.99, 90, 'triangle', 0.22, 0.18);
      playTone(1046.5, 240, 'sine', 0.28, 0.27);
      break;
    }
    case 'fail': {
      playTone(392.0, 140, 'sawtooth', 0.18, 0);
      playTone(349.23, 140, 'sawtooth', 0.18, 0.14);
      playTone(261.63, 260, 'sawtooth', 0.18, 0.28);
      break;
    }
    case 'click':
    default: {
      playTone(680, 40, 'sine', 0.18, 0);
      break;
    }
  }
}

/** 播放簡單旋律序列：[[音符或頻率, 毫秒], ...] */
export function playMelody(notes: Array<[string | number, number]>): void {
  if (muted || !Array.isArray(notes)) return;
  let offsetSec = 0;
  for (const item of notes.slice(0, 32)) {
    if (!Array.isArray(item) || item.length < 2) continue;
    const [rawNote, rawMs] = item;
    const ms = Math.max(30, Math.min(1500, Number(rawMs) || 120));
    const freq =
      typeof rawNote === 'number'
        ? rawNote
        : (NOTE_FREQ[String(rawNote).toUpperCase().trim()] ?? (Number(rawNote) || 0));
    if (freq > 0) {
      playTone(freq, ms * 0.9, 'triangle', 0.2, offsetSec);
    }
    offsetSec += ms / 1000;
  }
}
