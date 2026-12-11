import { confirm } from "@/lib/confirm";
import { formatPHP, type Cents } from "@/lib/currency";

/** "Remove “Lunch” ₱250.00?", or "Remove ₱250.00?" for a record named only by its amount. */
export function removalQuestion(name: string, amountCents: Cents) {
  const amount = formatPHP(amountCents);
  return name === "" || name === amount ? `Remove ${amount}?` : `Remove “${name}” ${amount}?`;
}

export const confirmRemoval = (name: string, amountCents: Cents) =>
  confirm({
    title: removalQuestion(name, amountCents),
    description: "You can undo it right after.",
    confirmLabel: "Remove",
    destructive: true,
  });
