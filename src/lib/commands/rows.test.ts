import { beforeEach, describe, expect, it } from "vitest";
import { parsePHP } from "@/lib/currency";
import { resetLocalDatabase } from "@/lib/dexie/reset";
import { listUnpushed } from "@/lib/events/log";
import { getBalanceCorrection } from "@/lib/corrections/projection";
import { getTransaction } from "@/lib/transactions/projection";
import { getTransfer } from "@/lib/transfers/projection";
import type { ListRow } from "@/lib/transactions/filter";
import { HOUSEHOLD } from "@/test/events";
import { createAccount } from "./accounts";
import { recordBalanceCorrection } from "./corrections";
import { removeRows, restoreRows, setRowsStatus } from "./rows";
import { addTransaction } from "./transactions";
import { addTransfer } from "./transfers";

const MEMBER = { householdId: HOUSEHOLD, userId: "user-a" };

const account = async (name: string) =>
  (
    await createAccount(MEMBER, {
      name,
      type: "bank",
      startingBalanceCents: parsePHP("1000"),
    })
  ).id;

let transactionId: string;
let transferId: string;
let correctionId: string;

async function readRows(): Promise<ListRow[]> {
  const rows = await Promise.all([
    getTransaction(transactionId),
    getTransfer(transferId),
    getBalanceCorrection(correctionId),
  ]);
  return rows.filter((row) => row !== undefined);
}

beforeEach(async () => {
  await resetLocalDatabase();
  const bankId = await account("BPI");
  const walletId = await account("Wallet");
  transactionId = (
    await addTransaction(MEMBER, {
      date: "2026-10-12",
      type: "expense",
      amountCents: parsePHP("250"),
      accountId: bankId,
      categoryId: null,
      description: "Lunch",
    })
  ).id;
  transferId = (
    await addTransfer(MEMBER, {
      date: "2026-10-12",
      amountCents: parsePHP("100"),
      fromAccountId: bankId,
      toAccountId: walletId,
      fromEnvelope: { kind: "unassigned" },
      toEnvelope: { kind: "unassigned" },
      description: "",
      notes: "",
    })
  ).id;
  const correction = await recordBalanceCorrection(MEMBER, {
    accountId: walletId,
    date: "2026-10-12",
    actualBalanceCents: parsePHP("1050"),
    envelope: { kind: "unassigned" },
  });
  if (!correction) throw new Error("Expected a correction");
  correctionId = correction.id;
});

describe("row actions over a mixed selection", () => {
  it("removes and restores a transaction, a transfer and a correction", async () => {
    const removed = await removeRows(MEMBER, await readRows());
    expect(removed).toEqual({
      changed: [transactionId, transferId, correctionId],
      failed: [],
    });
    expect((await readRows()).map((row) => row.removed)).toEqual([true, true, true]);

    const restored = await restoreRows(MEMBER, await readRows());
    expect(restored.changed).toHaveLength(3);
    expect((await readRows()).map((row) => row.removed)).toEqual([false, false, false]);
  });

  it("sets the status of transactions and transfers, leaving the correction as it is", async () => {
    const before = await readRows();
    const result = await setRowsStatus(MEMBER, before, "pending");
    expect(result).toEqual({ changed: [transactionId, transferId], failed: [] });
    const after = await readRows();
    expect(after.map((row) => ("status" in row ? row.status : "none"))).toEqual([
      "pending",
      "pending",
      "none",
    ]);
    expect(after[2]).toEqual(before[2]);
  });

  it("appends nothing for a row already at the asked status", async () => {
    const appended = (await listUnpushed(1000)).length;
    const result = await setRowsStatus(MEMBER, await readRows(), "cleared");
    expect(result).toEqual({ changed: [], failed: [] });
    expect(await listUnpushed(1000)).toHaveLength(appended);
  });
});
