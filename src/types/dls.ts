export type UserRole = 'PLAYER' | 'AGENT' | 'ADMIN';
export type KycStatus = 'UNVERIFIED' | 'PENDING' | 'VERIFIED';

export type LotteryCategory = 'DAILY' | 'JACKPOT' | 'EXPRESS' | 'CHARITY' | 'SPECIAL';
export type LotteryMechanism = 'NUMBER_SELECTION' | 'AUTO_GENERATED' | 'PREDEFINED_TICKETS';
export type DrawMethod = 'CRYPTO_RANDOM' | 'OPERATOR_MANUAL_ENTRY' | 'PREDEFINED_POOL_DRAW';
export type BannerTheme = 'ROYAL_BLUE' | 'EMERALD' | 'AMBER_GOLD' | 'SLATE_OBSIDIAN';

export type LotteryStatus =
  | 'DRAFT'
  | 'UPCOMING'
  | 'ACTIVE'
  | 'CLOSED'
  | 'DRAWN'
  | 'COMPLETED'
  | 'CANCELLED';

export type TicketStatus = 'RESERVED' | 'ACTIVE' | 'WON' | 'LOST' | 'CLAIMED' | 'CANCELLED';

export type PaymentMethod =
  | 'WALLET'
  | 'CHAPA'
  | 'TELEBIRR'
  | 'CBE_BIRR'
  | 'MANUAL_BANK'
  | 'AGENT_CASH';

export type PaymentVerificationStatus =
  | 'PENDING'
  | 'SUBMITTED'
  | 'UNDER_REVIEW'
  | 'VERIFIED'
  | 'REJECTED'
  | 'FAILED'
  | 'REFUNDED';

export type WinnerStatus =
  | 'IDENTIFIED'
  | 'NOTIFICATION_SENT'
  | 'CLAIM_PENDING'
  | 'CLAIM_SUBMITTED'
  | 'UNDER_VERIFICATION'
  | 'VERIFIED'
  | 'REJECTED';

export type PrizePayoutStatus = 'PENDING' | 'PROCESSING' | 'PAID' | 'FAILED' | 'REJECTED';

export type TransactionType = 'TICKET_SALE' | 'WALLET_TOPUP' | 'PRIZE_PAYOUT';
export type TransactionChannel = PaymentMethod | 'DLS_TREASURY';
export type TransactionStatus = 'PENDING' | 'PAID' | 'FAILED' | 'REJECTED';
export type DrawTriggerMode = 'AUTO_SCHEDULED' | 'MANUAL_OPERATOR';

export type NotificationChannel = 'SMS' | 'IN_APP' | 'PUSH' | 'WEB';
export type NotificationDeliveryStatus = 'SENT' | 'DELIVERED' | 'FAILED';

export const DLS_CONSTRAINTS = {
  ID_REGEX: /^[a-zA-Z0-9_\-]+$/,
  CODE_REGEX: /^[A-Z0-9\-]+$/,
  SERIAL_REGEX: /^DLS-[A-Z0-9\-]+$/,
  PHONE_REGEX: /^251[79][0-9]{8}$/,
  TITLE_MAX: 100,
  DESC_MAX: 400,
  BUYER_NAME_MAX: 80,
  KYC_ID_MAX: 40,
} as const;

export interface UserPublic {
  uid: string;
  displayName: string;
  role: UserRole;
  ageVerified?: boolean;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface UserPrivate {
  uid: string;
  email?: string;
  phone: string;
  kycStatus: KycStatus;
  kycIdNumber?: string;
  walletBalanceEtb: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Lottery {
  id: string;
  code: string;
  title: string;
  amharicTitle?: string;
  description?: string;
  category: LotteryCategory;
  mechanism: LotteryMechanism;
  drawMethod: DrawMethod;
  bannerTheme: BannerTheme;
  featured: boolean;
  ticketPriceEtb: number;
  minTicketsPerOrder: number;
  maxTicketsPerOrder: number;
  maxTotalTickets: number; // 0 = unlimited
  prizeAmountEtb: number;
  pickCount: number;
  maxNumber: number;
  predefinedPool?: string[];
  soldPredefinedTickets?: string[];
  allowedPaymentMethods: PaymentMethod[];
  rulesText?: string;
  purchasingInstructions?: string;
  minAge: number;
  jurisdiction: string;
  requireKyc: boolean;
  responsiblePlayNotice?: string;
  startDateMs: number;
  closingDateMs: number;
  drawDateMs: number;
  resultPublishDateMs: number;
  completedAtMs?: number;
  autoDraw: boolean;
  status: LotteryStatus;
  winningNumbers: number[];
  winningPredefinedCode?: string;
  ticketsSold: number;
  totalRevenueEtb: number;
  winnerCount: number;
  totalPayoutEtb: number;
  createdBy: string;
  createdByName?: string;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface Ticket {
  id: string;
  serialNumber: string;
  lotteryId: string;
  lotteryCode: string;
  lotteryTitle: string;
  mechanism: LotteryMechanism;
  ownerId: string;
  buyerName: string;
  buyerPhone: string;
  numbers: number[];
  predefinedTicketCode?: string;
  priceEtb: number;
  feeEtb: number;
  totalAmountEtb: number;
  paymentMethod: PaymentMethod;
  paymentStatus: PaymentVerificationStatus;
  txRef: string;
  status: TicketStatus;
  matchedCount: number;
  prizeCategory?: string;
  prizeWonEtb: number;
  drawDateMs: number;
  purchasedAtMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PaymentSubmission {
  id: string;
  txRef: string;
  ownerId: string;
  customerName: string;
  customerPhone: string;
  lotteryId: string;
  lotteryTitle: string;
  ticketIds: string[];
  ticketSerials: string[];
  amountEtb: number;
  paymentMethod: PaymentMethod;
  status: PaymentVerificationStatus;
  evidenceRef?: string;
  evidenceBank?: string;
  evidenceNote?: string;
  reviewedBy?: string;
  reviewNote?: string;
  submittedAtMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface DrawRecord {
  id: string;
  lotteryId: string;
  lotteryCode: string;
  lotteryTitle: string;
  winningNumbers: number[];
  winningPredefinedCode?: string;
  drawMethod: DrawMethod;
  triggerMode: DrawTriggerMode;
  executedBy: string;
  executedByName?: string;
  totalTicketsEvaluated: number;
  winnerCount: number;
  totalRevenueEtb: number;
  totalPayoutEtb: number;
  verificationHash: string;
  drawnAtMs: number;
  createdAt?: unknown;
}

export interface WinnerClaim {
  id: string;
  ticketId: string;
  ticketSerial: string;
  lotteryId: string;
  lotteryTitle: string;
  ownerId: string;
  winnerName: string;
  winnerPhone: string;
  winningNumbers: number[];
  matchedCount: number;
  prizeCategory: string;
  prizeAmountEtb: number;
  winnerStatus: WinnerStatus;
  payoutStatus: PrizePayoutStatus;
  claimFullName?: string;
  claimIdNumber?: string;
  claimPayoutMethod?: string;
  claimBankOrProvider?: string;
  claimAccountHolder?: string;
  claimAccountNumber?: string;
  claimDocRef?: string;
  payoutTxRef?: string;
  payoutEvidenceRef?: string;
  adminNote?: string;
  processedBy?: string;
  wonAtMs: number;
  paidAtMs?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface PublicWinner {
  id: string;
  ticketId: string;
  ticketSerial: string;
  lotteryId: string;
  lotteryCode: string;
  lotteryTitle: string;
  winnerName: string;
  numbers: number[];
  predefinedTicketCode?: string;
  matchedCount: number;
  prizeCategory: string;
  prizeAmountEtb: number;
  payoutStatus: PrizePayoutStatus;
  wonAtMs: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface NotificationRecord {
  id: string;
  recipientUid: string;
  recipientPhone?: string;
  channel: NotificationChannel;
  eventType: string;
  title: string;
  message: string;
  deliveryStatus: NotificationDeliveryStatus;
  read: boolean;
  relatedLotteryId?: string;
  relatedTicketId?: string;
  createdAtMs: number;
  createdAt?: unknown;
}

export interface TransactionRecord {
  id: string;
  txRef: string;
  ownerId: string;
  lotteryId?: string;
  lotteryTitle?: string;
  ticketNumbersText?: string;
  type: TransactionType;
  channel: TransactionChannel;
  amountEtb: number;
  phone: string;
  status: TransactionStatus;
  createdAtMs?: number;
  createdAt?: unknown;
  updatedAt?: unknown;
}

export interface AuditLog {
  id: string;
  actorUid: string;
  actorName: string;
  action: string;
  targetType: string;
  targetId: string;
  summary: string;
  timestampMs: number;
  createdAt?: unknown;
}
