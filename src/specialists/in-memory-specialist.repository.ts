import { randomUUID } from 'node:crypto';
import type { NewSpecialist, Specialist } from './specialist.js';
import type { SpecialistRepository } from './specialist.repository.js';

export class InMemorySpecialistRepository implements SpecialistRepository {
  private readonly specialists: Specialist[];

  constructor(seed: Specialist[] = []) {
    this.specialists = [...seed];
  }

  findAll(): Specialist[] {
    return [...this.specialists];
  }

  findById(id: string): Specialist | undefined {
    return this.specialists.find((s) => s.id === id);
  }

  findByEmail(email: string): Specialist | undefined {
    const target = email.trim().toLowerCase();
    return this.specialists.find((s) => s.email.toLowerCase() === target);
  }

  create(input: NewSpecialist): Specialist {
    const specialist: Specialist = {
      id: randomUUID(),
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      institution: input.institution.trim(),
      variantCodes: [...input.variantCodes],
      status: 'INVITED',
      createdAt: new Date().toISOString(),
    };
    this.specialists.push(specialist);
    return specialist;
  }
}
