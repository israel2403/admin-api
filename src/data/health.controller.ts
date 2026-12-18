import { Controller, Get, Inject, Res } from '@nestjs/common';
import type { Response } from 'express';
import { DATABASE, type SqlDatabase } from './database.js';
import { KAFKA } from './data.module.js';
import type { KafkaRuntime } from './kafka.js';

@Controller('health')
export class HealthController {
  constructor(@Inject(DATABASE) private readonly db: SqlDatabase | null, @Inject(KAFKA) private readonly kafka: KafkaRuntime | null) {}
  @Get()
  async health(@Res({ passthrough: true }) response: Response) {
    let database = 'ok';
    try { await this.db?.query('SELECT 1'); } catch { database = 'down'; }
    if (database === 'down') response.status(503);
    return { data: { type: 'health', id: 'admin-api', attributes: { status: database === 'ok' ? 'ok' : 'down', database, kafka: this.kafka?.status ?? 'disabled' } } };
  }
}
