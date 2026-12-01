import { Body, Controller, Delete, Get, Headers, HttpCode, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import { SavedTripsService } from './saved-trips.service';

const EDIT_KEY = 'x-edit-key';

@Controller('trips/saved')
export class SavedTripsController {
  constructor(private readonly saved: SavedTripsService) {}

  /** Stores a trip. The edit key in the answer is shown once: keep it to change or delete the trip later. */
  @Post()
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  create(@Body() body: unknown) {
    return this.saved.create(body);
  }

  /** Anyone with the id can read the trip: it is the share link. */
  @Get(':id')
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.saved.get(id);
  }

  @Put(':id')
  @HttpCode(204)
  async update(
    @Param('id', new ParseUUIDPipe()) id: string,
    @Headers(EDIT_KEY) editKey: string | undefined,
    @Body() body: unknown,
  ) {
    await this.saved.updatePlan(id, editKey, body);
  }

  @Delete(':id')
  @HttpCode(204)
  async remove(@Param('id', new ParseUUIDPipe()) id: string, @Headers(EDIT_KEY) editKey: string | undefined) {
    await this.saved.remove(id, editKey);
  }
}
