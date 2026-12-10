import { Module } from '@nestjs/common';
import { AccommodationTool } from './accommodation.tool';
import { SerpApiHotelsClient } from './serpapi-hotels-client';
import { FlightsTool } from './flights.tool';

@Module({
  providers: [SerpApiHotelsClient, AccommodationTool, FlightsTool],
  exports: [FlightsTool, AccommodationTool],
})
export class ToolsModule {}
