import type { ListingView } from "./match";
import type { Furnishing, Listing, ListingKind, TenantKind } from "./types";

export type SortKey = "best" | "score" | "price-asc" | "price-desc" | "closest" | "transit" | "newest";

export const SORT_LABELS: Record<SortKey, string> = {
  best: "Best match",
  score: "Highest score",
  "price-asc": "Lowest price",
  "price-desc": "Highest price",
  closest: "Closest to campus",
  transit: "Quickest by public transport",
  newest: "Newest",
};

export type CommuteMode = "bike" | "transit" | "walk";

export interface Filters {
  /** Empty = every type. */
  kinds: ListingKind[];
  commuteMode: CommuteMode;
  /** Max minutes to TU Delft Aula by `commuteMode`. null = any. */
  maxCommute: number | null;
  /**
   * Public transport only: the most transfers you'll accept (0 = direct). The travel-time limit then
   * applies to the fastest trip within it. Homes with estimated times (no timetable yet) are kept.
   * Optional for filters saved before it.
   */
  maxTransfers?: number | null;
  /** Max walking minutes to the nearest supermarket / gym. */
  maxSupermarketWalk: number | null;
  maxGymWalk: number | null;
  /** Who's applying. Ads that exclude them are hidden; ads that don't say are kept. */
  tenant: TenantKind | null;
  couples: boolean;
  pets: boolean;
  /**
   * "I don't speak Dutch": hide ads for Dutch speakers only, and ads written in Dutch unless they
   * welcome internationals. Optional for filters saved before it.
   */
  nonDutch?: boolean;
  minOverall: number | null;
  minTrust: number | null;
  minSafety: number | null;
  minSurroundings: number | null;
  minSize: number | null;
  furnishing: Furnishing | null;
  registrationOnly: boolean;
  billsIncludedOnly: boolean;
  /** Hide anything with open questions. */
  confirmedOnly: boolean;
  /**
   * Words the ad must mention, from smart search. Each entry lists spellings separated by "|"
   * ("balcony|balkon"); an ad passes when it contains one of them. Optional for older saved filters.
   */
  keywords?: string[];
}

export const EMPTY_FILTERS: Filters = {
  kinds: [],
  commuteMode: "bike",
  maxCommute: null,
  maxTransfers: null,
  maxSupermarketWalk: null,
  maxGymWalk: null,
  tenant: null,
  couples: false,
  pets: false,
  nonDutch: false,
  minOverall: null,
  minTrust: null,
  minSafety: null,
  minSurroundings: null,
  minSize: null,
  furnishing: null,
  registrationOnly: false,
  billsIncludedOnly: false,
  confirmedOnly: false,
  keywords: [],
};

export function countActiveFilters(f: Filters) {
  return (
    Number(f.kinds.length > 0) +
    Number(f.maxCommute !== null) +
    Number(f.commuteMode === "transit" && f.maxTransfers != null) +
    Number(f.maxSupermarketWalk !== null) +
    Number(f.maxGymWalk !== null) +
    Number(f.tenant !== null) +
    Number(f.couples) +
    Number(f.pets) +
    Number(f.nonDutch === true) +
    Number(f.minOverall !== null) +
    Number(f.minTrust !== null) +
    Number(f.minSafety !== null) +
    Number(f.minSurroundings !== null) +
    Number(f.minSize !== null) +
    Number(f.furnishing !== null) +
    Number(f.registrationOnly) +
    Number(f.billsIncludedOnly) +
    Number(f.confirmedOnly) +
    (f.keywords?.length ?? 0)
  );
}

/**
 * Public transport minutes, optionally for trips with at most `maxTransfers` changes: the fastest
 * timetable option within it, null when there's none. Estimates know no transfers and pass as is.
 */
export function transitMinutes(travel: ListingView["travel"], maxTransfers: number | null = null) {
  if (maxTransfers === null || travel.transitEstimated || !travel.transitOptions?.length) {
    if (maxTransfers !== null && travel.transfers != null && travel.transfers > maxTransfers) return null;
    return travel.transit;
  }
  const fits = travel.transitOptions.filter(([, transfers]) => transfers <= maxTransfers).map(([minutes]) => minutes);
  return fits.length ? Math.min(...fits) : null;
}

export function commuteMinutes(view: ListingView, mode: CommuteMode, maxTransfers: number | null = null) {
  return mode === "bike" ? view.travel.bike : mode === "walk" ? view.travel.walk : transitMinutes(view.travel, maxTransfers);
}

const fold = (value: string) =>
  value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[^\p{L}\d]+/gu, " ");
const adTexts = new WeakMap<Listing, string>();

/** The ad's searchable text, folded to plain lowercase words: " oude delft canal view ... ". */
function adText(listing: Listing) {
  let text = adTexts.get(listing);
  if (text === undefined) {
    const l = listing;
    text = ` ${fold([l.title, l.location.street, l.location.neighbourhood, l.description, ...l.features, ...l.restrictions].join(" "))} `;
    adTexts.set(listing, text);
  }
  return text;
}

/** True when the ad mentions any spelling in a keyword entry, at the start of a word. */
export function mentions(listing: Listing, entry: string) {
  const text = adText(listing);
  return entry.split("|").some((k) => text.includes(` ${fold(k).trim()}`));
}

export function passesFilters(view: ListingView, f: Filters) {
  const { listing, scores } = view;
  if (f.kinds.length && !f.kinds.includes(listing.kind)) return false;
  const maxTransfers = f.commuteMode === "transit" ? (f.maxTransfers ?? null) : null;
  if (f.maxCommute !== null || maxTransfers !== null) {
    const m = commuteMinutes(view, f.commuteMode, maxTransfers);
    if (m === null || (f.maxCommute !== null && m > f.maxCommute)) return false;
  }
  if (f.maxSupermarketWalk !== null && view.nearby.supermarket > f.maxSupermarketWalk) return false;
  if (f.maxGymWalk !== null && view.nearby.gym > f.maxGymWalk) return false;
  const e = listing.eligibility;
  if (f.tenant !== null && e?.tenants[f.tenant] === "no") return false;
  if (f.couples && e?.couples === "no") return false;
  if (f.pets && e?.pets === "no") return false;
  if (f.nonDutch && (e?.internationals === "no" || (listing.language === "nl" && e?.internationals !== "yes"))) return false;
  if (f.minOverall !== null && scores.overall.value < f.minOverall) return false;
  if (f.minTrust !== null && scores.trust.value < f.minTrust) return false;
  if (f.minSafety !== null && scores.safety.value < f.minSafety) return false;
  if (f.minSurroundings !== null && scores.surroundings.value < f.minSurroundings) return false;
  if (f.minSize !== null && listing.sizeM2 < f.minSize) return false;
  if (f.furnishing !== null && listing.furnishing !== f.furnishing) return false;
  if (f.registrationOnly && listing.registration !== "yes") return false;
  if (f.billsIncludedOnly && !listing.costs.billsIncluded) return false;
  if (f.confirmedOnly && view.toConfirm > 0) return false;
  if (f.keywords?.length && !f.keywords.every((k) => mentions(listing, k))) return false;
  return true;
}

const STATUS_RANK = { match: 0, confirm: 1, outside: 2 } as const;

export function sortViews(views: ListingView[], key: SortKey) {
  const sorted = [...views];
  switch (key) {
    case "best":
      return sorted.sort(
        (a, b) =>
          STATUS_RANK[a.status] - STATUS_RANK[b.status] ||
          b.scores.overall.value - a.scores.overall.value ||
          a.travel.bike - b.travel.bike,
      );
    case "score":
      return sorted.sort((a, b) => b.scores.overall.value - a.scores.overall.value);
    case "price-asc":
      return sorted.sort((a, b) => a.total - b.total);
    case "price-desc":
      return sorted.sort((a, b) => b.total - a.total);
    case "closest":
      return sorted.sort((a, b) => a.travel.km - b.travel.km);
    case "transit":
      // No connection sorts last; equal times go to the fewer transfers, then the bike.
      return sorted.sort(
        (a, b) =>
          (a.travel.transit ?? Infinity) - (b.travel.transit ?? Infinity) ||
          (a.travel.transfers ?? 9) - (b.travel.transfers ?? 9) ||
          a.travel.bike - b.travel.bike,
      );
    case "newest":
      return sorted.sort(
        (a, b) => new Date(b.listing.listedAt).getTime() - new Date(a.listing.listedAt).getTime(),
      );
  }
}

/** Monthly totals bucketed for the budget histogram. */
export function priceHistogram(totals: number[], min: number, max: number, buckets: number) {
  const counts = new Array<number>(buckets).fill(0);
  const step = (max - min) / buckets;
  for (const total of totals) {
    const i = Math.min(buckets - 1, Math.max(0, Math.floor((total - min) / step)));
    counts[i] += 1;
  }
  return { counts, step };
}
