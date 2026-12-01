import { BadRequestException, Body, Controller, Get, Post, Query } from '@nestjs/common';
import { asObject, requireText } from '../common/validation';
import { INTEREST_KEYS, isInterest } from './interests';
import { GoogleMapsClient } from './google-maps.client';
import { ItineraryRequest, ItineraryService } from './itinerary.service';
import { PlaceSuggesterService } from './place-suggester.service';

@Controller('trips')
export class ItineraryController {
  constructor(
    private readonly itinerary: ItineraryService,
    private readonly suggester: PlaceSuggesterService,
    private readonly maps: GoogleMapsClient,
  ) {}

  /** City search-as-you-type for the destination and origin fields. */
  @Get('places/autocomplete')
  async autocomplete(@Query('q') q?: string) {
    const input = typeof q === 'string' ? q.trim().slice(0, 120) : '';
    if (input.length < 2) return { suggestions: [] };
    return { suggestions: (await this.maps.autocompleteCities(input)).slice(0, 6) };
  }

  /** Places worth visiting in a destination: its top-rated tourist attractions on Google Places. */
  @Post('places/suggest')
  async suggest(@Body() input: { destination?: string; count?: number; interest?: string }) {
    const body = asObject<{ destination: string; count: number; interest: string }>(input);
    if (body.interest != null && !isInterest(body.interest)) {
      throw new BadRequestException(`interest must be one of: ${INTEREST_KEYS.join(', ')}.`);
    }
    const destination = requireText(body.destination, 'destination');
    const requested = typeof body.count === 'number' && Number.isFinite(body.count) ? body.count : 8;
    const count = Math.min(Math.max(Math.trunc(requested), 1), 20);
    return { places: await this.suggester.suggest(destination, count, body.interest) };
  }

  /** How to travel between two cities of a multi-city trip (train/bus, else driving). */
  @Post('transfer')
  transfer(@Body() input: { from?: string; to?: string }) {
    const body = asObject<{ from: string; to: string }>(input);
    return this.itinerary.transfer(requireText(body.from, 'from'), requireText(body.to, 'to'));
  }

  /** Day-by-day itinerary for a chosen hotel and list of places. */
  @Post('itinerary')
  build(@Body() body: Partial<ItineraryRequest>) {
    return this.itinerary.build(this.itinerary.validate(body));
  }
}
