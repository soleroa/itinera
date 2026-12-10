import { Module } from '@nestjs/common';
import Anthropic from '@anthropic-ai/sdk';
import { TripParserController } from './trip-parser.controller';
import { TRIP_PARSER_CLIENT, TripParserClient, TripParserService } from './trip-parser.service';

/**
 * Optional, like the database: without ANTHROPIC_API_KEY the client is null, the endpoint answers
 * 503 and the frontend simply does not show the "describe your trip" box.
 */
@Module({
  controllers: [TripParserController],
  providers: [
    TripParserService,
    {
      provide: TRIP_PARSER_CLIENT,
      useFactory: (): TripParserClient | null => {
        if (!process.env.ANTHROPIC_API_KEY && !process.env.ANTHROPIC_AUTH_TOKEN) return null;
        const client = new Anthropic();
        return { parse: (params) => client.beta.messages.parse(params as never) };
      },
    },
  ],
})
export class TripParserModule {}
