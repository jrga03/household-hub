import { canBeOutOfPocket } from "@/lib/accounts/events";
import type { AccountRow } from "@/lib/accounts/projection";
import type { CategoryRow } from "@/lib/categories/projection";
import { categoryProblem } from "@/lib/categories/choices";
import { moveProblem, retiredProblem } from "@/lib/choices";
import type { Cents } from "@/lib/currency";
import { checkTransactionDetails, type TransactionDetails } from "./events";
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

/** What the member enters for a transaction, apart from the account and category they pick. */
export interface TransactionEntry {
  date: string;
  type: string;
  amountCents: Cents;
  description?: string;
  notes?: string;
}

export interface NewTransactionProblem {
  kind:
    "details" | "description" | "account" | "outOfPocketType" | "outOfPocketAccount" | "category";
  message: string;
}

/** Checks a new transaction against its rows and records nothing (ADR 0010). */
export function newTransactionProblem(
  entry: TransactionEntry,
  rows: { account: AccountRow; category: CategoryRow | null; outOfPocket: boolean }
):
  | { details: TransactionDetails; problem: null }
  | { details: null; problem: NewTransactionProblem } {
  const { details, problem } = checkTransactionDetails({
    ...entry,
    accountId: rows.account.id,
    categoryId: rows.category?.id ?? null,
    payingAccountId: null,
  });
  if (problem !== null) return { details: null, problem: { kind: "details", message: problem } };
  const { account, category, outOfPocket } = rows;
  const rules: [NewTransactionProblem["kind"], string | null][] = [
    ["description", details.description === "" ? "Add a description." : null],
    ["account", transactionAccountProblem(account)],
    [
      "outOfPocketType",
      outOfPocket && details.type !== "expense" ? "Only an expense can be out-of-pocket." : null,
    ],
    ["outOfPocketAccount", outOfPocket ? outOfPocketProblem(account) : null],
    ["category", category && categoryProblem(category, account, null)],
  ];
  for (const [kind, message] of rules) {
    if (message !== null) return { details: null, problem: { kind, message } };
  }
  return { details, problem: null };
}
