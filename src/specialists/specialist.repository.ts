import type { NewSpecialist, Specialist } from './specialist.js';

/**
 * Storage port for specialists. The in-memory implementation is injected by this
 * token; a Postgres or Kafka-fed adapter can replace it without touching services.
 */
export interface SpecialistRepository {
  findAll(): Specialist[] | Promise<Specialist[]>;
  findById(id: string): Specialist | undefined | Promise<Specialist | undefined>;
  findByEmail(email: string): Specialist | undefined | Promise<Specialist | undefined>;
  create(input: NewSpecialist, id?: string): Specialist | Promise<Specialist>;
  updateProfile?(id: string, input: Pick<NewSpecialist, 'institution' | 'variantCodes' | 'email'>): Promise<void> | void;
}

export const SPECIALIST_REPOSITORY = Symbol('SpecialistRepository');
