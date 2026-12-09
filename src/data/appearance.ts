export type Appearance = {
  revision: number;
  brand: string;
  headerSubtitle: string;
  eyebrow: string;
  heading: string;
  headingHighlight: string;
  intro: string;
};

export const defaultAppearance: Appearance = {
  revision: 0,
  brand: "PhotoRecord",
  headerSubtitle: "TU DIARIO DE MOMENTOS",
  eyebrow: "TU RINCÓN ESPECIAL",
  heading: "La vida está hecha de",
  headingHighlight: "momentos.",
  intro: "Guarda las pequeñas historias que merecen quedarse contigo para siempre."
};

export function isAppearance(value: unknown): value is Appearance {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const record = value as Record<string, unknown>;
  return Number.isSafeInteger(record.revision) && Number(record.revision) >= 0 &&
    (["brand", "headerSubtitle", "eyebrow", "heading", "headingHighlight", "intro"] as const)
      .every((key) => typeof record[key] === "string" && record[key].trim().length > 0 && record[key].length <= 300);
}
