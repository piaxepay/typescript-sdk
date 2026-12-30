export type Amount = number | string;
export type JsonObject = Record<string, unknown>;

export type PaymentMethod =
  | "piaxis"
  | "piaxis_external"
  | "mtn"
  | "airtel"
  | "card"
  | (string & {});

export interface PiaxisAppInfo {
  name: string;
  version?: string;
}

export interface PiaxisErrorReportingOptions {
  enabled?: boolean;
  endpoint?: string;
  includeStack?: boolean;
  metadata?: JsonObject;
}

export interface PiaxisClientOptions {
  apiKey?: string;
  accessToken?: string;
  piaxisClientId?: string;
  baseUrl?: string;
  fetch?: typeof fetch;
  timeoutMs?: number;
  appInfo?: PiaxisAppInfo;
  errorReporting?: PiaxisErrorReportingOptions;
  /** Milliseconds since the Unix epoch, used for request signature timestamps. Defaults to `Date.now`. */
  clock?: () => number;
}

export interface PiaxisRequestOptions {
  signal?: AbortSignal;
  headers?: Record<string, string>;
}

export interface UserLocation {
  latitude: number;
  longitude: number;
}

export interface TermInput {
  type: string;
  data: JsonObject;
  expiryDate?: string | null;
}

export interface EscrowAllocationInput {
  allocationKey: string;
  amount: Amount;
  sellerReference?: string | null;
  description?: string | null;
  metadata?: JsonObject | null;
}

export interface EscrowAllocationResponse {
  allocationKey: string;
  amount?: string | null;
  sellerReference?: string | null;
  description?: string | null;
  status: string;
  statusReason?: string | null;
  statusUpdatedAt?: string | null;
  metadata?: JsonObject | null;
}

export interface EscrowAllocationSummaryResponse {
  totalCount: number;
  pendingCount: number;
  releasedCount: number;
  reversedCount: number;
  pendingAmount: string;
  releasedAmount: string;
  reversedAmount: string;
}

export interface OAuthAuthorizeParams {
  merchantId: string;
  externalUserId: string;
  redirectUri: string;
  state?: string | null;
  codeChallenge?: string | null;
  codeChallengeMethod?: "S256" | "plain" | (string & {});
}

export interface TokenExchangeInput {
  code: string;
  redirectUri: string;
  clientId: string;
  clientSecret: string;
  grantType?: string;
  codeVerifier?: string;
  refreshToken?: string;
}

export interface AuthorizeTestResponse {
  redirectUrl: string;
  code: string;
  nextStep: string;
  tokenParameters: TokenExchangeInput;
}

export interface TokenResponse {
  accessToken: string;
  tokenType: string;
  expiresIn: number;
  refreshToken: string;
}

export interface EscrowCreateInput {
  receiverId: string;
  amount: Amount;
  currencyCode: string;
  paymentMethod: PaymentMethod;
  terms: TermInput[];
  externalUserId?: string | null;
  userInfo?: JsonObject | null;
  userLocation?: UserLocation | null;
  externalOrderId?: string | null;
  allocations?: EscrowAllocationInput[] | null;
  metadata?: JsonObject | null;
  /**
   * Opt in to pending escrows (sends `Prefer: respond-async`). When the payer has
   * not approved the mobile-money prompt yet, `createEscrow` resolves with
   * `status: "pending_payment"` and `funded: false` instead of failing; the escrow
   * is created once the payment is confirmed. Poll `getEscrow`/`getEscrowStatus`.
   * Off by default.
   */
  respondAsync?: boolean;
}

/**
 * Escrow payment states for an opted-in escrow that is not funded yet:
 * `pending_payment` (waiting for the payer), `payment_failed` (no escrow was
 * created), `payment_needs_review` (being checked; the payer is refunded if needed).
 */
export type EscrowPaymentStatus = "pending_payment" | "payment_failed" | "payment_needs_review";

export interface EscrowResponse {
  id: string;
  amount: string;
  currencyCode: string;
  status: string;
  paymentMethod: string;
  senderId?: string | null;
  receiverId?: string | null;
  createdAt: string;
  updatedAt: string;
  terms: JsonObject[];
  products?: JsonObject[] | null;
  location?: Record<string, number> | null;
  requiredActions?: JsonObject[] | null;
  externalUserId?: string | null;
  balanceEscrowIn?: string | null;
  balanceEscrowOut?: string | null;
  metadata?: JsonObject | null;
  allocations?: EscrowAllocationResponse[] | null;
  allocationSummary?: EscrowAllocationSummaryResponse | null;
  /** `false` while an opted-in escrow waits for payment (see `EscrowPaymentStatus`). */
  funded?: boolean;
  /** Human-readable explanation for a pending, failed or reviewed payment. */
  message?: string | null;
}

export interface ReleaseEscrowInput {
  verificationCode?: string | null;
  verificationMethod?: string;
  userInfo?: JsonObject | null;
  amount?: Amount | null;
  allocationKeys?: string[] | null;
  force?: boolean;
  reason?: string | null;
}

export interface EscrowReleaseResponse {
  status: string;
  escrowId: string;
  amount?: string | null;
  force: boolean;
  reason?: string | null;
  allocationKeys?: string[] | null;
  allocationSummary?: EscrowAllocationSummaryResponse | null;
}

export interface FulfillEscrowTermInput {
  termType: string;
  data: JsonObject;
  userInfo?: JsonObject | null;
}

export type FulfillEscrowTermResponse = JsonObject & {
  status?: string;
  message?: string;
  requiresOtherParty?: boolean;
  escrowId?: string;
  termId?: string;
  termType?: string;
};

export interface ReverseEscrowInput {
  reason?: string | null;
  verificationCode?: string | null;
  verificationMethod?: string;
  userInfo?: JsonObject | null;
  amount?: Amount | null;
  allocationKeys?: string[] | null;
}

export interface ReverseEscrowResponse {
  status: string;
  escrowId: string;
  amount?: string | null;
  reason?: string | null;
  allocationKeys?: string[] | null;
  allocationSummary?: EscrowAllocationSummaryResponse | null;
}

export interface CreateEscrowDisputeInput {
  reason: string;
  initiatorRole?: string | null;
  userInfo?: JsonObject | null;
}

export interface EscrowDisputeResponse {
  message: string;
  disputeId: string;
  initiatorRole: string;
}

export interface EscrowStatusBuyerInfo {
  type: string;
  email?: string | null;
  phoneNumber?: string | null;
  verified?: boolean;
}

export type EscrowTermStatus = JsonObject & {
  termId: string;
  termType: string;
  isMet: boolean;
  metAt?: string | null;
};

export interface EscrowStatusResponse {
  escrowId: string;
  status: string;
  amount: string;
  currency: string;
  paymentMethod: string;
  createdAt: string;
  buyerInfo: EscrowStatusBuyerInfo;
  terms: EscrowTermStatus[];
  allTermsMet: boolean;
  /** `false` while an opted-in escrow waits for payment (see `EscrowPaymentStatus`). */
  funded?: boolean;
  message?: string | null;
}

export interface DisbursementRecipientInput {
  recipientId?: string;
  email?: string;
  phoneNumber?: string;
  amount: Amount;
  reference?: string;
}

export interface DisbursementCreateInput {
  recipients: DisbursementRecipientInput[];
  currency: string;
  paymentMethod: PaymentMethod;
  description?: string;
}

export interface DisbursementResponse {
  disbursementId: string;
  status: string;
  totalAmount: string;
  currency: string;
  recipientCount: number;
  successfulCount: number;
  failedCount: number;
  pendingCount: number;
}

export interface DisbursementDetailResponse extends DisbursementResponse {
  paymentMethod: string;
  description?: string | null;
  createdAt: string;
  completedAt?: string | null;
  cancelledAt?: string | null;
  cancellationReason?: string | null;
  items: JsonObject[];
}

export interface DisbursementListParams {
  status?: string;
  fromDate?: string;
  toDate?: string;
  limit?: number;
  offset?: number;
}

export interface DisbursementListResponse {
  total: number;
  offset: number;
  limit: number;
  results: DisbursementResponse[];
}

export interface CancelDisbursementInput {
  reason?: string;
}

export interface EscrowDisbursementRecipientInput {
  recipientId?: string;
  email?: string;
  phoneNumber?: string;
  amount: Amount;
  terms: TermInput[];
  reference?: string;
}

export interface EscrowDisbursementCreateInput {
  recipients: EscrowDisbursementRecipientInput[];
  currency: string;
  paymentMethod: PaymentMethod;
  description?: string;
  userLocation?: UserLocation;
}

export interface EscrowDisbursementItemResponse {
  recipientId?: string | null;
  email?: string | null;
  phoneNumber?: string | null;
  amount: string;
  escrowId?: string | null;
  status: string;
  termsCount: number;
  reference?: string | null;
}

export interface EscrowDisbursementResponse {
  disbursementId: string;
  status: string;
  totalAmount: string;
  currency: string;
  recipientCount: number;
  successfulCount: number;
  failedCount: number;
  pendingCount: number;
  escrowItems: EscrowDisbursementItemResponse[];
  description?: string | null;
  createdAt: string;
}

export interface EscrowDisbursementSummaryResponse {
  disbursementId: string;
  status: string;
  totalAmount: string;
  currency: string;
  recipientCount: number;
  successfulCount: number;
  failedCount: number;
  pendingCount: number;
  description?: string | null;
  createdAt?: string;
}

export interface EscrowDisbursementListParams {
  status?: string;
  limit?: number;
  offset?: number;
}

export interface EscrowDisbursementListResponse {
  total: number;
  offset: number;
  limit: number;
  results: EscrowDisbursementSummaryResponse[];
}

export interface ReleaseEscrowDisbursementInput {
  force?: boolean;
  reason?: string;
  escrowIds?: string[];
}

export interface CancelledEscrowDisbursementResponse
  extends EscrowDisbursementSummaryResponse {
  cancelledAt?: string | null;
  cancellationReason?: string | null;
}

export interface EscrowDisbursementReleaseResult {
  disbursementId: string;
  force: boolean;
  reason?: string | null;
  releasedCount: number;
  skippedCount: number;
  failedCount: number;
  released: JsonObject[];
  skipped: JsonObject[];
  failed: JsonObject[];
}

export interface RequestOtpInput {
  email?: string | null;
  phoneNumber?: string | null;
}

export interface OtpResponse {
  verificationMethods: {
    emailSent: boolean;
    phoneSent: boolean;
  };
  expiresIn: number;
  otp?: string | null;
}

export interface ShopifyConnectInput {
  storeId: string;
  shopDomain: string;
  /** "direct" (default) or "escrow" */
  paymentMode?: string;
}

export interface ShopifyConnectResponse {
  installUrl: string;
  shopDomain: string;
  paymentMode: string;
}

export interface ShopifyDisconnectResponse {
  shopDomain: string;
  status: string;
}

export interface ShopifySessionStatus {
  sessionId: string;
  status: string;
  amount: string;
  currency: string;
  storeName: string | null;
  shopDomain: string;
  testMode: boolean;
  methods: string[];
  rejectReason: string | null;
}

/** Presentation only, for the Piaxis-hosted billing step of a card payment. */
export interface CheckoutOverrides {
  theme?: "auto" | "light" | "dark";
  primaryColor?: string;
  backgroundColor?: string;
  buttonStyle?: "rounded" | "square" | "pill";
  showLogo?: boolean;
  showSupport?: boolean;
  description?: string;
}

export interface PaymentCreateInput {
  checkout?: CheckoutOverrides;
  amount: Amount;
  currency: string;
  paymentMethod: PaymentMethod;
  recipientId?: string | null;
  userInfo?: JsonObject | null;
  products?: JsonObject[] | null;
  customerPaysFees?: boolean | null;
  /**
   * Card checkouts only: the `https://` page the payer is sent to after the
   * hosted card page (for Android, an App Link or a page that opens the app).
   * Piaxis appends `payment_id` and a `status` hint; confirm the payment with
   * `getPayment` before fulfilling.
   */
  returnUrl?: string | null;
}

export interface PaymentResponse {
  paymentId: string;
  status: string;
  amount: string;
  currency: string;
  /** Hosted checkout link to open in the payer's browser (card checkouts). */
  paymentUrl?: string | null;
}

export interface PaymentDetailsResponse {
  id: string;
  status: string;
  amount: string;
  currency: string;
  paymentMethod: string;
  createdAt: string;
  reference?: string | null;
  receipt?: string | null;
  merchantDetails?: JsonObject | null;
  recipientDetails?: JsonObject | null;
  productDetails?: JsonObject | null;
  chainPaymentDetails?: JsonObject | null;
  transactionDetails?: JsonObject | null;
}

export interface MerchantPaymentsListParams {
  status?: string;
  paymentMethod?: string;
  fromDate?: string;
  toDate?: string;
  limit?: number;
  offset?: number;
}

export interface WalletTransactionsListParams {
  transactionType?: string;
  status?: string;
  currency?: string;
  fromDate?: string;
  toDate?: string;
  limit?: number;
  offset?: number;
}

/** One movement on the merchant account's wallets (GET /api/transactions). */
export interface WalletTransaction {
  transactionId: string;
  transactionType: string;
  status: string;
  amount: string;
  /** What reached the wallet after fees, for payments received; otherwise null. */
  netAmount: string | null;
  feeAmount: string | null;
  currency: string;
  date: string;
  description: string | null;
  paymentMethod: string | null;
  externalReference: string | null;
  paymentId: string | null;
  paymentRequestId: string | null;
  storeId: string | null;
}

export interface WalletTransactionListResponse {
  total: number;
  offset: number;
  limit: number;
  results: WalletTransaction[];
}

export interface PayerInfo {
  id: string;
  email: string;
  type: string;
  phone?: string | null;
}

export interface RecipientInfo {
  id: string;
  email: string;
}

export interface PaymentListItem {
  paymentId: string;
  status: string;
  amount: string;
  currency: string;
  paymentMethod: string;
  date: string;
  payer?: PayerInfo | null;
  recipient?: RecipientInfo | null;
}

export interface PaymentListResponse {
  total: number;
  offset: number;
  limit: number;
  results: PaymentListItem[];
}
