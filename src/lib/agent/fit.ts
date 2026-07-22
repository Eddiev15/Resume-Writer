import { scoreAgainstSignals } from "../assets";
import {
  FIT_PERCENT_THRESHOLD,
  type JobSignals,
} from "../types";

export { FIT_PERCENT_THRESHOLD };

/** Heuristic 0–100 fit from lexical overlap (used for pre-rank / no-API fallback). */
export function heuristicFitPercent(
  asset: {
    themes?: string[];
    keywords?: string[];
    text?: string;
    items?: string[];
  },
  signals: JobSignals,
  postingText: string,
): number {
  const raw = scoreAgainstSignals(asset, signals, postingText);
  // Empirically, strong matches cluster ~25–45+ on the unbounded score.
  const pct = Math.min(100, Math.max(0, (raw / 35) * 100));
  return Math.round(pct);
}

export function meetsFitThreshold(fitPercent: number): boolean {
  return fitPercent >= FIT_PERCENT_THRESHOLD;
}

export function clampPercent(value: number): number {
  if (Number.isNaN(value)) return 0;
  return Math.round(Math.min(100, Math.max(0, value)));
}
