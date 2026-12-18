/**
 * The vocabulary of the sales pipeline. These columns are plain strings in the
 * database, so every write path checks the word here first and stores the
 * canonical lower-case form the screens compare against.
 */
export const LEAD_STAGES = ["new", "contacted", "qualified", "viewing", "offer", "negotiation", "won", "lost"] as const;
export type LeadStage = (typeof LEAD_STAGES)[number];

/**
 * A lead moves forward or it is lost; it never jumps from "new" to "won" and it
 * never goes back to "new" except when a lost lead is re-opened deliberately.
 */
export const LEAD_TRANSITIONS: Record<LeadStage, readonly LeadStage[]> = {
  new: ["contacted", "qualified", "lost"],
  contacted: ["qualified", "viewing", "lost"],
  qualified: ["viewing", "offer", "negotiation", "won", "lost"],
  viewing: ["offer", "negotiation", "qualified", "lost"],
  offer: ["negotiation", "won", "qualified", "lost"],
  negotiation: ["won", "lost"],
  won: [],
  lost: ["new"],
};

export const VIEWING_OUTCOMES = ["interested", "not_interested", "follow_up", "no_show"] as const;
export const OFFER_STATUSES = ["pending", "accepted", "rejected", "withdrawn", "expired"] as const;
export const RESERVATION_STATUSES = ["active", "converted", "cancelled", "expired"] as const;
export const CONTRACT_STATUSES = ["draft", "active", "completed", "cancelled"] as const;
export const INSTALLMENT_STATUSES = ["pending", "partial", "paid", "void"] as const;
export const COMMISSION_STATUSES = ["pending", "approved", "paid", "cancelled"] as const;
export const PAYMENT_METHODS = ["cash", "bank_transfer", "cheque", "card", "online"] as const;
/** A reversal and a refund are ledger entries, not methods the user picks. */
export const LEDGER_METHODS = ["reversal", "refund"] as const;

/** Unit occupancy as the sales flow writes it (leasing writes "occupied"). */
export const UNIT_OCCUPANCY = ["vacant", "reserved", "sold", "occupied", "maintenance"] as const;

export function canMoveLead(from: string, to: string): boolean {
  const allowed = LEAD_TRANSITIONS[from as LeadStage];
  return !!allowed && allowed.includes(to as LeadStage);
}
