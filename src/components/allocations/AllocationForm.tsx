import { useActionState, useRef, useState, type ReactNode } from "react";
import { toast } from "sonner";
import { AccountSelect } from "@/components/accounts/AccountSelect";
import { ActionForm } from "@/components/app/ActionForm";
import { Combobox } from "@/components/app/Combobox";
import { Field } from "@/components/app/Field";
import { FormFooter, FULL_ROW } from "@/components/app/FormSheet";
import { FormError } from "@/components/app/FormError";
import { changeWithUndo } from "@/components/app/withUndo";
import { Input } from "@/components/app/Input";
import { Money } from "@/components/app/Money";
import { Notice } from "@/components/app/Notice";
import { SubmitButton } from "@/components/app/SubmitButton";
import { AmountField } from "@/components/transactions/EntryFields";
import { useFocusFirstProblem } from "@/hooks/useFocusFirstProblem";
import type { AccountRow } from "@/lib/accounts/projection";
import { sameEnvelope, type Envelope } from "@/lib/allocations/events";
import type { AllocationRow } from "@/lib/allocations/projection";
import type { CategoryList } from "@/lib/categories/projection";
import {
  allocationAccountChoices,
  allocationEnvelopeChoices,
  envelopeRowsOf,
  type Side,
} from "@/lib/allocations/choices";
import type { Actor } from "@/lib/commands/accounts";
import {
  addAllocation,
  editAllocation,
  removeAllocation,
  restoreAllocation,
  type AllocationInput,
} from "@/lib/commands/allocations";
import {
  AMOUNT_PROBLEM,
  diffCents,
  formatPHP,
  isAmount,
  parsePHPSafe,
  sumCents,
  type Cents,
} from "@/lib/currency";
import { moneyIn, type AccountMoney, type Envelopes } from "@/lib/transactions/money";
import { errorMessage } from "@/lib/utils";
import {
  envelopeFromKey,
  envelopeKey,
  groupEnvelopeChoices,
  type EnvelopeChoiceGroup,
} from "./envelopes";
import { todayLocalDate } from "@/lib/utils/dates";

/** Add when `allocation` is left out; edit otherwise. */
export function AllocationForm({
  actor,
  allocation,
  initialAccountId,
  accounts,
  retiredAccounts,
  categories,
  money,
  amount,
  onAmountChange,
  choices,
  onClose,
}: {
  actor: Actor;
  allocation?: AllocationRow;
  /** A new move's account, when it's one of the choices; ignored by an edit. */
  initialAccountId?: string;
  accounts: AccountRow[];
  retiredAccounts: AccountRow[];
  categories: CategoryList;
  money: Map<string, AccountMoney>;
  amount: Cents | undefined;
  onAmountChange: (amount: Cents | undefined) => void;
  /** The switches a new entry offers, under the amount. */
  choices?: ReactNode;
  onClose: () => void;
}) {
  const allAccounts = [...accounts, ...retiredAccounts];
  const accountChoices = allocationAccountChoices(allAccounts, allocation);

  if (accountChoices.length === 0) {
    return (
      <div className="space-y-4">
        {choices}
        <p className="text-body text-muted-foreground">
          Add a bank, cash or e-wallet account first.
        </p>
      </div>
    );
  }
  return (
    <AllocationFields
      actor={actor}
      allocation={allocation}
      initialAccountId={initialAccountId}
      accounts={accountChoices}
      allAccounts={allAccounts}
      categories={categories}
      money={money}
      amount={amount}
      onAmountChange={onAmountChange}
      choices={choices}
      onClose={onClose}
    />
  );
}

const UNCHOSEN = "";

type MoveProblems = Partial<Record<"amount" | "from" | "to" | "form", string>>;

const NO_PROBLEMS: MoveProblems = {};

/**
 * What the source envelope would hold after this move. An edit's own earlier
 * move is taken back first, so changing ₱8,000 to ₱9,000 checks the ₱1,000 more.
 */
function moneyLeft(
  envelopes: Envelopes | null | undefined,
  from: Envelope,
  amount: Cents,
  ownMove: AllocationRow | null
): Cents {
  let held = moneyIn(envelopes, from);
  if (ownMove && sameEnvelope(ownMove.from, from)) held = sumCents([held, ownMove.amountCents]);
  if (ownMove && sameEnvelope(ownMove.to, from)) held = diffCents(held, ownMove.amountCents);
  return diffCents(held, amount);
}

function AllocationFields({
  actor,
  allocation,
  initialAccountId,
  accounts,
  allAccounts,
  categories,
  money,
  amount,
  onAmountChange,
  choices,
  onClose,
}: {
  actor: Actor;
  allocation?: AllocationRow;
  initialAccountId?: string;
  accounts: AccountRow[];
  /** Every account, retired ones too: cards name Card Payments. */
  allAccounts: AccountRow[];
  categories: CategoryList;
  money: Map<string, AccountMoney>;
  amount: Cents | undefined;
  onAmountChange: (amount: Cents | undefined) => void;
  choices?: ReactNode;
  onClose: () => void;
}) {
  const [accountId, setAccountId] = useState(
    allocation?.accountId ??
      accounts.find((account) => account.id === initialAccountId)?.id ??
      accounts[0]?.id ??
      ""
  );
  const [fromKey, setFromKey] = useState(allocation ? envelopeKey(allocation.from) : "unassigned");
  const amountRef = useRef<HTMLInputElement>(null);
  const [toKey, setToKey] = useState(allocation ? envelopeKey(allocation.to) : UNCHOSEN);
  const account = accounts.find((choice) => choice.id === accountId);
  const envelopes = money.get(accountId)?.envelopes;

  const rows = envelopeRowsOf(categories, allAccounts);
  // shortcut: hides a Card Payment that is empty here, paid from elsewhere and not the current one, though the rule permits it; leaving it would only overdraw it.
  const worthLeaving = (envelope: Envelope) =>
    envelope.kind !== "card_payment" ||
    moneyIn(envelopes, envelope) !== 0 ||
    (allocation !== undefined && sameEnvelope(allocation.from, envelope)) ||
    allAccounts.some(
      (card) => card.id === envelope.id && !card.retired && card.payingAccountId === accountId
    );
  const choicesFor = (side: Side) => {
    const permitted = account ? allocationEnvelopeChoices(side, account, rows, allocation) : [];
    return groupEnvelopeChoices(
      side === "from" ? permitted.filter(worthLeaving) : permitted,
      categories,
      allAccounts
    );
  };
  const fromChoices = choicesFor("from");
  const toChoices = choicesFor("to");
  // A category or card of another visibility can't follow the account change.
  const shownKey = (key: string, groups: EnvelopeChoiceGroup[], fallback: string) =>
    key === "unassigned" ||
    groups.some((group) => group.choices.some((choice) => envelopeKey(choice.envelope) === key))
      ? key
      : fallback;
  const shownFromKey = shownKey(fromKey, fromChoices, "unassigned");
  const shownToKey = shownKey(toKey, toChoices, UNCHOSEN);

  const from = envelopeFromKey(shownFromKey);
  const ownMove = allocation?.accountId === accountId ? allocation : null;
  const left = from && amount !== undefined ? moneyLeft(envelopes, from, amount, ownMove) : null;
  const fromLabel =
    fromChoices
      .flatMap((group) => group.choices)
      .find((choice) => from && sameEnvelope(choice.envelope, from))?.label ?? "Unassigned";

  const [problems, saveAction] = useActionState(
    async (_previous: MoveProblems, formData: FormData): Promise<MoveProblems> => {
      const parsed = parsePHPSafe(String(formData.get("amount") ?? ""));
      if (!parsed.success) return { amount: parsed.error.message };
      if (!isAmount(parsed.value)) return { amount: AMOUNT_PROBLEM };
      const from = envelopeFromKey(String(formData.get("from") ?? ""));
      if (!from) return { from: "Choose where the money comes from." };
      const to = envelopeFromKey(String(formData.get("to") ?? ""));
      if (!to) return { to: "Choose where the money goes." };
      const input: AllocationInput = {
        date: String(formData.get("date") ?? ""),
        accountId: String(formData.get("accountId") ?? ""),
        from,
        to,
        amountCents: parsed.value,
      };
      try {
        if (allocation) {
          if (await editAllocation(actor, allocation.id, input)) toast.success("Allocation saved");
        } else {
          await addAllocation(actor, input);
          toast.success("Money moved");
        }
        onClose();
        return NO_PROBLEMS;
      } catch (caught) {
        return { form: errorMessage(caught, "Couldn't move the money.") };
      }
    },
    NO_PROBLEMS
  );

  const formRef = useFocusFirstProblem(problems);

  const remove = () => {
    if (!allocation) return;
    onClose();
    void changeWithUndo({
      change: () => removeAllocation(actor, allocation.id),
      undo: () => restoreAllocation(actor, allocation.id),
      done: `Removed the ${formatPHP(allocation.amountCents)} allocation`,
      failed: "Couldn't remove the allocation.",
      undoFailed: "Couldn't restore the allocation.",
    });
  };

  return (
    <ActionForm
      ref={formRef}
      action={saveAction}
      noValidate
      className="space-y-4"
      aria-label={allocation ? "Edit allocation" : "Move money"}
    >
      <div className="grid grid-cols-1 gap-4 @[480px]:grid-cols-2">
        <AmountField
          value={amount}
          onChange={onAmountChange}
          error={problems.amount}
          inputRef={amountRef}
          className={choices ? FULL_ROW : undefined}
        />
        {choices}
        <Field label="Date">
          <Input
            name="date"
            type="date"
            required
            defaultValue={allocation?.date ?? todayLocalDate()}
          />
        </Field>
        <div className={FULL_ROW}>
          <Field label="Account">
            {(control) => (
              <AccountSelect
                {...control}
                name="accountId"
                accounts={accounts}
                value={accountId}
                onValueChange={setAccountId}
              />
            )}
          </Field>
        </div>
        <EnvelopeSelect
          side="from"
          label="From"
          value={shownFromKey}
          onChange={setFromKey}
          groups={fromChoices}
          envelopes={envelopes}
          error={problems.from}
        />
        <EnvelopeSelect
          side="to"
          label="To"
          value={shownToKey}
          onChange={setToKey}
          groups={toChoices}
          envelopes={envelopes}
          error={problems.to}
        />
      </div>

      <div aria-live="polite">
        {left !== null && left < 0 && account && (
          <Notice tone="warning">
            This leaves {fromLabel} in {account.name} at <Money kind="balance" cents={left} />. You
            can still move it; it shows in red until money comes in.
          </Notice>
        )}
      </div>

      <FormError>{problems.form ?? null}</FormError>
      <FormFooter destructive={allocation && { label: "Remove", onClick: remove }}>
        <SubmitButton pendingText="Saving…">{allocation ? "Save" : "Move money"}</SubmitButton>
      </FormFooter>
    </ActionForm>
  );
}

function EnvelopeSelect({
  side,
  label,
  value,
  onChange,
  groups,
  envelopes,
  error,
}: {
  side: Side;
  label: string;
  value: string;
  onChange: (key: string) => void;
  groups: EnvelopeChoiceGroup[];
  envelopes: Envelopes | null | undefined;
  error?: string;
}) {
  const amount = (envelope: Envelope) => (
    <Money kind="balance" cents={moneyIn(envelopes, envelope)} />
  );
  return (
    <Field label={label} error={error}>
      {(control) => (
        <Combobox
          {...control}
          name={side}
          className="w-full"
          placeholder="Choose"
          value={value}
          onValueChange={onChange}
          groups={[
            {
              options: [
                {
                  value: "unassigned",
                  label: "Unassigned",
                  content: <>Unassigned · {amount({ kind: "unassigned" })}</>,
                },
              ],
            },
            ...groups.map((group) => ({
              label: group.label,
              options: group.choices.map((choice) => ({
                value: envelopeKey(choice.envelope),
                label: choice.label,
                content: (
                  <>
                    {choice.label} · {amount(choice.envelope)}
                  </>
                ),
              })),
            })),
          ]}
        />
      )}
    </Field>
  );
}
