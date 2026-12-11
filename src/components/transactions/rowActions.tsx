import { useTransition } from "react";
import { CircleCheck, CircleDashed, Trash2 } from "lucide-react";
import { toast } from "sonner";
import { Button } from "@/components/app/Button";
import type { Actor } from "@/lib/commands/accounts";
import { setRowsStatus } from "@/lib/commands/rows";
import type { TransactionStatus } from "@/lib/transactions/events";
import { isCorrection, statusOf, type ListRow } from "@/lib/transactions/filter";
import { errorMessage } from "@/lib/utils";
import { removeRowsWithUndo } from "./removeRowsWithUndo";

const OTHER_STATUS: Record<TransactionStatus, TransactionStatus> = {
  cleared: "pending",
  pending: "cleared",
};

/**
 * Flips a row between cleared and pending. A balance correction is always
 * cleared, so it has no status to change (`canToggle` is false).
 */
export function useStatusToggle(actor: Actor, row: ListRow) {
  const [changing, startChanging] = useTransition();
  const toggleTo = OTHER_STATUS[statusOf(row)];
  const toggle = (onChanged?: () => void) =>
    startChanging(async () => {
      try {
        const { failed } = await setRowsStatus(actor, [row], toggleTo);
        if (failed[0]) throw new Error(failed[0].reason);
        onChanged?.();
      } catch (caught) {
        toast.error(errorMessage(caught, "Couldn't change the status."));
      }
    });
  return { canToggle: !isCorrection(row), toggleTo, changing, toggle };
}

/** A row's quick actions: mark cleared or pending, and remove. */
export function RowQuickActions({
  actor,
  row,
  label,
}: {
  actor: Actor;
  row: ListRow;
  label: string;
}) {
  const { canToggle, toggleTo, changing, toggle } = useStatusToggle(actor, row);
  const StatusIcon = toggleTo === "cleared" ? CircleCheck : CircleDashed;
  return (
    <>
      {canToggle && (
        <Button
          variant="ghost"
          size="icon-sm"
          aria-label={`Mark ${label} ${toggleTo}`}
          disabled={changing}
          onClick={() => toggle()}
        >
          <StatusIcon aria-hidden="true" />
        </Button>
      )}
      <Button
        variant="ghost"
        size="icon-sm"
        aria-label={`Remove ${label}`}
        onClick={() => void removeRowsWithUndo(actor, [row], label)}
      >
        <Trash2 aria-hidden="true" />
      </Button>
    </>
  );
}
