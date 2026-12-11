import { useState } from "react";
import { AllocationForm } from "@/components/allocations/AllocationForm";
import { FormSheet } from "@/components/app/FormSheet";
import { NewEntryForm, useEntryData, useNewEntry } from "@/components/transactions/NewEntryForm";
import { TransferForm } from "@/components/transactions/TransferForm";
import type { AllocationRow } from "@/lib/allocations/projection";
import type { Actor } from "@/lib/commands/accounts";
import { MOVE_DIRECTION, type MoveType } from "@/lib/transactions/newEntry";
import type { TransferRow } from "@/lib/transfers/projection";

/**
 * Edits a saved transfer or allocation, with no type switch; otherwise makes a
 * new move. Opens once its reads have arrived, so the sheet never fills in after it shows.
 */
export function MoveMoneyDialog({
  actor,
  transfer,
  allocation,
  initialType = "accounts",
  initialAccountId,
  onClose,
}: {
  actor: Actor;
  transfer?: TransferRow;
  allocation?: AllocationRow;
  /** Where a new move starts. */
  initialType?: MoveType;
  /** A new move's account, when it's one of the choices. */
  initialAccountId?: string;
  onClose: () => void;
}) {
  const data = useEntryData();
  const [entry, dispatch] = useNewEntry({
    direction: MOVE_DIRECTION,
    moveType: initialType,
    amount: undefined,
  });
  const [editedAmount, setEditedAmount] = useState(
    transfer?.amountCents ?? allocation?.amountCents
  );
  if (!data) return null;

  const edit = {
    actor,
    accounts: data.accounts,
    retiredAccounts: data.retiredAccounts,
    categories: data.categories,
    amount: editedAmount,
    onAmountChange: setEditedAmount,
    onClose,
  };
  const moveType = transfer ? "accounts" : allocation ? "categories" : entry.moveType;
  return (
    <FormSheet
      title={transfer ? "Edit transfer" : allocation ? "Edit allocation" : "Move money"}
      description={
        moveType === "categories" &&
        "Moves money between categories, Card Payments and Unassigned inside one account. The balance doesn't change."
      }
      onClose={onClose}
    >
      {transfer ? (
        <TransferForm {...edit} transfer={transfer} />
      ) : allocation ? (
        <AllocationForm {...edit} allocation={allocation} money={data.money} />
      ) : (
        <NewEntryForm
          actor={actor}
          data={data}
          entry={entry}
          dispatch={dispatch}
          withDirection={false}
          initialAccountId={initialAccountId}
          onClose={onClose}
        />
      )}
    </FormSheet>
  );
}
