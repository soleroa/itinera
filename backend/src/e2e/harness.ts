import { Module, type INestApplication } from '@nestjs/common';
import { APP_GUARD, APP_INTERCEPTOR } from '@nestjs/core';
import { Test } from '@nestjs/testing';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import type { NestExpressApplication } from '@nestjs/platform-express';
import type { AddressInfo } from 'node:net';
import { configureApp } from '../app.setup';
import { AnalyticsInterceptor } from '../analytics/analytics.interceptor';
import { AnalyticsService } from '../analytics/analytics.service';
import { AccommodationTool } from '../tools/accommodation.tool';
import { FlightsTool } from '../tools/flights.tool';
import { AirportResolver } from '../tools/airport-resolver';
import { GoogleMapsClient } from '../itinerary/google-maps.client';
import { ItineraryController } from '../itinerary/itinerary.controller';
import { ItineraryService } from '../itinerary/itinerary.service';
import { PlaceSuggesterService } from '../itinerary/place-suggester.service';
import { ChatController } from '../chat/chat.controller';
import { ChatService } from '../chat/chat.service';
import { ChatTools } from '../chat/chat.tools';
import { CHAT_MODEL, ChatModel } from '../chat/groq.client';
import { PlannerController } from '../planner/planner.controller';
import { TripPlannerService } from '../planner/trip-planner.service';
import { SavedTripsController } from '../saved-trips/saved-trips.controller';
import { SavedTripsService } from '../saved-trips/saved-trips.service';
import { TripParserController } from '../trip-parser/trip-parser.controller';
import { TRIP_PARSER_CLIENT, TripParserClient, TripParserService } from '../trip-parser/trip-parser.service';
import { SAVED_TRIPS_STORE, SavedTripData, SavedTripRow, SavedTripsStore } from '../saved-trips/saved-trips.store';

/** An in-memory stand-in for PostgreSQL. */
export class MemoryStore implements SavedTripsStore {
  rows = new Map<string, SavedTripRow>();
  constructor(readonly available = true) {}
  async insert(id: string, editKeyHash: string, data: SavedTripData) {
    this.rows.set(id, { id, editKeyHash, data, createdAt: new Date(), updatedAt: new Date() });
  }
  async find(id: string) {
    return this.rows.get(id) ?? null;
  }
  async updatePlan(id: string, plan: unknown[]) {
    const row = this.rows.get(id);
    if (!row) return false;
    row.data = { ...row.data, plan };
    return true;
  }
  async remove(id: string) {
    return this.rows.delete(id);
  }
}

/** Fakes for everything that would call a paid outside API. They record what they were asked. */
export interface Fakes {
  flights: { execute: (input: Record<string, unknown>) => Promise<unknown> };
  accommodation: { execute: (input: Record<string, unknown>) => Promise<unknown> };
  maps: Partial<Record<keyof GoogleMapsClient, (...args: any[]) => unknown>>;
  store: MemoryStore;
  /** The model behind `POST /trips/parse`; null means it is not configured. */
  parser: TripParserClient | null;
  /** The model behind `POST /trips/chat`; null means it is not configured. */
  chat: ChatModel | null;
  /** Every captured analytics event. */
  events: Array<{ event: string; properties?: Record<string, unknown> }>;
}

export interface RunningApp {
  url: string;
  fakes: Fakes;
  close: () => Promise<void>;
  /** fetch against this app, with a JSON body when one is given. */
  call: (method: string, path: string, body?: unknown, headers?: Record<string, string>) => Promise<{ status: number; body: any; headers: Headers }>;
}

/**
 * The real controllers, services, validation, rate limiting and analytics interceptor behind a real
 * HTTP server on a free port; only the outside world (Google, SerpApi, PostgreSQL) is replaced.
 */
export async function startApp(
  overrides: Partial<Fakes> = {},
  limit = 1000,
  port = 0,
  env: NodeJS.ProcessEnv = {},
): Promise<RunningApp> {
  const events: Fakes['events'] = [];
  const fakes: Fakes = {
    flights: { execute: async () => ({ flights: [] }) },
    accommodation: { execute: async () => ({ accommodations: [] }) },
    maps: {},
    store: new MemoryStore(),
    parser: null,
    chat: null,
    events,
    ...overrides,
  };

  @Module({
    imports: [ThrottlerModule.forRoot([{ ttl: 60_000, limit }])],
    controllers: [PlannerController, ItineraryController, SavedTripsController, TripParserController, ChatController],
    providers: [
      TripPlannerService,
      ItineraryService,
      PlaceSuggesterService,
      AirportResolver,
      SavedTripsService,
      TripParserService,
      ChatService,
      ChatTools,
      { provide: CHAT_MODEL, useValue: fakes.chat },
      { provide: TRIP_PARSER_CLIENT, useValue: fakes.parser },
      { provide: FlightsTool, useValue: fakes.flights },
      { provide: AccommodationTool, useValue: fakes.accommodation },
      // A Proxy, so each test decides which Google calls exist; calling an unplanned one fails loudly.
      {
        provide: GoogleMapsClient,
        useValue: new Proxy({}, {
          get: (_t, name: string | symbol) => {
            // Nest probes providers for `then` and lifecycle hooks; only the client's own methods are Google calls.
            if (typeof name !== 'string' || !(name in GoogleMapsClient.prototype)) return undefined;
            const fn = fakes.maps[name as keyof GoogleMapsClient];
            if (!fn) throw new Error(`Unexpected Google call: ${name}`);
            return fn;
          },
        }),
      },
      { provide: SAVED_TRIPS_STORE, useValue: fakes.store },
      {
        provide: AnalyticsService,
        useValue: {
          capture: (_id: string, event: string, properties?: Record<string, unknown>) => events.push({ event, properties }),
          captureException: () => {},
        },
      },
      { provide: APP_INTERCEPTOR, useClass: AnalyticsInterceptor },
      { provide: APP_GUARD, useClass: ThrottlerGuard },
    ],
  })
  class TestModule {}

  const moduleRef = await Test.createTestingModule({ imports: [TestModule] }).compile();
  const app: INestApplication = moduleRef.createNestApplication<NestExpressApplication>({ logger: false, bodyParser: false });
  configureApp(app as NestExpressApplication, env);
  await app.listen(port);
  const url = `http://127.0.0.1:${(app.getHttpServer().address() as AddressInfo).port}`;

  return {
    url,
    fakes,
    close: () => app.close(),
    async call(method, path, body, headers = {}) {
      const res = await fetch(url + path, {
        method,
        headers: { ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const text = await res.text();
      return { status: res.status, body: text ? JSON.parse(text) : null, headers: res.headers };
    },
  };
}
