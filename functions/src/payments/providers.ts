/* ═══════════════ Routeur multi-fournisseurs de paiement ═══════════════
   Phase 1 : BisoPay (CEMAC XAF + UEMOA XOF + International Carte/PayPal).
   L'interface reste prête pour brancher Stripe / Apple IAP / Google Play
   sans toucher au catalogue, au ledger ni aux récompenses. */

export type PaymentProviderId =
  | "bisopay"
  | "stripe"
  | "mtn_momo"
  | "orange_money"
  | "apple"
  | "google"
  | "simulated";

export type PaymentStatus =
  | "pending"
  | "processing"
  | "awaiting_validation"
  | "paid"
  | "refused"
  | "expired"
  | "refunded";

export interface CreatePaymentInput {
  orderId: string;
  amountXaf: number;
  uid: string;
}

export interface PaymentProvider {
  readonly id: PaymentProviderId;
  readonly simulated: boolean;
  createIntent(input: CreatePaymentInput): Promise<{ externalRef: string; status: PaymentStatus }>;
  verify(externalRef: string): Promise<{ status: PaymentStatus; receiptId?: string }>;
}

class SimulationAdapter implements PaymentProvider {
  readonly simulated = true;
  constructor(readonly id: PaymentProviderId) {}
  async createIntent(input: CreatePaymentInput) {
    return { externalRef: `${this.id}_${input.orderId}`, status: "pending" as const };
  }
  async verify(externalRef: string) {
    return { status: "paid" as const, receiptId: `sim_${externalRef}` };
  }
}

const simulatedProviders = new Map<PaymentProviderId, PaymentProvider>(
  (["mtn_momo", "orange_money", "apple", "google", "simulated"] as const)
    .map((id) => [id, new SimulationAdapter(id)]),
);

export function paymentProvider(id: string): PaymentProvider | null {
  return simulatedProviders.get(id as PaymentProviderId) ?? null;
}

export function isBisoPayProvider(id: string): boolean {
  return id === "bisopay";
}
