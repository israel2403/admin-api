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

  updateProfile(id: string, input: Pick<NewSpecialist, 'institution' | 'variantCodes' | 'email'>) {
    const specialist = this.findById(id);
    if (specialist) Object.assign(specialist, input);
  }

  create(input: NewSpecialist, id = randomUUID()): Specialist {
    const specialist: Specialist = {
      id,
      name: input.name.trim(),
      email: input.email.trim().toLowerCase(),
      institution: input.institution.trim(),
      variantCodes: [...input.variantCodes],
      status: 'ACTIVE',
      createdAt: new Date().toISOString(),
    };
    this.specialists.push(specialist);
    return specialist;
  }
}
