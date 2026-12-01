import { Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { AgentModule } from './agent/agent.module';
import { ToolsModule } from './tools/tools.module';
import { ItineraryModule } from './itinerary/itinerary.module';
import { PlannerModule } from './planner/planner.module';
import { LlmModule } from './llm/llm.module';
import { AnalyticsModule } from './analytics/analytics.module';
import { DatabaseModule } from './database/database.module';
import { SavedTripsModule } from './saved-trips/saved-trips.module';

/** The legacy ReAct agent (`POST /agent`) calls a local LLM and is off unless asked for. */
export const agentEnabled = (env: NodeJS.ProcessEnv = process.env) => env.ENABLE_AGENT === 'true';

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
    DatabaseModule,
    SavedTripsModule,
    ...(agentEnabled() ? [AgentModule] : []),
    PlannerModule,
    ItineraryModule,
    ToolsModule,
    LlmModule,
  ],
  providers: [{ provide: APP_GUARD, useClass: ThrottlerGuard }],
})
export class AppModule {}
