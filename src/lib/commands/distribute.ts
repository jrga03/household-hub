import { UNASSIGNED_ENVELOPE } from "@/lib/allocations/events";
import { summarizeDistribution, type LineProblem } from "@/lib/budgets/distribute";
import type { Cents } from "@/lib/currency";
import { appendTogether } from "@/lib/events/log";
import type { Actor } from "./accounts";
import { addAllocation } from "./allocations";
import { addTransfer } from "./transfers";

export interface DistributeLineInput {
  categoryId: string;
  /** Where the money ends up; the source keeps it as a plain allocation. */
  accountId: string;
  amountCents: Cents;
}

export interface DistributeInput {
  sourceAccountId: string;
  /** The records' date, the member's local date "yyyy-MM-dd". */
  date: string;
  lines: DistributeLineInput[];
}

const PROBLEM_MESSAGE: Record<LineProblem, string> = {
  duplicate: "Two lines for one category go to the same account.",
  amountTooLarge: "Every line needs an amount of at most ₱9,999,999.99.",
};

/**
 * Splits the source's Unassigned across categories as one change: one
 * transfer of Unassigned into each other account (its lines' total), then an
 * allocation per line in its account. A repeated category and account, or an
 * amount past the maximum, refuses all of it. Lines without an amount are left out;
 * whatever isn't distributed stays in Unassigned, and asking for more than it
 * holds is allowed, like Move money.
 */
export async function distributeMoney(
  actor: Actor,
  { sourceAccountId, date, lines }: DistributeInput
): Promise<void> {
  const { byAccount, problems } = summarizeDistribution(lines, sourceAccountId);
  const problem = problems.find((kind) => kind !== null);
  if (problem) throw new Error(PROBLEM_MESSAGE[problem]);
  const funded = lines.filter((line) => line.amountCents > 0);
  if (funded.length === 0) throw new Error("Enter an amount on at least one line.");
  await appendTogether(async () => {
    for (const { accountId, amountCents } of byAccount) {
      if (accountId === sourceAccountId) continue;
      await addTransfer(actor, {
        date,
        amountCents,
        fromAccountId: sourceAccountId,
        toAccountId: accountId,
        fromEnvelope: UNASSIGNED_ENVELOPE,
        toEnvelope: UNASSIGNED_ENVELOPE,
        description: "Distribute money",
      });
    }
    for (const line of funded) {
      await addAllocation(actor, {
        date,
        accountId: line.accountId,
        from: UNASSIGNED_ENVELOPE,
        to: { kind: "category", id: line.categoryId },
        amountCents: line.amountCents,
      });
    }
  });
}
