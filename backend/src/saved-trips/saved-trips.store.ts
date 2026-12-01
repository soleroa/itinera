import { Inject, Injectable } from '@nestjs/common';
import type { Pool } from 'pg';
import { PG_POOL } from '../database/database.module';

/** What is stored for a trip: the request, the option picked and the work done per city. */
export interface SavedTripData {
  trip: Record<string, unknown>;
  option: Record<string, unknown>;
  plan: unknown[];
}

export interface SavedTripRow {
  id: string;
  editKeyHash: string;
  data: SavedTripData;
  createdAt: Date;
  updatedAt: Date;
}

/** Where saved trips live. The service only knows this interface, so tests need no database. */
export interface SavedTripsStore {
  readonly available: boolean;
  insert(id: string, editKeyHash: string, data: SavedTripData): Promise<void>;
  find(id: string): Promise<SavedTripRow | null>;
  updatePlan(id: string, plan: unknown[]): Promise<boolean>;
  remove(id: string): Promise<boolean>;
}

export const SAVED_TRIPS_STORE = Symbol('SAVED_TRIPS_STORE');

@Injectable()
export class PgSavedTripsStore implements SavedTripsStore {
  constructor(@Inject(PG_POOL) private readonly pool: Pool | null) {}

  get available(): boolean {
    return this.pool !== null;
  }

  private db(): Pool {
    if (!this.pool) throw new Error('DATABASE_URL is not configured.');
    return this.pool;
  }

  async insert(id: string, editKeyHash: string, data: SavedTripData): Promise<void> {
    await this.db().query('INSERT INTO saved_trips (id, edit_key_hash, data) VALUES ($1, $2, $3)', [
      id,
      editKeyHash,
      JSON.stringify(data),
    ]);
  }

  async find(id: string): Promise<SavedTripRow | null> {
    const { rows } = await this.db().query(
      'SELECT id, edit_key_hash, data, created_at, updated_at FROM saved_trips WHERE id = $1',
      [id],
    );
    const row = rows[0];
    return row
      ? { id: row.id, editKeyHash: row.edit_key_hash, data: row.data, createdAt: row.created_at, updatedAt: row.updated_at }
      : null;
  }

  async updatePlan(id: string, plan: unknown[]): Promise<boolean> {
    const result = await this.db().query(
      `UPDATE saved_trips
          SET data = jsonb_set(data, '{plan}', $2::jsonb), updated_at = now()
        WHERE id = $1`,
      [id, JSON.stringify(plan)],
    );
    return (result.rowCount ?? 0) > 0;
  }

  async remove(id: string): Promise<boolean> {
    const result = await this.db().query('DELETE FROM saved_trips WHERE id = $1', [id]);
    return (result.rowCount ?? 0) > 0;
  }
}
