// The smoothed curve over the threshold slider of the Privacy view
// (specification of the app): how the confidences of the person's
// items lie between 0 and 1. A kernel density, not a fitted normal
// distribution: a model's confidences are bounded and gather near the
// top, and the curve shows them as they are. Shared by the page.

/**
 * Silverman's width for a Gaussian kernel, held between 0.03 and 0.06:
 * the rule assumes one hill and would smooth two groups into one; the
 * slider moves in steps of 0.01.
 */
function width(values: number[]): number {
  const n = values.length;
  const mean = values.reduce((s, v) => s + v, 0) / n;
  const sd = Math.sqrt(values.reduce((s, v) => s + (v - mean) ** 2, 0) / n);
  const sorted = [...values].sort((a, b) => a - b);
  const quantile = (q: number) => sorted[Math.floor(q * (n - 1))] ?? 0;
  const iqr = (quantile(0.75) - quantile(0.25)) / 1.34;
  const spread = iqr > 0 ? Math.min(sd, iqr) : sd;
  return Math.min(0.06, Math.max(0.03, 0.9 * spread * n ** -0.2));
}

/**
 * The density of `values` (each 0 to 1) at each of `xs`: a Gaussian
 * kernel per value, mirrored at 0 and 1 so that no value counts
 * outside them; its area from 0 to 1 is 1.
 */
export function density(values: number[], xs: number[]): number[] {
  if (values.length === 0) return xs.map(() => 0);
  const h = width(values);
  const k = (d: number) => Math.exp(-0.5 * (d / h) ** 2);
  const scale = 1 / (values.length * h * Math.sqrt(2 * Math.PI));
  return xs.map(
    (x) =>
      scale *
      values.reduce((sum, v) => sum + k(x - v) + k(x + v) + k(x - (2 - v)), 0),
  );
}

/** Where on the slider's track (0.05 to 0.95) a confidence lies, 0 to 100. */
export const onTrack = (c: number) =>
  ((Math.min(0.95, Math.max(0.05, c)) - 0.05) / 0.9) * 100;

/**
 * A dot per confidence: where it stands on the track, its level in the
 * stack of those of the same percent (beyond the slider's ends, at the
 * end), and whether it lies below the threshold.
 */
export function dots(
  confidences: number[],
  threshold: number,
): { left: number; up: number; under: boolean }[] {
  const seen = new Map<number, number>();
  return confidences.map((c) => {
    const at = Math.round(Math.min(0.95, Math.max(0.05, c)) * 100);
    // A stack stands upright: all its dots at its percent.
    const left = onTrack(at / 100);
    const up = seen.get(at) ?? 0;
    seen.set(at, up + 1);
    return { left, up, under: c < threshold };
  });
}
