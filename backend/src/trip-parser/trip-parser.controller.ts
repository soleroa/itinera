import { Body, Controller, Get, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { TripParserService } from './trip-parser.service';

@Controller('trips/parse')
export class TripParserController {
  constructor(private readonly parser: TripParserService) {}

  /** Whether the server can read a trip described in words; the frontend hides the box when not. */
  @Get()
  status() {
    return { enabled: this.parser.enabled };
  }

  /** Each call costs a model request, so it has a tighter limit than the rest of the API. */
  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  async parse(@Body() body: unknown) {
    return { trip: await this.parser.parse(this.parser.validate(body)) };
  }
}
