/**
 * A share link may only open the client ids stamped on that live/meeting.
 *
 * - audience "clients" : le clientId doit figurer dans les clientIds du partage.
 * - audience "public"  : un visiteur anonyme (clientId vide) peut voir la vue
 *   publique ; un clientId fourni doit lui aussi figurer dans les clientIds du
 *   partage — un lien public ne doit jamais ouvrir le fil réservé d'un client
 *   arbitraire.
 */
export function shareAllowsClient(input: {
  audience: string;
  clientIds: string[];
  clientId: string;
}): boolean {
  if (input.audience !== "clients" && input.audience !== "public") return false;
  const clientId = input.clientId.trim();
  if (input.audience === "public" && clientId.length === 0) return true;
  return clientId.length > 0 && input.clientIds.includes(clientId);
}

export function clientIdsForViewer(clientIds: string[], clientId: string): string[] {
  const id = clientId.trim();
  return id && clientIds.includes(id) ? [id] : [];
}
