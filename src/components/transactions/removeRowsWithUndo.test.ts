import { beforeEach, describe, expect, it, vi } from "vitest";
import { toast } from "sonner";
import { createAccount } from "@/lib/commands/accounts";
import { addTransaction, removeTransactions } from "@/lib/commands/transactions";
import { addTransfer } from "@/lib/commands/transfers";
import { confirm } from "@/lib/confirm";
import { parsePHP } from "@/lib/currency";
import { resetLocalDatabase } from "@/lib/dexie/reset";
import type { ListRow } from "@/lib/transactions/filter";
import { getTransaction, listTransactions } from "@/lib/transactions/projection";
import { getTransfer } from "@/lib/transfers/projection";
import { HOUSEHOLD } from "@/test/events";
import { removeRowsWithUndo } from "./removeRowsWithUndo";

vi.mock("sonner", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));
vi.mock("@/lib/confirm", () => ({ confirm: vi.fn(() => Promise.resolve(true)) }));

const MEMBER = { householdId: HOUSEHOLD, userId: "user-a" };

let rows: ListRow[];
let lunch: ListRow;

beforeEach(async () => {
  vi.clearAllMocks();
  await resetLocalDatabase();
  const account = async (name: string) =>
    (
      await createAccount(MEMBER, {
        name,
        type: "bank",
        startingBalanceCents: parsePHP("1000"),
      })
    ).id;
  const bankId = await account("BPI");
  const walletId = await account("Wallet");
  const transaction = await addTransaction(MEMBER, {
    date: "2026-10-12",
    type: "expense",
    amountCents: parsePHP("250"),
    accountId: bankId,
    categoryId: null,
    description: "Lunch",
  });
  const transfer = await addTransfer(MEMBER, {
    date: "2026-10-12",
    amountCents: parsePHP("100"),
    fromAccountId: bankId,
    toAccountId: walletId,
    fromEnvelope: { kind: "unassigned" },
    toEnvelope: { kind: "unassigned" },
    description: "",
    notes: "",
  });
  const transactionRow = await getTransaction(transaction.id);
  const transferRow = await getTransfer(transfer.id);
  if (!transactionRow || !transferRow) throw new Error("Expected both rows");
  lunch = transactionRow;
  rows = [transactionRow, transferRow];
});

const undoOf = () => {
  const options = vi.mocked(toast.success).mock.calls[0]?.[1];
  return (options?.action as { onClick: () => void } | undefined)?.onClick;
};

const removedFlags = async () => [
  (await getTransaction(lunch.id))?.removed,
  (await getTransfer(rows[1]?.id ?? ""))?.removed,
];

describe("removeRowsWithUndo", () => {
  it("names one row in the confirm and the toast, and Undo restores it", async () => {
    expect(await removeRowsWithUndo(MEMBER, [lunch], "Lunch")).toBe(true);

    expect(vi.mocked(confirm).mock.calls[0]?.[0].title).toBe("Remove “Lunch” ₱250.00?");
    expect(vi.mocked(toast.success).mock.calls[0]?.[0]).toBe("Removed Lunch");
    expect(await listTransactions()).toEqual([]);

    undoOf()?.();
    await vi.waitFor(async () => expect(await listTransactions()).toHaveLength(1));
  });

  it("counts several rows of mixed kinds, and Undo restores them all", async () => {
    expect(await removeRowsWithUndo(MEMBER, rows)).toBe(true);

    expect(vi.mocked(confirm).mock.calls[0]?.[0].title).toBe(
      "Remove 1 transaction and 1 transfer?"
    );
    expect(vi.mocked(toast.success).mock.calls[0]?.[0]).toBe(
      "Removed 1 transaction and 1 transfer"
    );
    expect(await removedFlags()).toEqual([true, true]);

    undoOf()?.();
    await vi.waitFor(async () => expect(await removedFlags()).toEqual([false, false]));
  });

  it("says so when the row is already removed", async () => {
    await removeTransactions(MEMBER, [lunch.id]);
    expect(await removeRowsWithUndo(MEMBER, [lunch], "Lunch")).toBe(false);
    expect(toast.info).toHaveBeenCalledWith("It's already removed.");
    expect(toast.success).not.toHaveBeenCalled();
  });
});
