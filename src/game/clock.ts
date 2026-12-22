/** Clock data from Chess.com PGNs: `{[%clk 0:02:58.4]}` after each move = time left for the mover. */

export interface TimeControl {
  /** Starting time per player, in seconds. */
  base: number;
  /** Increment per move, in seconds. */
  increment: number;
}

/** "180+2" -> {180, 2}; "600" -> {600, 0}; daily ("1/86400") or unknown -> null. */
export function parseTimeControl(tc: string | undefined): TimeControl | null {
  const m = tc?.trim().match(/^(\d+)(?:\+(\d+))?$/);
  if (!m) return null;
  return { base: Number(m[1]), increment: Number(m[2] ?? 0) };
}

/** Seconds left from a PGN comment, or undefined if it has no clock. */
export function parseClock(comment: string | undefined): number | undefined {
  const m = comment?.match(/\[%clk\s+(\d+):(\d{1,2}):(\d{1,2}(?:\.\d+)?)\]/);
  if (!m) return undefined;
  return Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]);
}

/** Time trouble: 10% of the starting time or less, and never less than 10 seconds of margin. */
export function inTimeTrouble(clockLeft: number, tc: TimeControl): boolean {
  return clockLeft <= Math.max(10, tc.base * 0.1);
}

/** "1:23", "0:07", "1:02:03" (whole seconds; tenths under 10 seconds: "0:04.2"). */
export function formatClock(seconds: number): string {
  const s = Math.max(0, seconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  const secText = s < 10 ? sec.toFixed(1).padStart(4, '0') : String(Math.floor(sec)).padStart(2, '0');
  return h > 0 ? `${h}:${String(m).padStart(2, '0')}:${secText}` : `${m}:${secText}`;
}

/** "12s", "1m 05s", "0.4s". */
export function formatSpent(seconds: number): string {
  if (seconds < 1) return `${Math.max(0, seconds).toFixed(1)}s`;
  if (seconds < 60) return `${Math.round(seconds)}s`;
  const m = Math.floor(seconds / 60);
  return `${m}m ${String(Math.round(seconds % 60)).padStart(2, '0')}s`;
}
