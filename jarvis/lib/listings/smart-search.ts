import type { CommuteMode, Filters, SortKey } from "./query";
import type { Furnishing, Listing, ListingKind, SearchCriteria, TenantKind } from "./types";

/**
 * Smart search: turns a typed request ("studio near Erasmus under €900 from February, bills
 * included") into the same search criteria, filters and sort the pickers set. It runs in the
 * browser, instantly and without sending the text anywhere. Everything it understood is listed
 * back to the person, and words it couldn't use are named rather than silently dropped.
 *
 * No runtime imports: the core tests load this file directly with Node.
 */

export interface UniversityRef {
  id: string;
  name: string;
  short: string;
  city: string;
}

export type UnderstoodKind = "where" | "when" | "price" | "type" | "travel" | "nearby" | "home" | "who" | "quality" | "sort" | "mentions";

export interface Understood {
  kind: UnderstoodKind;
  label: string;
  /** Travel chips: which way, for the icon. */
  mode?: CommuteMode;
}

export interface SmartQuery {
  text: string;
  /** Only what the text states; undefined = not mentioned. */
  university?: string;
  moveIn?: string | null;
  moveInFlexDays?: number;
  moveOut?: string | null;
  budget?: number;
  filters: Partial<Filters>;
  sort?: SortKey;
  understood: Understood[];
  /** Words that matched nothing: not a filter, and not in any ad. */
  ignored: string[];
}

export interface ParseContext {
  /** ISO datetime; dates without a year resolve to the next occurrence. */
  now: string;
  universities: readonly UniversityRef[];
  /** Words in at least one ad (see adVocabulary). Leftover words outside it are ignored, not searched. */
  vocabulary?: ReadonlySet<string>;
}

/* ------------------------------------------------------------------ */
/* Text helpers                                                         */
/* ------------------------------------------------------------------ */

export const foldText = (value: string) =>
  value.normalize("NFKD").replace(/\p{M}/gu, "").toLowerCase().replace(/[’‘`]/g, "'");

/** Whole words or phrases only: never the middle of a word or number. */
const w = (src: string) => new RegExp(`(?<![\\p{L}\\d])(?:${src})(?![\\p{L}\\d])`, "gu");

const WORD_RE = /[\p{L}\d]+/gu;

/** Every word (3+ letters) in the homes' ads, folded: what keyword search can find. */
export function adVocabulary(listings: readonly Listing[]): Set<string> {
  const words = new Set<string>();
  for (const l of listings) {
    const text = foldText(
      [l.title, l.location.street, l.location.neighbourhood, l.description, ...l.features, ...l.restrictions].join(" "),
    );
    for (const m of text.matchAll(WORD_RE)) if (m[0].length >= 3 && !/^\d+$/.test(m[0])) words.add(m[0]);
  }
  return words;
}

/* ------------------------------------------------------------------ */
/* Numbers, dates                                                       */
/* ------------------------------------------------------------------ */

const NUM = String.raw`(?:\d{1,2}[.,]\d{3}|\d+(?:[.,]\d+)?\s?k(?![\p{L}])|\d{2,5})`;

function parseNum(raw: string) {
  const s = raw.replace(/\s/g, "");
  if (/k$/.test(s)) return Math.round(parseFloat(s.slice(0, -1).replace(",", ".")) * 1000);
  if (/^\d{1,2}[.,]\d{3}$/.test(s)) return parseInt(s.replace(/[.,]/, ""), 10);
  return Math.round(parseFloat(s.replace(",", ".")));
}

const WORD_NUMBERS: Record<string, number> = {
  a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10,
  eleven: 11, twelve: 12, eighteen: 18, "half a": 0.5,
};
const COUNT = String.raw`\d{1,2}|half\s+a|an?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|eighteen`;
const countValue = (raw: string) => WORD_NUMBERS[raw.replace(/\s+/g, " ")] ?? parseInt(raw, 10);

const MONTHS: Record<string, number> = {
  jan: 0, january: 0, januari: 0, feb: 1, february: 1, februari: 1, mar: 2, march: 2, maart: 2, apr: 3, april: 3,
  may: 4, mei: 4, jun: 5, june: 5, juni: 5, jul: 6, july: 6, juli: 6, aug: 7, august: 7, augustus: 7,
  sep: 8, sept: 8, september: 8, oct: 9, okt: 9, october: 9, oktober: 9, nov: 10, november: 10, dec: 11, december: 11,
};
const MONTH = Object.keys(MONTHS).sort((a, b) => b.length - a.length).join("|");
const ORD = String.raw`(?:st|nd|rd|th|e)?`;
/** "1 feb", "1st of february", "feb 1", "february 2027", "1/2", "2027-02-01". */
const DATE = String.raw`(?:(?:end\s+of\s+|beginning\s+of\s+|begin\s+|mid\s*-?\s*|early\s+|late\s+)?(?:\d{1,2}${ORD}\s+(?:of\s+)?)?(?:${MONTH})\.?(?:\s+\d{1,2}${ORD}(?!\d))?(?:,?\s+20\d{2})?|\d{4}-\d{2}-\d{2}|\d{1,2}[/-]\d{1,2}(?:[/-](?:20)?\d{2})?)`;

const iso = (d: Date) => d.toISOString().slice(0, 10);
const dayUTC = (y: number, m: number, d: number) => new Date(Date.UTC(y, m, d, 12));
const lastDay = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0, 12)).getUTCDate();

/** A date phrase as an ISO day: the next time it comes round when no year is given. */
function parseDate(raw: string, today: string): string | null {
  const s = raw.trim();
  const t = new Date(`${today}T12:00:00Z`);
  let m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (m) return iso(dayUTC(+m[1], +m[2] - 1, +m[3]));
  m = /^(\d{1,2})[/-](\d{1,2})(?:[/-](\d{2,4}))?$/.exec(s);
  if (m) {
    const month = +m[2] - 1;
    if (month > 11 || +m[1] < 1 || +m[1] > 31) return null;
    const year = m[3] ? (m[3].length === 2 ? 2000 + +m[3] : +m[3]) : null;
    return resolve(year, month, +m[1], true);
  }
  const monthName = new RegExp(`(?:${MONTH})`).exec(s)?.[0];
  if (!monthName) return null;
  const month = MONTHS[monthName];
  const year = /20\d{2}/.exec(s)?.[0];
  const days = s.replace(/20\d{2}/, "").match(/\d{1,2}/g);
  let day = days ? +days[0] : null;
  if (/^end\s+of|^late/.test(s)) day = 28;
  else if (/^mid/.test(s)) day = 15;
  return resolve(year ? +year : null, month, day ?? 1, day !== null);

  function resolve(year: number | null, month: number, day: number, hasDay: boolean) {
    if (year !== null) return iso(dayUTC(year, month, Math.min(day, lastDay(year, month))));
    let y = t.getUTCFullYear();
    // This month without a day means "now"; a past date means next year.
    if (!hasDay && month === t.getUTCMonth()) return today;
    if (dayUTC(y, month, day) < t) y += 1;
    return iso(dayUTC(y, month, Math.min(day, lastDay(y, month))));
  }
}

function addMonths(isoDay: string, months: number) {
  const d = new Date(`${isoDay}T12:00:00Z`);
  const whole = Math.floor(months);
  d.setUTCMonth(d.getUTCMonth() + whole);
  d.setUTCDate(d.getUTCDate() + Math.round((months - whole) * 30));
  return iso(d);
}

/* ------------------------------------------------------------------ */
/* Vocabulary                                                           */
/* ------------------------------------------------------------------ */

const MODE: Record<string, CommuteMode> = {};
for (const k of ["bike", "biking", "bicycle", "cycling", "cycle", "fiets", "fietsen", "by bike", "on bike", "on a bike"]) MODE[k] = "bike";
for (const k of ["walk", "walking", "on foot", "by foot", "foot", "lopen", "te voet"]) MODE[k] = "walk";
for (const k of ["train", "tram", "bus", "metro", "public transport", "public transportation", "transit", "ov", "by ov"]) MODE[k] = "transit";
const MODE_RE = Object.keys(MODE).sort((a, b) => b.length - a.length).map((k) => k.replace(/ /g, "\\s+")).join("|");
const modeOf = (raw: string | undefined): CommuteMode | undefined => {
  const key = raw?.trim().replace(/\s+/g, " ");
  return key ? (MODE[key] ?? MODE[key.replace(/^(?:by|on|per)\s+(?:a\s+)?/, "")]) : undefined;
};

const MINUTES = String.raw`(?:\d{1,3}\s*(?:-|–|to|or)\s*)?(\d{1,3})\s*(?:min|mins|minute|minutes|minuten|minuut)`;
const UPTO = String.raw`(?:(?:within|under|below|max(?:imum)?|less\s+than|at\s+most|no\s+more\s+than|up\s+to|max\.)\s*|<=?\s*|≤\s*)`;
const CAMPUS = String.raw`(?:the\s+)?(?:campus|uni|university|school|faculty|class(?:es)?|lectures?|college|my\s+(?:uni|university|campus|faculty|school))`;
const SUPER = String.raw`supermarkets?|grocer(?:y|ies)(?:\s+stores?)?|albert\s+heijn|jumbo|lidl|aldi`;
const GYM = String.raw`gyms?|fitness(?:\s+cent(?:er|re))?|sportschool|basic[\s-]?fit`;

const TENANTS: Array<[string, TenantKind, string]> = [
  [String.raw`ph\.?\s?d(?:\s+(?:student|candidate|researcher))?|doctoral(?:\s+(?:student|candidate))?|promovendus`, "phd", "PhD"],
  [String.raw`master'?s?(?:\s+student)?|msc|graduate\s+student`, "msc", "Master's student"],
  [String.raw`bachelor'?s?(?:\s+student)?|bsc|undergrad(?:uate)?|first[\s-]year|freshman`, "bsc", "Bachelor's student"],
  [String.raw`young\s+professional|working\s+professional|professional|working|employed|starter`, "professional", "Professional"],
];

/** Things people look for in an ad's text, with the spellings ads use (English and Dutch). */
const MENTIONS: Array<[string, string, string]> = [
  [String.raw`(?:own|private)\s+(?:bathroom|shower|toilet)|en[\s-]?suite|eigen\s+(?:badkamer|douche)`, "Private bathroom", "private bathroom|own bathroom|private shower|own shower|en suite|ensuite|en-suite|eigen badkamer|eigen douche"],
  [String.raw`(?:own|private)\s+kitchen|eigen\s+keuken`, "Own kitchen", "own kitchen|private kitchen|eigen keuken"],
  [String.raw`balcon(?:y|ies)|balkon`, "Balcony", "balcony|balconies|balkon"],
  [String.raw`roof\s+terrace|terrace|dakterras|terras`, "Terrace", "terrace|terras|dakterras"],
  [String.raw`gardens?|tuin`, "Garden", "garden|tuin"],
  [String.raw`washing\s+machine|washer|wasmachine`, "Washing machine", "washing machine|washer|wasmachine"],
  [String.raw`dish\s?washer|vaatwasser`, "Dishwasher", "dishwasher|dish washer|vaatwasser"],
  [String.raw`bike\s+(?:shed|storage|parking)|bicycle\s+(?:shed|storage|parking)|fietsenstalling`, "Bike storage", "bike shed|bike storage|bike parking|bicycle|fietsenstalling|berging"],
  [String.raw`parking(?:\s+(?:space|spot|place))?|parkeerplaats`, "Parking", "parking|parkeer"],
  [String.raw`(?:city\s+)?cent(?:er|re)|downtown|centrum|binnenstad|old\s+town`, "City centre", "centre|center|centrum|binnenstad|downtown"],
  [String.raw`canal(?:\s+view)?|gracht`, "Canal", "canal|gracht"],
  [String.raw`quiet|rustig(?:e)?`, "Quiet", "quiet|rustig"],
  [String.raw`elevator|lift`, "Lift", "lift|elevator"],
  [String.raw`wi[\s-]?fi|internet`, "Internet", "internet|wifi|wi-fi"],
];

const STOPWORDS = new Set(
  `a an the i im i'm me my we our us you your looking look find finding show search searching want wanted need needs
   would like love prefer preferably ideally maybe please pls plz something anything some any place places home homes
   house houses housing accommodation accomodation stay living live rent rental renting lease for with and or but near
   nearby close to in at from of on by per about around is are be been it its that which who has have having can could
   should will just only also very really quite rather bit little nice cozy cosy cute good great decent lovely beautiful
   pretty clean modern bright new old student students study studying university uni campus city area neighbourhood
   neighborhood place location located somewhere where there here than then up down under over max min month months
   monthly week weeks year years day days time term short long budget price prices cost costs euro euros eur available
   availability starting start date move moving into out room's this these those what when how all every each no not
   without include including included incl one two three per ad ads advert adverts listing listings only option options
   offer offers kind type sort anywhere everything thing things guy guys hey hi hello thanks thank`.split(/\s+/),
);

/* ------------------------------------------------------------------ */
/* University aliases                                                   */
/* ------------------------------------------------------------------ */

const EXTRA_ALIASES: Record<string, string[]> = {
  tud: ["tu delft", "tud", "delft university of technology", "technische universiteit delft", "tu-delft"],
  eur: ["erasmus", "erasmus university", "erasmus uni", "woudestein"],
  hr: ["hogeschool rotterdam", "hro", "rotterdam university of applied sciences"],
  leiden: ["leiden university", "universiteit leiden", "leiden uni"],
  uva: ["uva", "university of amsterdam", "universiteit van amsterdam"],
  vu: ["vu", "vrije universiteit", "vu amsterdam", "free university"],
  hva: ["hva", "hogeschool van amsterdam"],
  uu: ["uu", "utrecht university", "universiteit utrecht", "utrecht uni"],
  rug: ["rijksuniversiteit groningen", "university of groningen"],
  tue: ["tue", "tu/e", "tu eindhoven", "eindhoven university of technology"],
  ru: ["radboud", "radboud university", "radboud universiteit"],
  ut: ["twente", "utwente", "university of twente"],
  wur: ["wur", "wageningen university", "wageningen ur"],
  um: ["maastricht university", "maastricht uni"],
  tiu: ["tilburg university", "tilburg uni"],
  hhs: ["thuas", "haagse hogeschool", "the hague university", "hhs"],
};
const BRANDS = ["inholland", "saxion", "fontys", "avans", "zuyd", "han", "thuas", "hanze", "windesheim", "nhl stenden", "buas", "hku", "hz"];
const CITY_DEFAULT: Record<string, string> = { "the hague": "hhs" };
const CITY_ALIASES: Record<string, string> = { "den haag": "the hague", "'s-gravenhage": "the hague", "s-gravenhage": "the hague", "den bosch": "'s-hertogenbosch", "s-hertogenbosch": "'s-hertogenbosch" };

function universityMatchers(universities: readonly UniversityRef[]) {
  const table = new Map<string, string[]>();
  const add = (alias: string, id: string) => {
    const key = foldText(alias).trim();
    if (key.length < 2) return;
    const list = table.get(key) ?? [];
    if (!list.includes(id)) list.push(id);
    table.set(key, list);
  };
  for (const u of universities) {
    add(u.short, u.id);
    add(u.name, u.id);
    for (const a of EXTRA_ALIASES[u.id] ?? []) add(a, u.id);
    for (const b of BRANDS) if (foldText(u.short).startsWith(b + " ") || foldText(u.short) === b || foldText(u.name).startsWith(b + " ")) add(b, u.id);
    add(u.city, u.id);
  }
  // A city on its own means its main campus.
  for (const [city, id] of Object.entries(CITY_DEFAULT)) {
    const list = table.get(city);
    if (list?.includes(id)) table.set(city, [id, ...list.filter((x) => x !== id)]);
  }
  for (const [alias, city] of Object.entries(CITY_ALIASES)) for (const id of table.get(city) ?? []) add(alias, id);
  // Specific names match one campus; a shared name or city lists several, in the order of the list.
  const keys = [...table.keys()].sort((a, b) => b.length - a.length);
  const re = w(keys.map((k) => k.replace(/[.*+?^${}()|[\]\\/]/g, "\\$&").replace(/\s+/g, "\\s+")).join("|"));
  return { re, table };
}

let cachedUniversities: readonly UniversityRef[] | null = null;
let cachedMatchers: ReturnType<typeof universityMatchers> | null = null;

/* ------------------------------------------------------------------ */
/* Parse                                                                */
/* ------------------------------------------------------------------ */

const KIND_LABEL: Record<ListingKind, string> = { room: "Rooms", studio: "Studios", apartment: "Apartments" };
const FURNISHING_LABEL: Record<Furnishing, string> = { furnished: "Furnished", upholstered: "Upholstered (gestoffeerd)", unfurnished: "Unfurnished" };
const MODE_LABEL: Record<CommuteMode, string> = { bike: "by bike", walk: "on foot", transit: "by public transport" };
const SORT_LABEL: Partial<Record<SortKey, string>> = {
  "price-asc": "Cheapest first",
  "price-desc": "Most expensive first",
  newest: "Newest first",
  closest: "Closest to campus first",
  transit: "Quickest by public transport first",
  score: "Highest score first",
};
const eur = new Intl.NumberFormat("en-IE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 });
const dayLabel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const dayYearLabel = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });

export function parseSmartQuery(text: string, ctx: ParseContext): SmartQuery {
  const today = ctx.now.slice(0, 10);
  let s = ` ${foldText(text).replace(/\s+/g, " ")} `;
  const filters: Partial<Filters> = {};
  const kinds = new Set<ListingKind>();
  const keywords: Array<[string, string]> = [];
  const q: SmartQuery = { text, filters, understood: [], ignored: [] };
  // Set from inside the rules below (casts keep TypeScript from narrowing them to their initial value).
  let durationMonths = null as number | null;
  let flex = null as number | null;
  let noEnd = false as boolean;
  const uniMentions: string[][] = [];

  /** Run a rule over what's left; a handler returning false leaves its match in place. */
  const rule = (re: RegExp, handle: (m: string[]) => boolean | void) => {
    s = s.replace(re, (...args) => {
      const m = args.slice(0, -2) as string[]; // the match and its groups, without offset and input
      return handle(m) === false ? m[0] : " ".repeat(m[0].length);
    });
  };

  // Who's coming along, before numbers ("for 2 people" is not a duration).
  rule(w(String.raw`(?:(?:with|and|for)\s+)?(?:my\s+)?(?:partner|girlfriend|boyfriend|wife|husband|fiance|fiancee)|couples?(?:\s+(?:allowed|welcome|friendly|ok))?|for\s+(?:2|two)(?:\s+(?:people|persons))?|(?:2|two)\s+(?:people|persons)|together`), () => {
    filters.couples = true;
  });
  rule(w(String.raw`(?:no|without)\s+(?:pets?|cats?|dogs?)`), () => {});
  rule(w(String.raw`(?:with\s+(?:a\s+|my\s+)?)?(?:pets?|cats?|dogs?|kitten|puppy|huisdier(?:en)?)(?:\s+(?:allowed|friendly|welcome|ok))?|pet[\s-]friendly`), () => {
    filters.pets = true;
  });

  // Language: the positive first, so "speak dutch" never reads as "no dutch".
  rule(w(String.raw`(?:i\s+)?(?:don'?t|do\s+not|cannot|can'?t|doesn'?t)\s+speak\s+dutch|non[\s-]dutch(?:\s+speakers?)?|no\s+dutch(?:\s+(?:needed|required))?|not\s+dutch|english[\s-]speaking|in\s+english|english|internationals?(?:\s+(?:welcome|friendly|allowed|ok))?|international(?:\s+students?|[\s-]friendly)?|expats?|foreigners?`), () => {
    filters.nonDutch = true;
  });
  rule(w(String.raw`(?:i\s+)?speak\s+dutch|dutch[\s-]speaking|dutch`), () => {
    filters.nonDutch = false;
  });

  // Dates: ranges, then "from", then "until", then a bare date.
  rule(w(String.raw`(?:from\s+|between\s+)?(${DATE})\s*(?:-|–|to|until|till|til|and|tot)\s*(${DATE})`), (m) => {
    const a = parseDate(m[1], today);
    const b = parseDate(m[2], today);
    if (!a || !b) return false;
    q.moveIn = a;
    q.moveOut = b <= a ? addMonths(b, 12) : b;
  });
  rule(w(String.raw`(?:from|starting(?:\s+(?:from|in|on|at))?|start(?:ing)?\s+(?:date\s+)?(?:in\s+|on\s+)?|beginning|available\s+(?:from|in|on|by)|move\s+in\s+(?:on|in|from|by)?|moving\s+in\s+(?:on|in|from|by)?|in|on|per|vanaf|as\s+of|by)\s+(${DATE})`), (m) => {
    const d = parseDate(m[1], today);
    if (!d) return false;
    q.moveIn = d;
  });
  rule(w(String.raw`(?:until|till|til|to|through|thru|tot|ending(?:\s+in)?|move\s+out\s+(?:on|in|by)?|leaving\s+(?:in|on))\s+(${DATE})`), (m) => {
    const d = parseDate(m[1], today);
    if (!d) return false;
    q.moveOut = d;
  });
  rule(w(DATE), (m) => {
    if (/^may$/.test(m[0].trim())) return false; // "may" alone is usually the verb
    const d = parseDate(m[0], today);
    if (!d) return false;
    q.moveIn = d;
  });
  rule(w(String.raw`asap|as\s+soon\s+as\s+possible|immediately|right\s+(?:away|now)|(?:available\s+)?now|today|(?<!only\s)direct(?!\s+(?:only|trains?|trams?|bus(?:es)?|metro|connection|route|trip|ride|line)\b)|per\s+direct`), () => {
    q.moveIn = today;
  });
  rule(w(String.raw`next\s+month`), () => {
    const t = new Date(`${today}T12:00:00Z`);
    q.moveIn = iso(dayUTC(t.getUTCFullYear(), t.getUTCMonth() + 1, 1));
  });
  rule(w(String.raw`(?:(?:the\s+)?(?:spring|second|2nd)\s+semester)|(?:(?:the\s+)?(?:fall|autumn|first|1st)\s+semester)|(?:in\s+the\s+)?(?:fall|autumn)`), (m) => {
    const spring = /spring|second|2nd/.test(m[0]);
    q.moveIn = parseDate(spring ? "1 feb" : "1 sep", today)!;
  });
  // Budget, before durations: "700 a month" is a price, not a one-month stay.
  const PER = String.raw`(?:\s*(?:/|per|a|an|p\.?)\s*(?:month|mo|maand|m)(?![\p{L}])|\s*pm(?![\p{L}])|\s+monthly)`;
  const CUR = String.raw`(?:\s*(?:€|eur|euros?|e(?![\p{L}])))`;
  const setBudget = (raw: string) => {
    const n = parseNum(raw);
    if (!(n >= 150 && n <= 20000)) return false;
    q.budget = n;
  };
  rule(w(String.raw`between\s+€?\s*${NUM}${CUR}?\s*(?:and|-|–|to)\s*€?\s*(${NUM})${CUR}?${PER}?`), (m) => setBudget(m[1]));
  rule(new RegExp(String.raw`€\s*${NUM}\s*(?:-|–|to)\s*€?\s*(${NUM})${CUR}?${PER}?`, "gu"), (m) => setBudget(m[1]));
  rule(w(String.raw`(?:under|below|less\s+than|max(?:imum)?|up\s+to|upto|at\s+most|no\s+more\s+than|not\s+more\s+than|within|budget(?:\s+(?:of|is|around|max))?|around|about|onder|maximaal|lower\s+than|cheaper\s+than|for|<=?|≤)\s*(?:a\s+budget\s+of\s+|my\s+budget\s+of\s+)?€?\s*(${NUM})${CUR}?${PER}?`), (m) =>
    /€|eur|e\b|\d{3}|k/.test(m[0]) ? setBudget(m[1]) : false,
  );
  rule(new RegExp(String.raw`€\s*(${NUM})${PER}?|(?<![\p{L}\d])(${NUM})${CUR}${PER}?|(?<![\p{L}\d])(${NUM})${PER}`, "gu"), (m) => setBudget(m[1] ?? m[2] ?? m[3]));

  // Durations: "for 6 months", "a semester", "one year".
  rule(w(String.raw`(?:for\s+)?(?:a\s+)?(?:minimum\s+(?:of\s+)?|at\s+least\s+)?(${COUNT})\s*(?:-\s*)?(months?|mos?|maanden|years?|yrs?|jaar|semesters?|weeks?)(?:\s+(?:stay|contract|lease|rental|long))?|for\s+(?:a|the|one)?\s*(semester|year|month)`), (m) => {
    const n = m[1] ? countValue(m[1]) : 1;
    const unit = m[2] ?? m[3];
    if (!Number.isFinite(n) || n <= 0) return false;
    durationMonths = /^w/.test(unit) ? (n * 7) / 30 : /^(y|j)/.test(unit) ? n * 12 : /^s/.test(unit) ? n * 6 : n;
  });
  rule(w(String.raw`indefinite(?:ly)?|long[\s-]term|permanent(?:ly)?|open[\s-]ended|no\s+end\s+date|onbepaalde\s+tijd`), () => {
    noEnd = true;
  });
  rule(w(String.raw`flexible|flexibel|roughly|approx(?:imately)?|give\s+or\s+take|ish`), () => {
    flex = 30;
  });
  rule(w(String.raw`exact(?:ly)?|sharp|on\s+the\s+dot|fixed\s+date`), () => {
    flex = 0;
  });

  // Universities and cities.
  if (cachedUniversities !== ctx.universities) {
    cachedUniversities = ctx.universities;
    cachedMatchers = universityMatchers(ctx.universities);
  }
  const { re: uniRe, table } = cachedMatchers!;
  uniRe.lastIndex = 0;
  rule(uniRe, (m) => {
    const ids = table.get(m[0].trim().replace(/\s+/g, " "));
    if (!ids) return false;
    uniMentions.push(ids);
  });

  // Nearby supermarket / gym, before the commute so their minutes aren't read as travel time.
  const nearby = (place: string, minutes: number) => {
    const key = new RegExp(SUPER, "u").test(place) ? "maxSupermarketWalk" : "maxGymWalk";
    filters[key] = minutes;
  };
  rule(w(String.raw`${UPTO}?${MINUTES}\s+(?:walk(?:ing)?\s+)?(?:from|to|of|away\s+from|near)\s+(?:a\s+|the\s+)?(${SUPER}|${GYM})`), (m) => nearby(m[2], +m[1]));
  rule(w(String.raw`(${SUPER}|${GYM})\s+(?:within\s+|under\s+|in\s+)?${MINUTES}(?:\s+walk(?:ing)?)?`), (m) => nearby(m[1], +m[2]));
  rule(w(String.raw`(?:near|close\s+to|next\s+to|by|with|walking\s+distance\s+(?:to|from)|around\s+the\s+corner\s+from)\s+(?:a\s+|the\s+)?(${SUPER}|${GYM})(?:\s+(?:nearby|close\s+by|around\s+the\s+corner))?|(${SUPER}|${GYM})\s+(?:nearby|close\s+by|close|around\s+the\s+corner)`), (m) =>
    nearby(m[1] ?? m[2], 10),
  );

  // Changes on public transport. A bare "direct" isn't enough: "direct beschikbaar" means available now.
  const TRANSFER = String.raw`(?:transfers?|changes?|overstap(?:pen)?)`;
  rule(w(String.raw`(?:direct|straight)\s+(?:trains?|trams?|bus(?:es)?|metro|connection|route|trip|ride|line)|direct\s+only|only\s+direct|no\s+${TRANSFER}|without\s+(?:any\s+)?(?:${TRANSFER}|changing|switching)|(?:zonder|geen)\s+overstap(?:pen)?|zero\s+${TRANSFER}`), () => {
    filters.commuteMode = "transit";
    filters.maxTransfers = 0;
  });
  rule(w(String.raw`(?:max(?:imum)?|at\s+most|up\s+to|no\s+more\s+than|only|just)\s+(?:1|one)\s+${TRANSFER}|(?:1|one)\s+${TRANSFER}(?:\s+(?:max(?:imum)?|at\s+most|tops))?|(?:max(?:imaal)?\s+)?(?:1|één|een)\s+keer\s+overstappen`), () => {
    filters.commuteMode = "transit";
    filters.maxTransfers = 1;
  });
  // Quickest by public transport, before a bare mode ("by train") or "shortest commute" claims the words.
  rule(w(String.raw`(?:quickest|fastest|shortest)\s+(?:(?:by|on)\s+(?:the\s+)?)?(?:public\s+transport(?:ation)?|ov|trains?|trams?|bus|metro|transit)(?:\s+(?:ride|trip|commute|journey))?`), () => {
    filters.commuteMode = "transit";
    q.sort = "transit";
  });

  // Travel time to campus.
  rule(w(String.raw`(?:(?:by|on|per)\s+)?(${MODE_RE})\s+(?:of\s+)?${UPTO}?${MINUTES}(?:\s+(?:from|to|of)\s+${CAMPUS})?`), (m) => {
    filters.commuteMode = modeOf(m[1]) ?? "bike";
    filters.maxCommute = +m[2];
  });
  rule(w(String.raw`${UPTO}?${MINUTES}\s*(?:(?:by|on|per|of)\s+)?(?:(${MODE_RE})\s*)?(?:ride|trip|commute|travel|away|distance)?(?:\s+(?:from|to|of)\s+${CAMPUS})?`), (m) => {
    if (m[2]) filters.commuteMode = modeOf(m[2]) ?? "bike";
    filters.maxCommute = +m[1];
  });
  rule(w(String.raw`walking\s+distance(?:\s+(?:to|from|of)\s+${CAMPUS})?`), () => {
    filters.commuteMode = "walk";
    filters.maxCommute = 15;
  });
  rule(w(String.raw`(?:biking|cycling|bike)\s+distance(?:\s+(?:to|from|of)\s+${CAMPUS})?`), () => {
    filters.commuteMode = "bike";
    filters.maxCommute = 20;
  });
  rule(w(String.raw`(?:near|close\s+to|next\s+to|right\s+by|by)\s+${CAMPUS}|short\s+commute`), () => {
    filters.commuteMode = "bike";
    filters.maxCommute = 10;
  });
  rule(w(String.raw`(?:by|on\s+(?:a\s+)?)\s*(bike|foot|ov|train|tram|bus|metro)|cycling|biking|public\s+transport(?:ation)?`), (m) => {
    filters.commuteMode = modeOf(m[1] ?? m[0].trim()) ?? "bike";
  });

  // Size.
  rule(w(String.raw`(?:at\s+least\s+|min(?:imum)?\s+|over\s+|more\s+than\s+|bigger\s+than\s+|larger\s+than\s+|>=?\s*)?(\d{1,3}(?:[.,]\d)?)\s*(?:m2|m²|m\^2|sqm|sq\.?\s*m|square\s+met(?:er|re)s?|vierkante\s+meters?)(?![\p{L}\d])`), (m) => {
    filters.minSize = Math.round(parseFloat(m[1].replace(",", ".")));
  });
  rule(w(String.raw`spacious|large|big(?:ger)?|roomy|ruime?`), () => {
    filters.minSize = Math.max(filters.minSize ?? 0, 20);
  });

  // Type of home.
  rule(w(String.raw`studio(?:'?s)?(?:\s+(?:apartments?|appartement|flat))?|zelfstandige?\s+(?:woonruimte|studio)`), () => {
    kinds.add("studio");
  });
  rule(w(String.raw`self[\s-]contained|own\s+(?:front\s+door|kitchen\s+and\s+bathroom|bathroom\s+and\s+kitchen)|independent`), () => {
    kinds.add("studio");
    kinds.add("apartment");
  });
  rule(w(String.raw`(?:student\s+|shared\s+)?rooms?(?:\s+in\s+(?:a\s+)?(?:shared|student)\s+(?:house|flat|apartment))?|kamers?|shared\s+(?:house|flat|apartment|housing)|house\s*share|flat\s*share|student\s+house|studentenhuis`), () => {
    kinds.add("room");
  });
  rule(w(String.raw`apartments?|appartement(?:en)?|flats?|(?:\d|one|two|three)[\s-]bed(?:room)?s?|own\s+place|whole\s+(?:place|apartment)|entire\s+(?:place|apartment)`), () => {
    kinds.add("apartment");
  });

  // The home.
  rule(w(String.raw`bills\s+included|incl(?:uding|\.)?\s+(?:bills|utilities|gwl|g/w/e|energy)|all[\s-]in(?:clusive)?|inclusive|utilities\s+included|no\s+extra\s+costs|everything\s+included`), () => {
    filters.billsIncludedOnly = true;
  });
  rule(w(String.raw`unfurnished|not\s+furnished|empty|kaal`), () => {
    filters.furnishing = "unfurnished";
  });
  rule(w(String.raw`upholstered|gestoffeerd|semi[\s-]furnished|partly\s+furnished|part[\s-]furnished`), () => {
    filters.furnishing = "upholstered";
  });
  rule(w(String.raw`furnished|gemeubileerd|gemeubeld`), () => {
    filters.furnishing = "furnished";
  });
  rule(w(String.raw`(?:with\s+|can\s+)?(?:address\s+)?registration|(?:can\s+)?register(?:\s+(?:at\s+the\s+address|my\s+address))?|registr(?:y|eren)|inschrijving|inschrijven|brp|bsn`), () => {
    filters.registrationOnly = true;
  });
  rule(w(String.raw`verified|confirmed|no\s+surprises|fully\s+confirmed|no\s+open\s+questions|complete\s+(?:info|details)`), () => {
    filters.confirmedOnly = true;
  });
  rule(w(String.raw`safe(?:\s+(?:area|neighbou?rhood|street))?|safety`), () => {
    filters.minSafety = 7;
  });
  rule(w(String.raw`top[\s-]rated|highly\s+rated|high(?:est)?\s+scor(?:e|ing)|well[\s-]rated`), () => {
    filters.minOverall = 7;
  });
  for (const [src, tenant] of TENANTS)
    rule(w(src), () => {
      filters.tenant = tenant;
    });

  // Sort.
  rule(w(String.raw`cheap(?:est)?|lowest\s+price|affordable|low\s+cost|budget[\s-]friendly|inexpensive|goedkoo?pe?`), () => {
    q.sort = "price-asc";
  });
  rule(w(String.raw`most\s+expensive|highest\s+price|luxur(?:y|ious)|premium|fancy`), () => {
    q.sort = "price-desc";
  });
  rule(w(String.raw`newest|latest|just\s+listed|recently\s+listed|new\s+listings?|newly\s+listed|fresh`), () => {
    q.sort = "newest";
  });
  rule(w(String.raw`closest|nearest|shortest\s+commute`), () => {
    q.sort = "closest";
  });
  rule(w(String.raw`best\s+rated|best\s+score|highest\s+rated`), () => {
    q.sort = "score";
  });

  // Ad text: features people ask for by name.
  for (const [src, label, group] of MENTIONS)
    rule(w(src), () => {
      if (!keywords.some(([, g]) => g === group)) keywords.push([label, group]);
    });

  // Whatever is left: a word some ad contains becomes a keyword; anything else is named as skipped.
  for (const m of s.matchAll(/[\p{L}][\p{L}\d']*/gu)) {
    const word = m[0].replace(/^'+|'+$/g, "");
    if (word.length < 3 || STOPWORDS.has(word)) continue;
    if (!ctx.vocabulary || ctx.vocabulary.has(word)) {
      if (!keywords.some(([, g]) => g === word)) keywords.push([`“${word}”`, word]);
    } else if (!q.ignored.includes(word)) q.ignored.push(word);
  }

  /* ---------------- resolve ---------------- */

  if (uniMentions.length) {
    // "fontys tilburg": the campus every mention agrees on; otherwise the most specific mention.
    const shared = uniMentions.reduce((acc, ids) => acc.filter((id) => ids.includes(id)));
    const best = shared.length ? shared : [...uniMentions].sort((a, b) => a.length - b.length)[0];
    q.university = best[0];
  }
  if (durationMonths !== null && q.moveOut === undefined) q.moveOut = addMonths(q.moveIn ?? today, durationMonths);
  if (noEnd) q.moveOut = null;
  if (flex !== null && q.moveIn) q.moveInFlexDays = flex;
  if (q.moveIn && q.moveOut && q.moveOut <= q.moveIn) q.moveOut = addMonths(q.moveOut, 12);
  if (kinds.size) filters.kinds = (["room", "studio", "apartment"] as const).filter((k) => kinds.has(k));
  if (keywords.length) filters.keywords = keywords.map(([, g]) => g);

  /* ---------------- describe ---------------- */

  const say = (kind: UnderstoodKind, label: string, mode?: CommuteMode) =>
    q.understood.push(mode ? { kind, label, mode } : { kind, label });
  const day = (d: string) => (d.slice(0, 4) === today.slice(0, 4) || +d.slice(0, 4) === +today.slice(0, 4) + 1 ? dayLabel : dayYearLabel).format(new Date(`${d}T12:00:00Z`));
  if (q.university) {
    const u = ctx.universities.find((x) => x.id === q.university);
    if (u) say("where", `Near ${u.short}`);
  }
  if (filters.kinds) say("type", filters.kinds.map((k) => KIND_LABEL[k]).join(" or "));
  if (q.budget !== undefined) say("price", `Up to ${eur.format(q.budget)} a month`);
  if (q.moveIn !== undefined || q.moveOut !== undefined) {
    const from = q.moveIn ? (q.moveIn === today ? "Now" : `From ${day(q.moveIn)}`) : "From now";
    const flexLabel = q.moveInFlexDays === 30 ? " (flexible)" : q.moveInFlexDays === 0 ? " (exact)" : "";
    say("when", q.moveOut ? `${from}${flexLabel} until ${day(q.moveOut)}` : q.moveOut === null && noEnd ? `${from}${flexLabel}, no end date` : `${from}${flexLabel}`);
  }
  const mode = filters.commuteMode ?? "bike";
  if (filters.maxCommute != null) say("travel", `≤ ${filters.maxCommute} min ${MODE_LABEL[mode]}`, mode);
  else if (filters.commuteMode && filters.maxTransfers == null && q.sort !== "transit") say("travel", `Travel times ${MODE_LABEL[mode]}`, mode);
  if (filters.maxTransfers != null) say("travel", filters.maxTransfers === 0 ? "Direct trips only" : "At most 1 change", "transit");
  if (filters.maxSupermarketWalk != null) say("nearby", `Supermarket ≤ ${filters.maxSupermarketWalk} min walk`);
  if (filters.maxGymWalk != null) say("nearby", `Gym ≤ ${filters.maxGymWalk} min walk`);
  if (filters.minSize != null) say("home", `${filters.minSize} m² or more`);
  if (filters.billsIncludedOnly) say("home", "Bills included");
  if (filters.furnishing) say("home", FURNISHING_LABEL[filters.furnishing]);
  if (filters.registrationOnly) say("home", "Address registration");
  if (filters.tenant) say("who", `For a ${TENANTS.find(([, t]) => t === filters.tenant)![2].toLowerCase().replace(/^phd$/, "PhD")}`);
  if (filters.couples) say("who", "Couples allowed");
  if (filters.pets) say("who", "Pets allowed");
  if (filters.nonDutch) say("who", "No Dutch needed");
  else if (filters.nonDutch === false) say("who", "Ads in Dutch included");
  if (filters.confirmedOnly) say("quality", "Fully confirmed only");
  if (filters.minSafety != null) say("quality", `Safety ${filters.minSafety}+`);
  if (filters.minOverall != null) say("quality", `Score ${filters.minOverall}+`);
  for (const [label] of keywords) say("mentions", `Mentions ${label}`);
  if (q.sort && SORT_LABEL[q.sort]) say("sort", SORT_LABEL[q.sort]!);

  return q;
}

/**
 * A typed search is a new search: what it states replaces the dates, budget and filters, and
 * what it leaves out goes back to "any". Who you are (student type, partner, pets, Dutch) and the
 * travel mode carry over unless the text says otherwise, and so does the university.
 */
export function applySmartQuery(
  q: SmartQuery,
  current: { criteria: SearchCriteria; filters: Filters },
  empty: Filters,
): { criteria: SearchCriteria; filters: Filters; sort: SortKey } {
  const f = current.filters;
  return {
    criteria: {
      university: q.university ?? current.criteria.university,
      moveIn: q.moveIn ?? null,
      moveInFlexDays: q.moveInFlexDays ?? 14,
      moveOut: q.moveOut ?? null,
      moveOutFlexDays: 30,
      budget: q.budget ?? null,
    },
    filters: {
      ...empty,
      tenant: f.tenant,
      couples: f.couples,
      pets: f.pets,
      nonDutch: f.nonDutch,
      commuteMode: f.commuteMode,
      ...q.filters,
    },
    sort: q.sort ?? "best",
  };
}
