/**
 * Islands and small countries that are a trip destination on their own: Google Places calls them a
 * country or region, but there is no city to pick first. The backend knows the airport of each one
 * (`backend/src/tools/airports.ts`), so keep both lists in step.
 */
const SINGLE = new Set([
  'aruba',
  'curacao',
  'curazao',
  'bonaire',
  'barbados',
  'jamaica',
  'bahamas',
  'the bahamas',
  'puerto rico',
  'antigua and barbuda',
  'antigua y barbuda',
  'saint lucia',
  'santa lucia',
  'cayman islands',
  'islas caiman',
  'turks and caicos islands',
  'islas turcas y caicos',
  'bermuda',
  'bermudas',
  'maldives',
  'maldivas',
  'mauritius',
  'mauricio',
  'seychelles',
  'iceland',
  'islandia',
  'malta',
  'cyprus',
  'chipre',
  'singapore',
  'singapur',
  'hong kong',
  'bali',
]);

export function isSingleDestination(place: string): boolean {
  return SINGLE.has(place.normalize('NFD').replace(/[\u0300-\u036f]/g, '').trim().toLowerCase());
}
