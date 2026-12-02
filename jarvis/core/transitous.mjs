/**
 * Public transport (and cycling) times from Transitous, the free public MOTIS 2 server with Dutch
 * timetables (https://transitous.org). One request answers one campus for up to ~100 homes, so a
 * pass over every home in the country takes a few dozen requests.
 *
 * Usage policy (https://transitous.org/api/): non-commercial, open-source projects only; every
 * request carries a User-Agent with the app name, version and a contact URL; stay light (under
 * ~720 routing requests a day without coordinating first); link https://transitous.org/sources/
 * where the times are shown. The collector caps requests per day (HOUSEWATCH_TRANSITOUS_DAILY).
 */

const BASE = 'https://api.transitous.org';
const VERSION = '0.2';
/** Homes per request. The server also caps this (onetomany_max_many). */
export const TRANSITOUS_BATCH = 100;
/** Bump when the stored shape or the method changes: every home is then refreshed. */
export const TRANSITOUS_VERSION = 1;
/** Timetables change a few times a year; a week keeps times current without much load. */
export const TRANSITOUS_TTL_MS = 7 * 86_400_000;

/** Null when switched off (HOUSEWATCH_TRANSITOUS=0) or when there is no contact URL to send. */
export function transitousConfig(env = process.env) {
  if (env.HOUSEWATCH_TRANSITOUS === '0') return null;
  const contact = env.HOUSEWATCH_TRANSITOUS_CONTACT || env.HOUSEWATCH_SITE_URL;
  if (!contact || !/^https:\/\/[^\s/]+\.[^\s]+$/.test(contact)) return null;
  const daily = Number(env.HOUSEWATCH_TRANSITOUS_DAILY ?? 500);
  return {
    userAgent: `Housewatch/${VERSION} (+${contact})`,
    daily: Number.isInteger(daily) && daily >= 0 ? daily : 500,
  };
}

/** Minutes east of UTC for Europe/Amsterdam at a given instant (60 in winter, 120 in summer). */
function amsterdamOffset(at) {
  const parts = Object.fromEntries(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Europe/Amsterdam', hourCycle: 'h23',
    year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
  }).formatToParts(at).map((p) => [p.type, p.value]));
  const local = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute);
  return Math.round((local - Math.floor(at / 60_000) * 60_000) / 60_000);
}

/**
 * When a student needs to be on campus: next Tuesday (a normal teaching day, 1–7 days ahead, so
 * it is inside the published timetables), at 08:50 and at 09:00 Amsterdam time. Asking for two
 * arrival times and keeping the faster removes most of the waiting that "arrive by" adds when a
 * bus gets in early.
 */
export function sampleArrivals(now) {
  const d = new Date(now);
  const ahead = ((2 - d.getUTCDay() + 7) % 7) || 7;
  const day = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate() + ahead));
  return [[8, 50], [9, 0]].map(([h, m]) => {
    const guess = Date.UTC(day.getUTCFullYear(), day.getUTCMonth(), day.getUTCDate(), h, m);
    return new Date(guess - amsterdamOffset(guess) * 60_000).toISOString();
  });
}

const coord = (p) => `${p.lat.toFixed(6)};${p.lon.toFixed(6)}`;

async function getJson(fetcher, cfg, path, params) {
  const url = new URL(path, BASE);
  url.search = new URLSearchParams(params);
  const response = await fetcher(url, {
    redirect: 'error',
    headers: { 'user-agent': cfg.userAgent, accept: 'application/json' },
    signal: AbortSignal.timeout(20_000),
  });
  if (!response.ok) throw Object.assign(new Error(`Transitous answered ${response.status}`), { status: response.status });
  const text = await response.text();
  if (text.length > 2_000_000) throw new Error('Transitous response too large');
  return JSON.parse(text);
}

/**
 * Keep the useful choices only: for each number of transfers, the fastest time, and only if it's
 * faster than every option with fewer transfers. Sorted by transfers. [[minutes, transfers], ...]
 */
export function paretoOptions(entries) {
  const best = new Map();
  for (const { duration, transfers } of entries) {
    if (!Number.isFinite(duration) || duration < 0 || !Number.isInteger(transfers) || transfers < 0) continue;
    const minutes = Math.round(duration / 60);
    if (!best.has(transfers) || minutes < best.get(transfers)) best.set(transfers, minutes);
  }
  const out = [];
  for (const transfers of [...best.keys()].sort((a, b) => a - b)) {
    const minutes = best.get(transfers);
    if (!out.length || minutes < out.at(-1)[0]) out.push([minutes, transfers]);
  }
  return out;
}

/**
 * Times from each home to one campus. Three requests: public transport for two arrival times, and
 * a cycling route (time and distance). Returns one entry per home, in order:
 * { transit, transfers, options, bike, km } with nulls where there is no route.
 */
export async function campusMatrix(fetcher, cfg, campus, homes, arrivals) {
  const one = coord(campus);
  const many = homes.map(coord).join(',');
  const transit = await Promise.all(arrivals.map((time) =>
    getJson(fetcher, cfg, '/api/experimental/one-to-many-intermodal', {
      one, many, time, arriveBy: 'true', maxTravelTime: '90', maxMatchingDistance: '250',
    })));
  const bike = await getJson(fetcher, cfg, '/api/v1/one-to-many', {
    one, many, mode: 'BIKE', max: '3600', maxMatchingDistance: '250', arriveBy: 'true', withDistance: 'true',
  });
  if (!Array.isArray(bike) || bike.length !== homes.length) throw new Error('Invalid Transitous bike response');
  for (const answer of transit) {
    if (!Array.isArray(answer?.transit_durations) || answer.transit_durations.length !== homes.length) {
      throw new Error('Invalid Transitous transit response');
    }
  }
  return homes.map((_, i) => {
    const options = paretoOptions(transit.flatMap((answer) => answer.transit_durations[i] ?? []));
    const fastest = options.at(-1) ?? null;
    const route = bike[i] ?? {};
    // Plus a minute to unlock and park, as the site's own estimate does (lib/listings/geo.ts).
    const bikeMinutes = Number.isFinite(route.duration) ? Math.max(2, Math.round(route.duration / 60 + 1)) : null;
    const km = Number.isFinite(route.distance) ? Math.round(route.distance / 100) / 10 : null;
    return {
      transit: fastest ? fastest[0] : null,
      transfers: fastest ? fastest[1] : null,
      options,
      bike: bikeMinutes,
      km,
    };
  });
}
