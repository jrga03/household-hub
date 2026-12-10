import { sameOwnership, VISIBILITY_LABELS, type Ownership } from "@/lib/events/ownership";

/** A record may keep a retired choice it already uses (`kept`), but may not newly pick one. */
export const retiredProblem = (choice: { name: string; retired: boolean }, kept = false) =>
  choice.retired && !kept ? `${choice.name} is retired. Choose one in use.` : null;

/** A record moves only to an account in use of its own visibility (ADR 0002). */
export function moveProblem(
  account: Ownership & { name: string; retired: boolean },
  record: Ownership
): string | null {
  if (!sameOwnership(account, record)) {
    return `Choose a ${VISIBILITY_LABELS[record.visibility]} account. To move it to a ${VISIBILITY_LABELS[account.visibility]} one, remove it and add it there.`;
  }
  return retiredProblem(account);
}
