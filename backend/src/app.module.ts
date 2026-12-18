import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { ToolsModule } from './tools/tools.module';
import { ItineraryModule } from './itinerary/itinerary.module';
import { PlannerModule } from './planner/planner.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { DatabaseModule } from './database/database.module';
import { SavedTripsModule } from './saved-trips/saved-trips.module';
import { TripParserModule } from './trip-parser/trip-parser.module';
import { ChatModule } from './chat/chat.module';
import { TracingModule } from './observability/tracing';

@Module({
  imports: [
    // Every call can cost money upstream (SerpApi, Google Maps), so limit them per IP.
    ThrottlerModule.forRoot([
      {
        ttl: Number(process.env.RATE_LIMIT_TTL_MS ?? 60_000),
        limit: Number(process.env.RATE_LIMIT_MAX ?? 30),
      },
    ]),
    AnalyticsModule,
    TracingModule,
    DatabaseModule,
    SavedTripsModule,
    TripParserModule,
    ChatModule,
    PlannerModule,
    ItineraryModule,
    ToolsModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
