/**
 * add_transaction never records: it runs the command's own check on the model's
 * arguments and returns a Proposal. Only the member's Confirm calls addTransaction
 * (ADR 0010).
 */

import type { AccountRow } from "@/lib/accounts/projection";
import type { CategoryRow } from "@/lib/categories/projection";
import type { TransactionInput } from "@/lib/commands/transactions";
import { formatPHP, parsePHPSafe } from "@/lib/currency";
import { localDate } from "@/lib/utils/dates";
import { isTransactionType, type TransactionType } from "@/lib/transactions/events";
import {
  newTransactionProblem,
  outOfPocketProblem,
  type NewTransactionProblem,
} from "@/lib/transactions/choices";
import {
  optionalBoolean,
  optionalString,
  requireVisibleAccount,
  requireVisibleCategory,
  ToolError,
  type ToolArguments,
} from "./arguments";
import { listUsableAccounts, onlyAccount, type AssistantSession } from "./session";

/** Saved chats hold Proposals from before out-of-pocket; a missing flag means not out-of-pocket. */
export type TransactionProposal = Required<TransactionInput> & { outOfPocket?: boolean };

// Stricter than parsePHP (no spaces, no bare trailing point): nobody sees the model's string before the card does.
const DECIMAL_PHP = /^₱?(\d{1,3}(,\d{3})+|\d+)(\.\d{1,2})?$/;

function readAmount(args: ToolArguments) {
  const amount = optionalString(args, "amount")?.trim();
  if (amount === undefined) throw new ToolError("amount is required, a decimal PHP string.");
  if (!DECIMAL_PHP.test(amount)) {
    throw new ToolError(`amount must be a decimal PHP string such as "1,250.50", not "${amount}".`);
  }
  const parsed = parsePHPSafe(amount);
  if (!parsed.success) throw new ToolError(`amount: ${parsed.error.message}`);
  return parsed.value;
}

/** An out-of-pocket expense needs an account that can pay the member back (ADR 0012); never a guess (ADR 0010). */
async function readAccount(
  args: ToolArguments,
  userId: string,
  outOfPocket: boolean
): Promise<AccountRow> {
  const accountId = optionalString(args, "account_id");
  if (accountId !== undefined) return requireVisibleAccount(userId, accountId);
  const usable = await listUsableAccounts(userId);
  const defaultAccount = onlyAccount(
    outOfPocket ? usable.filter((account) => outOfPocketProblem(account) === null) : usable
  );
  if (defaultAccount) return defaultAccount;
  throw new ToolError(
    outOfPocket
      ? "No account given. Ask the member which Household account pays them back."
      : "No account given. Ask the member which account."
  );
}

async function readCategory(
  args: ToolArguments,
  userId: string,
  type: TransactionType
): Promise<CategoryRow | null> {
  const categoryId = optionalString(args, "category_id");
  if (categoryId === undefined) {
    // Spending filed silently in the wrong envelope is worse than one more question (ADR 0010).
    if (type === "expense") {
      throw new ToolError("No category given. Ask the member which category; never guess.");
    }
    return null;
  }
  return requireVisibleCategory(userId, categoryId);
}

/** The model gets the form's message, except where it needs to know what to ask. */
function toolMessage(problem: NewTransactionProblem, account: AccountRow): string {
  if (problem.kind === "description") {
    return "description is required: what or where, in the member's words.";
  }
  if (problem.kind === "outOfPocketAccount") {
    return `${account.name} can't pay the member back. ${problem.message}`;
  }
  return problem.message;
}

export async function proposeTransaction(args: ToolArguments, { userId, now }: AssistantSession) {
  const type = optionalString(args, "type") ?? "expense";
  if (!isTransactionType(type)) throw new ToolError("type must be expense or income.");
  const outOfPocket = optionalBoolean(args, "out_of_pocket");
  const amountCents = readAmount(args);
  const account = await readAccount(args, userId, outOfPocket);
  const category = await readCategory(args, userId, type);
  const { details, problem } = newTransactionProblem(
    {
      date: optionalString(args, "date") ?? localDate(now),
      type,
      amountCents,
      description: optionalString(args, "description"),
      notes: optionalString(args, "notes"),
    },
    { account, category, outOfPocket }
  );
  if (problem !== null) throw new ToolError(toolMessage(problem, account));

  const proposal: TransactionProposal = {
    date: details.date,
    type: details.type,
    amountCents: details.amountCents,
    accountId: details.accountId,
    categoryId: details.categoryId,
    description: details.description,
    notes: details.notes,
    ...(outOfPocket && { outOfPocket }),
  };
  return {
    proposal,
    summary: {
      date: proposal.date,
      type: proposal.type,
      amount: formatPHP(proposal.amountCents),
      account: account.name,
      category: category?.name ?? "Unassigned",
      description: proposal.description,
      notes: proposal.notes,
      ...(outOfPocket && { outOfPocket }),
    },
  };
}
