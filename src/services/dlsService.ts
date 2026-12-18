import { User } from 'firebase/auth';
import {
  collection,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  runTransaction,
  serverTimestamp,
  where,
  writeBatch,
} from 'firebase/firestore';
import {
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
} from '../lib/firebase';
import {
  computeDrawVerificationHash,
  evaluateTicketMatch,
  generateCryptographicNumbers,
  generatePredefinedPool,
  pickRandomPredefinedCode,
} from '../lib/drawEngine';
import { formatEtb, validateAndFormatEthiopianPhone } from '../lib/phone';
import {
  BannerTheme,
  DLS_CONSTRAINTS,
  DrawMethod,
  DrawRecord,
  DrawTriggerMode,
  Lottery,
  LotteryCategory,
  LotteryMechanism,
  LotteryStatus,
  PaymentMethod,
  PaymentSubmission,
  Ticket,
  TransactionChannel,
  UserPrivate,
  UserPublic,
  WinnerClaim,
  WinnerStatus,
} from '../types/dls';

function generateId(prefix: string): string {
  const rand = Math.random().toString(36).substring(2, 8).toUpperCase();
  return `${prefix}_${Date.now()}_${rand}`;
}

function generateSerialCode(): string {
  const chars = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let part1 = '';
  let part2 = '';
  const bytes = new Uint8Array(8);
  window.crypto.getRandomValues(bytes);
  for (let i = 0; i < 4; i++) {
    part1 += chars[bytes[i] % chars.length];
    part2 += chars[bytes[i + 4] % chars.length];
  }
  return `DLS-${part1}-${part2}`;
}

export function isIntegratedPaymentMethod(method: PaymentMethod): boolean {
  return (
    method === 'CHAPA' ||
    method === 'TELEBIRR' ||
    method === 'CBE_BIRR' ||
    method === 'WALLET'
  );
}

/**
 * Normalizes legacy lottery documents (e.g. status === 'OPEN') into the full configurable schema.
 */
export function normalizeLotteryDoc(id: string, raw: Record<string, unknown>): Lottery {
  const rawStatus = String(raw.status || 'ACTIVE');
  const status: LotteryStatus =
    rawStatus === 'OPEN' ? 'ACTIVE' : (rawStatus as LotteryStatus);
  const drawDateMs = Math.trunc(Number(raw.drawDateMs || Date.now() + 3600 * 1000));
  const startDateMs = Math.trunc(Number(raw.startDateMs || drawDateMs - 24 * 3600 * 1000));
  const closingDateMs = Math.trunc(Number(raw.closingDateMs || drawDateMs));
  const resultPublishDateMs = Math.trunc(Number(raw.resultPublishDateMs || drawDateMs));

  return {
    id,
    code: String(raw.code || 'DLS-LOT').slice(0, 24),
    title: String(raw.title || 'DLS Lottery').slice(0, 100),
    amharicTitle: raw.amharicTitle ? String(raw.amharicTitle).slice(0, 100) : undefined,
    description: raw.description ? String(raw.description).slice(0, 400) : undefined,
    category: (raw.category as LotteryCategory) || 'DAILY',
    mechanism: (raw.mechanism as LotteryMechanism) || 'NUMBER_SELECTION',
    drawMethod: (raw.drawMethod as DrawMethod) || 'CRYPTO_RANDOM',
    bannerTheme: (raw.bannerTheme as BannerTheme) || 'ROYAL_BLUE',
    featured: Boolean(raw.featured),
    ticketPriceEtb: Number(raw.ticketPriceEtb || 10),
    minTicketsPerOrder: Math.trunc(Number(raw.minTicketsPerOrder || 1)),
    maxTicketsPerOrder: Math.trunc(Number(raw.maxTicketsPerOrder || 5)),
    maxTotalTickets: Math.trunc(Number(raw.maxTotalTickets || 0)),
    prizeAmountEtb: Number(raw.prizeAmountEtb || 10000),
    pickCount: Math.trunc(Number(raw.pickCount || 5)),
    maxNumber: Math.trunc(Number(raw.maxNumber || 35)),
    predefinedPool: Array.isArray(raw.predefinedPool)
      ? (raw.predefinedPool as string[])
      : [],
    soldPredefinedTickets: Array.isArray(raw.soldPredefinedTickets)
      ? (raw.soldPredefinedTickets as string[])
      : [],
    allowedPaymentMethods: Array.isArray(raw.allowedPaymentMethods)
      ? (raw.allowedPaymentMethods as PaymentMethod[])
      : ['CHAPA', 'TELEBIRR', 'CBE_BIRR', 'WALLET', 'MANUAL_BANK', 'AGENT_CASH'],
    rulesText: raw.rulesText ? String(raw.rulesText).slice(0, 500) : undefined,
    purchasingInstructions: raw.purchasingInstructions
      ? String(raw.purchasingInstructions).slice(0, 300)
      : undefined,
    minAge: Math.trunc(Number(raw.minAge || 18)),
    jurisdiction: String(raw.jurisdiction || 'Ethiopia National').slice(0, 80),
    requireKyc: Boolean(raw.requireKyc),
    responsiblePlayNotice: raw.responsiblePlayNotice
      ? String(raw.responsiblePlayNotice).slice(0, 240)
      : 'Play responsibly. Must be 18+ and meet eligibility requirements.',
    startDateMs,
    closingDateMs,
    drawDateMs,
    resultPublishDateMs,
    completedAtMs: raw.completedAtMs ? Math.trunc(Number(raw.completedAtMs)) : undefined,
    autoDraw: Boolean(raw.autoDraw),
    status,
    winningNumbers: Array.isArray(raw.winningNumbers)
      ? (raw.winningNumbers as number[]).map((n) => Math.trunc(Number(n)))
      : [],
    winningPredefinedCode: raw.winningPredefinedCode
      ? String(raw.winningPredefinedCode).slice(0, 32)
      : undefined,
    ticketsSold: Math.trunc(Number(raw.ticketsSold || 0)),
    totalRevenueEtb: Number(raw.totalRevenueEtb || 0),
    winnerCount: Math.trunc(Number(raw.winnerCount || 0)),
    totalPayoutEtb: Number(raw.totalPayoutEtb || 0),
    createdBy: String(raw.createdBy || ''),
    createdByName: raw.createdByName ? String(raw.createdByName).slice(0, 80) : undefined,
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export function isLegacyLotteryRaw(raw: Record<string, unknown>): boolean {
  return (
    raw.status === 'OPEN' ||
    !raw.category ||
    !raw.mechanism ||
    !raw.drawMethod ||
    !raw.bannerTheme ||
    raw.featured === undefined ||
    raw.minTicketsPerOrder === undefined ||
    raw.maxTicketsPerOrder === undefined ||
    raw.maxTotalTickets === undefined ||
    !Array.isArray(raw.allowedPaymentMethods) ||
    raw.allowedPaymentMethods.length === 0 ||
    raw.minAge === undefined ||
    !raw.jurisdiction ||
    raw.requireKyc === undefined ||
    raw.startDateMs === undefined ||
    raw.closingDateMs === undefined ||
    raw.resultPublishDateMs === undefined
  );
}

export function buildLotteryRepairFields(
  id: string,
  raw: Record<string, unknown>
): Record<string, unknown> {
  const norm = normalizeLotteryDoc(id, raw);
  return {
    category: norm.category,
    mechanism: norm.mechanism,
    drawMethod: norm.drawMethod,
    bannerTheme: norm.bannerTheme,
    featured: norm.featured,
    minTicketsPerOrder: norm.minTicketsPerOrder,
    maxTicketsPerOrder: norm.maxTicketsPerOrder,
    maxTotalTickets: norm.maxTotalTickets,
    allowedPaymentMethods: norm.allowedPaymentMethods,
    minAge: norm.minAge,
    jurisdiction: norm.jurisdiction,
    requireKyc: norm.requireKyc,
    startDateMs: norm.startDateMs,
    closingDateMs: norm.closingDateMs,
    drawDateMs: norm.drawDateMs,
    resultPublishDateMs: norm.resultPublishDateMs,
    status: norm.status,
    ticketsSold: norm.ticketsSold,
    winnerCount: norm.winnerCount,
  };
}

export function normalizeTicketDoc(id: string, raw: Record<string, unknown>): Ticket {
  const priceEtb = Number(raw.priceEtb || 10);
  return {
    id,
    serialNumber: String(raw.serialNumber || id).slice(0, 32),
    lotteryId: String(raw.lotteryId || ''),
    lotteryCode: String(raw.lotteryCode || 'DLS-LOT').slice(0, 24),
    lotteryTitle: String(raw.lotteryTitle || 'DLS Lottery').slice(0, 100),
    mechanism: (raw.mechanism as LotteryMechanism) || 'NUMBER_SELECTION',
    ownerId: String(raw.ownerId || ''),
    buyerName: String(raw.buyerName || 'Customer').slice(0, 80),
    buyerPhone: String(raw.buyerPhone || '251911234567').slice(0, 15),
    numbers: Array.isArray(raw.numbers)
      ? (raw.numbers as number[]).map((n) => Math.trunc(Number(n)))
      : [],
    predefinedTicketCode: raw.predefinedTicketCode
      ? String(raw.predefinedTicketCode).slice(0, 32)
      : undefined,
    priceEtb,
    feeEtb: Number(raw.feeEtb || 0),
    totalAmountEtb: Number(raw.totalAmountEtb || priceEtb),
    paymentMethod: (raw.paymentMethod as PaymentMethod) || 'CHAPA',
    paymentStatus: (raw.paymentStatus as Ticket['paymentStatus']) || 'VERIFIED',
    txRef: String(raw.txRef || `DLS-${id.slice(0, 8).toUpperCase()}`).slice(0, 64),
    status: (raw.status as Ticket['status']) || 'ACTIVE',
    matchedCount: Math.trunc(Number(raw.matchedCount || 0)),
    prizeCategory: raw.prizeCategory ? String(raw.prizeCategory).slice(0, 60) : undefined,
    prizeWonEtb: Number(raw.prizeWonEtb || 0),
    drawDateMs: Math.trunc(Number(raw.drawDateMs || raw.purchasedAtMs || Date.now())),
    purchasedAtMs: Math.trunc(Number(raw.purchasedAtMs || Date.now())),
    createdAt: raw.createdAt,
    updatedAt: raw.updatedAt,
  };
}

export function isLegacyTicketRaw(raw: Record<string, unknown>): boolean {
  return (
    !raw.mechanism ||
    raw.feeEtb === undefined ||
    raw.totalAmountEtb === undefined ||
    !raw.paymentMethod ||
    !raw.paymentStatus ||
    !raw.txRef ||
    raw.matchedCount === undefined ||
    raw.prizeWonEtb === undefined ||
    raw.drawDateMs === undefined
  );
}

export function buildTicketRepairFields(
  id: string,
  raw: Record<string, unknown>
): Record<string, unknown> {
  const norm = normalizeTicketDoc(id, raw);
  return {
    mechanism: norm.mechanism,
    feeEtb: norm.feeEtb,
    totalAmountEtb: norm.totalAmountEtb,
    paymentMethod: norm.paymentMethod,
    paymentStatus: norm.paymentStatus,
    txRef: norm.txRef,
    matchedCount: norm.matchedCount,
    prizeWonEtb: norm.prizeWonEtb,
    drawDateMs: norm.drawDateMs,
    purchasedAtMs: norm.purchasedAtMs,
  };
}

export async function migrateLegacyRecords(
  legacyLotteries: Array<{ id: string; raw: Record<string, unknown> }>,
  legacyTickets: Array<{ id: string; raw: Record<string, unknown> }>
): Promise<void> {
  const ops: Array<{ ref: ReturnType<typeof doc>; data: Record<string, unknown> }> = [];
  for (const item of legacyLotteries) {
    ops.push({
      ref: doc(db, 'lotteries', item.id),
      data: {
        ...buildLotteryRepairFields(item.id, item.raw),
        updatedAt: serverTimestamp(),
      },
    });
  }
  for (const item of legacyTickets) {
    ops.push({
      ref: doc(db, 'tickets', item.id),
      data: {
        ...buildTicketRepairFields(item.id, item.raw),
        updatedAt: serverTimestamp(),
      },
    });
  }
  for (let i = 0; i < ops.length; i += 10) {
    const chunk = ops.slice(i, i + 10);
    const batch = writeBatch(db);
    for (const op of chunk) {
      batch.update(op.ref, op.data);
    }
    await batch.commit();
  }
}

export async function ensureUserProfile(user: User): Promise<{
  publicProfile: UserPublic;
  privateProfile: UserPrivate;
}> {
  const userRef = doc(db, 'users', user.uid);
  const privRef = doc(db, 'users', user.uid, 'private', 'info');

  try {
    const [pubSnap, privSnap] = await Promise.all([getDoc(userRef), getDoc(privRef)]);

    if (pubSnap.exists() && privSnap.exists()) {
      return {
        publicProfile: pubSnap.data() as UserPublic,
        privateProfile: privSnap.data() as UserPrivate,
      };
    }

    const isAdminUser =
      Boolean(user.emailVerified) &&
      user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL;

    const batch = writeBatch(db);
    const displayName = (user.displayName || user.email?.split('@')[0] || 'DLS Member')
      .trim()
      .slice(0, 80);

    const pubPayload: UserPublic = {
      uid: user.uid,
      displayName,
      role: isAdminUser ? 'ADMIN' : 'PLAYER',
      ageVerified: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    const privPayload: UserPrivate = {
      uid: user.uid,
      email: (user.email || '').slice(0, 160),
      phone: 'UNSET',
      kycStatus: 'UNVERIFIED',
      walletBalanceEtb: 0,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    if (!pubSnap.exists()) {
      batch.set(userRef, pubPayload);
    }
    if (!privSnap.exists()) {
      batch.set(privRef, privPayload);
    }

    await batch.commit();

    return {
      publicProfile: pubSnap.exists() ? (pubSnap.data() as UserPublic) : pubPayload,
      privateProfile: privSnap.exists() ? (privSnap.data() as UserPrivate) : privPayload,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${user.uid}`);
  }
}

export async function createLottery(params: {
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
  maxTotalTickets: number;
  prizeAmountEtb: number;
  pickCount: number;
  maxNumber: number;
  predefinedPool?: string[];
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
  autoDraw: boolean;
  status: LotteryStatus;
  operatorUid: string;
  operatorName: string;
}): Promise<string> {
  const cleanCode = params.code.trim().toUpperCase().replace(/[^A-Z0-9\-]/g, '');
  if (!DLS_CONSTRAINTS.CODE_REGEX.test(cleanCode) || cleanCode.length < 3 || cleanCode.length > 24) {
    throw new Error('Lottery code must be 3–24 uppercase alphanumeric or hyphen characters.');
  }
  const cleanTitle = params.title.trim().slice(0, DLS_CONSTRAINTS.TITLE_MAX);
  if (cleanTitle.length < 2) {
    throw new Error('Lottery title must be at least 2 characters.');
  }
  if (params.allowedPaymentMethods.length === 0) {
    throw new Error('Select at least one payment method.');
  }

  const lotteryId = generateId('lot');
  const lotteryRef = doc(db, 'lotteries', lotteryId);
  const logRef = doc(db, 'auditLogs', generateId('aud'));

  const payload = {
    code: cleanCode,
    title: cleanTitle,
    ...(params.amharicTitle?.trim()
      ? { amharicTitle: params.amharicTitle.trim().slice(0, 100) }
      : {}),
    ...(params.description?.trim()
      ? { description: params.description.trim().slice(0, DLS_CONSTRAINTS.DESC_MAX) }
      : {}),
    category: params.category,
    mechanism: params.mechanism,
    drawMethod: params.drawMethod,
    bannerTheme: params.bannerTheme,
    featured: Boolean(params.featured),
    ticketPriceEtb: Number(params.ticketPriceEtb),
    minTicketsPerOrder: Math.trunc(params.minTicketsPerOrder),
    maxTicketsPerOrder: Math.trunc(params.maxTicketsPerOrder),
    maxTotalTickets: Math.trunc(params.maxTotalTickets),
    prizeAmountEtb: Number(params.prizeAmountEtb),
    pickCount: Math.trunc(params.pickCount),
    maxNumber: Math.trunc(params.maxNumber),
    ...(params.predefinedPool && params.predefinedPool.length > 0
      ? { predefinedPool: params.predefinedPool.slice(0, 200), soldPredefinedTickets: [] }
      : {}),
    allowedPaymentMethods: params.allowedPaymentMethods,
    ...(params.rulesText?.trim() ? { rulesText: params.rulesText.trim().slice(0, 500) } : {}),
    ...(params.purchasingInstructions?.trim()
      ? { purchasingInstructions: params.purchasingInstructions.trim().slice(0, 300) }
      : {}),
    minAge: Math.trunc(params.minAge),
    jurisdiction: params.jurisdiction.trim().slice(0, 80) || 'Ethiopia National',
    requireKyc: Boolean(params.requireKyc),
    ...(params.responsiblePlayNotice?.trim()
      ? { responsiblePlayNotice: params.responsiblePlayNotice.trim().slice(0, 240) }
      : {}),
    startDateMs: Math.trunc(params.startDateMs),
    closingDateMs: Math.trunc(params.closingDateMs),
    drawDateMs: Math.trunc(params.drawDateMs),
    resultPublishDateMs: Math.trunc(params.resultPublishDateMs),
    autoDraw: Boolean(params.autoDraw),
    status: params.status,
    winningNumbers: [],
    ticketsSold: 0,
    totalRevenueEtb: 0,
    winnerCount: 0,
    totalPayoutEtb: 0,
    createdBy: params.operatorUid,
    createdByName: params.operatorName.slice(0, 80),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  };

  try {
    const batch = writeBatch(db);
    batch.set(lotteryRef, payload);
    batch.set(logRef, {
      actorUid: params.operatorUid,
      actorName: (params.operatorName.trim() || 'Admin').slice(0, 80),
      action: 'CREATE_LOTTERY',
      targetType: 'LOTTERY',
      targetId: lotteryId,
      summary: `Created ${cleanCode} (${cleanTitle}) · Mechanism: ${params.mechanism} · Status: ${params.status}`.slice(0, 320),
      timestampMs: Date.now(),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
    return lotteryId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, `lotteries/${lotteryId}`);
  }
}

export async function updateLotteryStatus(
  lottery: Lottery,
  newStatus: LotteryStatus,
  actorUid: string,
  actorName: string
): Promise<void> {
  const lotteryRef = doc(db, 'lotteries', lottery.id);
  const logRef = doc(db, 'auditLogs', generateId('aud'));
  try {
    const snap = await getDoc(lotteryRef);
    const repair =
      snap.exists() && isLegacyLotteryRaw(snap.data() as Record<string, unknown>)
        ? buildLotteryRepairFields(snap.id, snap.data() as Record<string, unknown>)
        : {};
    const batch = writeBatch(db);
    batch.update(lotteryRef, {
      ...repair,
      status: newStatus,
      ...(newStatus === 'COMPLETED' ? { completedAtMs: Date.now() } : {}),
      updatedAt: serverTimestamp(),
    });
    batch.set(logRef, {
      actorUid,
      actorName: (actorName.trim() || 'Admin').slice(0, 80),
      action: 'UPDATE_LOTTERY_STATUS',
      targetType: 'LOTTERY',
      targetId: lottery.id,
      summary: `${lottery.code} status changed from ${lottery.status} to ${newStatus}`.slice(0, 320),
      timestampMs: Date.now(),
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `lotteries/${lottery.id}`);
  }
}

export async function toggleLotteryAutoDraw(lotteryId: string, autoDraw: boolean): Promise<void> {
  const lotteryRef = doc(db, 'lotteries', lotteryId);
  try {
    const snap = await getDoc(lotteryRef);
    const repair =
      snap.exists() && isLegacyLotteryRaw(snap.data() as Record<string, unknown>)
        ? buildLotteryRepairFields(snap.id, snap.data() as Record<string, unknown>)
        : {};
    const batch = writeBatch(db);
    batch.update(lotteryRef, { ...repair, autoDraw, updatedAt: serverTimestamp() });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `lotteries/${lotteryId}`);
  }
}

export async function rescheduleLotteryDraw(lotteryId: string, drawDateMs: number): Promise<void> {
  const lotteryRef = doc(db, 'lotteries', lotteryId);
  try {
    const snap = await getDoc(lotteryRef);
    const repair =
      snap.exists() && isLegacyLotteryRaw(snap.data() as Record<string, unknown>)
        ? buildLotteryRepairFields(snap.id, snap.data() as Record<string, unknown>)
        : {};
    const batch = writeBatch(db);
    batch.update(lotteryRef, {
      ...repair,
      drawDateMs: Math.trunc(drawDateMs),
      closingDateMs: Math.trunc(drawDateMs),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `lotteries/${lotteryId}`);
  }
}

/**
 * Configurable 7-Step Customer & POS Purchasing Workflow.
 * - Supports NUMBER_SELECTION, AUTO_GENERATED, and PREDEFINED_TICKETS
 * - Supports multiple tickets per order
 * - Differentiates integrated gateways (immediate verification + confirmation SMS)
 *   vs manual payment methods (reserved ticket + payment evidence review queue)
 */
export async function submitLotteryPurchase(params: {
  lottery: Lottery;
  ownerId: string;
  isAdmin?: boolean;
  buyerName: string;
  rawPhone: string;
  quantity: number;
  selectedNumbersList: number[][];
  selectedPredefinedCodes: string[];
  paymentMethod: PaymentMethod;
  evidenceRef?: string;
  evidenceBank?: string;
  evidenceNote?: string;
}): Promise<{
  ticketIds: string[];
  ticketSerials: string[];
  resolvedEntries: Array<{ numbers: number[]; predefinedCode?: string }>;
  txRef: string;
  paymentStatus: 'VERIFIED' | 'SUBMITTED';
}> {
  const formattedPhone = validateAndFormatEthiopianPhone(params.rawPhone);
  if (!formattedPhone) {
    throw new Error('Enter a valid Ethiopian phone number (e.g. 0911234567 or +251911234567).');
  }
  const cleanBuyer = params.buyerName.trim().slice(0, DLS_CONSTRAINTS.BUYER_NAME_MAX);
  if (!cleanBuyer) {
    throw new Error('Buyer name is required.');
  }

  const qty = Math.trunc(params.quantity);
  if (qty < params.lottery.minTicketsPerOrder || qty > params.lottery.maxTicketsPerOrder) {
    throw new Error(
      `Quantity must be between ${params.lottery.minTicketsPerOrder} and ${params.lottery.maxTicketsPerOrder} tickets.`
    );
  }

  const isManual = !isIntegratedPaymentMethod(params.paymentMethod);
  if (isManual && !params.evidenceRef?.trim()) {
    throw new Error('Provide a bank transfer or receipt reference number for manual payment verification.');
  }

  const txRef = `DLS-${Date.now().toString(36).toUpperCase()}-${Math.random()
    .toString(36)
    .substring(2, 6)
    .toUpperCase()}`;

  const lotteryRef = doc(db, 'lotteries', params.lottery.id);
  const privRef = doc(db, 'users', params.ownerId, 'private', 'info');
  const paymentId = generateId('pay');
  const paymentDocRef = doc(db, 'payments', paymentId);
  const txDocRef = doc(db, 'transactions', generateId('tx'));

  const ticketIds: string[] = [];
  const ticketSerials: string[] = [];
  const resolvedEntries: Array<{ numbers: number[]; predefinedCode?: string }> = [];

  if (params.lottery.mechanism === 'NUMBER_SELECTION') {
    if (params.selectedNumbersList.length !== qty) {
      throw new Error(`Select numbers for all ${qty} ticket(s).`);
    }
    for (const nums of params.selectedNumbersList) {
      const uniqueSorted = Array.from(new Set(nums.map((n) => Math.trunc(n)))).sort((a, b) => a - b);
      if (
        uniqueSorted.length !== params.lottery.pickCount ||
        uniqueSorted.some((n) => n < 1 || n > params.lottery.maxNumber)
      ) {
        throw new Error(
          `Each ticket requires ${params.lottery.pickCount} unique numbers between 1 and ${params.lottery.maxNumber}.`
        );
      }
      resolvedEntries.push({ numbers: uniqueSorted });
    }
  } else if (params.lottery.mechanism === 'AUTO_GENERATED') {
    for (let i = 0; i < qty; i++) {
      resolvedEntries.push({
        numbers: generateCryptographicNumbers(params.lottery.pickCount, params.lottery.maxNumber),
      });
    }
  } else {
    // PREDEFINED_TICKETS
    if (params.selectedPredefinedCodes.length !== qty) {
      throw new Error(`Select ${qty} predefined available ticket(s).`);
    }
    for (const code of params.selectedPredefinedCodes) {
      resolvedEntries.push({ numbers: [], predefinedCode: code });
    }
  }

  const unitPrice = params.lottery.ticketPriceEtb;
  const subtotal = unitPrice * qty;
  const feeEtb = params.paymentMethod === 'CHAPA' ? Math.round(subtotal * 0.02 * 100) / 100 : 0;
  const totalAmount = subtotal + feeEtb;
  const paymentStatus: 'VERIFIED' | 'SUBMITTED' = isManual ? 'SUBMITTED' : 'VERIFIED';

  try {
    await runTransaction(db, async (tx) => {
      const lotSnap = await tx.get(lotteryRef);
      if (!lotSnap.exists()) {
        throw new Error('Lottery draw no longer exists.');
      }
      const rawLotData = lotSnap.data() as Record<string, unknown>;
      const lotteryIsLegacy = isLegacyLotteryRaw(rawLotData);
      if (lotteryIsLegacy && !params.isAdmin) {
        throw new Error(
          'This lottery record is being upgraded by an administrator. Please retry in a few seconds.'
        );
      }
      const latestLottery = normalizeLotteryDoc(lotSnap.id, rawLotData);
      if (latestLottery.status !== 'ACTIVE') {
        throw new Error('Ticket sales are closed or not yet active for this lottery.');
      }
      if (
        latestLottery.maxTotalTickets > 0 &&
        latestLottery.ticketsSold + qty > latestLottery.maxTotalTickets
      ) {
        throw new Error('Not enough remaining ticket capacity for this order.');
      }

      if (latestLottery.requireKyc || params.paymentMethod === 'WALLET') {
        const privSnap = await tx.get(privRef);
        if (!privSnap.exists()) {
          throw new Error('User profile not found.');
        }
        const privData = privSnap.data() as UserPrivate;
        if (latestLottery.requireKyc && privData.kycStatus !== 'VERIFIED') {
          throw new Error('This lottery requires a verified KYC status before purchasing.');
        }
        if (params.paymentMethod === 'WALLET') {
          if (privData.walletBalanceEtb < totalAmount) {
            throw new Error(
              `Insufficient wallet balance (${formatEtb(privData.walletBalanceEtb)}). Required: ${formatEtb(totalAmount)}.`
            );
          }
          tx.update(privRef, {
            walletBalanceEtb: privData.walletBalanceEtb - totalAmount,
            updatedAt: serverTimestamp(),
          });
        }
      }

      const soldPool = new Set(latestLottery.soldPredefinedTickets || []);
      if (latestLottery.mechanism === 'PREDEFINED_TICKETS') {
        const availablePool = new Set(latestLottery.predefinedPool || []);
        for (const entry of resolvedEntries) {
          const code = entry.predefinedCode || '';
          if (!availablePool.has(code)) {
            throw new Error(`Ticket ${code} is not part of this lottery's predefined pool.`);
          }
          if (soldPool.has(code)) {
            throw new Error(`Ticket ${code} was already reserved or sold. Choose another ticket.`);
          }
          soldPool.add(code);
        }
      }

      const now = Math.trunc(Date.now());
      for (let i = 0; i < resolvedEntries.length; i++) {
        const entry = resolvedEntries[i];
        const tId = generateId('tkt');
        const serialNumber = generateSerialCode();
        ticketIds.push(tId);
        ticketSerials.push(serialNumber);

        tx.set(doc(db, 'tickets', tId), {
          serialNumber,
          lotteryId: latestLottery.id,
          lotteryCode: latestLottery.code,
          lotteryTitle: latestLottery.title,
          mechanism: latestLottery.mechanism,
          ownerId: params.ownerId,
          buyerName: cleanBuyer,
          buyerPhone: formattedPhone,
          numbers: entry.numbers,
          ...(entry.predefinedCode ? { predefinedTicketCode: entry.predefinedCode } : {}),
          priceEtb: unitPrice,
          feeEtb: i === 0 ? feeEtb : 0,
          totalAmountEtb: i === 0 ? unitPrice + feeEtb : unitPrice,
          paymentMethod: params.paymentMethod,
          paymentStatus,
          txRef,
          status: isManual ? 'RESERVED' : 'ACTIVE',
          matchedCount: 0,
          prizeWonEtb: 0,
          drawDateMs: Math.trunc(latestLottery.drawDateMs),
          purchasedAtMs: now,
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });
      }

      tx.set(paymentDocRef, {
        txRef,
        ownerId: params.ownerId,
        customerName: cleanBuyer,
        customerPhone: formattedPhone,
        lotteryId: latestLottery.id,
        lotteryTitle: latestLottery.title,
        ticketIds,
        ticketSerials,
        amountEtb: totalAmount,
        paymentMethod: params.paymentMethod,
        status: paymentStatus,
        ...(params.evidenceRef?.trim()
          ? { evidenceRef: params.evidenceRef.trim().slice(0, 120) }
          : {}),
        ...(params.evidenceBank?.trim()
          ? { evidenceBank: params.evidenceBank.trim().slice(0, 80) }
          : {}),
        ...(params.evidenceNote?.trim()
          ? { evidenceNote: params.evidenceNote.trim().slice(0, 240) }
          : {}),
        submittedAtMs: now,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const numbersSummary = resolvedEntries
        .map((e) =>
          e.predefinedCode ? e.predefinedCode : e.numbers.map((n) => String(n).padStart(2, '0')).join('-')
        )
        .join(' | ')
        .slice(0, 120);

      tx.set(txDocRef, {
        txRef,
        ownerId: params.ownerId,
        lotteryId: latestLottery.id,
        lotteryTitle: latestLottery.title,
        ticketNumbersText: numbersSummary,
        type: 'TICKET_SALE',
        channel: params.paymentMethod,
        amountEtb: totalAmount,
        phone: formattedPhone,
        status: isManual ? 'PENDING' : 'PAID',
        createdAtMs: now,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const lotteryRepair =
        lotteryIsLegacy && params.isAdmin
          ? buildLotteryRepairFields(lotSnap.id, rawLotData)
          : {};

      // Update lottery counters (only increment sold/revenue if verified; reserve predefined codes immediately)
      tx.update(lotteryRef, {
        ...lotteryRepair,
        ticketsSold: Math.trunc(
          isManual ? latestLottery.ticketsSold : latestLottery.ticketsSold + qty
        ),
        totalRevenueEtb: isManual
          ? latestLottery.totalRevenueEtb
          : latestLottery.totalRevenueEtb + totalAmount,
        ...(latestLottery.mechanism === 'PREDEFINED_TICKETS'
          ? { soldPredefinedTickets: Array.from(soldPool) }
          : {}),
        updatedAt: serverTimestamp(),
      });

      // Notifications: Send final ticket confirmation SMS ONLY if payment is verified!
      if (!isManual) {
        const ticketDisplay = resolvedEntries
          .map((e, idx) =>
            `${ticketSerials[idx]} (${
              e.predefinedCode ? e.predefinedCode : e.numbers.join(', ')
            })`
          )
          .join('; ');
        tx.set(doc(db, 'notifications', generateId('ntf')), {
          recipientUid: params.ownerId,
          recipientPhone: formattedPhone,
          channel: 'SMS',
          eventType: 'TICKET_CONFIRMED',
          title: `Ticket Confirmed — ${latestLottery.title}`.slice(0, 120),
          message: `DLS Confirmed: ${ticketDisplay} for ${latestLottery.title}. Total paid ${formatEtb(totalAmount)} (Ref ${txRef}). Good luck!`.slice(0, 500),
          deliveryStatus: 'DELIVERED',
          read: false,
          relatedLotteryId: latestLottery.id,
          relatedTicketId: ticketIds[0],
          createdAtMs: now,
          createdAt: serverTimestamp(),
        });
        tx.set(doc(db, 'notifications', generateId('ntf')), {
          recipientUid: params.ownerId,
          recipientPhone: formattedPhone,
          channel: 'IN_APP',
          eventType: 'TICKET_CONFIRMED',
          title: `Purchase Confirmed (${qty} ticket${qty > 1 ? 's' : ''})`.slice(0, 120),
          message: `Your payment (${txRef}) was verified via ${params.paymentMethod}. Ticket(s): ${ticketSerials.join(', ')}.`.slice(0, 500),
          deliveryStatus: 'DELIVERED',
          read: false,
          relatedLotteryId: latestLottery.id,
          relatedTicketId: ticketIds[0],
          createdAtMs: now,
          createdAt: serverTimestamp(),
        });
      } else {
        tx.set(doc(db, 'notifications', generateId('ntf')), {
          recipientUid: params.ownerId,
          recipientPhone: formattedPhone,
          channel: 'IN_APP',
          eventType: 'PAYMENT_SUBMITTED',
          title: `Payment Submitted for Review`.slice(0, 120),
          message: `Manual payment (${txRef}) for ${latestLottery.title} is under administrator review. Ticket(s) ${ticketSerials.join(', ')} are reserved.`.slice(0, 500),
          deliveryStatus: 'DELIVERED',
          read: false,
          relatedLotteryId: latestLottery.id,
          relatedTicketId: ticketIds[0],
          createdAtMs: now,
          createdAt: serverTimestamp(),
        });
      }
    });

    return { ticketIds, ticketSerials, resolvedEntries, txRef, paymentStatus };
  } catch (error) {
    if (error && typeof error === 'object' && 'code' in error) {
      handleFirestoreError(error, OperationType.WRITE, `payments/${paymentId}`);
    }
    throw error;
  }
}

/**
 * Internal Admin verifies or rejects a submitted manual customer payment.
 * Confirmation SMS is only sent once verified; rejected payments release reserved predefined tickets.
 */
export async function reviewCustomerPayment(
  payment: PaymentSubmission,
  decision: 'VERIFIED' | 'REJECTED',
  adminUid: string,
  adminName: string,
  reviewNote: string
): Promise<void> {
  if (payment.status === 'VERIFIED' || payment.status === 'REJECTED') {
    throw new Error('This payment has already been finalized.');
  }

  const paymentRef = doc(db, 'payments', payment.id);
  const lotteryRef = doc(db, 'lotteries', payment.lotteryId);
  const now = Date.now();

  try {
    const txSnap = await getDocs(
      query(collection(db, 'transactions'), where('txRef', '==', payment.txRef), limit(5))
    );

    await runTransaction(db, async (tx) => {
      const lotSnap = await tx.get(lotteryRef);
      const ticketSnaps = await Promise.all(
        payment.ticketIds.map((tid) => tx.get(doc(db, 'tickets', tid)))
      );

      tx.update(paymentRef, {
        status: decision,
        reviewedBy: adminUid,
        reviewNote: reviewNote.trim().slice(0, 240) || (decision === 'VERIFIED' ? 'Approved by admin' : 'Rejected by admin'),
        updatedAt: serverTimestamp(),
      });

      const confirmedDetails: string[] = [];
      const releasedCodes = new Set<string>();

      for (const tSnap of ticketSnaps) {
        if (!tSnap.exists()) continue;
        const tData = normalizeTicketDoc(tSnap.id, tSnap.data() as Record<string, unknown>);
        if (decision === 'VERIFIED') {
          tx.update(tSnap.ref, {
            paymentStatus: 'VERIFIED',
            status: 'ACTIVE',
            updatedAt: serverTimestamp(),
          });
          confirmedDetails.push(
            `${tData.serialNumber} (${
              tData.predefinedTicketCode ? tData.predefinedTicketCode : tData.numbers.join(', ')
            })`
          );
        } else {
          tx.update(tSnap.ref, {
            paymentStatus: 'REJECTED',
            status: 'CANCELLED',
            updatedAt: serverTimestamp(),
          });
          if (tData.predefinedTicketCode) {
            releasedCodes.add(tData.predefinedTicketCode);
          }
        }
      }

      if (lotSnap.exists()) {
        const rawLot = lotSnap.data() as Record<string, unknown>;
        const lot = normalizeLotteryDoc(lotSnap.id, rawLot);
        const repair = isLegacyLotteryRaw(rawLot)
          ? buildLotteryRepairFields(lotSnap.id, rawLot)
          : {};
        if (decision === 'VERIFIED') {
          tx.update(lotSnap.ref, {
            ...repair,
            ticketsSold: Math.trunc(lot.ticketsSold + payment.ticketIds.length),
            totalRevenueEtb: lot.totalRevenueEtb + payment.amountEtb,
            updatedAt: serverTimestamp(),
          });
        } else if (releasedCodes.size > 0 || isLegacyLotteryRaw(rawLot)) {
          const remainingSold = (lot.soldPredefinedTickets || []).filter(
            (c) => !releasedCodes.has(c)
          );
          tx.update(lotSnap.ref, {
            ...repair,
            ...(releasedCodes.size > 0 ? { soldPredefinedTickets: remainingSold } : {}),
            updatedAt: serverTimestamp(),
          });
        }
      }

      for (const td of txSnap.docs) {
        tx.update(td.ref, {
          status: decision === 'VERIFIED' ? 'PAID' : 'REJECTED',
          updatedAt: serverTimestamp(),
        });
      }

      if (decision === 'VERIFIED') {
        tx.set(doc(db, 'notifications', generateId('ntf')), {
          recipientUid: payment.ownerId,
          recipientPhone: payment.customerPhone,
          channel: 'SMS',
          eventType: 'TICKET_CONFIRMED',
          title: `Payment Verified & Ticket Confirmed`.slice(0, 120),
          message: `DLS Verified (${payment.txRef}): ${confirmedDetails.join('; ')} for ${payment.lotteryTitle}. Good luck!`.slice(0, 500),
          deliveryStatus: 'DELIVERED',
          read: false,
          relatedLotteryId: payment.lotteryId,
          relatedTicketId: payment.ticketIds[0],
          createdAtMs: now,
          createdAt: serverTimestamp(),
        });
      } else {
        tx.set(doc(db, 'notifications', generateId('ntf')), {
          recipientUid: payment.ownerId,
          recipientPhone: payment.customerPhone,
          channel: 'SMS',
          eventType: 'PAYMENT_REJECTED',
          title: `Payment Rejected — ${payment.lotteryTitle}`.slice(0, 120),
          message: `Your payment (${payment.txRef}) could not be verified: ${reviewNote || 'Invalid receipt'}. Reserved tickets were released.`.slice(0, 500),
          deliveryStatus: 'DELIVERED',
          read: false,
          relatedLotteryId: payment.lotteryId,
          createdAtMs: now,
          createdAt: serverTimestamp(),
        });
      }

      tx.set(doc(db, 'auditLogs', generateId('aud')), {
        actorUid: adminUid,
        actorName: (adminName.trim() || 'Admin').slice(0, 80),
        action: decision === 'VERIFIED' ? 'VERIFY_PAYMENT' : 'REJECT_PAYMENT',
        targetType: 'PAYMENT',
        targetId: payment.id,
        summary: `${decision} payment ${payment.txRef} (${formatEtb(payment.amountEtb)}) for ${payment.customerName}`.slice(0, 320),
        timestampMs: now,
        createdAt: serverTimestamp(),
      });
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `payments/${payment.id}`);
  }
}

export async function executeLotteryDraw(
  lottery: Lottery,
  triggerMode: DrawTriggerMode,
  operatorUid: string,
  operatorName: string,
  manualWinningNumbers?: number[],
  manualWinningPredefinedCode?: string
): Promise<DrawRecord> {
  if (lottery.status !== 'ACTIVE' && lottery.status !== 'CLOSED') {
    throw new Error('Only Active or Closed lotteries can be drawn.');
  }

  let activeTickets: Ticket[] = [];
  const rawTicketMap = new Map<string, Record<string, unknown>>();
  try {
    const q = query(collection(db, 'tickets'), where('lotteryId', '==', lottery.id), limit(400));
    const snap = await getDocs(q);
    for (const d of snap.docs) {
      rawTicketMap.set(d.id, d.data() as Record<string, unknown>);
    }
    activeTickets = snap.docs
      .map((d) => normalizeTicketDoc(d.id, d.data() as Record<string, unknown>))
      .filter((t) => t.status === 'ACTIVE' && t.paymentStatus === 'VERIFIED');
  } catch (error) {
    handleFirestoreError(error, OperationType.LIST, 'tickets');
  }

  let winningNumbers: number[] = [];
  let winningPredefinedCode: string | undefined;

  if (lottery.mechanism === 'PREDEFINED_TICKETS') {
    if (manualWinningPredefinedCode?.trim()) {
      winningPredefinedCode = manualWinningPredefinedCode.trim();
    } else {
      const candidatePool =
        lottery.soldPredefinedTickets && lottery.soldPredefinedTickets.length > 0
          ? lottery.soldPredefinedTickets
          : lottery.predefinedPool || [];
      winningPredefinedCode = pickRandomPredefinedCode(candidatePool);
    }
  } else if (lottery.drawMethod === 'OPERATOR_MANUAL_ENTRY' && manualWinningNumbers?.length) {
    const uniqueSorted = Array.from(new Set(manualWinningNumbers.map((n) => Math.trunc(n)))).sort(
      (a, b) => a - b
    );
    if (
      uniqueSorted.length !== lottery.pickCount ||
      uniqueSorted.some((n) => n < 1 || n > lottery.maxNumber)
    ) {
      throw new Error(
        `Manual winning numbers must have ${lottery.pickCount} unique numbers between 1 and ${lottery.maxNumber}.`
      );
    }
    winningNumbers = uniqueSorted;
  } else {
    winningNumbers = generateCryptographicNumbers(lottery.pickCount, lottery.maxNumber);
  }

  const drawnAtMs = Date.now();
  const verificationHash = await computeDrawVerificationHash({
    lotteryId: lottery.id,
    winningNumbers,
    winningPredefinedCode,
    drawnAtMs,
    totalTicketsEvaluated: activeTickets.length,
  });

  let winnerCount = 0;
  let totalPayoutEtb = 0;

  const evaluatedTickets = activeTickets.map((ticket) => {
    const { matchedCount, prizeCategory, prizeWonEtb } = evaluateTicketMatch(
      ticket,
      winningNumbers,
      winningPredefinedCode,
      lottery
    );
    if (prizeWonEtb > 0) {
      winnerCount++;
      totalPayoutEtb += prizeWonEtb;
    }
    return { ticket, matchedCount, prizeCategory, prizeWonEtb };
  });

  const drawId = generateId('drw');
  const drawRecordPayload: Omit<DrawRecord, 'id'> = {
    lotteryId: lottery.id,
    lotteryCode: lottery.code,
    lotteryTitle: lottery.title,
    winningNumbers,
    ...(winningPredefinedCode ? { winningPredefinedCode } : {}),
    drawMethod: lottery.drawMethod,
    triggerMode,
    executedBy: operatorUid,
    executedByName: operatorName.slice(0, 80),
    totalTicketsEvaluated: activeTickets.length,
    winnerCount,
    totalRevenueEtb: lottery.totalRevenueEtb,
    totalPayoutEtb,
    verificationHash,
    drawnAtMs,
    createdAt: serverTimestamp(),
  };

  try {
    const lotteryRef = doc(db, 'lotteries', lottery.id);
    const drawRef = doc(db, 'draws', drawId);
    const lotSnap = await getDoc(lotteryRef);
    const lotRepair =
      lotSnap.exists() && isLegacyLotteryRaw(lotSnap.data() as Record<string, unknown>)
        ? buildLotteryRepairFields(lotSnap.id, lotSnap.data() as Record<string, unknown>)
        : {};

    const batch = writeBatch(db);
    batch.update(lotteryRef, {
      ...lotRepair,
      status: 'COMPLETED',
      winningNumbers,
      ...(winningPredefinedCode ? { winningPredefinedCode } : {}),
      winnerCount,
      totalPayoutEtb,
      completedAtMs: drawnAtMs,
      updatedAt: serverTimestamp(),
    });
    batch.set(drawRef, drawRecordPayload);

    for (const item of evaluatedTickets) {
      const tRef = doc(db, 'tickets', item.ticket.id);
      const rawTicket = rawTicketMap.get(item.ticket.id);
      const tRepair =
        rawTicket && isLegacyTicketRaw(rawTicket)
          ? buildTicketRepairFields(item.ticket.id, rawTicket)
          : {};
      batch.update(tRef, {
        ...tRepair,
        status: item.prizeWonEtb > 0 ? 'WON' : 'LOST',
        matchedCount: item.matchedCount,
        prizeCategory: item.prizeCategory,
        prizeWonEtb: item.prizeWonEtb,
        updatedAt: serverTimestamp(),
      });

      if (item.prizeWonEtb > 0) {
        const claimId = generateId('clm');
        batch.set(doc(db, 'winnerClaims', claimId), {
          ticketId: item.ticket.id,
          ticketSerial: item.ticket.serialNumber,
          lotteryId: lottery.id,
          lotteryTitle: lottery.title,
          ownerId: item.ticket.ownerId,
          winnerName: item.ticket.buyerName,
          winnerPhone: item.ticket.buyerPhone,
          winningNumbers:
            winningNumbers.length > 0 ? winningNumbers : item.ticket.numbers,
          matchedCount: Math.trunc(item.matchedCount),
          prizeCategory: item.prizeCategory.slice(0, 60),
          prizeAmountEtb: item.prizeWonEtb,
          winnerStatus: 'NOTIFICATION_SENT',
          payoutStatus: 'PENDING',
          wonAtMs: Math.trunc(drawnAtMs),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        batch.set(doc(db, 'publicWinners', item.ticket.id), {
          ticketId: item.ticket.id,
          ticketSerial: item.ticket.serialNumber,
          lotteryId: lottery.id,
          lotteryCode: lottery.code.slice(0, 24),
          lotteryTitle: lottery.title.slice(0, 100),
          winnerName: item.ticket.buyerName.slice(0, 80),
          numbers: item.ticket.numbers.map((n) => Math.trunc(n)),
          ...(item.ticket.predefinedTicketCode
            ? { predefinedTicketCode: item.ticket.predefinedTicketCode.slice(0, 32) }
            : {}),
          matchedCount: Math.trunc(item.matchedCount),
          prizeCategory: item.prizeCategory.slice(0, 60),
          prizeAmountEtb: item.prizeWonEtb,
          payoutStatus: 'PENDING',
          wonAtMs: Math.trunc(drawnAtMs),
          createdAt: serverTimestamp(),
          updatedAt: serverTimestamp(),
        });

        // Automated Winner SMS & In-App Notification (§6.1)
        const winMessage = `Congratulations! You are a winner of ${lottery.title}. Your ticket number is ${item.ticket.serialNumber} (${formatEtb(item.prizeWonEtb)}). Please log in to your account and complete your prize claim information.`.slice(0, 500);
        batch.set(doc(db, 'notifications', generateId('ntf')), {
          recipientUid: item.ticket.ownerId,
          recipientPhone: item.ticket.buyerPhone,
          channel: 'SMS',
          eventType: 'WINNER_ANNOUNCEMENT',
          title: `Winner Notification — ${lottery.title}`.slice(0, 120),
          message: winMessage,
          deliveryStatus: 'DELIVERED',
          read: false,
          relatedLotteryId: lottery.id,
          relatedTicketId: item.ticket.id,
          createdAtMs: drawnAtMs,
          createdAt: serverTimestamp(),
        });
        batch.set(doc(db, 'notifications', generateId('ntf')), {
          recipientUid: item.ticket.ownerId,
          recipientPhone: item.ticket.buyerPhone,
          channel: 'IN_APP',
          eventType: 'WINNER_ANNOUNCEMENT',
          title: `You Won ${formatEtb(item.prizeWonEtb)}!`.slice(0, 120),
          message: winMessage,
          deliveryStatus: 'DELIVERED',
          read: false,
          relatedLotteryId: lottery.id,
          relatedTicketId: item.ticket.id,
          createdAtMs: drawnAtMs,
          createdAt: serverTimestamp(),
        });
      }
    }

    batch.set(doc(db, 'auditLogs', generateId('aud')), {
      actorUid: operatorUid,
      actorName: (operatorName.trim() || 'Admin').slice(0, 80),
      action: 'EXECUTE_DRAW',
      targetType: 'DRAW',
      targetId: drawId,
      summary: `Executed ${triggerMode} draw for ${lottery.code}. Evaluated ${activeTickets.length} tickets, ${winnerCount} winner(s), ${formatEtb(totalPayoutEtb)} total prize.`.slice(0, 320),
      timestampMs: drawnAtMs,
      createdAt: serverTimestamp(),
    });

    await batch.commit();

    return {
      id: drawId,
      ...drawRecordPayload,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `draws/${drawId}`);
  }
}

export async function submitWinnerClaimForm(params: {
  claimId: string;
  claimFullName: string;
  claimIdNumber: string;
  claimPayoutMethod: string;
  claimBankOrProvider: string;
  claimAccountHolder: string;
  claimAccountNumber: string;
  claimDocRef?: string;
}): Promise<void> {
  const claimRef = doc(db, 'winnerClaims', params.claimId);
  try {
    const batch = writeBatch(db);
    batch.update(claimRef, {
      winnerStatus: 'CLAIM_SUBMITTED',
      claimFullName: params.claimFullName.trim().slice(0, 80),
      claimIdNumber: params.claimIdNumber.trim().slice(0, 40),
      claimPayoutMethod: params.claimPayoutMethod.trim().slice(0, 40),
      claimBankOrProvider: params.claimBankOrProvider.trim().slice(0, 80),
      claimAccountHolder: params.claimAccountHolder.trim().slice(0, 80),
      claimAccountNumber: params.claimAccountNumber.trim().slice(0, 40),
      ...(params.claimDocRef?.trim()
        ? { claimDocRef: params.claimDocRef.trim().slice(0, 120) }
        : {}),
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `winnerClaims/${params.claimId}`);
  }
}

export async function reviewWinnerClaim(
  claim: WinnerClaim,
  newStatus: Extract<WinnerStatus, 'UNDER_VERIFICATION' | 'VERIFIED' | 'REJECTED'>,
  adminUid: string,
  adminName: string,
  adminNote: string
): Promise<void> {
  const claimRef = doc(db, 'winnerClaims', claim.id);
  const now = Date.now();
  try {
    const batch = writeBatch(db);
    batch.update(claimRef, {
      winnerStatus: newStatus,
      adminNote: adminNote.trim().slice(0, 240),
      processedBy: adminUid,
      updatedAt: serverTimestamp(),
    });
    batch.set(doc(db, 'notifications', generateId('ntf')), {
      recipientUid: claim.ownerId,
      recipientPhone: claim.winnerPhone,
      channel: 'IN_APP',
      eventType: 'CLAIM_VERIFICATION_UPDATE',
      title: `Prize Claim ${newStatus.replace('_', ' ')}`.slice(0, 120),
      message: `Your prize claim for ${claim.lotteryTitle} (${claim.ticketSerial}) is now ${newStatus.replace('_', ' ')}. ${adminNote || ''}`.slice(0, 500),
      deliveryStatus: 'DELIVERED',
      read: false,
      relatedLotteryId: claim.lotteryId,
      relatedTicketId: claim.ticketId,
      createdAtMs: now,
      createdAt: serverTimestamp(),
    });
    batch.set(doc(db, 'auditLogs', generateId('aud')), {
      actorUid: adminUid,
      actorName: (adminName.trim() || 'Admin').slice(0, 80),
      action: `WINNER_CLAIM_${newStatus}`,
      targetType: 'WINNER_CLAIM',
      targetId: claim.id,
      summary: `Updated claim ${claim.ticketSerial} (${claim.winnerName}) to ${newStatus}`.slice(0, 320),
      timestampMs: now,
      createdAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `winnerClaims/${claim.id}`);
  }
}

export async function processWinnerPayout(
  claim: WinnerClaim,
  adminUid: string,
  adminName: string,
  payoutEvidenceRef: string
): Promise<string> {
  if (claim.winnerStatus !== 'VERIFIED') {
    throw new Error('Winner claim must be verified before processing prize payment.');
  }
  if (claim.payoutStatus === 'PAID') {
    throw new Error('Prize payment has already been completed.');
  }

  const payoutTxRef = `DLS-WIN-${Date.now().toString(36).toUpperCase()}`;
  const claimRef = doc(db, 'winnerClaims', claim.id);
  const ticketRef = doc(db, 'tickets', claim.ticketId);
  const pubWinRef = doc(db, 'publicWinners', claim.ticketId);
  const privRef = doc(db, 'users', claim.ownerId, 'private', 'info');
  const now = Math.trunc(Date.now());

  try {
    await runTransaction(db, async (tx) => {
      const privSnap =
        claim.claimPayoutMethod === 'DLS_WALLET' ? await tx.get(privRef) : null;
      const pubWinSnap = await tx.get(pubWinRef);

      if (privSnap && privSnap.exists()) {
        const privData = privSnap.data() as UserPrivate;
        tx.update(privRef, {
          walletBalanceEtb: privData.walletBalanceEtb + claim.prizeAmountEtb,
          updatedAt: serverTimestamp(),
        });
      }

      if (pubWinSnap.exists()) {
        tx.update(pubWinRef, {
          payoutStatus: 'PAID',
          updatedAt: serverTimestamp(),
        });
      }

      tx.update(claimRef, {
        payoutStatus: 'PAID',
        payoutTxRef,
        payoutEvidenceRef: payoutEvidenceRef.trim().slice(0, 120) || 'DLS-TREASURY-SETTLED',
        processedBy: adminUid,
        paidAtMs: now,
        updatedAt: serverTimestamp(),
      });

      tx.update(ticketRef, {
        status: 'CLAIMED',
        updatedAt: serverTimestamp(),
      });

      tx.set(doc(db, 'transactions', generateId('tx')), {
        txRef: payoutTxRef,
        ownerId: claim.ownerId,
        lotteryId: claim.lotteryId,
        lotteryTitle: claim.lotteryTitle,
        ticketNumbersText: claim.ticketSerial,
        type: 'PRIZE_PAYOUT',
        channel: 'DLS_TREASURY',
        amountEtb: claim.prizeAmountEtb,
        phone: claim.winnerPhone,
        status: 'PAID',
        createdAtMs: now,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });

      const paidMsg = `Congratulations! Your prize payment of ${formatEtb(claim.prizeAmountEtb)} for ${claim.lotteryTitle} has been successfully processed. Ref: ${payoutTxRef}.`.slice(0, 500);

      tx.set(doc(db, 'notifications', generateId('ntf')), {
        recipientUid: claim.ownerId,
        recipientPhone: claim.winnerPhone,
        channel: 'SMS',
        eventType: 'PRIZE_PAID',
        title: `Prize Payment Processed`.slice(0, 120),
        message: paidMsg,
        deliveryStatus: 'DELIVERED',
        read: false,
        relatedLotteryId: claim.lotteryId,
        relatedTicketId: claim.ticketId,
        createdAtMs: now,
        createdAt: serverTimestamp(),
      });
      tx.set(doc(db, 'notifications', generateId('ntf')), {
        recipientUid: claim.ownerId,
        recipientPhone: claim.winnerPhone,
        channel: 'IN_APP',
        eventType: 'PRIZE_PAID',
        title: `Prize Paid (${formatEtb(claim.prizeAmountEtb)})`.slice(0, 120),
        message: paidMsg,
        deliveryStatus: 'DELIVERED',
        read: false,
        relatedLotteryId: claim.lotteryId,
        relatedTicketId: claim.ticketId,
        createdAtMs: now,
        createdAt: serverTimestamp(),
      });

      tx.set(doc(db, 'auditLogs', generateId('aud')), {
        actorUid: adminUid,
        actorName: (adminName.trim() || 'Admin').slice(0, 80),
        action: 'PROCESS_PRIZE_PAYOUT',
        targetType: 'WINNER_CLAIM',
        targetId: claim.id,
        summary: `Processed ${formatEtb(claim.prizeAmountEtb)} prize payout (${payoutTxRef}) for ${claim.winnerName}`.slice(0, 320),
        timestampMs: now,
        createdAt: serverTimestamp(),
      });
    });

    return payoutTxRef;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `winnerClaims/${claim.id}`);
  }
}

export async function backfillPublicWinners(
  claims: WinnerClaim[],
  lotteries: Lottery[],
  tickets: Ticket[],
  existingPublicWinnerIds: Set<string>
): Promise<void> {
  const missing = claims.filter((c) => !existingPublicWinnerIds.has(c.ticketId));
  if (missing.length === 0) return;

  const lotMap = new Map(lotteries.map((l) => [l.id, l]));
  const ticketMap = new Map(tickets.map((t) => [t.id, t]));

  for (let i = 0; i < missing.length; i += 10) {
    const chunk = missing.slice(i, i + 10);
    const batch = writeBatch(db);
    for (const c of chunk) {
      const lot = lotMap.get(c.lotteryId);
      const t = ticketMap.get(c.ticketId);
      const lotteryCode = (t?.lotteryCode || lot?.code || 'DLS-LOT').slice(0, 24);
      batch.set(doc(db, 'publicWinners', c.ticketId), {
        ticketId: c.ticketId,
        ticketSerial: c.ticketSerial,
        lotteryId: c.lotteryId,
        lotteryCode,
        lotteryTitle: c.lotteryTitle.slice(0, 100),
        winnerName: c.winnerName.slice(0, 80),
        numbers: (t?.numbers || c.winningNumbers || []).map((n) => Math.trunc(n)),
        ...(t?.predefinedTicketCode
          ? { predefinedTicketCode: t.predefinedTicketCode.slice(0, 32) }
          : {}),
        matchedCount: Math.trunc(c.matchedCount),
        prizeCategory: c.prizeCategory.slice(0, 60),
        prizeAmountEtb: c.prizeAmountEtb,
        payoutStatus: c.payoutStatus,
        wonAtMs: Math.trunc(c.wonAtMs),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
    await batch.commit();
  }
}

export async function markNotificationRead(notifId: string): Promise<void> {
  try {
    const batch = writeBatch(db);
    batch.update(doc(db, 'notifications', notifId), { read: true });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `notifications/${notifId}`);
  }
}

export async function topUpUserWallet(params: {
  uid: string;
  amountEtb: number;
  channel: TransactionChannel;
  rawPhone: string;
}): Promise<string> {
  const formattedPhone = validateAndFormatEthiopianPhone(params.rawPhone);
  if (!formattedPhone) {
    throw new Error('Enter a valid Ethiopian phone number (e.g. 0911234567).');
  }
  if (params.amountEtb <= 0 || params.amountEtb > 1000000) {
    throw new Error('Top-up amount must be between 1 and 1,000,000 ETB.');
  }

  const txId = generateId('tx');
  const txRef = `DLS-TOP-${Date.now().toString(36).toUpperCase()}`;
  const privRef = doc(db, 'users', params.uid, 'private', 'info');
  const txDocRef = doc(db, 'transactions', txId);

  try {
    await runTransaction(db, async (tx) => {
      const privSnap = await tx.get(privRef);
      if (!privSnap.exists()) throw new Error('User private profile not found.');
      const current = privSnap.data() as UserPrivate;
      tx.update(privRef, {
        phone: formattedPhone,
        walletBalanceEtb: current.walletBalanceEtb + Number(params.amountEtb),
        updatedAt: serverTimestamp(),
      });
      tx.set(txDocRef, {
        txRef,
        ownerId: params.uid,
        type: 'WALLET_TOPUP',
        channel: params.channel,
        amountEtb: Number(params.amountEtb),
        phone: formattedPhone,
        status: 'PAID',
        createdAtMs: Date.now(),
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    });
    return txRef;
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, `users/${params.uid}/private/info`);
  }
}

export async function updateKycAndPhone(params: {
  uid: string;
  rawPhone: string;
  kycIdNumber: string;
  isAdmin: boolean;
}): Promise<void> {
  const formattedPhone = validateAndFormatEthiopianPhone(params.rawPhone);
  if (!formattedPhone) {
    throw new Error('Invalid Ethiopian phone number. Use 09XXXXXXXX or +2519XXXXXXXX.');
  }
  const cleanId = params.kycIdNumber.trim().slice(0, DLS_CONSTRAINTS.KYC_ID_MAX);
  if (cleanId.length < 4) {
    throw new Error('Enter a valid Kebele / National ID reference.');
  }

  const privRef = doc(db, 'users', params.uid, 'private', 'info');
  try {
    const batch = writeBatch(db);
    batch.update(privRef, {
      phone: formattedPhone,
      kycIdNumber: cleanId,
      kycStatus: params.isAdmin ? 'VERIFIED' : 'PENDING',
      updatedAt: serverTimestamp(),
    });
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, `users/${params.uid}/private/info`);
  }
}

/**
 * Seeds 4 configurable DLS lotteries (Number Selection, Auto-Generated, Predefined Pool)
 * plus 4 initial tickets (8 docs total <= 10 limit) via explicit admin click.
 */
export async function seedInitialDlsCatalog(
  operatorUid: string,
  operatorName: string
): Promise<void> {
  const now = Date.now();
  const batch = writeBatch(db);

  const expressId = 'dls_express_05';
  const dailyId = 'dls_daily_1m';
  const grandId = 'dls_gena_60m';
  const raffleId = 'dls_holiday_pool';

  // 1. Express Auto-Generated Lottery (90s auto-draw countdown)
  batch.set(doc(db, 'lotteries', expressId), {
    code: 'DLS-EXP-05',
    title: 'Express Auto-Draw',
    amharicTitle: 'ፈጣን ዕጣ',
    description: 'System auto-generates unique 4-ball tickets upon verified payment.',
    category: 'EXPRESS',
    mechanism: 'AUTO_GENERATED',
    drawMethod: 'CRYPTO_RANDOM',
    bannerTheme: 'EMERALD',
    featured: true,
    ticketPriceEtb: 10,
    minTicketsPerOrder: 1,
    maxTicketsPerOrder: 10,
    maxTotalTickets: 5000,
    prizeAmountEtb: 50000,
    pickCount: 4,
    maxNumber: 20,
    allowedPaymentMethods: ['CHAPA', 'TELEBIRR', 'CBE_BIRR', 'WALLET', 'MANUAL_BANK'],
    rulesText: 'System assigns 4 unique numbers (1–20) per ticket after payment verification.',
    purchasingInstructions: 'Select ticket quantity and pay via Chapa, Telebirr, or Manual Bank.',
    minAge: 18,
    jurisdiction: 'Ethiopia National',
    requireKyc: false,
    responsiblePlayNotice: 'Must be 18+ to participate. Play responsibly.',
    startDateMs: now - 3600 * 1000,
    closingDateMs: now + 90 * 1000,
    drawDateMs: now + 90 * 1000,
    resultPublishDateMs: now + 90 * 1000,
    autoDraw: true,
    status: 'ACTIVE',
    winningNumbers: [],
    ticketsSold: 2,
    totalRevenueEtb: 20,
    winnerCount: 0,
    totalPayoutEtb: 0,
    createdBy: operatorUid,
    createdByName: operatorName.slice(0, 80),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 2. Daily Million Number-Selection Lottery (from original DIGITAL-Lottery-System-)
  batch.set(doc(db, 'lotteries', dailyId), {
    code: 'DLS-DAILY-01',
    title: 'Daily Million Lottery',
    amharicTitle: 'ዕለታዊ ሎተሪ',
    description: 'Daily 1,000,000 ETB draw. Pick 5 numbers from 1–35 for 5 ETB per ticket.',
    category: 'DAILY',
    mechanism: 'NUMBER_SELECTION',
    drawMethod: 'CRYPTO_RANDOM',
    bannerTheme: 'ROYAL_BLUE',
    featured: true,
    ticketPriceEtb: 5,
    minTicketsPerOrder: 1,
    maxTicketsPerOrder: 10,
    maxTotalTickets: 100000,
    prizeAmountEtb: 1000000,
    pickCount: 5,
    maxNumber: 35,
    allowedPaymentMethods: ['CHAPA', 'TELEBIRR', 'CBE_BIRR', 'WALLET', 'MANUAL_BANK', 'AGENT_CASH'],
    rulesText: 'Match all 5 numbers for 1,000,000 ETB jackpot. Secondary tiers pay for 4, 3, or 2 matches.',
    purchasingInstructions: 'Pick 5 unique numbers on the board or tap Quick Pick.',
    minAge: 18,
    jurisdiction: 'Ethiopia National',
    requireKyc: false,
    responsiblePlayNotice: 'National Lottery Administration licensed digital draw. 18+ only.',
    startDateMs: now - 3600 * 1000,
    closingDateMs: now + 6 * 3600 * 1000,
    drawDateMs: now + 6 * 3600 * 1000,
    resultPublishDateMs: now + 6 * 3600 * 1000,
    autoDraw: true,
    status: 'ACTIVE',
    winningNumbers: [],
    ticketsSold: 1,
    totalRevenueEtb: 5,
    winnerCount: 0,
    totalPayoutEtb: 0,
    createdBy: operatorUid,
    createdByName: operatorName.slice(0, 80),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 3. 60 Million Grand Lottery (from original DIGITAL-Lottery-System-)
  batch.set(doc(db, 'lotteries', grandId), {
    code: 'DLS-GENA-60M',
    title: '60 Million Grand Lottery',
    amharicTitle: '60 ሚሊዮን ሎተሪ',
    description: 'Holiday Grand Jackpot 60,000,000 ETB. Full ticket 100 ETB.',
    category: 'JACKPOT',
    mechanism: 'NUMBER_SELECTION',
    drawMethod: 'OPERATOR_MANUAL_ENTRY',
    bannerTheme: 'AMBER_GOLD',
    featured: true,
    ticketPriceEtb: 100,
    minTicketsPerOrder: 1,
    maxTicketsPerOrder: 5,
    maxTotalTickets: 500000,
    prizeAmountEtb: 60000000,
    pickCount: 6,
    maxNumber: 49,
    allowedPaymentMethods: ['CHAPA', 'TELEBIRR', 'CBE_BIRR', 'MANUAL_BANK'],
    rulesText: 'Pick 6 of 49. Live broadcast draw numbers entered & verified by authorized DLS administrator.',
    purchasingInstructions: 'Select 6 numbers. Manual bank transfers require receipt upload/ref.',
    minAge: 21,
    jurisdiction: 'Ethiopia Federal',
    requireKyc: false,
    responsiblePlayNotice: 'Participants must be 21+ for Grand Jackpot draws.',
    startDateMs: now - 3600 * 1000,
    closingDateMs: now + 48 * 3600 * 1000,
    drawDateMs: now + 48 * 3600 * 1000,
    resultPublishDateMs: now + 49 * 3600 * 1000,
    autoDraw: false,
    status: 'ACTIVE',
    winningNumbers: [],
    ticketsSold: 0,
    totalRevenueEtb: 0,
    winnerCount: 0,
    totalPayoutEtb: 0,
    createdBy: operatorUid,
    createdByName: operatorName.slice(0, 80),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 4. Predefined Ticket Pool Lottery
  const pool = generatePredefinedPool('GENA', 1001, 24);
  batch.set(doc(db, 'lotteries', raffleId), {
    code: 'DLS-POOL-24',
    title: 'Holiday Predefined Raffle',
    amharicTitle: 'የበዓል ልዩ ዕጣ',
    description: 'Select specific pre-printed ticket serials from the official 24-ticket pool.',
    category: 'SPECIAL',
    mechanism: 'PREDEFINED_TICKETS',
    drawMethod: 'PREDEFINED_POOL_DRAW',
    bannerTheme: 'SLATE_OBSIDIAN',
    featured: false,
    ticketPriceEtb: 50,
    minTicketsPerOrder: 1,
    maxTicketsPerOrder: 3,
    maxTotalTickets: 24,
    prizeAmountEtb: 250000,
    pickCount: 1,
    maxNumber: 24,
    predefinedPool: pool,
    soldPredefinedTickets: ['GENA-1001'],
    allowedPaymentMethods: ['CHAPA', 'TELEBIRR', 'WALLET', 'MANUAL_BANK'],
    rulesText: 'Once a predefined ticket code is purchased, it is locked from other buyers.',
    purchasingInstructions: 'Tap any available green ticket code from the pool.',
    minAge: 18,
    jurisdiction: 'Addis Ababa Region',
    requireKyc: false,
    responsiblePlayNotice: 'Limited 24-ticket verified raffle pool.',
    startDateMs: now - 3600 * 1000,
    closingDateMs: now + 12 * 3600 * 1000,
    drawDateMs: now + 12 * 3600 * 1000,
    resultPublishDateMs: now + 12 * 3600 * 1000,
    autoDraw: true,
    status: 'ACTIVE',
    winningNumbers: [],
    ticketsSold: 1,
    totalRevenueEtb: 50,
    winnerCount: 0,
    totalPayoutEtb: 0,
    createdBy: operatorUid,
    createdByName: operatorName.slice(0, 80),
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp(),
  });

  // 4 sample tickets across the lotteries (total 8 docs <= 10 limit)
  const seedTickets: Array<{
    id: string;
    serialNumber: string;
    lotteryId: string;
    lotteryCode: string;
    lotteryTitle: string;
    mechanism: LotteryMechanism;
    buyerName: string;
    buyerPhone: string;
    numbers: number[];
    predefinedTicketCode?: string;
    priceEtb: number;
    paymentMethod: PaymentMethod;
  }> = [
    {
      id: 'tkt_seed_01',
      serialNumber: 'DLS-EXP1-8421',
      lotteryId: expressId,
      lotteryCode: 'DLS-EXP-05',
      lotteryTitle: 'Express Auto-Draw',
      mechanism: 'AUTO_GENERATED',
      buyerName: 'Abebe Bikila',
      buyerPhone: '251911204588',
      numbers: [3, 7, 12, 18],
      priceEtb: 10,
      paymentMethod: 'CHAPA',
    },
    {
      id: 'tkt_seed_02',
      serialNumber: 'DLS-EXP2-9914',
      lotteryId: expressId,
      lotteryCode: 'DLS-EXP-05',
      lotteryTitle: 'Express Auto-Draw',
      mechanism: 'AUTO_GENERATED',
      buyerName: 'Tigist Haile',
      buyerPhone: '251922551034',
      numbers: [2, 8, 14, 19],
      priceEtb: 10,
      paymentMethod: 'TELEBIRR',
    },
    {
      id: 'tkt_seed_03',
      serialNumber: 'DLS-DAY1-3109',
      lotteryId: dailyId,
      lotteryCode: 'DLS-DAILY-01',
      lotteryTitle: 'Daily Million Lottery',
      mechanism: 'NUMBER_SELECTION',
      buyerName: 'Dawit Mekonnen',
      buyerPhone: '251913778899',
      numbers: [4, 11, 17, 23, 31],
      priceEtb: 5,
      paymentMethod: 'CBE_BIRR',
    },
    {
      id: 'tkt_seed_04',
      serialNumber: 'DLS-POOL-1001',
      lotteryId: raffleId,
      lotteryCode: 'DLS-POOL-24',
      lotteryTitle: 'Holiday Predefined Raffle',
      mechanism: 'PREDEFINED_TICKETS',
      buyerName: 'Sara Tesfaye',
      buyerPhone: '251711223344',
      numbers: [],
      predefinedTicketCode: 'GENA-1001',
      priceEtb: 50,
      paymentMethod: 'CHAPA',
    },
  ];

  for (const t of seedTickets) {
    batch.set(doc(db, 'tickets', t.id), {
      serialNumber: t.serialNumber,
      lotteryId: t.lotteryId,
      lotteryCode: t.lotteryCode,
      lotteryTitle: t.lotteryTitle,
      mechanism: t.mechanism,
      ownerId: operatorUid,
      buyerName: t.buyerName,
      buyerPhone: t.buyerPhone,
      numbers: t.numbers,
      ...(t.predefinedTicketCode ? { predefinedTicketCode: t.predefinedTicketCode } : {}),
      priceEtb: t.priceEtb,
      feeEtb: 0,
      totalAmountEtb: t.priceEtb,
      paymentMethod: t.paymentMethod,
      paymentStatus: 'VERIFIED',
      txRef: `DLS-REF-${t.serialNumber.slice(4)}`,
      status: 'ACTIVE',
      matchedCount: 0,
      prizeWonEtb: 0,
      drawDateMs: now + 90 * 1000,
      purchasedAtMs: now - 120000,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
  }

  try {
    await batch.commit();
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, 'lotteries/seed');
  }
}
