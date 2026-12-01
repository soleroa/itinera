import { Global, Logger, Module, OnApplicationShutdown, OnModuleInit, Inject } from '@nestjs/common';
import { Pool } from 'pg';
import { runMigrations } from './migrate';

export const PG_POOL = Symbol('PG_POOL');

/**
 * PostgreSQL is optional: without DATABASE_URL the pool is null and everything that needs it
 * reports "not configured" instead of failing, so the app (and CI) runs with no database.
 */
@Global()
@Module({
  providers: [
    {
      provide: PG_POOL,
      useFactory: (): Pool | null => {
        const connectionString = process.env.DATABASE_URL;
        return connectionString ? new Pool({ connectionString, max: Number(process.env.DATABASE_POOL_MAX ?? 10) }) : null;
      },
    },
  ],
  exports: [PG_POOL],
})
export class DatabaseModule implements OnModuleInit, OnApplicationShutdown {
  private readonly logger = new Logger(DatabaseModule.name);

  constructor(@Inject(PG_POOL) private readonly pool: Pool | null) {}

  async onModuleInit() {
    if (!this.pool) {
      this.logger.warn('DATABASE_URL is not set: trips will not be saved on the server.');
      return;
    }
    const applied = await runMigrations(this.pool);
    this.logger.log(applied.length ? `Applied migrations: ${applied.join(', ')}` : 'Database is up to date.');
  }

  async onApplicationShutdown() {
    await this.pool?.end();
  }
}
