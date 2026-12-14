import { z } from 'zod';

/** The whole prompt goes to the model with every reply. The frontend counter shows the same number. */
export const PERSONA_MAX_CHARS = 30_000;

export const aiPersonaSchema = z.string().max(PERSONA_MAX_CHARS);

/** The error text the dashboard shows when a body with `aiPersona` fails validation. */
export function personaError(error: z.ZodError): string {
  return error.issues.some((i) => i.code === 'too_big')
    ? `Промт слишком длинный: максимум ${PERSONA_MAX_CHARS} символов`
    : 'Invalid input';
}
