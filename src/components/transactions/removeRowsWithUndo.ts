import { toast } from "sonner";
import { undoToast } from "@/components/app/withUndo";
import type { Actor } from "@/lib/commands/accounts";
import type { BulkResult } from "@/lib/commands/bulk";
import { removeRows, restoreRows } from "@/lib/commands/rows";
import { confirm } from "@/lib/confirm";
import { isCorrection, isTransfer, type ListRow } from "@/lib/transactions/filter";
import { countOf, errorMessage } from "@/lib/utils";
import { confirmRemoval } from "./confirmRemoval";

const conjunction = new Intl.ListFormat("en", { type: "conjunction" });

/** "5 transactions", "1 transfer" or "2 transactions, 1 transfer and 1 correction". */
function rowsCount(ids: string[], rows: ListRow[]): string {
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

function confirmRows(rows: ListRow[], label: string | undefined) {
  const [only] = rows;
  if (rows.length === 1 && only && label !== undefined) {
    return confirmRemoval(label, only.amountCents);
  }
  return confirm({
    title: `Remove ${rowsCount(
      rows.map((row) => row.id),
      rows
    )}?`,
    description: "You can undo it right after.",
    confirmLabel: "Remove",
    destructive: true,
  });
}

/**
 * Asks first, then removes the rows, offering Undo (restore events) in the
 * toast. One row is named by `label` when it has one. Resolves whether any row was removed.
 */
export async function removeRowsWithUndo(
  actor: Actor,
  rows: ListRow[],
  label?: string
): Promise<boolean> {
  if (!(await confirmRows(rows, label))) return false;
  let result: BulkResult;
  try {
    result = await removeRows(actor, rows);
  } catch (caught) {
    toast.error(errorMessage(caught, "Couldn't remove it."));
    return false;
  }
  reportFailures(result, rows);
  if (result.changed.length === 0) {
    if (result.failed.length === 0) {
      toast.info(rows.length === 1 ? "It's already removed." : "They're already removed.");
    }
    return false;
  }
  const removed = rows.filter((row) => result.changed.includes(row.id));
  const named = rows.length === 1 && label;
  undoToast(
    named ? `Removed ${label}` : `Removed ${rowsCount(result.changed, rows)}`,
    () =>
      void restoreRows(actor, removed).then(
        (restored) => reportFailures(restored, rows),
        (caught: unknown) => toast.error(errorMessage(caught, "Couldn't restore it."))
      )
  );
  return true;
}
