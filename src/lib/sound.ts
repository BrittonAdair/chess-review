import { useSyncExternalStore } from 'react';
import { loadPref, savePref } from './prefs';

/**
 * Piece sounds, synthesized with the Web Audio API (no audio files): a short wooden "tock" for a
 * move, a sharper double knock for a capture, a two-note chime for check, two taps for castling.
 */
export type MoveSound = 'move' | 'capture' | 'check' | 'castle' | 'promote';

const MUTED_PREF = 'chess-review.soundMuted';
let muted = loadPref(MUTED_PREF) === '1';
const listeners = new Set<() => void>();
let ctx: AudioContext | null = null;

export function soundFor(san: string): MoveSound {
  if (san.includes('+') || san.includes('#')) return 'check';
  if (san.startsWith('O-O')) return 'castle';
  if (san.includes('=')) return 'promote';
  if (san.includes('x')) return 'capture';
  return 'move';
}

export function setMuted(value: boolean) {
  muted = value;
  savePref(MUTED_PREF, value ? '1' : '0');
  for (const l of listeners) l();
}

export function useMuted(): boolean {
  return useSyncExternalStore(
    (cb) => {
      listeners.add(cb);
      return () => listeners.delete(cb);
    },
    () => muted,
  );
}

function audio(): AudioContext | null {
  if (typeof window === 'undefined' || !('AudioContext' in window)) return null;
  ctx ??= new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

/** A short filtered noise burst: the "knock" of a piece landing on wood. */
function knock(a: AudioContext, at: number, freq: number, gain: number, length = 0.07) {
  const buffer = a.createBuffer(1, Math.ceil(a.sampleRate * length), a.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / data.length, 4);
  const src = a.createBufferSource();
  src.buffer = buffer;
  const filter = a.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = 3;
  const g = a.createGain();
  g.gain.setValueAtTime(gain, at);
  g.gain.exponentialRampToValueAtTime(0.001, at + length);
  src.connect(filter).connect(g).connect(a.destination);
  src.start(at);
}

function tone(a: AudioContext, at: number, freq: number, gain: number, length: number) {
  const osc = a.createOscillator();
  osc.type = 'sine';
  osc.frequency.value = freq;
  const g = a.createGain();
  g.gain.setValueAtTime(0.0001, at);
  g.gain.exponentialRampToValueAtTime(gain, at + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, at + length);
  osc.connect(g).connect(a.destination);
  osc.start(at);
  osc.stop(at + length + 0.02);
}

export function playMoveSound(kind: MoveSound) {
  if (muted) return;
  const a = audio();
  if (!a) return;
  const t = a.currentTime + 0.005;
  switch (kind) {
    case 'move':
      knock(a, t, 1100, 0.9);
      break;
    case 'capture':
      knock(a, t, 1500, 1.1, 0.06);
      knock(a, t + 0.045, 900, 0.8);
      break;
    case 'castle':
      knock(a, t, 1100, 0.8);
      knock(a, t + 0.11, 1000, 0.8);
      break;
    case 'check':
      knock(a, t, 1200, 0.8);
      tone(a, t + 0.02, 880, 0.12, 0.18);
      tone(a, t + 0.12, 1175, 0.1, 0.22);
      break;
    case 'promote':
      knock(a, t, 1100, 0.8);
      tone(a, t + 0.03, 660, 0.1, 0.12);
      tone(a, t + 0.1, 990, 0.1, 0.2);
      break;
  }
}
