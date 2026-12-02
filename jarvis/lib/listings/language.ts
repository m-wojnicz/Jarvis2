/**
 * Which language an ad is written in, from how often each language's most common little words
 * appear. Rough on purpose: it only needs to tell a Dutch ad from an English one. Bilingual ads
 * (a Dutch and an English version) and very short texts come out as null, so they are never
 * hidden for being "Dutch".
 */

const DUTCH = new Set([
  "de", "het", "een", "en", "van", "je", "jij", "wij", "we", "voor", "met", "zijn", "wordt", "niet", "ook",
  "bij", "naar", "uit", "deze", "dit", "dat", "die", "er", "op", "aan", "als", "maar", "nog", "wel", "kamer",
  "huur", "maand", "inclusief", "beschikbaar", "woning", "huisgenoot", "zoeken", "zoek", "gezellige", "ons",
  "onze", "jouw", "heb", "hebben", "kan", "kunt", "vanaf", "tot", "per", "ik", "zich", "geen",
]);

const ENGLISH = new Set([
  "the", "a", "and", "of", "you", "your", "for", "with", "this", "that", "are", "room", "rent", "month",
  "available", "including", "apartment", "will", "from", "be", "it", "our", "we're", "has", "have", "can",
  "looking", "house", "located", "near", "minutes", "kitchen", "bathroom", "shared", "students", "please",
]);

export type AdLanguage = "nl" | "en";

/** Lines the collector writes itself (core/discovery*.mjs), in English whatever the ad's language. */
const COLLECTOR_LINE = /^\s*(?:Advertised (?:monthly rent|search price)\b.*|Available from \S+\s*|Only a public index summary has been checked\.?\s*)$/i;

export function adLanguage(text: string | null | undefined): AdLanguage | null {
  if (!text) return null;
  let nl = 0;
  let en = 0;
  const own = text.split(/\r?\n/).filter((line) => !COLLECTOR_LINE.test(line)).join("\n");
  for (const word of own.toLowerCase().match(/[a-zÀ-ɏ']+/g) ?? []) {
    if (DUTCH.has(word)) nl += 1;
    else if (ENGLISH.has(word)) en += 1;
  }
  if (nl >= 6 && nl > en * 2) return "nl";
  if (en >= 6 && en > nl * 2) return "en";
  return null;
}
