import { toast } from "sonner";
import { undoToast } from "@/components/app/withUndo";
import type { Actor } from "@/lib/commands/accounts";
import type { BulkResult } from "@/lib/commands/bulk";
import { removeRows, restoreRows } from "@/lib/commands/rows";
import { confirm } from "@/lib/confirm";
import type { ListRow } from "@/lib/transactions/filter";
import { errorMessage } from "@/lib/utils";
import { reportBulk, reportFailures, rowsCount } from "./bulkFeedback";
import { confirmRemoval } from "./confirmRemoval";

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
  const already = rows.length === 1 ? "It's already removed." : "They're already removed.";
  if (!reportBulk(result, rows, already)) return false;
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
