import assert from 'node:assert/strict';
import { test } from 'node:test';
import { applicantRestrictions, internationalsRule, listingEligibility } from '../lib/server/listing-eligibility.ts';
import { EMPTY_FILTERS, countActiveFilters, passesFilters } from '../lib/listings/query.ts';
import { publicListingData } from '../core/public-data.mjs';
import { adLanguage } from '../lib/listings/language.ts';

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
  // Real ads from the feed: Dutch-language student housing that rents to internationals too.
  assert.equal(rule('Direct offer kamers worden alleen verhuurd aan Nederlandse en internationale voltijdstudenten en stagiairs.'), 'yes');
  assert.equal(rule("Campus Plaza, met 440 studio's voor (internationale) studenten."), 'yes');
  assert.equal(rule('Alleen Nederlandse en internationale studenten.'), 'yes');
  // Mentions that say nothing about who can apply.
  assert.equal(rule('The landlord also offers international meals upon request.'), 'unknown');
  assert.equal(rule('Fully furnished, hd tv with international channels.'), 'unknown');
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

  const view = (internationals, language) => ({
    listing: { kind: 'room', language, sizeM2: 20, furnishing: 'furnished', registration: 'yes', costs: { billsIncluded: true },
      eligibility: { tenants: { bsc: 'unknown', msc: 'unknown', phd: 'unknown', professional: 'unknown' }, couples: 'unknown', pets: 'unknown', internationals, basis: 'text' } },
    scores: { overall: { value: 8 }, trust: { value: 8 }, safety: { value: 8 }, surroundings: { value: 8 } },
    travel: { bike: 5, walk: 10, transit: 8 }, nearby: { supermarket: 3, gym: 5 }, toConfirm: 0,
  });
  const international = { ...EMPTY_FILTERS, nonDutch: true };
  assert.equal(passesFilters(view('no'), international), false);
  assert.equal(passesFilters(view('unknown'), international), true);
  assert.equal(passesFilters(view(undefined), international), true);
  assert.equal(passesFilters(view('no'), EMPTY_FILTERS), true);
  // Written in Dutch: hidden for non-Dutch speakers unless the ad welcomes internationals.
  assert.equal(passesFilters(view(undefined, 'nl'), international), false);
  assert.equal(passesFilters(view('yes', 'nl'), international), true);
  assert.equal(passesFilters(view(undefined, 'en'), international), true);
  assert.equal(passesFilters(view(undefined, 'nl'), EMPTY_FILTERS), true);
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

test('tells Dutch ads from English ones, and leaves bilingual or short ones open', () => {
  // Real openings from the feed.
  assert.equal(adLanguage('Kamer vrij in Maison du Bison. Beste kamerzoekenden! Op de Montgomerylaan komt een 7m2 kamer vrij voor onbepaalde tijd. Met een grote GR en een mega badkamer zitten we hier op kruipafstand van de Jumbo.'), 'nl');
  assert.equal(adLanguage('Wij zijn op zoek naar een leuke tijdelijke huisgenoot voor ons scheve huis! De kamer is ongeveer 13m², kost 567 euro, is gemeubileerd en komt beschikbaar voor onderhuur.'), 'nl');
  assert.equal(adLanguage('Bright room in a shared apartment, available from March. The rent is 750 euro per month including bills, and you share the kitchen and bathroom with two students.'), 'en');
  const bilingual = 'Kamer vrij voor een gezellige huisgenoot, de huur is 600 per maand. Room available for a nice housemate, the rent is 600 per month and you share the kitchen.';
  assert.equal(adLanguage(bilingual), null);
  assert.equal(adLanguage('Studio, 25 m²'), null);
  // Only the collector's own English summary lines: the ad's language is unknown.
  assert.equal(adLanguage('Koningsplein, Delft\nDelft\nAdvertised monthly rent (including utilities): €500\nAvailable from 2026-08-27\nOnly a public index summary has been checked.'), null);
  // Summary lines don't outvote a Dutch ad underneath them.
  assert.equal(adLanguage('Callistoweg 514 Den Haag\nAdvertised search price: EUR 696.85\nBinckhorst City Park bestaat uit studio\'s voor jongeren. De woning is gelegen in een nieuw complex en wordt verhuurd met een tijdelijk contract voor de duur van vijf jaar.'), 'nl');
  assert.equal(adLanguage(''), null);
});
