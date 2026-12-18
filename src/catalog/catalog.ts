/** Reference values shared with recording-service. Catalog shared with recording-service. */

export interface VariantRef {
  code: string;
  label: string;
  region: string | null;
}

export interface CategoryRef {
  code: string;
  label: string;
}

export const VARIANTS: readonly VariantRef[] = [
  { code: 'zongolica-ver', label: 'Zongolica', region: 'Veracruz' },
  { code: 'huasteca-hgo', label: 'Huasteca', region: 'Hidalgo' },
  { code: 'sierra-pue', label: 'Sierra Norte', region: 'Puebla' },
  { code: 'otra', label: 'Otra variante', region: null },
];

export const CATEGORIES: readonly CategoryRef[] = [
  { code: 'naturaleza', label: 'Naturaleza' },
  { code: 'familia', label: 'Familia' },
  { code: 'cuerpo', label: 'Cuerpo humano' },
  { code: 'comida', label: 'Comida' },
  { code: 'saludos', label: 'Saludos' },
  { code: 'numeros', label: 'Números' },
  { code: 'otros', label: 'Otros' },
];

export const VARIANT_CODES: readonly string[] = VARIANTS.map((v) => v.code);
export const CATEGORY_CODES: readonly string[] = CATEGORIES.map((c) => c.code);

export function variantLabel(code: string): string {
  return VARIANTS.find((v) => v.code === code)?.label ?? code;
}

export function categoryLabel(code: string): string {
  return CATEGORIES.find((c) => c.code === code)?.label ?? code;
}

/** Short alias prefix used to build the public pseudonymous contributor id. */
export function aliasPrefix(variantCode: string): string {
  switch (variantCode) {
    case 'zongolica-ver':
      return 'ZON';
    case 'huasteca-hgo':
      return 'HUA';
    case 'sierra-pue':
      return 'SIE';
    default:
      return 'OTR';
  }
}
