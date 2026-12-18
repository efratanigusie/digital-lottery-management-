import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
  RotateCcw,
  ShieldCheck,
  Shuffle,
  Ticket as TicketIcon,
  X,
} from 'lucide-react';
import { generateCryptographicNumbers, getPrizeTiersForLottery } from '../lib/drawEngine';
import { formatEtb } from '../lib/phone';
import { isIntegratedPaymentMethod, submitLotteryPurchase } from '../services/dlsService';
import { Lottery, PaymentMethod, UserPrivate } from '../types/dls';

interface CustomerPurchaseFlowProps {
  lottery: Lottery;
  userId: string;
  isAdmin?: boolean;
  defaultBuyerName: string;
  privateProfile: UserPrivate | null;
  onClose: () => void;
  onViewMyTickets?: () => void;
}

const METHOD_META: Record<
  PaymentMethod,
  { label: string; detail: string }
> = {
  CHAPA: {
    label: 'Chapa Gateway',
    detail: 'Instant confirmation (+2% fee)',
  },
  TELEBIRR: {
    label: 'Telebirr Mobile Money',
    detail: 'Instant confirmation · 0 ETB fee',
  },
  CBE_BIRR: {
    label: 'CBE Birr Mobile',
    detail: 'Instant confirmation · 0 ETB fee',
  },
  WALLET: {
    label: 'DLS Wallet Balance',
    detail: 'Instant confirmation from your wallet',
  },
  MANUAL_BANK: {
    label: 'Manual Bank Transfer',
    detail: 'Requires receipt ref & admin approval',
  },
  AGENT_CASH: {
    label: 'Cash Agent Deposit',
    detail: 'Requires agent receipt ref & admin approval',
  },
};

function pickDefaultMethod(
  allowed: PaymentMethod[],
  walletBalance: number,
  minOrderCost: number
): PaymentMethod {
  const list: PaymentMethod[] =
    allowed && allowed.length > 0 ? allowed : ['CHAPA', 'TELEBIRR', 'CBE_BIRR'];
  const instantNonWallet = list.find(
    (m) => m === 'TELEBIRR' || m === 'CBE_BIRR' || m === 'CHAPA'
  );
  if (instantNonWallet) return instantNonWallet;
  if (list.includes('WALLET') && walletBalance >= minOrderCost) return 'WALLET';
  return list[0];
}

export function CustomerPurchaseFlow({
  lottery,
  userId,
  isAdmin,
  defaultBuyerName,
  privateProfile,
  onClose,
  onViewMyTickets,
}: CustomerPurchaseFlowProps) {
  const allowedMethods: PaymentMethod[] =
    lottery.allowedPaymentMethods && lottery.allowedPaymentMethods.length > 0
      ? lottery.allowedPaymentMethods
      : ['CHAPA', 'TELEBIRR', 'CBE_BIRR', 'WALLET', 'MANUAL_BANK'];

  const walletBalance = privateProfile?.walletBalanceEtb ?? 0;

  const [step, setStep] = useState<'CONFIGURE' | 'REVIEW_PAY' | 'CONFIRMED'>('CONFIGURE');
  const [quantity, setQuantity] = useState<number>(lottery.minTicketsPerOrder);
  const [selectedNumbersList, setSelectedNumbersList] = useState<number[][]>(() =>
    Array.from({ length: lottery.minTicketsPerOrder }, () => [])
  );
  const [activeTicketIndex, setActiveTicketIndex] = useState(0);
  const [selectedPredefinedCodes, setSelectedPredefinedCodes] = useState<string[]>([]);

  const [buyerName, setBuyerName] = useState(defaultBuyerName);
  const [buyerPhone, setBuyerPhone] = useState(
    privateProfile?.phone && privateProfile.phone !== 'UNSET'
      ? privateProfile.phone
      : ''
  );
  const [ageAccepted, setAgeAccepted] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(() =>
    pickDefaultMethod(
      allowedMethods,
      walletBalance,
      lottery.ticketPriceEtb * lottery.minTicketsPerOrder
    )
  );
  const [evidenceRef, setEvidenceRef] = useState('');
  const [evidenceBank, setEvidenceBank] = useState('Commercial Bank of Ethiopia');
  const [evidenceNote, setEvidenceNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    ticketSerials: string[];
    entriesText: string[];
    txRef: string;
    paymentStatus: 'VERIFIED' | 'SUBMITTED';
    totalAmount: number;
  } | null>(null);

  const soldSet = useMemo(
    () => new Set(lottery.soldPredefinedTickets || []),
    [lottery.soldPredefinedTickets]
  );

  const availablePredefinedCount = useMemo(() => {
    if (lottery.mechanism !== 'PREDEFINED_TICKETS') return 0;
    return (lottery.predefinedPool || []).filter((c) => !soldSet.has(c)).length;
  }, [lottery, soldSet]);

  const handleQuantityChange = (newQty: number) => {
    const clamped = Math.max(
      lottery.minTicketsPerOrder,
      Math.min(lottery.maxTicketsPerOrder, newQty)
    );
    setQuantity(clamped);
    setSelectedNumbersList((prev) =>
      Array.from({ length: clamped }, (_, i) => prev[i] || [])
    );
    setActiveTicketIndex((idx) => Math.min(idx, clamped - 1));
    setSelectedPredefinedCodes((prev) => prev.slice(0, clamped));
  };

  const toggleNumberForTicket = (num: number) => {
    setSelectedNumbersList((prev) => {
      const next = [...prev];
      const current = next[activeTicketIndex] || [];
      if (current.includes(num)) {
        next[activeTicketIndex] = current.filter((n) => n !== num);
      } else if (current.length >= lottery.pickCount) {
        next[activeTicketIndex] = [...current.slice(1), num].sort((a, b) => a - b);
      } else {
        next[activeTicketIndex] = [...current, num].sort((a, b) => a - b);
      }
      return next;
    });
  };

  const clearActiveTicketNumbers = () => {
    setSelectedNumbersList((prev) => {
      const next = [...prev];
      next[activeTicketIndex] = [];
      return next;
    });
  };

  const quickPickAll = () => {
    setSelectedNumbersList(
      Array.from({ length: quantity }, () =>
        generateCryptographicNumbers(lottery.pickCount, lottery.maxNumber)
      )
    );
  };

  const togglePredefinedCode = (code: string) => {
    if (soldSet.has(code)) return;
    setSelectedPredefinedCodes((prev) => {
      if (prev.includes(code)) return prev.filter((c) => c !== code);
      if (prev.length >= quantity) return [...prev.slice(1), code];
      return [...prev, code];
    });
  };

  const activePickedNums = selectedNumbersList[activeTicketIndex] || [];
  const activeRemainingPicks = Math.max(0, lottery.pickCount - activePickedNums.length);
  const incompleteTicketsCount =
    lottery.mechanism === 'NUMBER_SELECTION'
      ? selectedNumbersList.filter((nums) => nums.length !== lottery.pickCount).length
      : 0;

  const canProceedToReview = useMemo(() => {
    if (lottery.mechanism === 'NUMBER_SELECTION') {
      return selectedNumbersList.every((nums) => nums.length === lottery.pickCount);
    }
    if (lottery.mechanism === 'PREDEFINED_TICKETS') {
      return selectedPredefinedCodes.length === quantity;
    }
    return true;
  }, [lottery, quantity, selectedNumbersList, selectedPredefinedCodes]);

  const subtotal = lottery.ticketPriceEtb * quantity;
  const feeEtb = paymentMethod === 'CHAPA' ? Math.round(subtotal * 0.02 * 100) / 100 : 0;
  const totalPayable = subtotal + feeEtb;
  const isManual = !isIntegratedPaymentMethod(paymentMethod);
  const walletInsufficient = paymentMethod === 'WALLET' && walletBalance < totalPayable;
  const prizeTiers = getPrizeTiersForLottery(lottery);

  const step1ContinueLabel = useMemo(() => {
    if (lottery.mechanism === 'NUMBER_SELECTION' && !canProceedToReview) {
      if (quantity === 1) {
        return `Pick ${activeRemainingPicks} more number${activeRemainingPicks === 1 ? '' : 's'} to continue`;
      }
      if (activeRemainingPicks > 0) {
        return `Pick ${activeRemainingPicks} more for Ticket #${activeTicketIndex + 1}`;
      }
      return `Complete ${incompleteTicketsCount} remaining ticket(s) to continue`;
    }
    if (lottery.mechanism === 'PREDEFINED_TICKETS' && !canProceedToReview) {
      const rem = quantity - selectedPredefinedCodes.length;
      return `Select ${rem} more ticket code${rem === 1 ? '' : 's'} to continue`;
    }
    return `Continue to Payment · ${formatEtb(subtotal)}`;
  }, [
    lottery.mechanism,
    canProceedToReview,
    quantity,
    activeRemainingPicks,
    activeTicketIndex,
    incompleteTicketsCount,
    selectedPredefinedCodes.length,
    subtotal,
  ]);

  const handleConfirmPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ageAccepted) {
      return setError(`You must confirm you are at least ${lottery.minAge} years old.`);
    }
    if (walletInsufficient) {
      return setError(
        `Your wallet balance (${formatEtb(walletBalance)}) is lower than ${formatEtb(totalPayable)}. Choose Chapa, Telebirr, CBE Birr, or top up in Account.`
      );
    }
    setError(null);
    setSubmitting(true);
    try {
      const res = await submitLotteryPurchase({
        lottery,
        ownerId: userId,
        isAdmin,
        buyerName,
        rawPhone: buyerPhone,
        quantity,
        selectedNumbersList,
        selectedPredefinedCodes,
        paymentMethod,
        evidenceRef,
        evidenceBank,
        evidenceNote,
      });

      const entriesText = res.resolvedEntries.map((entry) =>
        entry.predefinedCode
          ? `Code ${entry.predefinedCode}`
          : entry.numbers.map((n) => String(n).padStart(2, '0')).join(' · ')
      );

      setReceipt({
        ticketSerials: res.ticketSerials,
        entriesText,
        txRef: res.txRef,
        paymentStatus: res.paymentStatus,
        totalAmount: totalPayable,
      });
      setStep('CONFIRMED');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Unable to process ticket order.');
    } finally {
      setSubmitting(false);
    }
  };

  const downloadReceipt = () => {
    if (!receipt) return;
    const ticketLines = receipt.ticketSerials.map((serial, idx) => {
      const entry = receipt.entriesText[idx] || '';
      return `  ${idx + 1}. ${serial} — Lottery Numbers: ${entry}`;
    });
    const text = [
      'DLS — DIGITAL LOTTERY SYSTEM RECEIPT',
      `Transaction Ref: ${receipt.txRef}`,
      `Lottery: ${lottery.title} (${lottery.code})`,
      `Buyer: ${buyerName} (${buyerPhone})`,
      `Payment Method: ${paymentMethod} (${receipt.paymentStatus})`,
      `Total Paid: ${formatEtb(receipt.totalAmount)}`,
      'Tickets & Lottery Numbers:',
      ...ticketLines,
      `Draw Date: ${new Date(lottery.drawDateMs).toLocaleString()}`,
      `Issued At: ${new Date().toLocaleString()}`,
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${receipt.txRef}-receipt.txt`;
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-6">
      <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto mt-3 sm:hidden" />

        {/* Header */}
        <div className="px-5 sm:px-6 py-3.5 sm:py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <h2 className="font-display text-base font-bold text-slate-900 truncate">
              {lottery.title} {lottery.amharicTitle ? `(${lottery.amharicTitle})` : ''}
            </h2>
            {step !== 'CONFIRMED' ? (
              <p className="text-xs text-slate-500 mt-0.5">
                <span className={step === 'CONFIGURE' ? 'font-semibold text-blue-700' : ''}>
                  1. Choose Tickets
                </span>
                <span className="mx-1.5" aria-hidden="true">
                  →
                </span>
                <span className={step === 'REVIEW_PAY' ? 'font-semibold text-blue-700' : ''}>
                  2. Details &amp; Payment
                </span>
              </p>
            ) : (
              <p className="text-xs text-emerald-700 font-medium mt-0.5">
                Order Complete
              </p>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-10 h-10 flex items-center justify-center text-slate-500 hover:text-slate-800 rounded-xl hover:bg-slate-100 cursor-pointer shrink-0"
            aria-label="Close purchase wizard"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 sm:p-6 overflow-y-auto space-y-5">
          {/* Compact Lottery Info */}
          {step !== 'CONFIRMED' && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  Jackpot: {formatEtb(lottery.prizeAmountEtb)}
                </span>
                <span className="font-mono text-slate-600 tabular-nums">
                  {formatEtb(lottery.ticketPriceEtb)} / ticket · {lottery.minAge}+ yrs
                </span>
              </div>
              <div className="flex flex-wrap gap-3 text-slate-600">
                {prizeTiers.map((t) => (
                  <span key={t.matched} className="font-mono tabular-nums">
                    {t.label}: <strong className="text-slate-900">{formatEtb(t.payoutEtb)}</strong>
                  </span>
                ))}
              </div>
            </div>
          )}

          {step === 'CONFIGURE' && (
            <div className="space-y-5">
              {/* Quantity selector */}
              <div className="flex flex-wrap items-center justify-between gap-4 bg-white border border-slate-200 rounded-xl p-4">
                <div>
                  <p className="text-xs font-semibold text-slate-900">
                    How many tickets?
                  </p>
                  <p className="text-[11px] text-slate-500">
                    Min {lottery.minTicketsPerOrder} · Max {lottery.maxTicketsPerOrder} per order
                  </p>
                </div>
                <div className="flex items-center gap-3">
                  <button
                    type="button"
                    onClick={() => handleQuantityChange(quantity - 1)}
                    aria-label="Decrease ticket quantity"
                    className="w-11 h-11 border border-slate-300 rounded-xl font-mono font-bold text-base hover:bg-slate-50 cursor-pointer"
                  >
                    -
                  </button>
                  <span className="w-8 text-center font-mono text-base font-bold tabular-nums">
                    {quantity}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleQuantityChange(quantity + 1)}
                    aria-label="Increase ticket quantity"
                    className="w-11 h-11 border border-slate-300 rounded-xl font-mono font-bold text-base hover:bg-slate-50 cursor-pointer"
                  >
                    +
                  </button>
                </div>
              </div>

              {/* Dynamic Mechanism UI */}
              {lottery.mechanism === 'NUMBER_SELECTION' && (
                <div className="space-y-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-slate-900">
                        Pick {lottery.pickCount} numbers (1–{lottery.maxNumber})
                      </p>
                      <p className="text-[11px] text-slate-500">
                        Tap numbers on the grid below, or tap Quick Pick to fill automatically.
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      {activePickedNums.length > 0 && (
                        <button
                          type="button"
                          onClick={clearActiveTicketNumbers}
                          className="inline-flex items-center gap-1.5 px-3 min-h-[40px] text-xs font-medium text-slate-600 border border-slate-200 rounded-xl hover:bg-slate-50 cursor-pointer"
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                          <span>Clear</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={quickPickAll}
                        className="inline-flex items-center gap-1.5 px-3.5 min-h-[40px] text-xs font-semibold text-blue-800 bg-blue-50 border border-blue-200 rounded-xl hover:bg-blue-100 cursor-pointer"
                      >
                        <Shuffle className="w-3.5 h-3.5" />
                        <span>Quick Pick {quantity > 1 ? `All (${quantity})` : ''}</span>
                      </button>
                    </div>
                  </div>

                  {quantity > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedNumbersList.map((nums, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setActiveTicketIndex(idx)}
                          className={`px-3 min-h-[38px] text-xs font-medium rounded-xl border cursor-pointer ${
                            activeTicketIndex === idx
                              ? 'bg-blue-700 text-white border-blue-700'
                              : nums.length === lottery.pickCount
                              ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                              : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          Ticket #{idx + 1} ({nums.length}/{lottery.pickCount})
                        </button>
                      ))}
                    </div>
                  )}

                  {/* Selected Number Slots Preview */}
                  <div className="bg-slate-50 border border-slate-200 rounded-xl p-3 flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {Array.from({ length: lottery.pickCount }, (_, idx) => {
                        const val = activePickedNums[idx];
                        return (
                          <span
                            key={idx}
                            className={`w-9 h-9 rounded-full font-mono text-xs font-bold flex items-center justify-center tabular-nums ${
                              val !== undefined
                                ? 'bg-blue-700 text-white'
                                : 'bg-white border border-dashed border-slate-300 text-slate-400'
                            }`}
                          >
                            {val !== undefined ? String(val).padStart(2, '0') : '—'}
                          </span>
                        );
                      })}
                    </div>
                    <span
                      className={`text-xs font-medium tabular-nums ${
                        activeRemainingPicks === 0 ? 'text-emerald-700' : 'text-slate-600'
                      }`}
                    >
                      {activeRemainingPicks === 0
                        ? `Ready (${lottery.pickCount}/${lottery.pickCount})`
                        : `Tap ${activeRemainingPicks} more`}
                    </span>
                  </div>

                  {/* Number Grid */}
                  <div className="grid grid-cols-6 sm:grid-cols-10 gap-2">
                    {Array.from({ length: lottery.maxNumber }, (_, i) => i + 1).map((num) => {
                      const isPicked = activePickedNums.includes(num);
                      return (
                        <button
                          key={num}
                          type="button"
                          onClick={() => toggleNumberForTicket(num)}
                          className={`h-11 rounded-xl font-mono text-xs font-semibold tabular-nums border cursor-pointer transition-colors ${
                            isPicked
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-slate-100'
                          }`}
                        >
                          {String(num).padStart(2, '0')}
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}

              {lottery.mechanism === 'AUTO_GENERATED' && (
                <div className="border border-blue-200 bg-blue-50 rounded-xl p-4 text-xs text-blue-900 space-y-1.5">
                  <p className="font-semibold">Automatic Number Assignment</p>
                  <p>
                    No manual picking required. Right after you pay, the system assigns{' '}
                    <strong>{quantity}</strong> unique ticket(s) with{' '}
                    <strong>{lottery.pickCount}</strong> numbers each (1–{lottery.maxNumber}).
                  </p>
                </div>
              )}

              {lottery.mechanism === 'PREDEFINED_TICKETS' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>
                      Tap {quantity} green ticket code(s) below ({availablePredefinedCount}{' '}
                      available)
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      {selectedPredefinedCodes.length} / {quantity} selected
                    </span>
                  </div>
                  {availablePredefinedCount === 0 ? (
                    <div className="p-4 bg-slate-50 border border-slate-200 rounded-xl text-xs text-slate-600">
                      All predefined tickets in this lottery have been sold.
                    </div>
                  ) : (
                    <div className="grid grid-cols-3 sm:grid-cols-6 gap-2 max-h-56 overflow-y-auto p-1">
                      {(lottery.predefinedPool || []).map((code) => {
                        const isSold = soldSet.has(code);
                        const isSelected = selectedPredefinedCodes.includes(code);
                        return (
                          <button
                            key={code}
                            type="button"
                            disabled={isSold}
                            onClick={() => togglePredefinedCode(code)}
                            className={`min-h-[44px] py-2 px-2 rounded-xl font-mono text-xs font-semibold border transition-colors ${
                              isSold
                                ? 'bg-slate-100 text-slate-400 border-slate-200 line-through cursor-not-allowed'
                                : isSelected
                                ? 'bg-blue-700 text-white border-blue-700 cursor-pointer'
                                : 'bg-emerald-50 text-emerald-900 border-emerald-200 hover:bg-emerald-100 cursor-pointer'
                            }`}
                          >
                            {code}
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              )}

              <div className="pt-3 border-t border-slate-200 flex justify-end">
                <button
                  type="button"
                  disabled={!canProceedToReview}
                  onClick={() => setStep('REVIEW_PAY')}
                  className="w-full sm:w-auto min-h-[48px] px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-xl hover:bg-blue-800 disabled:bg-slate-300 disabled:text-slate-600 cursor-pointer"
                >
                  {step1ContinueLabel}
                </button>
              </div>
            </div>
          )}

          {step === 'REVIEW_PAY' && (
            <form onSubmit={handleConfirmPurchase} className="space-y-5">
              {/* Order Summary */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                <p className="font-semibold text-slate-900">Order Summary</p>
                <div className="flex justify-between text-slate-600">
                  <span>
                    {quantity} × {lottery.title} ({formatEtb(lottery.ticketPriceEtb)})
                  </span>
                  <span className="font-mono tabular-nums">{formatEtb(subtotal)}</span>
                </div>
                {lottery.mechanism === 'NUMBER_SELECTION' && (
                  <div className="text-slate-600 space-y-0.5 pt-1">
                    {selectedNumbersList.map((nums, idx) => (
                      <p key={idx} className="font-mono text-[11px] tabular-nums">
                        Ticket #{idx + 1}: {nums.map((n) => String(n).padStart(2, '0')).join(' · ')}
                      </p>
                    ))}
                  </div>
                )}
                {lottery.mechanism === 'PREDEFINED_TICKETS' && (
                  <p className="font-mono text-[11px] text-slate-600">
                    Selected Codes: {selectedPredefinedCodes.join(', ')}
                  </p>
                )}
                <div className="flex justify-between text-slate-600">
                  <span>Processing Fee</span>
                  <span className="font-mono tabular-nums">{formatEtb(feeEtb)}</span>
                </div>
                <div className="flex justify-between font-bold text-slate-900 pt-2 border-t border-slate-100 text-sm">
                  <span>Total Payable</span>
                  <span className="font-mono tabular-nums text-blue-700">
                    {formatEtb(totalPayable)}
                  </span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Your Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    placeholder="Abebe Bikila"
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm border border-slate-300 rounded-xl"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Ethiopian Phone (for SMS ticket receipt)
                  </label>
                  <input
                    type="tel"
                    required
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                    placeholder="0911234567 or +251911234567"
                    className="w-full min-h-[44px] px-3 py-2 text-base sm:text-sm font-mono border border-slate-300 rounded-xl"
                  />
                </div>
              </div>

              {/* Payment Method Cards */}
              <div className="space-y-2">
                <label className="block text-xs font-semibold text-slate-800">
                  Select Payment Method
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {allowedMethods.map((m) => {
                    const meta = METHOD_META[m];
                    const selected = paymentMethod === m;
                    const isWallet = m === 'WALLET';
                    const lowWallet = isWallet && walletBalance < totalPayable;
                    return (
                      <button
                        key={m}
                        type="button"
                        onClick={() => {
                          setError(null);
                          setPaymentMethod(m);
                        }}
                        className={`p-3 rounded-xl border text-left transition-colors cursor-pointer ${
                          selected
                            ? 'border-blue-700 bg-blue-50/60 ring-1 ring-blue-700'
                            : 'border-slate-200 bg-white hover:bg-slate-50'
                        }`}
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-xs font-semibold text-slate-900">
                            {meta.label}
                          </span>
                          {isWallet && (
                            <span
                              className={`font-mono text-[11px] font-semibold tabular-nums ${
                                lowWallet ? 'text-red-600' : 'text-emerald-700'
                              }`}
                            >
                              {formatEtb(walletBalance)}
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-slate-500 mt-0.5">
                          {lowWallet
                            ? 'Balance too low — top up in Account or pick another method'
                            : meta.detail}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {isManual && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
                  <div className="flex items-start gap-2 text-xs text-amber-900">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Manual payments reserve your ticket right away and require administrator verification before confirmation SMS is sent.
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Transfer / Receipt Reference *
                      </label>
                      <input
                        type="text"
                        required
                        value={evidenceRef}
                        onChange={(e) => setEvidenceRef(e.target.value)}
                        placeholder="e.g. FT-2026-99412"
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs font-mono bg-white border border-slate-300 rounded-xl"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Bank / Agent Branch
                      </label>
                      <input
                        type="text"
                        value={evidenceBank}
                        onChange={(e) => setEvidenceBank(e.target.value)}
                        className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs bg-white border border-slate-300 rounded-xl"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Receipt Note (optional)
                    </label>
                    <input
                      type="text"
                      value={evidenceNote}
                      onChange={(e) => setEvidenceNote(e.target.value)}
                      placeholder="Paid from CBE account ending 4421"
                      className="w-full min-h-[44px] px-3 py-2 text-base sm:text-xs bg-white border border-slate-300 rounded-xl"
                    />
                  </div>
                </div>
              )}

              <label className="flex items-start gap-2.5 text-xs text-slate-700 cursor-pointer">
                <input
                  type="checkbox"
                  checked={ageAccepted}
                  onChange={(e) => setAgeAccepted(e.target.checked)}
                  className="mt-0.5 w-4 h-4 rounded border-slate-300 text-blue-700"
                />
                <span>
                  I confirm I am {lottery.minAge}+ years old, eligible in {lottery.jurisdiction}, and accept the lottery rules. {lottery.responsiblePlayNotice}
                </span>
              </label>

              {error && (
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-xl px-3.5 py-2.5">
                  {error}
                </p>
              )}

              <div className="flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setStep('CONFIGURE')}
                  className="min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting || walletInsufficient}
                  className="inline-flex items-center justify-center gap-2 min-h-[48px] px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-xl hover:bg-blue-800 disabled:bg-slate-300 disabled:text-slate-600 cursor-pointer"
                >
                  <TicketIcon className="w-4 h-4" />
                  <span>
                    {submitting
                      ? 'Processing...'
                      : isManual
                      ? `Submit Evidence · ${formatEtb(totalPayable)}`
                      : `Pay ${formatEtb(totalPayable)} & Confirm`}
                  </span>
                </button>
              </div>
            </form>
          )}

          {step === 'CONFIRMED' && receipt && (
            <div className="py-3 space-y-5 text-center">
              <div className="w-12 h-12 rounded-full mx-auto flex items-center justify-center bg-emerald-50 text-emerald-700">
                {receipt.paymentStatus === 'VERIFIED' ? (
                  <CheckCircle2 className="w-6 h-6" />
                ) : (
                  <Clock className="w-6 h-6 text-amber-600" />
                )}
              </div>

              <div className="space-y-1">
                <h3 className="font-display text-lg font-bold text-slate-900">
                  {receipt.paymentStatus === 'VERIFIED'
                    ? 'Tickets Confirmed'
                    : 'Payment Submitted for Admin Review'}
                </h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto">
                  {receipt.paymentStatus === 'VERIFIED'
                    ? `Your payment (${receipt.txRef}) is confirmed and your tickets are now active in My Tickets.`
                    : `Your tickets are reserved under reference ${receipt.txRef}. They become active once an administrator verifies your receipt.`}
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-left space-y-2 text-xs max-w-md mx-auto">
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Transaction Ref</span>
                  <span className="font-mono font-semibold text-slate-900">{receipt.txRef}</span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Ticket Serials</span>
                  <span className="font-mono font-semibold text-slate-900 text-right">
                    {receipt.ticketSerials.join(', ')}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Tickets</span>
                  <span className="font-mono text-slate-700 text-right">
                    {receipt.entriesText.join(' | ')}
                  </span>
                </div>
                <div className="flex justify-between gap-2">
                  <span className="text-slate-500">Total Amount</span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {formatEtb(receipt.totalAmount)}
                  </span>
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                <button
                  type="button"
                  onClick={downloadReceipt}
                  className="inline-flex items-center gap-1.5 min-h-[44px] px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Receipt</span>
                </button>
                {onViewMyTickets && (
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onViewMyTickets();
                    }}
                    className="min-h-[44px] px-4 py-2 text-xs font-semibold text-blue-700 bg-blue-50 border border-blue-200 rounded-xl hover:bg-blue-100 cursor-pointer"
                  >
                    View My Tickets
                  </button>
                )}
                <button
                  type="button"
                  onClick={onClose}
                  className="min-h-[44px] px-5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-xl hover:bg-blue-800 cursor-pointer"
                >
                  Done
                </button>
              </div>

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>Saved in My Tickets &amp; Payment History</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
