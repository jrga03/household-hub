import { useState } from "react";
import { FormSheet } from "@/components/app/FormSheet";
import type { Actor } from "@/lib/commands/accounts";
import { MOVE_DIRECTION } from "@/lib/transactions/newEntry";
import type { TransactionRow } from "@/lib/transactions/projection";
import { NewEntryForm, useEntryData, useNewEntry } from "./NewEntryForm";
import { TransactionForm } from "./TransactionForm";

/** Add when `transaction` is left out; edit otherwise. */
export function TransactionDialog({
  actor,
  transaction,
  onClose,
}: {
  actor: Actor;
  transaction?: TransactionRow;
  onClose: () => void;
}) {
  const data = useEntryData();
  const [entry, dispatch] = useNewEntry({
    direction: "expense",
    moveType: "accounts",
    amount: undefined,
  });
  const [editedAmount, setEditedAmount] = useState(transaction?.amountCents);
  const title = transaction
    ? "Edit transaction"
    : entry.direction === MOVE_DIRECTION
      ? "Move money"
      : "Add transaction";

  return (
    <FormSheet title={title} onClose={onClose}>
      {data &&
        (transaction ? (
          <TransactionForm
            actor={actor}
            transaction={transaction}
            accounts={data.accounts}
            retiredAccounts={data.retiredAccounts}
            categories={data.categories}
            amount={editedAmount}
            onAmountChange={setEditedAmount}
            onClose={onClose}
          />
        ) : (
          <NewEntryForm
            actor={actor}
            data={data}
            entry={entry}
            dispatch={dispatch}
            withDirection
            onClose={onClose}
          />
        ))}
    </FormSheet>
  );
}
