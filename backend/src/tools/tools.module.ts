import { Module } from '@nestjs/common';
import { AccommodationTool } from './accommodation.tool';
import { SerpApiHotelsClient } from './serpapi-hotels-client';
import { FlightsTool } from './flights.tool';
import { AirportResolver } from './airport-resolver';
import { GoogleMapsClient } from '../itinerary/google-maps.client';

@Module({
  providers: [SerpApiHotelsClient, AccommodationTool, FlightsTool, GoogleMapsClient, AirportResolver],
  exports: [FlightsTool, AccommodationTool, AirportResolver],
})
export class ToolsModule {}
