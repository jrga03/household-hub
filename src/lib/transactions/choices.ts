import { canBeOutOfPocket } from "@/lib/accounts/events";
import type { AccountRow } from "@/lib/accounts/projection";
import { moveProblem, retiredProblem } from "@/lib/choices";
import type { TransactionRow } from "./projection";

type EditedTransaction = Pick<
  TransactionRow,
  "accountId" | "visibility" | "ownerUserId" | "paidByUserId"
>;

/** Only a Household account that isn't a card can pay a member back (ADR 0012). */
export const outOfPocketProblem = (account: AccountRow) =>
  canBeOutOfPocket(account) ? null : "Choose a Household account that isn't a credit card.";

/**
 * A new transaction goes on an account in use. An edit keeps its own account,
 * even retired, or moves to one in use of its visibility (ADR 0002); an
 * out-of-pocket expense only to one that can pay it back.
 */
export function transactionAccountProblem(
  account: AccountRow,
  transaction?: EditedTransaction
): string | null {
  if (!transaction) return retiredProblem(account);
  if (account.id === transaction.accountId) return null;
  const owed = transaction.paidByUserId !== null ? outOfPocketProblem(account) : null;
  return owed ?? moveProblem(account, transaction);
}

export const transactionAccountChoices = (
  accounts: AccountRow[],
  transaction?: EditedTransaction
) => accounts.filter((account) => transactionAccountProblem(account, transaction) === null);
