/**
 * Argentina's holidays that fall on the same date every year, with their weekday computed here: a
 * model is unreliable at calendars. Movable ones (carnival, Easter, bridge days) are not listed.
 */
const FIXED = [
  ['01-01', 'Año Nuevo'],
  ['03-24', 'Día de la Memoria'],
  ['04-02', 'Malvinas'],
  ['05-01', 'Día del Trabajador'],
  ['05-25', 'Revolución de Mayo'],
  ['06-20', 'Día de la Bandera'],
  ['07-09', 'Independencia'],
  ['12-08', 'Inmaculada Concepción'],
  ['12-25', 'Navidad'],
];

/** Days from the holiday to the start and end of its long weekend, by weekday (0 is Sunday). */
const AROUND: Array<[number, number]> = [
  [-2, 1],
  [-3, 0],
  [-4, 0],
  [-1, 4],
  [-1, 3],
  [-1, 2],
  [-1, 2],
];

/** When to leave and come back to make the most of a holiday. */
export function holidayTrip(holiday: string): { departure: string; returnDate: string } {
  const [before, after] = AROUND[new Date(`${holiday}T00:00:00Z`).getUTCDay()];
  const shift = (days: number) =>
    new Date(Date.parse(`${holiday}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);
  return { departure: shift(before), returnDate: shift(after) };
}

/** The next occurrence of each, soonest first: "2027-07-09 Friday (Independencia)". */
export function upcomingHolidays(today: string): string[] {
  const year = Number(today.slice(0, 4));
  return FIXED.map(([day, name]) => {
    const date = `${`${year}-${day}` > today ? year : year + 1}-${day}`;
    const weekday = new Date(`${date}T00:00:00Z`).toLocaleDateString('en-US', { weekday: 'long', timeZone: 'UTC' });
    return `${date} ${weekday} (${name})`;
  }).sort();
}
