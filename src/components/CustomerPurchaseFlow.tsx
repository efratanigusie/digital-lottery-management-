import { useMemo, useState } from 'react';
import {
  AlertCircle,
  CheckCircle2,
  Clock,
  Download,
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
}

const METHOD_LABELS: Record<PaymentMethod, string> = {
  CHAPA: 'Chapa Gateway (Instant)',
  TELEBIRR: 'Telebirr Mobile Money',
  CBE_BIRR: 'CBE Birr Mobile',
  WALLET: 'DLS Wallet Balance',
  MANUAL_BANK: 'Manual Bank Transfer (Requires Verification)',
  AGENT_CASH: 'Cash Agent Deposit (Requires Verification)',
};

export function CustomerPurchaseFlow({
  lottery,
  userId,
  isAdmin,
  defaultBuyerName,
  privateProfile,
  onClose,
}: CustomerPurchaseFlowProps) {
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
      : '0911234567'
  );
  const [ageAccepted, setAgeAccepted] = useState(true);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>(
    lottery.allowedPaymentMethods[0] || 'CHAPA'
  );
  const [evidenceRef, setEvidenceRef] = useState('');
  const [evidenceBank, setEvidenceBank] = useState('Commercial Bank of Ethiopia');
  const [evidenceNote, setEvidenceNote] = useState('');

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [receipt, setReceipt] = useState<{
    ticketSerials: string[];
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
  const prizeTiers = getPrizeTiersForLottery(lottery);

  const handleConfirmPurchase = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!ageAccepted) {
      return setError(`You must confirm you are at least ${lottery.minAge} years old.`);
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
      setReceipt({
        ticketSerials: res.ticketSerials,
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
    const text = [
      'DLS — DIGITAL LOTTERY SYSTEM RECEIPT',
      `Transaction Ref: ${receipt.txRef}`,
      `Lottery: ${lottery.title} (${lottery.code})`,
      `Buyer: ${buyerName} (${buyerPhone})`,
      `Payment Method: ${paymentMethod} (${receipt.paymentStatus})`,
      `Total Paid: ${formatEtb(receipt.totalAmount)}`,
      `Ticket Serials: ${receipt.ticketSerials.join(', ')}`,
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
    <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-3 sm:p-6">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-3xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        {/* Header */}
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between gap-4">
          <div className="min-w-0">
            <p className="text-xs text-slate-500">
              {lottery.code} · {lottery.mechanism.replace('_', ' ')}
            </p>
            <h2 className="font-display text-base font-semibold text-slate-900 truncate">
              {lottery.title} {lottery.amharicTitle ? `(${lottery.amharicTitle})` : ''}
            </h2>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
            aria-label="Close purchase wizard"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-6">
          {/* Lottery Rules & Prize Tiers Summary */}
          {step !== 'CONFIRMED' && (
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-slate-900">
                  Jackpot: {formatEtb(lottery.prizeAmountEtb)}
                </span>
                <span className="font-mono text-slate-600 tabular-nums">
                  Ticket Price: {formatEtb(lottery.ticketPriceEtb)} · Min Age: {lottery.minAge}+
                </span>
              </div>
              {lottery.purchasingInstructions && (
                <p className="text-slate-600">{lottery.purchasingInstructions}</p>
              )}
              <div className="flex flex-wrap gap-3 pt-1 text-slate-600">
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
              <div className="flex flex-wrap items-center justify-between gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700">
                    Number of Tickets (Min {lottery.minTicketsPerOrder}, Max{' '}
                    {lottery.maxTicketsPerOrder})
                  </label>
                  <div className="mt-1.5 flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => handleQuantityChange(quantity - 1)}
                      className="w-9 h-9 border border-slate-300 rounded-lg font-mono font-bold hover:bg-slate-50 cursor-pointer"
                    >
                      -
                    </button>
                    <span className="w-10 text-center font-mono font-semibold tabular-nums">
                      {quantity}
                    </span>
                    <button
                      type="button"
                      onClick={() => handleQuantityChange(quantity + 1)}
                      className="w-9 h-9 border border-slate-300 rounded-lg font-mono font-bold hover:bg-slate-50 cursor-pointer"
                    >
                      +
                    </button>
                  </div>
                </div>

                {lottery.mechanism === 'NUMBER_SELECTION' && (
                  <button
                    type="button"
                    onClick={quickPickAll}
                    className="inline-flex items-center gap-2 px-4 py-2 text-xs font-semibold text-slate-900 bg-slate-100 border border-slate-200 rounded-lg hover:bg-slate-200 cursor-pointer"
                  >
                    <Shuffle className="w-3.5 h-3.5" />
                    Quick Pick All ({quantity})
                  </button>
                )}
              </div>

              {/* Dynamic Mechanism UI */}
              {lottery.mechanism === 'NUMBER_SELECTION' && (
                <div className="space-y-4">
                  {quantity > 1 && (
                    <div className="flex flex-wrap gap-1.5">
                      {selectedNumbersList.map((nums, idx) => (
                        <button
                          key={idx}
                          type="button"
                          onClick={() => setActiveTicketIndex(idx)}
                          className={`px-3 py-1.5 text-xs font-medium rounded-lg border cursor-pointer ${
                            activeTicketIndex === idx
                              ? 'bg-blue-700 text-white border-blue-700'
                              : 'bg-white text-slate-700 border-slate-300'
                          }`}
                        >
                          Ticket #{idx + 1} ({nums.length}/{lottery.pickCount})
                        </button>
                      ))}
                    </div>
                  )}

                  <div className="grid grid-cols-7 sm:grid-cols-10 gap-1.5">
                    {Array.from({ length: lottery.maxNumber }, (_, i) => i + 1).map((num) => {
                      const activeNums = selectedNumbersList[activeTicketIndex] || [];
                      const isPicked = activeNums.includes(num);
                      return (
                        <button
                          key={num}
                          type="button"
                          onClick={() => toggleNumberForTicket(num)}
                          className={`h-10 rounded-lg font-mono text-xs font-semibold tabular-nums border cursor-pointer ${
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
                <div className="border border-blue-200 bg-blue-50 rounded-xl p-4 text-xs text-blue-900 space-y-1">
                  <p className="font-semibold">Automatic Number Generation Enabled</p>
                  <p>
                    The system will cryptographically generate {quantity} unique ticket(s) of{' '}
                    {lottery.pickCount} numbers (1–{lottery.maxNumber}) immediately once your
                    payment is verified.
                  </p>
                </div>
              )}

              {lottery.mechanism === 'PREDEFINED_TICKETS' && (
                <div className="space-y-3">
                  <div className="flex items-center justify-between text-xs text-slate-600">
                    <span>
                      Select {quantity} available predefined ticket(s) ({availablePredefinedCount}{' '}
                      remaining)
                    </span>
                    <span className="font-mono font-semibold tabular-nums">
                      {selectedPredefinedCodes.length} / {quantity} selected
                    </span>
                  </div>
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
                          className={`py-2 px-2 rounded-lg font-mono text-xs font-semibold border transition-colors ${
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
                </div>
              )}

              <div className="flex justify-end pt-3 border-t border-slate-200">
                <button
                  type="button"
                  disabled={!canProceedToReview}
                  onClick={() => setStep('REVIEW_PAY')}
                  className="px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  Review Order &amp; Payment
                </button>
              </div>
            </div>
          )}

          {step === 'REVIEW_PAY' && (
            <form onSubmit={handleConfirmPurchase} className="space-y-5">
              {/* Order Summary */}
              <div className="border border-slate-200 rounded-xl p-4 space-y-2 text-xs">
                <p className="font-semibold text-slate-900">Purchase Summary</p>
                <div className="flex justify-between text-slate-600">
                  <span>
                    {quantity} × {lottery.title} ({formatEtb(lottery.ticketPriceEtb)})
                  </span>
                  <span className="font-mono tabular-nums">{formatEtb(subtotal)}</span>
                </div>
                <div className="flex justify-between text-slate-600">
                  <span>Gateway / Processing Fee</span>
                  <span className="font-mono tabular-nums">{formatEtb(feeEtb)}</span>
                </div>
                <div className="flex justify-between font-semibold text-slate-900 pt-2 border-t border-slate-100 text-sm">
                  <span>Total Payable</span>
                  <span className="font-mono tabular-nums">{formatEtb(totalPayable)}</span>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Customer Full Name
                  </label>
                  <input
                    type="text"
                    required
                    value={buyerName}
                    onChange={(e) => setBuyerName(e.target.value)}
                    className="w-full px-3 py-2 text-sm border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    SMS Notification Phone (+251)
                  </label>
                  <input
                    type="tel"
                    required
                    value={buyerPhone}
                    onChange={(e) => setBuyerPhone(e.target.value)}
                    className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg"
                  />
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Configured Payment Method
                </label>
                <select
                  value={paymentMethod}
                  onChange={(e) => setPaymentMethod(e.target.value as PaymentMethod)}
                  className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg"
                >
                  {lottery.allowedPaymentMethods.map((m) => (
                    <option key={m} value={m}>
                      {METHOD_LABELS[m]}
                    </option>
                  ))}
                </select>
              </div>

              {isManual && (
                <div className="bg-amber-50 border border-amber-200 rounded-xl p-4 space-y-3">
                  <div className="flex items-start gap-2 text-xs text-amber-900">
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    <span>
                      Manual payments reserve your ticket immediately and require internal administrator verification before confirmation SMS is sent.
                    </span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-medium text-slate-700 mb-1">
                        Transaction / Receipt Reference
                      </label>
                      <input
                        type="text"
                        required
                        value={evidenceRef}
                        onChange={(e) => setEvidenceRef(e.target.value)}
                        placeholder="FT-2026-99412"
                        className="w-full px-3 py-2 text-xs font-mono bg-white border border-slate-300 rounded-lg"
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
                        className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
                      />
                    </div>
                  </div>
                  <div>
                    <label className="block text-xs font-medium text-slate-700 mb-1">
                      Receipt Screenshot URL or Payer Note
                    </label>
                    <input
                      type="text"
                      value={evidenceNote}
                      onChange={(e) => setEvidenceNote(e.target.value)}
                      placeholder="Paid from CBE account ending 4421"
                      className="w-full px-3 py-2 text-xs bg-white border border-slate-300 rounded-lg"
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
                <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
                  {error}
                </p>
              )}

              <div className="flex items-center justify-between pt-3 border-t border-slate-200">
                <button
                  type="button"
                  onClick={() => setStep('CONFIGURE')}
                  className="px-4 py-2 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  Back
                </button>
                <button
                  type="submit"
                  disabled={submitting}
                  className="inline-flex items-center gap-2 px-5 py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-50 cursor-pointer"
                >
                  <TicketIcon className="w-4 h-4" />
                  <span>
                    {submitting
                      ? 'Processing...'
                      : isManual
                      ? 'Submit Payment Evidence'
                      : `Pay ${formatEtb(totalPayable)} & Confirm`}
                  </span>
                </button>
              </div>
            </form>
          )}

          {step === 'CONFIRMED' && receipt && (
            <div className="py-4 space-y-5 text-center">
              <div className="w-12 h-12 rounded-full mx-auto flex items-center justify-center bg-emerald-50 text-emerald-700">
                {receipt.paymentStatus === 'VERIFIED' ? (
                  <CheckCircle2 className="w-6 h-6" />
                ) : (
                  <Clock className="w-6 h-6 text-amber-600" />
                )}
              </div>

              <div className="space-y-1">
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  {receipt.paymentStatus === 'VERIFIED'
                    ? 'Tickets Confirmed & SMS Sent'
                    : 'Payment Submitted for Admin Review'}
                </h3>
                <p className="text-xs text-slate-600 max-w-md mx-auto">
                  {receipt.paymentStatus === 'VERIFIED'
                    ? `Your payment (${receipt.txRef}) has been verified and confirmation SMS was sent to ${buyerPhone}.`
                    : `Your tickets are reserved under reference ${receipt.txRef}. Final confirmation SMS will be sent after an administrator verifies your receipt.`}
                </p>
              </div>

              <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-left space-y-2 text-xs max-w-md mx-auto">
                <div className="flex justify-between">
                  <span className="text-slate-500">Transaction Reference</span>
                  <span className="font-mono font-semibold text-slate-900">{receipt.txRef}</span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Ticket Serials</span>
                  <span className="font-mono font-semibold text-slate-900">
                    {receipt.ticketSerials.join(', ')}
                  </span>
                </div>
                <div className="flex justify-between">
                  <span className="text-slate-500">Total Amount</span>
                  <span className="font-mono font-semibold text-slate-900 tabular-nums">
                    {formatEtb(receipt.totalAmount)}
                  </span>
                </div>
              </div>

              <div className="flex items-center justify-center gap-3 pt-2">
                <button
                  type="button"
                  onClick={downloadReceipt}
                  className="inline-flex items-center gap-1.5 px-4 py-2 text-xs font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>Download Receipt</span>
                </button>
                <button
                  type="button"
                  onClick={onClose}
                  className="px-5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                >
                  Done
                </button>
              </div>

              <div className="flex items-center justify-center gap-1.5 text-[11px] text-slate-500">
                <ShieldCheck className="w-3.5 h-3.5 text-emerald-600" />
                <span>Recorded in your Ticket &amp; Financial History</span>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
