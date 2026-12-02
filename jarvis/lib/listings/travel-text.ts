import type { TravelEstimate } from "./geo";
import type { CommuteMode } from "./query";

/** "≈18" or "18"; null when there's no time for this mode (no connection within 90 minutes). */
export function minutesText(travel: TravelEstimate, mode: CommuteMode): string | null {
  const value = mode === "bike" ? travel.bike : mode === "walk" ? travel.walk : travel.transit;
  if (value === null) return null;
  const approx = travel.approximate || (mode === "transit" && travel.transitEstimated);
  return `${approx ? "≈" : ""}${value}`;
}

/** "direct", "1 change", "2 changes"; null when unknown (estimated times). */
export function transfersText(transfers: number | null | undefined): string | null {
  if (transfers == null) return null;
  return transfers === 0 ? "direct" : transfers === 1 ? "1 change" : `${transfers} changes`;
}

/**
 * The slower option with fewer changes, when the fastest trip needs a change: "or 25 min direct".
 * Null when the fastest trip is already the one with the fewest changes.
 */
export function fewerChangesText(travel: TravelEstimate): string | null {
  const options = travel.transitOptions ?? [];
  if (options.length < 2) return null;
  const [minutes, transfers] = options[0];
  return `or ${minutes} min ${transfersText(transfers)}`;
}

/** The second mode a card shows: public transport when you bike or walk, the bike otherwise. */
export function secondaryMode(mode: CommuteMode): CommuteMode {
  return mode === "transit" ? "bike" : "transit";
}
