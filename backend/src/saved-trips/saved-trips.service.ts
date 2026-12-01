import { createHash, randomBytes, randomUUID, timingSafeEqual } from 'node:crypto';
import {
  ForbiddenException,
  Inject,
  Injectable,
  NotFoundException,
  ServiceUnavailableException,
} from '@nestjs/common';
import { asObject } from '../common/validation';
import { SAVED_TRIPS_STORE, SavedTripData, SavedTripsStore } from './saved-trips.store';
import { validatePlan, validateSavedTrip } from './saved-trips.validation';

export interface SavedTripView extends SavedTripData {
  id: string;
  createdAt: string;
  updatedAt: string;
}

const hashKey = (key: string) => createHash('sha256').update(key).digest('hex');

/**
 * Trips saved on the server without accounts. Knowing the id lets anyone VIEW a trip (that is the
 * share link); changing or deleting it needs the edit key returned once when it was created.
 */
@Injectable()
export class SavedTripsService {
  constructor(@Inject(SAVED_TRIPS_STORE) private readonly store: SavedTripsStore) {}

  private ensureAvailable() {
    if (!this.store.available) {
      throw new ServiceUnavailableException('Saving trips on the server is not configured.');
    }
  }

  async create(body: unknown): Promise<{ id: string; editKey: string }> {
    this.ensureAvailable();
    const data = validateSavedTrip(body);
    const id = randomUUID();
    const editKey = randomBytes(24).toString('base64url');
    await this.store.insert(id, hashKey(editKey), data);
    return { id, editKey };
  }

  async get(id: string): Promise<SavedTripView> {
    this.ensureAvailable();
    const row = await this.store.find(id);
    if (!row) throw new NotFoundException('Trip not found.');
    return { id: row.id, createdAt: row.createdAt.toISOString(), updatedAt: row.updatedAt.toISOString(), ...row.data };
  }

  async updatePlan(id: string, editKey: string | undefined, body: unknown): Promise<void> {
    this.ensureAvailable();
    const plan = validatePlan(asObject<{ plan: unknown }>(body).plan);
    await this.authorize(id, editKey);
    await this.store.updatePlan(id, plan);
  }

  async remove(id: string, editKey: string | undefined): Promise<void> {
    this.ensureAvailable();
    await this.authorize(id, editKey);
    await this.store.remove(id);
  }

  private async authorize(id: string, editKey: string | undefined) {
    const row = await this.store.find(id);
    if (!row) throw new NotFoundException('Trip not found.');
    const given = Buffer.from(hashKey(editKey ?? ''));
    const wanted = Buffer.from(row.editKeyHash);
    if (given.length !== wanted.length || !timingSafeEqual(given, wanted)) {
      throw new ForbiddenException('The edit key does not match this trip.');
    }
  }
}
