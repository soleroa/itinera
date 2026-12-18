import type { ChatTurn } from '../chat.service';

/** What the chat should do with a message: what it searches, not how it words the answer. */
export interface Expected {
  /** It must answer without searching (greetings, missing or impossible requests). */
  noSearch?: true;
  /** A single-destination flight search rather than a comparison. */
  flightsOnly?: true;
  origin?: string;
  travelers?: number;
  nights?: number;
  /** Every search leaves in this month (YYYY-MM). */
  month?: string;
  departure?: string;
  returnDate?: string;
  /** Total budget on the results, in USD. */
  budget?: number;
  /** Airport codes that must, and must not, be searched. */
  includes?: string[];
  excludes?: string[];
}

export interface EvalCase {
  name: string;
  turns: ChatTurn[];
  expected: Expected;
}

/** The day every case is run on, so relative dates have one right answer. */
export const TODAY = '2026-12-18';

const say = (name: string, content: string, expected: Expected): EvalCase => ({
  name,
  turns: [{ role: 'user', content }],
  expected,
});

/** A conversation where Europe was already compared, to check follow-ups. */
const after = (name: string, content: string, expected: Expected): EvalCase => ({
  name,
  turns: [
    { role: 'user', content: 'lo más barato de Europa en marzo, desde Buenos Aires, 10 noches, voy sola' },
    {
      role: 'assistant',
      content: 'Lisboa es la más barata de las que busqué, saliendo el 15 de marzo.',
      memo: '{"travelers":1,"nights":10,"cheapestFirstUsdAllTravelers":[{"city":"Lisbon","flights":1014,"departure":"2027-03-15"},{"city":"Frankfurt","flights":1035,"departure":"2027-03-15"}],"datesTried":"2027-03-15 for all"}',
    },
    { role: 'user', content },
  ],
  expected,
});

export const CASES: EvalCase[] = [
  say('europe-nothing-else', 'quiero ir al lugar mas barato de europa en marzo', {
    origin: 'Buenos Aires', travelers: 1, nights: 7, month: '2027-03', includes: ['MAD', 'LIS'], excludes: ['BRC'],
  }),
  say('europe-everything', 'lo más barato de europa en marzo desde buenos aires, 10 noches, voy sola', {
    origin: 'Buenos Aires', travelers: 1, nights: 10, month: '2027-03', includes: ['MAD', 'LIS'],
  }),
  say('holiday-and-budget', 'Quiero ir a algún lado en Julio, que tome el feriado del 9 de julio. Dos personas y gastar maximo 1500 dolares en vuelos y estadía', {
    travelers: 2, departure: '2027-07-08', returnDate: '2027-07-11', budget: 1500, includes: ['BRC', 'MVD'], excludes: ['MAD'],
  }),
  say('holiday-tuesday', 'escapada para el feriado del 25 de mayo, somos dos', {
    travelers: 2, departure: '2027-05-21', returnDate: '2027-05-25',
  }),
  say('beach-february', 'quiero playa en febrero, somos dos, hasta 2500 dolares', {
    travelers: 2, nights: 7, month: '2027-02', budget: 2500, includes: ['MDQ', 'FLN', 'CUN'],
  }),
  say('snow-july', 'quiero nieve en julio', { month: '2027-07', includes: ['BRC', 'USH'], excludes: ['CUN', 'MDQ'] }),
  say('beach-only-argentina', 'playa en argentina en enero', { month: '2027-01', includes: ['MDQ'], excludes: ['FLN', 'CUN'] }),
  say('beach-out-of-season', 'quiero playa en argentina en julio', { noSearch: true }),
  say('caribbean', 'playa en el caribe en julio para dos', {
    travelers: 2, month: '2027-07', includes: ['CUN', 'PUJ'], excludes: ['FLN', 'MDQ'],
  }),
  say('one-destination', 'vuelos a Madrid del 10 al 20 de marzo para dos', {
    flightsOnly: true, origin: 'Buenos Aires', travelers: 2, departure: '2027-03-10', returnDate: '2027-03-20',
  }),
  say('other-origin', 'desde Córdoba, lo más barato de Brasil en abril', {
    origin: 'Córdoba', month: '2027-04', excludes: ['MAD', 'BRC'],
  }),
  say('family-in-country', 'somos 4, queremos una semana en mayo en algún lugar de argentina', {
    travelers: 4, nights: 7, month: '2027-05', includes: ['BRC', 'MDZ'], excludes: ['MVD', 'MAD'],
  }),
  say('days-said', '10 días en europa en septiembre', { nights: 10, month: '2027-09', includes: ['MAD'] }),
  say('english', 'a cheap city in Europe in October for two, flying from Buenos Aires', {
    travelers: 2, month: '2027-10', includes: ['MAD'],
  }),
  say('next-month', 'algo barato en europa en enero', { month: '2027-01' }),
  say('budget-only', 'tengo 2000 dolares, sorprendeme', { month: '2027-01', budget: 2000 }),
  say('greeting', 'hola, qué podés hacer?', { noSearch: true }),
  say('booking', 'reservame el hotel que me mostraste', { noSearch: true }),
  after('follow-up-nights', 'la misma búsqueda pero con 5 noches', { nights: 5, month: '2027-03', travelers: 1 }),
  after('follow-up-travelers', '¿y si somos dos?', { travelers: 2, nights: 10, month: '2027-03' }),
];
