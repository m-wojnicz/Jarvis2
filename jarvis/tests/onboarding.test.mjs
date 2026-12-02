import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applicantRestrictions, internationalsRule, listingEligibility } from '../lib/server/listing-eligibility.ts';
import { EMPTY_FILTERS, countActiveFilters, passesFilters } from '../lib/listings/query.ts';
import { publicListingData } from '../core/public-data.mjs';

const rule = (body, facts = {}) => internationalsRule({ body, ...facts });

test('reads Dutch-speakers-only ads in English and Dutch', () => {
  for (const body of [
    'Lovely room in a student house. Dutch speakers only!',
    'Only Dutch speaking students please.',
    'Sorry, no internationals.',
    'International students are not allowed by the landlord.',
    'Wij zoeken een Nederlandstalige huisgenoot.',
    'Alleen Nederlandstalige studenten.',
    'Geen internationals.',
    'Je moet Nederlands spreken om hier te wonen.',
    'You must speak Dutch.',
  ]) assert.equal(rule(body), 'no', body);
});

test('reads welcoming ads and stays unknown when the ad says nothing', () => {
  assert.equal(rule('Internationals are very welcome!'), 'yes');
  assert.equal(rule('An English-speaking house in the centre.'), 'yes');
  assert.equal(rule('Open to internationals and Dutch students alike.'), 'yes');
  assert.equal(rule('Bright room, 14 m², bike shed, close to the station.'), 'unknown');
  assert.equal(rule('Wij spreken Nederlands en Engels in huis.'), 'unknown');
  // Real ads from the feed that mention Dutch or internationals without excluding anyone.
  assert.equal(rule('Direct offer kamers worden alleen verhuurd aan Nederlandse en internationale voltijdstudenten en stagiairs.'), 'unknown');
  assert.equal(rule("Campus Plaza, met 440 studio's voor (internationale) studenten."), 'unknown');
  assert.equal(rule('The landlord also offers international meals upon request.'), 'unknown');
  assert.equal(rule('Alleen Nederlandse en internationale studenten.'), 'unknown');
  // A stated exclusion wins over a welcome elsewhere.
  assert.equal(rule('No internationals welcome.'), 'no');
});

test('uses the collector facts when the text is silent', () => {
  assert.equal(rule('', { languages_required: ['Dutch'] }), 'no');
  assert.equal(rule('', { languages_required: ['English'] }), 'unknown');
  assert.equal(rule('', { international_excluded: true }), 'no');
});

test('eligibility and restrictions carry the rule, and the filter hides Dutch-only homes', () => {
  const facts = { body: 'Room in a nice house. Dutch speakers only.' };
  assert.equal(listingEligibility(facts).internationals, 'no');
  assert.ok(applicantRestrictions(facts).includes('Dutch speakers only'));

  const view = (internationals) => ({
    listing: { kind: 'room', sizeM2: 20, furnishing: 'furnished', registration: 'yes', costs: { billsIncluded: true },
      eligibility: { tenants: { bsc: 'unknown', msc: 'unknown', phd: 'unknown', professional: 'unknown' }, couples: 'unknown', pets: 'unknown', internationals, basis: 'text' } },
    scores: { overall: { value: 8 }, trust: { value: 8 }, safety: { value: 8 }, surroundings: { value: 8 } },
    travel: { bike: 5, walk: 10, transit: 8 }, nearby: { supermarket: 3, gym: 5 }, toConfirm: 0,
  });
  const international = { ...EMPTY_FILTERS, nonDutch: true };
  assert.equal(passesFilters(view('no'), international), false);
  assert.equal(passesFilters(view('unknown'), international), true);
  assert.equal(passesFilters(view(undefined), international), true);
  assert.equal(passesFilters(view('no'), EMPTY_FILTERS), true);
  assert.equal(countActiveFilters(international), 1);
  // Filters saved before the field existed still count cleanly.
  const { nonDutch, ...legacy } = EMPTY_FILTERS;
  assert.equal(nonDutch, false);
  assert.equal(countActiveFilters(legacy), 0);
});

test('public listing data keeps the language facts', () => {
  const data = publicListingData({ id: 'x', title: 'Room', languages_required: ['Dutch'], international_excluded: true });
  assert.deepEqual(data.languages_required, ['Dutch']);
  assert.equal(data.international_excluded, true);
});
