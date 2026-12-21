import { normalizeText } from "@/server/services/normalize-text";

export function aliasRows(aliases: string[]) {
  const rows = new Map<string, { alias: string; normalizedAlias: string }>();
  for (const rawAlias of aliases) {
    const alias = rawAlias.trim();
    const normalizedAlias = normalizeText(alias);
    if (normalizedAlias) rows.set(normalizedAlias, { alias, normalizedAlias });
  }
  return Array.from(rows.values());
}
