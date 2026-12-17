import type { NewSpecialist, Specialist } from './specialist.js';

/**
 * Storage port for specialists. The in-memory implementation is injected by this
 * token; a Postgres or Kafka-fed adapter can replace it without touching services.
 */
export interface SpecialistRepository {
  findAll(): Specialist[];
  findById(id: string): Specialist | undefined;
  findByEmail(email: string): Specialist | undefined;
  create(input: NewSpecialist): Specialist;
}

export const SPECIALIST_REPOSITORY = Symbol('SpecialistRepository');
