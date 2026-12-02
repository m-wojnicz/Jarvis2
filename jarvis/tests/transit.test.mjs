import assert from 'node:assert/strict';
import { test } from 'node:test';
import { campusMatrix, paretoOptions, sampleArrivals, transitousConfig } from '../core/transitous.mjs';
import { createTravelService, mergeTransitous, transitCampuses, travelDisplay } from '../core/travel.mjs';
import { publicTravelData } from '../core/public-data.mjs';
import { EMPTY_FILTERS, countActiveFilters, passesFilters, sortViews, transitMinutes } from '../lib/listings/query.ts';
import { estimateTransitMinutes } from '../lib/listings/geo.ts';
import { estimateTransitMinutes as collectorEstimate } from '../core/university-travel.mjs';

test('keeps only useful transit options: faster ones may cost a transfer', () => {
  assert.deepEqual(paretoOptions([
    { duration: 2100, transfers: 1 }, { duration: 1500, transfers: 0 }, { duration: 1440, transfers: 2 },
    { duration: 1800, transfers: 1 }, { duration: -5, transfers: 0 },
  ]), [[25, 0], [24, 2]]);
  assert.deepEqual(paretoOptions([]), []);
});

test('samples next Tuesday at 08:50 and 09:00 Amsterdam time, winter and summer', () => {
  // Wednesday 2 Dec 2026 → Tuesday 8 Dec, CET (UTC+1).
  assert.deepEqual(sampleArrivals(Date.parse('2026-12-02T15:00:00Z')), ['2026-12-08T07:50:00.000Z', '2026-12-08T08:00:00.000Z']);
  // A Tuesday asks for the next one; summer is CEST (UTC+2).
  assert.deepEqual(sampleArrivals(Date.parse('2027-06-01T10:00:00Z')), ['2027-06-08T06:50:00.000Z', '2027-06-08T07:00:00.000Z']);
});

test('needs a contact URL before it may call Transitous', () => {
  assert.equal(transitousConfig({}), null);
  assert.equal(transitousConfig({ HOUSEWATCH_SITE_URL: 'https://example.org', HOUSEWATCH_TRANSITOUS: '0' }), null);
  assert.match(transitousConfig({ HOUSEWATCH_SITE_URL: 'https://example.org' }).userAgent, /^Housewatch\/[\d.]+ \(\+https:\/\/example\.org\)$/);
});

/** A fake Transitous: every home is 10 min + 1 min per 100 m from campus by transit, with one transfer. */
function fakeTransitous(log = []) {
  return async (url, init) => {
    log.push({ path: url.pathname, ua: init.headers['user-agent'], many: url.searchParams.get('many').split(',').length });
    const many = url.searchParams.get('many').split(',');
    if (url.pathname === '/api/v1/one-to-many') {
      return new Response(JSON.stringify(many.map((_, i) => ({ duration: 600 + i * 60, distance: 2500 + i * 250 }))));
    }
    const late = url.searchParams.get('time').endsWith('08:00:00.000Z');
    return new Response(JSON.stringify({
      street_durations: many.map(() => ({})),
      transit_durations: many.map((_, i) => i === 2 ? [] : [{ duration: (late ? 1500 : 1380) + i * 60, transfers: 0 }, { duration: 1200 + i * 60, transfers: 1 }]),
    }));
  };
}

test('one campus, many homes: transit options, bike time and distance per home', async () => {
  const homes = [{ lat: 52.01, lon: 4.35 }, { lat: 52.0, lon: 4.36 }, { lat: 51.99, lon: 4.34 }];
  const rows = await campusMatrix(fakeTransitous(), { userAgent: 'test' }, { lat: 52.002, lon: 4.373 }, homes,
    ['2026-12-08T07:50:00.000Z', '2026-12-08T08:00:00.000Z']);
  assert.deepEqual(rows[0], { transit: 20, transfers: 1, options: [[23, 0], [20, 1]], bike: 11, km: 2.5 });
  // No connection at either arrival time: transit is null, cycling still known.
  assert.deepEqual(rows[2], { transit: null, transfers: null, options: [], bike: 13, km: 3 });
});

function memoryDb(listings) {
  const config = new Map();
  return {
    config,
    async getConfig(key, fallback) { return config.has(key) ? structuredClone(config.get(key)) : fallback; },
    async setConfig(key, value) { config.set(key, structuredClone(value)); },
    async getListing(id) { return listings.find((l) => l.id === id) ?? null; },
  };
}
const home = (id, lat, lng) => ({ id, city: 'Delft', title: `Room ${id}`, location: { lat, lng, precision: 'postcode' } });

test('the pass batches homes per campus, stores the times, and the feed shows them', async () => {
  const listings = [home('a', 52.0104, 4.3551), home('b', 51.9889, 4.3457), home('c', 52.0067, 4.3566)];
  const db = memoryDb(listings);
  const log = [];
  let clock = Date.parse('2026-12-02T15:00:00Z');
  const service = createTravelService(db, {
    fetcher: fakeTransitous(log), transitous: { userAgent: 'Housewatch/test (+https://example.org)', daily: 500 },
    transitousPace: 0, now: () => clock,
  });
  const result = await service.transitPass(listings);
  assert.equal(result.transitous, 'done');
  // One batch per campus whose student city lists these homes; three requests each.
  const campuses = transitCampuses({ lat: 52.0104, lon: 4.3551 }).length;
  assert.ok(campuses >= 3, `expected the Delft campuses and neighbours, got ${campuses}`);
  assert.equal(log.length, campuses * 3);
  assert.ok(log.every((r) => r.many === 3 && r.ua.startsWith('Housewatch/')));

  const record = db.config.get('travel.listing.a');
  const display = travelDisplay(listings[0], publicTravelData(record), { now: () => clock });
  assert.deepEqual(
    { transit: display.travelTimes.tud.transit, transfers: display.travelTimes.tud.transfers, bike: display.travelTimes.tud.bike },
    { transit: 20, transfers: 1, bike: 11 },
  );
  assert.equal(display.travelTimes.tud.transitSource, 'timetable');

  // Within the interval nothing is asked again; a week later every home is refreshed.
  assert.equal((await service.transitPass(listings)).transitous, 'waiting');
  clock += 3 * 3600_000;
  assert.equal((await service.transitPass(listings)).transitRequests ?? 0, 0);
  clock += 8 * 86_400_000;
  assert.equal((await service.transitPass(listings)).transitRequests, campuses * 3);
});

test('the daily cap stops the pass; Transitous times survive a street re-route', async () => {
  const listings = [home('a', 52.0104, 4.3551)];
  const db = memoryDb(listings);
  const service = createTravelService(db, {
    fetcher: fakeTransitous(), transitous: { userAgent: 'Housewatch/test (+https://example.org)', daily: 4 }, transitousPace: 0,
    now: () => Date.parse('2026-12-02T15:00:00Z'),
  });
  const result = await service.transitPass(listings);
  assert.equal(result.transitous, 'daily cap');
  assert.equal(result.transitRequests, 3);

  const record = db.config.get('travel.listing.a');
  const merged = mergeTransitous({ tud: { walk: 30, bike: 8, transit: null, km: 2.1, approximate: true, source: 'routed' } }, record);
  // The street router's own walk/bike win; transit comes from the timetable.
  const first = Object.keys(record.transitous.byCampus)[0];
  assert.equal(merged[first].transitSource, 'timetable');
  if (first === 'tud') assert.deepEqual([merged.tud.walk, merged.tud.bike, merged.tud.transit], [30, 8, 20]);
});

test('the site estimates public transport like the collector until the timetable route is in', () => {
  for (const km of [0.5, 1.2, 3, 8, 12, 40]) assert.equal(estimateTransitMinutes(km), collectorEstimate(km), `${km} km`);
  assert.equal(estimateTransitMinutes(1), null);
});

/** Minimal views: the fields the filters and sort read. */
const view = (id, travel, extra = {}) => ({
  listing: { id, kind: 'room', listedAt: '2026-12-01T00:00:00Z', sizeM2: 15, flags: [], features: [], restrictions: [],
    location: { street: '', neighbourhood: '' }, title: '', description: '', eligibility: {}, ...extra },
  total: 600, totalComplete: true, status: 'match', toConfirm: 0,
  travel: { km: 3, walk: 40, bike: 12, approximate: false, ...travel },
  nearby: { supermarket: 5, gym: 5 }, scores: { overall: { value: 7 }, trust: { value: 7 }, safety: { value: 7 }, surroundings: { value: 7 } },
  checks: [],
});

test('fewer changes: the fastest trip within the limit, estimates kept', () => {
  const quickWithChange = view('a', { transit: 20, transfers: 1, transitOptions: [[31, 0], [20, 1]] });
  const directOnly = view('b', { transit: 24, transfers: 0, transitOptions: [[24, 0]] });
  const twoChanges = view('c', { transit: 18, transfers: 2, transitOptions: [[18, 2]] });
  const estimated = view('d', { transit: 22, transitEstimated: true });
  const none = view('e', { transit: null, transfers: null, transitOptions: [] });
  assert.equal(transitMinutes(quickWithChange.travel, 0), 31);
  assert.equal(transitMinutes(quickWithChange.travel, 1), 20);
  assert.equal(transitMinutes(twoChanges.travel, 1), null);

  const keep = (f) => [quickWithChange, directOnly, twoChanges, estimated, none]
    .filter((v) => passesFilters(v, { ...EMPTY_FILTERS, commuteMode: 'transit', ...f })).map((v) => v.listing.id).join('');
  assert.equal(keep({ maxCommute: 25 }), 'abcd');
  assert.equal(keep({ maxCommute: 25, maxTransfers: 0 }), 'bd');
  assert.equal(keep({ maxTransfers: 1 }), 'abd');
  // The limit only counts while you travel by public transport.
  assert.equal(countActiveFilters({ ...EMPTY_FILTERS, commuteMode: 'transit', maxTransfers: 0 }), 1);
  assert.equal(countActiveFilters({ ...EMPTY_FILTERS, commuteMode: 'bike', maxTransfers: 0 }), 0);
  assert.equal([quickWithChange, directOnly].filter((v) => passesFilters(v, { ...EMPTY_FILTERS, commuteMode: 'bike', maxTransfers: 0 })).length, 2);

  // Quickest first; no connection last; a tie goes to fewer changes.
  const tie = view('f', { transit: 20, transfers: 0, transitOptions: [[20, 0]] });
  assert.deepEqual(sortViews([none, twoChanges, directOnly, quickWithChange, tie], 'transit').map((v) => v.listing.id), ['c', 'f', 'a', 'b', 'e']);
});
