/** Keep in step with PERSONA_MAX_CHARS in backend/src/config/persona.ts. */
const PERSONA_MAX_CHARS = 30_000;

export function PersonaCounter({ value }: { value: string }) {
  const over = value.length > PERSONA_MAX_CHARS;
  return (
    <p className={over ? 'text-xs text-red-600' : 'text-xs text-slate-500'}>
      {value.length} / {PERSONA_MAX_CHARS} символов
      {over && ' — слишком длинно, не сохранится'}
    </p>
  );
}
