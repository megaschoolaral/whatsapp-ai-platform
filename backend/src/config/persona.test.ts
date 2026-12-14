import { describe, expect, it } from 'vitest';
import { PERSONA_MAX_CHARS, aiPersonaSchema, personaError } from './persona.js';

describe('aiPersonaSchema', () => {
  it('accepts a prompt of exactly 30 000 characters', () => {
    expect(PERSONA_MAX_CHARS).toBe(30_000);
    expect(aiPersonaSchema.safeParse('a'.repeat(30_000)).success).toBe(true);
  });

  it('rejects a longer one and says how long it is and what the limit is', () => {
    const parsed = aiPersonaSchema.safeParse('a'.repeat(30_001));
    expect(parsed.success).toBe(false);
    if (parsed.success) return;
    expect(personaError(parsed.error)).toBe('Промт слишком длинный: максимум 30000 символов');
  });

  it('keeps the generic message for other invalid input', () => {
    const parsed = aiPersonaSchema.safeParse(5);
    if (parsed.success) throw new Error('should fail');
    expect(personaError(parsed.error)).toBe('Invalid input');
  });
});
