import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { BadRequestException, ForbiddenException, NotFoundException, ServiceUnavailableException } from '@nestjs/common';
import type { Pool } from 'pg';
import { SavedTripsService } from './saved-trips.service';
import { PgSavedTripsStore, SavedTripData, SavedTripRow, SavedTripsStore } from './saved-trips.store';
import { validatePlan, validateSavedTrip } from './saved-trips.validation';
import { runMigrations } from '../database/migrate';

class MemoryStore implements SavedTripsStore {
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

const trip = {
  trip: { scope: 'full', stops: [{ city: 'Rome', nights: 3 }], departure: '2026-12-01', returnDate: '2026-12-04' },
  option: { level: 'cheapest', flight: null, accommodations: [{ name: 'Hotel' }], total: 900 },
  plan: [{ places: ['Colosseum'], itinerary: null }],
};

describe('validateSavedTrip', () => {
  it('accepts a well-formed trip', () => {
    assert.deepEqual(validateSavedTrip(trip).plan, trip.plan);
  });

  it('rejects malformed trips', () => {
    assert.throws(() => validateSavedTrip(null), BadRequestException);
    assert.throws(() => validateSavedTrip({ ...trip, trip: { ...trip.trip, stops: [] } }), BadRequestException);
    assert.throws(() => validateSavedTrip({ ...trip, option: { total: 'x' } }), BadRequestException);
    assert.throws(() => validateSavedTrip({ ...trip, plan: [{ places: [1], itinerary: null }] }), BadRequestException);
  });

  it('rejects an oversized plan', () => {
    const itinerary = { blob: 'x'.repeat(450_000) };
    assert.throws(() => validatePlan([{ places: null, itinerary }]), /too large/);
  });
});

describe('SavedTripsService', () => {
  const make = () => {
    const store = new MemoryStore();
    return { store, service: new SavedTripsService(store) };
  };

  it('creates a trip that anyone with the id can read, without exposing the edit key', async () => {
    const { service, store } = make();
    const { id, editKey } = await service.create(trip);
    const view = await service.get(id);
    assert.equal(view.id, id);
    assert.deepEqual(view.plan, trip.plan);
    assert.ok(!JSON.stringify(view).includes(editKey));
    assert.notEqual(store.rows.get(id)!.editKeyHash, editKey, 'only a hash is stored');
  });

  it('lets the owner update and delete, and refuses anyone else', async () => {
    const { service } = make();
    const { id, editKey } = await service.create(trip);
    const plan = [{ places: ['Pantheon'], itinerary: null }];

    await assert.rejects(service.updatePlan(id, undefined, { plan }), ForbiddenException);
    await assert.rejects(service.updatePlan(id, 'wrong', { plan }), ForbiddenException);
    await assert.rejects(service.remove(id, 'wrong'), ForbiddenException);

    await service.updatePlan(id, editKey, { plan });
    assert.deepEqual((await service.get(id)).plan, plan);

    await service.remove(id, editKey);
    await assert.rejects(service.get(id), NotFoundException);
  });

  it('answers 404 for an unknown trip', async () => {
    const { service } = make();
    await assert.rejects(service.updatePlan('00000000-0000-4000-8000-000000000000', 'k', { plan: trip.plan }), NotFoundException);
  });

  it('answers 503 when no database is configured', async () => {
    const service = new SavedTripsService(new MemoryStore(false));
    await assert.rejects(service.create(trip), ServiceUnavailableException);
    await assert.rejects(service.get('x'), ServiceUnavailableException);
  });
});

describe('PgSavedTripsStore', () => {
  it('reports itself unavailable without a pool', async () => {
    const store = new PgSavedTripsStore(null);
    assert.equal(store.available, false);
    await assert.rejects(store.find('x'), /DATABASE_URL/);
  });

  it('runs parameterised queries and maps rows', async () => {
    const calls: Array<{ sql: string; params: unknown[] }> = [];
    const pool = {
      query: async (sql: string, params: unknown[]) => {
        calls.push({ sql, params });
        if (/^SELECT/.test(sql)) {
          return { rows: [{ id: 'a', edit_key_hash: 'h', data: trip, created_at: new Date(0), updated_at: new Date(0) }] };
        }
        return { rowCount: 1, rows: [] };
      },
    } as unknown as Pool;
    const store = new PgSavedTripsStore(pool);

    await store.insert('a', 'h', trip as unknown as SavedTripData);
    assert.deepEqual(calls[0].params, ['a', 'h', JSON.stringify(trip)]);
    const row = await store.find('a');
    assert.equal(row?.editKeyHash, 'h');
    assert.equal(await store.updatePlan('a', []), true);
    assert.equal(await store.remove('a'), true);
    assert.ok(calls.every((c) => !c.sql.includes("'a'")), 'values never go into the SQL text');
  });
});

describe('runMigrations', () => {
  it('applies only the migrations not yet recorded, in order, each in a transaction', async () => {
    const dir = await mkdtemp(join(tmpdir(), 'migrations-'));
    await writeFile(join(dir, '002_second.sql'), 'SELECT 2;');
    await writeFile(join(dir, '001_first.sql'), 'SELECT 1;');
    await writeFile(join(dir, 'notes.txt'), 'ignored');

    const log: string[] = [];
    const client = {
      query: async (sql: string, params?: unknown[]) => {
        log.push(sql.trim().split(/\s+/)[0] + (params ? `:${params[0]}` : ''));
        if (/SELECT name FROM schema_migrations/.test(sql)) return { rows: [{ name: '001_first.sql' }] };
        return { rows: [] };
      },
      release: () => log.push('release'),
    };
    const pool = { connect: async () => client } as unknown as Pool;

    assert.deepEqual(await runMigrations(pool, dir), ['002_second.sql']);
    assert.ok(log.includes('BEGIN') && log.includes('COMMIT'));
    assert.ok(log.some((l) => l === 'INSERT:002_second.sql'));
    assert.ok(!log.includes('SELECT:1;'), '001 was already applied');
    assert.equal(log[log.length - 1], 'release');
  });
});
