import assert from 'node:assert/strict';
import { test } from 'node:test';
import { adVocabulary, applySmartQuery, parseSmartQuery } from '../lib/listings/smart-search.ts';
import { EMPTY_FILTERS, mentions } from '../lib/listings/query.ts';
import { UNIVERSITIES } from '../lib/universities.ts';

const ctx = { now: '2026-12-02T12:00:00+01:00', universities: UNIVERSITIES, vocabulary: new Set(['tanthof', 'canal', 'kitchen']) };
const parse = (text) => parseSmartQuery(text, ctx);

test('reads a full request: place, type, budget, date and bills', () => {
  const q = parse('studio near Erasmus under €900 from February, bills included');
  assert.equal(q.university, 'eur');
  assert.deepEqual(q.filters.kinds, ['studio']);
  assert.equal(q.budget, 900);
  assert.equal(q.moveIn, '2027-02-01');
  assert.equal(q.filters.billsIncludedOnly, true);
  assert.deepEqual(q.ignored, []);
});

test('reads prices in the ways people write them', () => {
  for (const [text, budget] of [
    ['max 1.2k', 1200], ['under 800', 800], ['€950', 950], ['700 a month', 700], ['650 euro per maand', 650],
    ['between 500 and 750 euros', 750], ['€800-1100', 1100], ['budget 1,100', 1100], ['up to 900 pm', 900],
  ]) assert.equal(parse(text).budget, budget, text);
  // Small numbers near "under" are not prices.
  assert.equal(parse('under 15 min').budget, undefined);
  assert.equal(parse('under 15 min').filters.maxCommute, 15);
});

test('dates resolve to the next time they come round, with stays and ranges', () => {
  assert.equal(parse('from 1 feb').moveIn, '2027-02-01');
  assert.equal(parse('starting september').moveIn, '2027-09-01');
  assert.equal(parse('asap').moveIn, '2026-12-02');
  assert.equal(parse('room for spring semester').moveIn, '2027-02-01');
  const range = parse('from 1 feb to 30 jun');
  assert.deepEqual([range.moveIn, range.moveOut], ['2027-02-01', '2027-06-30']);
  const stay = parse('for 6 months starting march');
  assert.deepEqual([stay.moveIn, stay.moveOut], ['2027-03-01', '2027-09-01']);
  assert.equal(parse('vanaf 1 maart').moveIn, '2027-03-01');
  // "may" the verb is not May the month.
  assert.equal(parse('i may need a room').moveIn, undefined);
  assert.equal(parse('from may').moveIn, '2027-05-01');
});

test('travel time, nearby shops and size', () => {
  const q = parse('15 min by bike to campus, 5 min walk to a supermarket, at least 20 m2');
  assert.equal(q.filters.commuteMode, 'bike');
  assert.equal(q.filters.maxCommute, 15);
  assert.equal(q.filters.maxSupermarketWalk, 5);
  assert.equal(q.filters.minSize, 20);
  assert.equal(parse('20 minutes by train').filters.commuteMode, 'transit');
  assert.equal(parse('walking distance to campus').filters.commuteMode, 'walk');
  assert.equal(parse('gym nearby').filters.maxGymWalk, 10);
});

test('who is applying', () => {
  const q = parse("I'm a phd student with my girlfriend and a cat, I don't speak Dutch");
  assert.equal(q.filters.tenant, 'phd');
  assert.equal(q.filters.couples, true);
  assert.equal(q.filters.pets, true);
  assert.equal(q.filters.nonDutch, true);
  assert.equal(parse('no pets').filters.pets, undefined);
});

test('universities by name, abbreviation, brand + city, or city', () => {
  assert.equal(parse('room close to university of amsterdam').university, 'uva');
  assert.equal(parse('near TU/e').university, 'tue');
  assert.equal(parse('fontys in tilburg').university, 'fontys-tilburg');
  assert.equal(parse('in den haag').university, 'hhs');
  assert.equal(parse('kamer in delft').university, 'tud');
  // "close to university of amsterdam" names the campus; it doesn't also set a commute limit.
  assert.equal(parse('room close to university of amsterdam').filters.maxCommute, undefined);
});

test('ad words become keywords; unknown words are named, not searched', () => {
  const q = parse('blorp room in tanthof with a balcony');
  assert.deepEqual(q.filters.keywords, ['balcony|balconies|balkon', 'tanthof']);
  assert.deepEqual(q.ignored, ['blorp']);
});

test('keywords match the start of words in the ad, in any listed spelling', () => {
  const listing = {
    title: 'Room in Oude Delft', description: 'Bright room with a balkon over the canal.', features: ['Shared kitchen'],
    restrictions: [], location: { street: 'Oude Delft', neighbourhood: 'Centrum' },
  };
  assert.equal(mentions(listing, 'balcony|balkon'), true);
  assert.equal(mentions(listing, 'canal'), true);
  assert.equal(mentions(listing, 'garden|tuin'), false);
  assert.equal(mentions(listing, 'anal'), false);
  assert.ok(adVocabulary([listing]).has('kitchen'));
});

test('a typed search replaces what you want and keeps who you are', () => {
  const current = {
    criteria: { university: 'tud', moveIn: '2027-01-01', moveInFlexDays: 7, moveOut: null, moveOutFlexDays: 30, budget: 500 },
    filters: { ...EMPTY_FILTERS, tenant: 'msc', nonDutch: true, minSize: 30, billsIncludedOnly: true },
  };
  const next = applySmartQuery(parse('cheapest studio in rotterdam'), current, EMPTY_FILTERS);
  assert.equal(next.criteria.university, 'eur');
  assert.equal(next.criteria.budget, null);
  assert.equal(next.criteria.moveIn, null);
  assert.deepEqual(next.filters.kinds, ['studio']);
  assert.equal(next.filters.tenant, 'msc');
  assert.equal(next.filters.nonDutch, true);
  assert.equal(next.filters.minSize, null);
  assert.equal(next.filters.billsIncludedOnly, false);
  assert.equal(next.sort, 'price-asc');
});

test('public transport: changes, quickest first, and "direct" that means "now"', () => {
  const direct = parse('20 min by train, direct only');
  assert.deepEqual([direct.filters.commuteMode, direct.filters.maxCommute, direct.filters.maxTransfers], ['transit', 20, 0]);
  assert.ok(direct.understood.some((u) => u.label === 'Direct trips only' && u.mode === 'transit'));
  assert.equal(parse('no transfers').filters.maxTransfers, 0);
  assert.equal(parse('zonder overstappen').filters.maxTransfers, 0);
  assert.equal(parse('max 1 change').filters.maxTransfers, 1);
  assert.equal(parse('at most one transfer to campus').filters.maxTransfers, 1);
  // "direct beschikbaar" is "available now", not a transit preference.
  assert.equal(parse('kamer direct beschikbaar').filters.maxTransfers, undefined);
  const quick = parse('quickest by public transport');
  assert.deepEqual([quick.sort, quick.filters.commuteMode], ['transit', 'transit']);
  assert.equal(parse('shortest commute').sort, 'closest');
  assert.deepEqual(parse('direct only').ignored, []);
});
