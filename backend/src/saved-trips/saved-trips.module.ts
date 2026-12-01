import { Module } from '@nestjs/common';
import { SavedTripsController } from './saved-trips.controller';
import { SavedTripsService } from './saved-trips.service';
import { PgSavedTripsStore, SAVED_TRIPS_STORE } from './saved-trips.store';

@Module({
  controllers: [SavedTripsController],
  providers: [SavedTripsService, { provide: SAVED_TRIPS_STORE, useClass: PgSavedTripsStore }],
})
export class SavedTripsModule {}
