import { z } from 'zod';

/**
 * What the model returns for a free-text trip request. Every field it cannot read from the text is
 * null: the form is prefilled with what was understood and the traveler completes the rest.
 */
// Plain `z.number()`: `.int()` makes the SDK append a noisy min/max note to the schema; whole numbers are
// enforced in sanitize.ts instead.
export const ParsedTripSchema = z.object({
  scope: z.enum(['full', 'flights', 'stays']),
  origin: z.string().nullable(),
  stops: z.array(z.object({ city: z.string(), nights: z.number().nullable() })),
  departure: z.string().nullable(),
  returnDate: z.string().nullable(),
  travelers: z.number().nullable(),
  maxBudgetUsd: z.number().nullable(),
  note: z.string().nullable(),
});

export type ParsedTrip = z.infer<typeof ParsedTripSchema>;
