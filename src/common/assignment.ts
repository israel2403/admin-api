import type { Specialist } from '../specialists/specialist.js';
import type { Contributor } from '../contributors/contributor.js';

/**
 * The domain rule for assigning a contributor to a specialist: the specialist
 * must be ACTIVE and must serve the contributor's variant. Returns a Spanish
 * reason when the assignment is blocked, or null when it is allowed.
 */
export function assignmentBlockReason(specialist: Specialist, contributor: Contributor): string | null {
  if (specialist.status !== 'ACTIVE') {
    return 'El especialista no está activo.';
  }
  if (contributor.variantCode && !specialist.variantCodes.includes(contributor.variantCode)) {
    return 'El especialista no atiende la variante del colaborador.';
  }
  return null;
}
