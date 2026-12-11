import { toast } from "sonner";
import type { BulkResult } from "@/lib/commands/bulk";
import { isCorrection, isTransfer, type ListRow } from "@/lib/transactions/filter";
import { countOf } from "@/lib/utils";

const conjunction = new Intl.ListFormat("en", { type: "conjunction" });

/** "5 transactions", "1 transfer" or "2 transactions, 1 transfer and 1 correction". */
export function rowsCount(ids: string[], rows: ListRow[]): string {
  const counted = rows.filter((row) => ids.includes(row.id));
  const transfers = counted.filter(isTransfer).length;
  const corrections = counted.filter(isCorrection).length;
  const transactions = ids.length - transfers - corrections;
  const parts = [
    transactions > 0 || transfers + corrections === 0
      ? countOf(transactions, "transaction", "transactions")
      : null,
    transfers > 0 ? countOf(transfers, "transfer", "transfers") : null,
    corrections > 0 ? countOf(corrections, "correction", "corrections") : null,
  ];
  return conjunction.format(parts.filter((part) => part !== null));
}

export function reportFailures(result: BulkResult, rows: ListRow[]) {
  const [first] = result.failed;
  if (!first) return;
  const failedIds = result.failed.map((failure) => failure.id);
  toast.error(`${rowsCount(failedIds, rows)} unchanged: ${first.reason}`);
}

/**
 * Reports a bulk command's failures, or `already` when nothing changed and
 * nothing failed. Resolves whether any row changed.
 */
export function reportBulk(result: BulkResult, rows: ListRow[], already: string): boolean {
  reportFailures(result, rows);
  if (result.changed.length > 0) return true;
  if (result.failed.length === 0) toast.info(already);
  return false;
}
