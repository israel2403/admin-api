import { readFile } from 'node:fs/promises';
import { setTimeout as delay } from 'node:timers/promises';
import { Logger } from '@nestjs/common';
import type { AdminConfig } from './config.js';
import type { SqlDatabase } from './database.js';
import { acceptEvent, topics } from './events.js';

interface Message {
  topic: string; key: string | null; value: string | null;
  commit(): Promise<void>;
}
interface Consumer {
  consume(config: object): Promise<AsyncIterable<Message>>;
  close(force: boolean): Promise<void>;
}
interface Producer {
  send(input: { messages: { topic: string; key: string; value: string; headers: Record<string,string> }[] }): Promise<unknown>;
  close(force: boolean): Promise<void>;
}
interface KafkaModule {
  Consumer: new (config: object) => Consumer;
  Producer: new (config: object) => Producer;
  stringSerializers: unknown;
  stringDeserializers: unknown;
  MessagesStreamModes: { COMMITTED: unknown };
  MessagesStreamFallbackModes: { EARLIEST: unknown };
  compatibilityPartitioner: unknown;
}
export interface KafkaRuntime { status: 'ok' | 'down'; close(): Promise<void> }
const log = new Logger('AdminEvents');

export async function relay(db: SqlDatabase, producer: Pick<Producer,'send'>) {
  await db.transaction(async (tx) => {
    const rows = await tx.query<{ seq: string; event_id: string; contributor_id: string; payload: object }>(
      'SELECT seq,event_id,contributor_id,payload FROM admin.assignment_outbox WHERE published_at IS NULL ORDER BY seq LIMIT 100 FOR UPDATE');
    for (const row of rows) {
      await producer.send({ messages: [{ topic: 'admin.assignments', key: row.contributor_id, value: JSON.stringify(row.payload),
        headers: { eventId: row.event_id, type: 'ContributorAssignmentChanged' } }] });
      await tx.query('UPDATE admin.assignment_outbox SET published_at=now() WHERE seq=$1', [row.seq]);
    }
  });
}

export async function startKafka(db: SqlDatabase, config: NonNullable<AdminConfig['kafka']>): Promise<KafkaRuntime> {
  const moduleName = '@platformatic/kafka';
  const kafka = await import(moduleName) as KafkaModule;
  let ca: string;
  try { ca = await readFile(config.caPath, 'utf8'); }
  catch { throw new Error('Invalid configuration: KAFKA_CA_PATH'); }
  const shared = {
    clientId: 'admin-api', bootstrapBrokers: config.brokers, retries: 3, autocreateTopics: false,
    tls: { ca: [ca], rejectUnauthorized: true },
    sasl: { mechanism: 'SCRAM-SHA-512', username: 'admin-api', password: config.password },
  };
  const producer = new kafka.Producer({ ...shared, idempotent: true, acks: -1,
    serializers: kafka.stringSerializers, partitioner: kafka.compatibilityPartitioner });
  const stop = new AbortController();
  let consumer: Consumer | undefined;
  let consumerReady = false, relayReady = true;
  const pause = () => delay(2000, undefined, { signal: stop.signal }).catch(() => undefined);

  async function consume() {
    while (!stop.signal.aborted) {
      const client = new kafka.Consumer({ ...shared, groupId: 'admin', deserializers: kafka.stringDeserializers });
      consumer = client;
      try {
        const stream = await client.consume({ topics, autocommit: false, mode: kafka.MessagesStreamModes.COMMITTED,
          fallbackMode: kafka.MessagesStreamFallbackModes.EARLIEST });
        consumerReady = true;
        for await (const message of stream) {
          if (stop.signal.aborted) break;
          if (message.value !== null) await acceptEvent(db, message.topic, message.key ?? '', message.value);
          await message.commit();
        }
      } catch {
        if (!stop.signal.aborted) log.warn('Kafka consumer failed; retrying from committed offsets');
      } finally {
        consumerReady = false;
        await client.close(true).catch(() => undefined);
        if (consumer === client) consumer = undefined;
      }
      await pause();
    }
  }

  async function publish() {
    while (!stop.signal.aborted) {
      try {
        await relay(db, producer);
        relayReady = true;
      } catch {
        relayReady = false;
        if (!stop.signal.aborted) log.warn('Assignment relay failed');
      }
      await pause();
    }
  }
  const consuming = consume();
  const publishing = publish();
  return {
    get status() { return consumerReady && relayReady ? 'ok' : 'down'; },
    async close() {
      stop.abort();
      await Promise.allSettled([consumer?.close(true), producer.close(true)]);
      await Promise.allSettled([consuming,publishing]);
    },
  };
}
