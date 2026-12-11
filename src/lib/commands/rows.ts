import type { TransactionStatus } from "@/lib/transactions/events";
import { isCorrection, isTransaction, isTransfer, type ListRow } from "@/lib/transactions/filter";
import type { Actor } from "./accounts";
import type { BulkResult } from "./bulk";
import { removeBalanceCorrections, restoreBalanceCorrections } from "./corrections";
import { removeTransactions, restoreTransactions, setTransactionsStatus } from "./transactions";
import { removeTransfers, restoreTransfers, setTransfersStatus } from "./transfers";

type BulkCommand = (ids: string[]) => Promise<BulkResult>;

interface ByKind {
  transactions: BulkCommand;
  transfers: BulkCommand;
  corrections?: BulkCommand;
}

/** Runs each kind's bulk command on its own part of the rows; a kind without one is left out. */
async function byKind(rows: ListRow[], commands: ByKind): Promise<BulkResult> {
  const idsOf = (matches: (row: ListRow) => boolean) => rows.filter(matches).map((row) => row.id);
  const results = [
    await commands.transactions(idsOf(isTransaction)),
    await commands.transfers(idsOf(isTransfer)),
    (await commands.corrections?.(idsOf(isCorrection))) ?? { changed: [], failed: [] },
  ];
  return {
    changed: results.flatMap((result) => result.changed),
    failed: results.flatMap((result) => result.failed),
  };
}

export const removeRows = (actor: Actor, rows: ListRow[]) =>
  byKind(rows, {
    transactions: (ids) => removeTransactions(actor, ids),
    transfers: (ids) => removeTransfers(actor, ids),
    corrections: (ids) => removeBalanceCorrections(actor, ids),
  });

export const restoreRows = (actor: Actor, rows: ListRow[]) =>
  byKind(rows, {
    transactions: (ids) => restoreTransactions(actor, ids),
    transfers: (ids) => restoreTransfers(actor, ids),
    corrections: (ids) => restoreBalanceCorrections(actor, ids),
  });

/** A balance correction is always cleared (ADR 0009), so it is left out. */
export const setRowsStatus = (actor: Actor, rows: ListRow[], status: TransactionStatus) =>
  byKind(rows, {
    transactions: (ids) => setTransactionsStatus(actor, ids, status),
    transfers: (ids) => setTransfersStatus(actor, ids, status),
  });
