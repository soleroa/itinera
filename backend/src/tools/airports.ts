/**
 * Airports (IATA codes) of the cities travelers most often pick abroad, keyed by lowercase,
 * accent-free city name in English and the local/Spanish spelling.
 *
 * fli-js searches airports by name, which confuses namesakes ("Athens" finds Athens, Georgia;
 * "Naples" finds Naples, Florida; "Venice" finds Venice, Florida), so these are resolved by hand.
 * Cities without an airport list the closest big one. Anything not listed falls back to the search.
 */
const ROME = ['FCO', 'CIA'];
const MILAN = ['MXP', 'LIN', 'BGY'];
const LONDON = ['LHR', 'LGW', 'STN', 'LTN', 'LCY'];
const PARIS = ['CDG', 'ORY'];
const NEW_YORK = ['JFK', 'EWR', 'LGA'];
const TOKYO = ['HND', 'NRT'];
const OSAKA = ['KIX', 'ITM'];
const ISTANBUL = ['IST', 'SAW'];
const BANGKOK = ['BKK', 'DMK'];
const SAO_PAULO = ['GRU', 'CGH'];
const RIO = ['GIG', 'SDU'];
const MEXICO_CITY = ['MEX'];
const CANCUN = ['CUN'];

export const INTERNATIONAL_AIRPORTS: Record<string, string[]> = {
  // Italy
  rome: ROME, roma: ROME, florence: ['FLR'], florencia: ['FLR'], firenze: ['FLR'],
  venice: ['VCE'], venecia: ['VCE'], venezia: ['VCE'], milan: MILAN, milano: MILAN,
  naples: ['NAP'], napoles: ['NAP'], napoli: ['NAP'], bologna: ['BLQ'], verona: ['VRN'],
  turin: ['TRN'], torino: ['TRN'],
  // Spain and Portugal
  madrid: ['MAD'], barcelona: ['BCN'], seville: ['SVQ'], sevilla: ['SVQ'], valencia: ['VLC'],
  granada: ['GRX'], malaga: ['AGP'], bilbao: ['BIO'],
  lisbon: ['LIS'], lisboa: ['LIS'], porto: ['OPO'], oporto: ['OPO'], faro: ['FAO'], coimbra: ['OPO'],
  // France, Germany, UK, Benelux, Alps
  paris: PARIS, nice: ['NCE'], niza: ['NCE'], lyon: ['LYS'], marseille: ['MRS'], marsella: ['MRS'],
  bordeaux: ['BOD'], burdeos: ['BOD'], strasbourg: ['SXB'], estrasburgo: ['SXB'],
  berlin: ['BER'], munich: ['MUC'], hamburg: ['HAM'], hamburgo: ['HAM'], cologne: ['CGN'],
  colonia: ['CGN'], frankfurt: ['FRA'], francfort: ['FRA'],
  london: LONDON, londres: LONDON, edinburgh: ['EDI'], edimburgo: ['EDI'], manchester: ['MAN'],
  bath: ['BRS'], liverpool: ['LPL'],
  amsterdam: ['AMS'], rotterdam: ['RTM'], utrecht: ['AMS'], 'the hague': ['AMS'],
  zurich: ['ZRH'], geneva: ['GVA'], ginebra: ['GVA'], lucerne: ['ZRH'], interlaken: ['ZRH'],
  vienna: ['VIE'], viena: ['VIE'], salzburg: ['SZG'], innsbruck: ['INN'],
  // Southeast Europe, Turkey, Egypt
  athens: ['ATH'], atenas: ['ATH'], santorini: ['JTR'], thessaloniki: ['SKG'], heraklion: ['HER'],
  dubrovnik: ['DBV'], split: ['SPU'], zagreb: ['ZAG'],
  istanbul: ISTANBUL, estambul: ISTANBUL, cappadocia: ['NAV', 'ASR'], capadocia: ['NAV', 'ASR'],
  antalya: ['AYT'], izmir: ['ADB'],
  cairo: ['CAI'], 'el cairo': ['CAI'], luxor: ['LXR'], aswan: ['ASW'], hurghada: ['HRG'],
  // Asia
  tokyo: TOKYO, tokio: TOKYO, kyoto: OSAKA, osaka: OSAKA, nara: OSAKA, hiroshima: ['HIJ'],
  sapporo: ['CTS'],
  bangkok: BANGKOK, 'chiang mai': ['CNX'], phuket: ['HKT'], krabi: ['KBV'],
  // North America and the Caribbean
  'new york': NEW_YORK, 'nueva york': NEW_YORK, miami: ['MIA'], 'los angeles': ['LAX'],
  orlando: ['MCO'], toronto: ['YYZ'], vancouver: ['YVR'], montreal: ['YUL'], 'quebec city': ['YQB'],
  'mexico city': MEXICO_CITY, 'ciudad de mexico': MEXICO_CITY, cdmx: MEXICO_CITY,
  cancun: CANCUN, 'playa del carmen': CANCUN, oaxaca: ['OAX'],
  havana: ['HAV'], 'la habana': ['HAV'], varadero: ['VRA'], trinidad: ['HAV'],
  'san jose': ['SJO'], 'la fortuna': ['SJO'], 'manuel antonio': ['SJO'],
  // Islands and small countries that are a destination on their own (see single-destinations.ts in the frontend)
  aruba: ['AUA'],
  curacao: ['CUR'], curazao: ['CUR'],
  bonaire: ['BON'],
  barbados: ['BGI'],
  jamaica: ['MBJ', 'KIN'],
  bahamas: ['NAS'], 'the bahamas': ['NAS'],
  'puerto rico': ['SJU'],
  'antigua and barbuda': ['ANU'], 'antigua y barbuda': ['ANU'],
  'saint lucia': ['UVF'], 'santa lucia': ['UVF'],
  'cayman islands': ['GCM'], 'islas caiman': ['GCM'],
  'turks and caicos islands': ['PLS'], 'islas turcas y caicos': ['PLS'],
  bermuda: ['BDA'], bermudas: ['BDA'],
  maldives: ['MLE'], maldivas: ['MLE'],
  mauritius: ['MRU'], mauricio: ['MRU'],
  seychelles: ['SEZ'],
  iceland: ['KEF'], islandia: ['KEF'],
  malta: ['MLA'],
  cyprus: ['LCA', 'PFO'], chipre: ['LCA', 'PFO'],
  singapore: ['SIN'], singapur: ['SIN'],
  'hong kong': ['HKG'],
  bali: ['DPS'],
  'punta cana': ['PUJ'], 'santo domingo': ['SDQ'],
  // South America (outside Argentina)
  'rio de janeiro': RIO, florianopolis: ['FLN'], salvador: ['SSA'], 'sao paulo': SAO_PAULO,
  santiago: ['SCL'], valparaiso: ['SCL'], 'san pedro de atacama': ['CJC'], 'puerto varas': ['PMC'],
  montevideo: ['MVD'], 'punta del este': ['PDP'], 'colonia del sacramento': ['MVD'],
  lima: ['LIM'], cusco: ['CUZ'], arequipa: ['AQP'],
  bogota: ['BOG'], medellin: ['MDE'], cartagena: ['CTG'],
  quito: ['UIO'], guayaquil: ['GYE'], cuenca: ['CUE'],
  'la paz': ['LPB'], uyuni: ['UYU'], sucre: ['SRE'],
};

/**
 * searchAirports does not disambiguate countries ("Santa Fe" returns the New Mexico one),
 * so the most searched Argentine cities are resolved here first.
 */
export const ARGENTINE_AIRPORTS: Record<string, string[]> = {
  'santa fe': ['SFN'],
  rosario: ['ROS'],
  cordoba: ['COR'],
  mendoza: ['MDZ'],
  tucuman: ['TUC'],
  salta: ['SLA'],
  jujuy: ['JUJ'],
  neuquen: ['NQN'],
  bariloche: ['BRC'],
  'san carlos de bariloche': ['BRC'],
  ushuaia: ['USH'],
  'el calafate': ['FTE'],
  iguazu: ['IGR'],
  'puerto iguazu': ['IGR'],
  'mar del plata': ['MDQ'],
  parana: ['PRA'],
  corrientes: ['CNQ'],
  posadas: ['PSS'],
  resistencia: ['RES'],
  'comodoro rivadavia': ['CRD'],
  trelew: ['REL'],
  'puerto madryn': ['PMY'],
  'san juan': ['UAQ'],
  'san luis': ['LUQ'],
  'santiago del estero': ['SDE'],
};

/**
 * Cities whose name is shared by cities in different countries, with the airports of each. When
 * the place comes qualified ("Córdoba, Spain", which is what the suggestions box sends for these)
 * the country picks the row; a country not listed here falls back to the airport search rather than
 * guessing. Unqualified, the first country listed wins ("Córdoba" is the Argentine one).
 */
const AMBIGUOUS_AIRPORTS: Record<string, Record<string, string[]>> = {
  cordoba: { argentina: ['COR'], spain: ['ODB'] },
  athens: { greece: ['ATH'], 'united states': ['AHN'] },
  venice: { italy: ['VCE'], 'united states': ['VNC'] },
  naples: { italy: ['NAP'], 'united states': ['APF'] },
  florence: { italy: ['FLR'], 'united states': ['FLO'] },
  valencia: { spain: ['VLC'], venezuela: ['VLN'] },
  santiago: { chile: ['SCL'], spain: ['SCQ'] },
  'san jose': { 'costa rica': ['SJO'], 'united states': ['SJC'] },
  cartagena: { colombia: ['CTG'], spain: ['RMU'] },
  'la paz': { bolivia: ['LPB'], mexico: ['LAP'] },
  'san juan': { argentina: ['UAQ'], 'puerto rico': ['SJU'] },
  'santa fe': { argentina: ['SFN'], 'united states': ['SAF'] },
  trinidad: { cuba: ['HAV'], bolivia: ['TDD'] },
};

const COUNTRY_ALIASES: Record<string, string> = {
  usa: 'united states',
  us: 'united states',
  'united states of america': 'united states',
  espana: 'spain',
  italia: 'italy',
  grecia: 'greece',
  'estados unidos': 'united states',
};

const plain = (text: string) =>
  text
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase();

/** "Córdoba, Spain" → city "cordoba", country "spain"; no comma means no country. */
export function splitPlace(place: string): { city: string; country: string | null } {
  const at = place.lastIndexOf(',');
  if (at < 0) return { city: plain(place), country: null };
  const country = plain(place.slice(at + 1));
  return { city: plain(place.slice(0, at)), country: COUNTRY_ALIASES[country] ?? country };
}

/** Whether another city of the same name exists elsewhere, so the country is needed to tell them apart. */
export function isAmbiguousCity(name: string): boolean {
  return plain(name) in AMBIGUOUS_AIRPORTS;
}

/** "Córdoba" + "Andalusia, Spain" → "Córdoba, Spain"; other cities keep their plain name. */
export function qualifyCity(name: string, detail: string): string {
  const country = detail.split(',').pop()?.trim();
  return isAmbiguousCity(name) && country ? `${name}, ${country}` : name;
}

/** The airports we know for a city (optionally qualified with its country), or null to search for them. */
export function resolveKnownAirports(place: string): string[] | null {
  const { city, country } = splitPlace(place);
  const ambiguous = AMBIGUOUS_AIRPORTS[city];
  if (ambiguous && country) return ambiguous[country] ?? null;
  return ARGENTINE_AIRPORTS[city] ?? INTERNATIONAL_AIRPORTS[city] ?? null;
}
