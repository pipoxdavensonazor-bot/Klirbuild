import type { ConstructionEntityKey } from "@/lib/construction/workspace-types";

/** Entités Construction OS propres à la CCQ (Québec uniquement). */
export const CCQ_ENTITY_KEYS: ReadonlySet<string> = new Set<ConstructionEntityKey>([
  "ccqWorkers",
  "ccqDeclarations",
]);

export const CCQ_MARKET_ONLY_MESSAGE =
  "La conformité CCQ est réservée au marché Canada — Québec (CA-QC). Consultez la conformité locale de votre marché.";
