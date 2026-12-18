import { useMemo, useState } from 'react';
import {
  CheckCircle2,
  Clock,
  Play,
  Timer,
  XCircle,
} from 'lucide-react';
import { formatEtb, formatEthiopianPhoneDisplay } from '../lib/phone';
import {
  executeLotteryDraw,
  processWinnerPayout,
  rescheduleLotteryDraw,
  reviewCustomerPayment,
  reviewWinnerClaim,
  toggleLotteryAutoDraw,
  updateLotteryStatus,
} from '../services/dlsService';
import {
  AuditLog,
  DrawRecord,
  Lottery,
  LotteryStatus,
  NotificationRecord,
  PaymentSubmission,
  PublicWinner,
  Ticket,
  TransactionRecord,
  UserPublic,
  WinnerClaim,
} from '../types/dls';
import { DrawsAuditView } from './DrawsAuditView';

export type AdminSection =
  | 'dashboard'
  | 'lotteries'
  | 'tickets'
  | 'customers'
  | 'payments'
  | 'draws'
  | 'winners'
  | 'notifications'
  | 'audit';

interface AdminManagementViewsProps {
  section: AdminSection;
  adminUid: string;
  adminName: string;
  lotteries: Lottery[];
  tickets: Ticket[];
  customers: UserPublic[];
  payments: PaymentSubmission[];
  draws: DrawRecord[];
  winnerClaims: WinnerClaim[];
  publicWinners?: PublicWinner[];
  notifications: NotificationRecord[];
  transactions: TransactionRecord[];
  auditLogs: AuditLog[];
  nowMs: number;
  onOpenCreateModal: () => void;
  onSeedCatalog: () => void;
  seeding: boolean;
  onDrawExecuted: (record: DrawRecord) => void;
}

function formatCountdown(targetMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function AdminManagementViews({
  section,
  adminUid,
  adminName,
  lotteries,
  tickets,
  customers,
  payments,
  draws,
  winnerClaims,
  publicWinners = [],
  notifications,
  transactions,
  auditLogs,
  nowMs,
  onOpenCreateModal,
  onSeedCatalog,
  seeding,
  onDrawExecuted,
}: AdminManagementViewsProps) {
  const [lotteryStatusFilter, setLotteryStatusFilter] = useState<'ALL' | LotteryStatus>('ALL');
  const [lotterySearch, setLotterySearch] = useState('');
  const [paymentSubTab, setPaymentSubTab] = useState<'TICKET_PAYMENTS' | 'PRIZE_PAYMENTS'>(
    'TICKET_PAYMENTS'
  );
  const [manualNumbersInput, setManualNumbersInput] = useState<Record<string, string>>({});
  const [manualCodeInput, setManualCodeInput] = useState<Record<string, string>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const [adminError, setAdminError] = useState<string | null>(null);
  const [payoutEvidenceMap, setPayoutEvidenceMap] = useState<Record<string, string>>({});

  // Dashboard Metrics (§10)
  const metrics = useMemo(() => {
    const activeLotteries = lotteries.filter((l) => l.status === 'ACTIVE').length;
    const upcomingLotteries = lotteries.filter((l) => l.status === 'UPCOMING').length;
    const completedLotteries = lotteries.filter(
      (l) => l.status === 'COMPLETED' || l.status === 'DRAWN'
    ).length;
    const ticketsSold = lotteries.reduce((s, l) => s + l.ticketsSold, 0);
    const totalRevenue = lotteries.reduce((s, l) => s + l.totalRevenueEtb, 0);
    const pendingPayments = payments.filter(
      (p) => p.status === 'PENDING' || p.status === 'SUBMITTED' || p.status === 'UNDER_REVIEW'
    ).length;
    const verifiedPayments = payments.filter((p) => p.status === 'VERIFIED').length;
    const pendingClaims = winnerClaims.filter((c) => c.winnerStatus !== 'VERIFIED' && c.winnerStatus !== 'REJECTED').length;
    const pendingPayouts = winnerClaims.filter(
      (c) => c.winnerStatus === 'VERIFIED' && c.payoutStatus !== 'PAID'
    ).length;
    const totalPrizesPaid = winnerClaims
      .filter((c) => c.payoutStatus === 'PAID')
      .reduce((s, c) => s + c.prizeAmountEtb, 0);

    return {
      totalLotteries: lotteries.length,
      activeLotteries,
      upcomingLotteries,
      completedLotteries,
      totalCustomers: customers.length,
      ticketsSold,
      totalRevenue,
      pendingPayments,
      verifiedPayments,
      totalWinners: winnerClaims.length,
      pendingClaims,
      pendingPayouts,
      totalPrizesPaid,
    };
  }, [lotteries, payments, winnerClaims, customers]);

  const filteredLotteries = useMemo(() => {
    const q = lotterySearch.trim().toLowerCase();
    return lotteries.filter((l) => {
      if (lotteryStatusFilter !== 'ALL' && l.status !== lotteryStatusFilter) return false;
      if (!q) return true;
      return (
        l.title.toLowerCase().includes(q) ||
        l.code.toLowerCase().includes(q) ||
        l.category.toLowerCase().includes(q)
      );
    });
  }, [lotteries, lotteryStatusFilter, lotterySearch]);

  const handleRunDraw = async (lottery: Lottery) => {
    setAdminError(null);
    setBusyId(lottery.id);
    try {
      let manualNums: number[] | undefined;
      let manualCode: string | undefined;

      if (lottery.mechanism === 'PREDEFINED_TICKETS' && manualCodeInput[lottery.id]?.trim()) {
        manualCode = manualCodeInput[lottery.id].trim();
      } else if (lottery.drawMethod === 'OPERATOR_MANUAL_ENTRY') {
        const raw = manualNumbersInput[lottery.id] || '';
        const parsed = raw
          .split(/[,\s]+/)
          .map((s) => Number(s.trim()))
          .filter((n) => Number.isFinite(n) && n > 0);
        if (parsed.length !== lottery.pickCount) {
          throw new Error(
            `Enter ${lottery.pickCount} comma-separated winning numbers (1–${lottery.maxNumber}) for ${lottery.code}.`
          );
        }
        manualNums = parsed;
      }

      const record = await executeLotteryDraw(
        lottery,
        'MANUAL_OPERATOR',
        adminUid,
        adminName,
        manualNums,
        manualCode
      );
      onDrawExecuted(record);
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to execute draw.');
    } finally {
      setBusyId(null);
    }
  };

  const handleReviewPayment = async (
    payment: PaymentSubmission,
    decision: 'VERIFIED' | 'REJECTED'
  ) => {
    setAdminError(null);
    setBusyId(payment.id);
    try {
      await reviewCustomerPayment(
        payment,
        decision,
        adminUid,
        adminName,
        decision === 'VERIFIED'
          ? 'Receipt verified by internal admin'
          : 'Receipt reference could not be matched'
      );
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Payment review failed.');
    } finally {
      setBusyId(null);
    }
  };

  const handlePayout = async (claim: WinnerClaim) => {
    setAdminError(null);
    setBusyId(claim.id);
    try {
      await processWinnerPayout(
        claim,
        adminUid,
        adminName,
        payoutEvidenceMap[claim.id] || 'DLS-TREASURY-PAID'
      );
    } catch (err) {
      setAdminError(err instanceof Error ? err.message : 'Unable to process payout.');
    } finally {
      setBusyId(null);
    }
  };

  const maxRev = Math.max(1, ...lotteries.map((l) => l.totalRevenueEtb));

  return (
    <div className="space-y-6">
      {adminError && (
        <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-4 py-3 rounded-lg flex items-center justify-between">
          <span>{adminError}</span>
          <button
            type="button"
            onClick={() => setAdminError(null)}
            className="font-semibold underline cursor-pointer"
          >
            Dismiss
          </button>
        </div>
      )}

      {/* 1. INTERNAL ADMIN OVERVIEW DASHBOARD (§10) */}
      {section === 'dashboard' && (
        <div className="space-y-6">
          <section className="grid grid-cols-2 lg:grid-cols-4 bg-white border border-slate-200 rounded-xl divide-y lg:divide-y-0 lg:divide-x divide-slate-200 overflow-hidden">
            <div className="p-5">
              <p className="text-xs text-slate-500">Lotteries (Active / Upcoming / Done)</p>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {metrics.totalLotteries}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {metrics.activeLotteries} Active · {metrics.upcomingLotteries} Upcoming ·{' '}
                {metrics.completedLotteries} Completed
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">Tickets Sold &amp; Customers</p>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {metrics.ticketsSold.toLocaleString()}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {metrics.totalCustomers} registered accounts
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">Ticket Sales Revenue</p>
              <p className="font-mono text-2xl font-bold text-blue-700 tabular-nums mt-1">
                {formatEtb(metrics.totalRevenue)}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {metrics.verifiedPayments} verified · {metrics.pendingPayments} pending review
              </p>
            </div>
            <div className="p-5">
              <p className="text-xs text-slate-500">Winners &amp; Prizes Paid</p>
              <p className="font-mono text-2xl font-bold text-emerald-700 tabular-nums mt-1">
                {formatEtb(metrics.totalPrizesPaid)}
              </p>
              <p className="text-xs text-slate-500 mt-1 tabular-nums">
                {metrics.totalWinners} winners · {metrics.pendingClaims} claims ·{' '}
                {metrics.pendingPayouts} payouts queued
              </p>
            </div>
          </section>

          {/* Charts & Pending Actions */}
          <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
            <section className="lg:col-span-7 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="font-display text-sm font-semibold text-slate-900">
                  Lottery Sales Performance (ETB)
                </h2>
                {lotteries.length === 0 && (
                  <button
                    type="button"
                    onClick={onSeedCatalog}
                    disabled={seeding}
                    className="px-3 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                  >
                    {seeding ? 'Loading...' : 'Load DLS Catalog'}
                  </button>
                )}
              </div>
              {lotteries.length === 0 ? (
                <p className="text-xs text-slate-500 py-8 text-center">
                  No lotteries yet. Load the sample DLS catalog or create a custom lottery.
                </p>
              ) : (
                <div className="space-y-3">
                  {lotteries.slice(0, 6).map((lot) => {
                    const pct = Math.max(4, Math.round((lot.totalRevenueEtb / maxRev) * 100));
                    return (
                      <div key={lot.id} className="space-y-1 text-xs">
                        <div className="flex justify-between">
                          <span className="font-medium text-slate-800">
                            {lot.code} · {lot.title}
                          </span>
                          <span className="font-mono tabular-nums text-slate-700">
                            {lot.ticketsSold} tickets · {formatEtb(lot.totalRevenueEtb)}
                          </span>
                        </div>
                        <div className="h-2.5 bg-slate-100 rounded-full overflow-hidden">
                          <div
                            className="h-full bg-blue-700 rounded-full"
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-4">
              <h2 className="font-display text-sm font-semibold text-slate-900">
                Pending Admin Actions
              </h2>
              <div className="space-y-3 text-xs">
                <div className="border border-slate-200 rounded-lg p-3 flex items-center justify-between">
                  <span className="text-slate-700">Manual Ticket Payments Awaiting Review</span>
                  <span className="font-mono font-bold text-amber-700 tabular-nums">
                    {metrics.pendingPayments}
                  </span>
                </div>
                <div className="border border-slate-200 rounded-lg p-3 flex items-center justify-between">
                  <span className="text-slate-700">Winner Claims Awaiting Verification</span>
                  <span className="font-mono font-bold text-amber-700 tabular-nums">
                    {metrics.pendingClaims}
                  </span>
                </div>
                <div className="border border-slate-200 rounded-lg p-3 flex items-center justify-between">
                  <span className="text-slate-700">Verified Claims Awaiting Payout</span>
                  <span className="font-mono font-bold text-emerald-700 tabular-nums">
                    {metrics.pendingPayouts}
                  </span>
                </div>
                <div className="border border-slate-200 rounded-lg p-3 flex items-center justify-between">
                  <span className="text-slate-700">Recent Audit Log Events</span>
                  <span className="font-mono font-bold text-slate-900 tabular-nums">
                    {auditLogs.length}
                  </span>
                </div>
              </div>
            </section>
          </div>
        </div>
      )}

      {/* 2. ALL LOTTERIES MANAGEMENT (§2.3 & §2.4) */}
      {section === 'lotteries' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
            <div>
              <h2 className="font-display text-base font-semibold text-slate-900">
                All Lotteries Management
              </h2>
              <p className="text-xs text-slate-500">
                Create, activate, close, and monitor configurable lotteries across their lifecycle.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <input
                type="text"
                value={lotterySearch}
                onChange={(e) => setLotterySearch(e.target.value)}
                placeholder="Search code or title..."
                className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
              />
              <button
                type="button"
                onClick={onOpenCreateModal}
                className="px-3.5 py-1.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                Create Lottery
              </button>
            </div>
          </div>

          <div className="px-5 py-2.5 bg-slate-50 border-b border-slate-200 flex flex-wrap gap-1.5">
            {(['ALL', 'DRAFT', 'UPCOMING', 'ACTIVE', 'CLOSED', 'DRAWN', 'COMPLETED', 'CANCELLED'] as const).map(
              (st) => (
                <button
                  key={st}
                  type="button"
                  onClick={() => setLotteryStatusFilter(st)}
                  className={`px-2.5 py-1 text-xs font-medium rounded-md cursor-pointer ${
                    lotteryStatusFilter === st
                      ? 'bg-slate-900 text-white'
                      : 'text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {st}
                </button>
              )
            )}
          </div>

          <div className="divide-y divide-slate-200">
            {filteredLotteries.map((lot) => (
              <div
                key={lot.id}
                className="p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 text-xs"
              >
                <div className="space-y-1">
                  <div className="flex flex-wrap items-center gap-2 text-slate-500">
                    <span className="font-mono font-semibold text-slate-900">{lot.code}</span>
                    <span aria-hidden="true">·</span>
                    <span className="font-semibold text-blue-700">{lot.status}</span>
                    <span aria-hidden="true">·</span>
                    <span>{lot.mechanism.replace('_', ' ')}</span>
                    <span aria-hidden="true">·</span>
                    <span>{lot.drawMethod.replace('_', ' ')}</span>
                  </div>
                  <h3 className="font-display text-sm font-semibold text-slate-900">
                    {lot.title} {lot.amharicTitle ? `(${lot.amharicTitle})` : ''}
                  </h3>
                  <p className="text-slate-600 tabular-nums">
                    Creator: {lot.createdByName || 'Admin'} · Ticket: {formatEtb(lot.ticketPriceEtb)}{' '}
                    · Jackpot: {formatEtb(lot.prizeAmountEtb)} · Sold: {lot.ticketsSold} · Revenue:{' '}
                    {formatEtb(lot.totalRevenueEtb)}
                  </p>
                  <p className="text-slate-500 tabular-nums">
                    Closing: {new Date(lot.closingDateMs).toLocaleString()} · Draw:{' '}
                    {new Date(lot.drawDateMs).toLocaleString()}
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  {(lot.status === 'DRAFT' || lot.status === 'UPCOMING' || lot.status === 'CLOSED') && (
                    <button
                      type="button"
                      onClick={() => updateLotteryStatus(lot, 'ACTIVE', adminUid, adminName)}
                      className="px-3 py-1.5 font-medium text-emerald-800 bg-emerald-50 border border-emerald-200 rounded-lg hover:bg-emerald-100 cursor-pointer"
                    >
                      Activate
                    </button>
                  )}
                  {lot.status === 'ACTIVE' && (
                    <button
                      type="button"
                      onClick={() => updateLotteryStatus(lot, 'CLOSED', adminUid, adminName)}
                      className="px-3 py-1.5 font-medium text-amber-800 bg-amber-50 border border-amber-200 rounded-lg hover:bg-amber-100 cursor-pointer"
                    >
                      Close Sales
                    </button>
                  )}
                  {lot.status !== 'COMPLETED' && lot.status !== 'CANCELLED' && (
                    <button
                      type="button"
                      onClick={() => updateLotteryStatus(lot, 'CANCELLED', adminUid, adminName)}
                      className="px-3 py-1.5 font-medium text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
                    >
                      Cancel
                    </button>
                  )}
                </div>
              </div>
            ))}
            {filteredLotteries.length === 0 && (
              <div className="py-10 text-center text-xs text-slate-500">
                No lotteries match this filter.
              </div>
            )}
          </div>
        </section>
      )}

      {/* 3. TICKET MANAGEMENT (§11) */}
      {section === 'tickets' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              All Issued &amp; Reserved Tickets ({tickets.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-2.5 px-4">Serial</th>
                  <th className="py-2.5 px-4">Lottery</th>
                  <th className="py-2.5 px-4">Customer</th>
                  <th className="py-2.5 px-4">Selection</th>
                  <th className="py-2.5 px-4">Payment</th>
                  <th className="py-2.5 px-4">Status</th>
                  <th className="py-2.5 px-4 text-right">Amount</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {tickets.map((t) => (
                  <tr key={t.id} className="hover:bg-slate-50">
                    <td className="py-2.5 px-4 font-mono font-medium text-slate-900">
                      {t.serialNumber}
                    </td>
                    <td className="py-2.5 px-4">{t.lotteryCode}</td>
                    <td className="py-2.5 px-4">
                      <div>{t.buyerName}</div>
                      <div className="font-mono text-slate-500">
                        {formatEthiopianPhoneDisplay(t.buyerPhone)}
                      </div>
                    </td>
                    <td className="py-2.5 px-4 font-mono">
                      {t.predefinedTicketCode
                        ? t.predefinedTicketCode
                        : t.numbers.map((n) => String(n).padStart(2, '0')).join(' · ')}
                    </td>
                    <td className="py-2.5 px-4">
                      {t.paymentMethod} ({t.paymentStatus})
                    </td>
                    <td className="py-2.5 px-4 font-semibold">{t.status}</td>
                    <td className="py-2.5 px-4 text-right font-mono tabular-nums">
                      {formatEtb(t.totalAmountEtb)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 4. CUSTOMER MANAGEMENT (§11) */}
      {section === 'customers' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Registered Customers &amp; Accounts ({customers.length})
            </h2>
          </div>
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse text-xs">
              <thead>
                <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                  <th className="py-2.5 px-4">Name</th>
                  <th className="py-2.5 px-4">User ID</th>
                  <th className="py-2.5 px-4">Role</th>
                  <th className="py-2.5 px-4">Age Verified</th>
                  <th className="py-2.5 px-4 text-right">Tickets Purchased</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {customers.map((c) => {
                  const count = tickets.filter((t) => t.ownerId === c.uid).length;
                  return (
                    <tr key={c.uid}>
                      <td className="py-2.5 px-4 font-medium text-slate-900">{c.displayName}</td>
                      <td className="py-2.5 px-4 font-mono text-slate-500">{c.uid}</td>
                      <td className="py-2.5 px-4">{c.role}</td>
                      <td className="py-2.5 px-4">{c.ageVerified ? 'Yes (18+)' : 'Unconfirmed'}</td>
                      <td className="py-2.5 px-4 text-right font-mono tabular-nums">{count}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </section>
      )}

      {/* 5. PAYMENT MANAGEMENT (§7) */}
      {section === 'payments' && (
        <div className="space-y-4">
          <div className="flex items-center gap-2 p-1 bg-slate-200/70 rounded-lg w-fit">
            <button
              type="button"
              onClick={() => setPaymentSubTab('TICKET_PAYMENTS')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                paymentSubTab === 'TICKET_PAYMENTS'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              Customer Ticket Payments ({payments.length})
            </button>
            <button
              type="button"
              onClick={() => setPaymentSubTab('PRIZE_PAYMENTS')}
              className={`px-3 py-1.5 text-xs font-medium rounded-md cursor-pointer ${
                paymentSubTab === 'PRIZE_PAYMENTS'
                  ? 'bg-white text-slate-900 shadow-sm'
                  : 'text-slate-600'
              }`}
            >
              Winner Prize Payments (
              {transactions.filter((t) => t.type === 'PRIZE_PAYOUT').length})
            </button>
          </div>

          {paymentSubTab === 'TICKET_PAYMENTS' ? (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden divide-y divide-slate-200">
              {payments.map((p) => {
                const isPending = p.status === 'PENDING' || p.status === 'SUBMITTED' || p.status === 'UNDER_REVIEW';
                return (
                  <div
                    key={p.id}
                    className="p-5 flex flex-col lg:flex-row lg:items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        <span className="font-mono font-semibold text-slate-900">{p.txRef}</span>
                        <span aria-hidden="true">·</span>
                        <span
                          className={`font-semibold ${
                            p.status === 'VERIFIED'
                              ? 'text-emerald-700'
                              : p.status === 'REJECTED'
                              ? 'text-red-700'
                              : 'text-amber-700'
                          }`}
                        >
                          {p.status}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span>{p.paymentMethod}</span>
                      </div>
                      <p className="text-slate-800 font-medium">
                        {p.customerName} ({formatEthiopianPhoneDisplay(p.customerPhone)}) —{' '}
                        {p.lotteryTitle}
                      </p>
                      <p className="font-mono text-slate-600">
                        Tickets: {p.ticketSerials.join(', ')} · Amount: {formatEtb(p.amountEtb)}
                      </p>
                      {p.evidenceRef && (
                        <p className="text-slate-600 bg-slate-50 border border-slate-200 rounded px-2.5 py-1 inline-block">
                          Evidence Ref: <strong className="font-mono">{p.evidenceRef}</strong>{' '}
                          {p.evidenceBank ? `(${p.evidenceBank})` : ''} {p.evidenceNote || ''}
                        </p>
                      )}
                    </div>

                    {isPending && (
                      <div className="flex items-center gap-2 shrink-0">
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => handleReviewPayment(p, 'VERIFIED')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 cursor-pointer"
                        >
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          <span>Verify &amp; Confirm</span>
                        </button>
                        <button
                          type="button"
                          disabled={busyId === p.id}
                          onClick={() => handleReviewPayment(p, 'REJECTED')}
                          className="inline-flex items-center gap-1 px-3 py-1.5 font-semibold text-red-700 bg-red-50 border border-red-200 rounded-lg hover:bg-red-100 cursor-pointer"
                        >
                          <XCircle className="w-3.5 h-3.5" />
                          <span>Reject</span>
                        </button>
                      </div>
                    )}
                  </div>
                );
              })}
              {payments.length === 0 && (
                <div className="py-10 text-center text-xs text-slate-500">
                  No payment submissions yet.
                </div>
              )}
            </section>
          ) : (
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="divide-y divide-slate-100 text-xs">
                {transactions
                  .filter((t) => t.type === 'PRIZE_PAYOUT')
                  .map((tx) => (
                    <div key={tx.id} className="p-4 flex items-center justify-between">
                      <div>
                        <p className="font-mono font-semibold text-slate-900">{tx.txRef}</p>
                        <p className="text-slate-600">
                          {tx.lotteryTitle || 'Prize Payout'} · {tx.ticketNumbersText || ''}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-bold text-emerald-700">
                          {formatEtb(tx.amountEtb)}
                        </p>
                        <p className="text-slate-500">{tx.status}</p>
                      </div>
                    </div>
                  ))}
                {transactions.filter((t) => t.type === 'PRIZE_PAYOUT').length === 0 && (
                  <div className="py-10 text-center text-xs text-slate-500">
                    No prize payouts processed yet.
                  </div>
                )}
              </div>
            </section>
          )}
        </div>
      )}

      {/* 6. DRAW MANAGEMENT (§5) */}
      {section === 'draws' && (
        <div className="space-y-6">
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">
                Pending &amp; Configurable Lottery Draws
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Execute cryptographic RNG draws, test auto-draws, or enter official broadcast winning numbers.
              </p>
            </div>
            <div className="divide-y divide-slate-200">
              {lotteries
                .filter((l) => l.status === 'ACTIVE' || l.status === 'CLOSED')
                .map((lot) => (
                  <div
                    key={lot.id}
                    className="p-5 flex flex-col xl:flex-row xl:items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1">
                      <p className="font-mono font-semibold text-slate-900">
                        {lot.code} · {lot.title}
                      </p>
                      <p className="text-slate-600">
                        Mechanism: {lot.mechanism.replace('_', ' ')} · Draw Method:{' '}
                        {lot.drawMethod.replace('_', ' ')} · Verified Tickets: {lot.ticketsSold}
                      </p>
                      <p className="flex items-center gap-1.5 font-mono text-slate-600 tabular-nums">
                        <Clock className="w-3.5 h-3.5" />
                        <span>Countdown: {formatCountdown(lot.drawDateMs, nowMs)}</span>
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {lot.drawMethod === 'OPERATOR_MANUAL_ENTRY' &&
                        lot.mechanism !== 'PREDEFINED_TICKETS' && (
                          <input
                            type="text"
                            value={manualNumbersInput[lot.id] || ''}
                            onChange={(e) =>
                              setManualNumbersInput((prev) => ({
                                ...prev,
                                [lot.id]: e.target.value,
                              }))
                            }
                            placeholder={`Enter ${lot.pickCount} numbers e.g. 3, 9, 14, 22, 31, 44`}
                            className="px-3 py-1.5 font-mono border border-slate-300 rounded-lg w-60"
                          />
                        )}
                      {lot.mechanism === 'PREDEFINED_TICKETS' && (
                        <input
                          type="text"
                          value={manualCodeInput[lot.id] || ''}
                          onChange={(e) =>
                            setManualCodeInput((prev) => ({
                              ...prev,
                              [lot.id]: e.target.value,
                            }))
                          }
                          placeholder="Optional winning code (blank = random)"
                          className="px-3 py-1.5 font-mono border border-slate-300 rounded-lg w-56"
                        />
                      )}
                      <button
                        type="button"
                        onClick={() => toggleLotteryAutoDraw(lot.id, !lot.autoDraw)}
                        className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
                          lot.autoDraw
                            ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                            : 'bg-slate-50 text-slate-600 border-slate-200'
                        }`}
                      >
                        Auto: {lot.autoDraw ? 'ON' : 'OFF'}
                      </button>
                      <button
                        type="button"
                        onClick={() => rescheduleLotteryDraw(lot.id, Date.now() + 10 * 1000)}
                        className="inline-flex items-center gap-1 px-3 py-1.5 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        <Timer className="w-3.5 h-3.5" />
                        <span>10s Test</span>
                      </button>
                      <button
                        type="button"
                        disabled={busyId === lot.id}
                        onClick={() => handleRunDraw(lot)}
                        className="inline-flex items-center gap-1 px-3.5 py-1.5 font-semibold text-white bg-slate-900 rounded-lg hover:bg-slate-800 cursor-pointer"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>{busyId === lot.id ? 'Drawing...' : 'Execute & Publish Draw'}</span>
                      </button>
                    </div>
                  </div>
                ))}
            </div>
          </section>

          <DrawsAuditView draws={draws} tickets={tickets} publicWinners={publicWinners} />
        </div>
      )}

      {/* 7. WINNER MANAGEMENT & PRIZE PAYMENTS (§6) */}
      {section === 'winners' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Winner Verification &amp; Prize Payment Processing ({winnerClaims.length})
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Verify submitted winner identity &amp; payout details before releasing prize funds.
            </p>
          </div>
          {winnerClaims.length === 0 ? (
            <div className="py-10 text-center text-xs text-slate-500">
              No winners identified yet. Winners appear here automatically after official draws.
            </div>
          ) : (
            <div className="divide-y divide-slate-200">
              {winnerClaims.map((c) => (
                <div key={c.id} className="p-5 space-y-3 text-xs">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
                    <div className="space-y-1">
                      <p className="font-mono font-semibold text-slate-900">
                        {c.ticketSerial} · {c.lotteryTitle}
                      </p>
                      <p className="text-slate-700">
                        Winner: <strong>{c.winnerName}</strong> (
                        {formatEthiopianPhoneDisplay(c.winnerPhone)}) · {c.prizeCategory} ·{' '}
                        <strong className="font-mono text-emerald-700">
                          {formatEtb(c.prizeAmountEtb)}
                        </strong>
                      </p>
                      <p className="text-slate-500">
                        Claim Status: <strong>{c.winnerStatus}</strong> · Payout Status:{' '}
                        <strong>{c.payoutStatus}</strong>
                        {c.payoutTxRef ? ` · Ref: ${c.payoutTxRef}` : ''}
                      </p>
                    </div>

                    <div className="flex flex-wrap items-center gap-2">
                      {c.winnerStatus !== 'VERIFIED' && c.winnerStatus !== 'REJECTED' && (
                        <>
                          <button
                            type="button"
                            onClick={() =>
                              reviewWinnerClaim(
                                c,
                                'UNDER_VERIFICATION',
                                adminUid,
                                adminName,
                                'Checking KYC & bank details'
                              )
                            }
                            className="px-3 py-1.5 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                          >
                            Under Review
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              reviewWinnerClaim(
                                c,
                                'VERIFIED',
                                adminUid,
                                adminName,
                                'Identity and payout account verified'
                              )
                            }
                            className="px-3 py-1.5 font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 cursor-pointer"
                          >
                            Verify Winner
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              reviewWinnerClaim(
                                c,
                                'REJECTED',
                                adminUid,
                                adminName,
                                'Claim failed verification'
                              )
                            }
                            className="px-3 py-1.5 text-red-700 bg-red-50 border border-red-200 rounded-lg cursor-pointer"
                          >
                            Reject
                          </button>
                        </>
                      )}

                      {c.winnerStatus === 'VERIFIED' && c.payoutStatus !== 'PAID' && (
                        <div className="flex items-center gap-2">
                          <input
                            type="text"
                            value={payoutEvidenceMap[c.id] || ''}
                            onChange={(e) =>
                              setPayoutEvidenceMap((prev) => ({
                                ...prev,
                                [c.id]: e.target.value,
                              }))
                            }
                            placeholder="Bank / Telebirr Payout Ref"
                            className="px-2.5 py-1.5 font-mono border border-slate-300 rounded-lg"
                          />
                          <button
                            type="button"
                            disabled={busyId === c.id}
                            onClick={() => handlePayout(c)}
                            className="px-3.5 py-1.5 font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                          >
                            {busyId === c.id ? 'Paying...' : 'Process Prize Payment'}
                          </button>
                        </div>
                      )}
                    </div>
                  </div>

                  {c.claimFullName && (
                    <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 grid grid-cols-1 sm:grid-cols-3 gap-2 text-slate-700">
                      <span>
                        <strong>Legal Name:</strong> {c.claimFullName} (ID: {c.claimIdNumber})
                      </span>
                      <span>
                        <strong>Payout Method:</strong> {c.claimPayoutMethod} ·{' '}
                        {c.claimBankOrProvider}
                      </span>
                      <span>
                        <strong>Account:</strong> {c.claimAccountHolder} ({c.claimAccountNumber})
                      </span>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {/* 8. NOTIFICATION MANAGEMENT (§8) */}
      {section === 'notifications' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              SMS &amp; In-App Notification Delivery Monitor ({notifications.length})
            </h2>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {notifications.map((n) => (
              <div key={n.id} className="p-4 flex items-start justify-between gap-4">
                <div className="space-y-0.5">
                  <p className="font-mono text-slate-500">
                    {n.channel} · {n.eventType} · {n.deliveryStatus} ·{' '}
                    {formatEthiopianPhoneDisplay(n.recipientPhone || '')}
                  </p>
                  <p className="font-semibold text-slate-900">{n.title}</p>
                  <p className="text-slate-600">{n.message}</p>
                </div>
                <span className="font-mono text-slate-400 whitespace-nowrap">
                  {new Date(n.createdAtMs).toLocaleTimeString()}
                </span>
              </div>
            ))}
            {notifications.length === 0 && (
              <div className="py-10 text-center text-xs text-slate-500">
                No notifications dispatched yet.
              </div>
            )}
          </div>
        </section>
      )}

      {/* 9. AUDIT LOGS (§12.15) */}
      {section === 'audit' && (
        <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
          <div className="p-5 border-b border-slate-200">
            <h2 className="font-display text-base font-semibold text-slate-900">
              Immutable Administrative Audit Logs ({auditLogs.length})
            </h2>
          </div>
          <div className="divide-y divide-slate-100 text-xs">
            {auditLogs.map((log) => (
              <div key={log.id} className="p-4 flex items-center justify-between gap-4">
                <div className="space-y-0.5">
                  <p className="font-mono font-semibold text-slate-900">
                    {log.action} · {log.targetType} ({log.targetId})
                  </p>
                  <p className="text-slate-700">{log.summary}</p>
                  <p className="text-slate-500">Actor: {log.actorName}</p>
                </div>
                <span className="font-mono text-slate-400 whitespace-nowrap">
                  {new Date(log.timestampMs).toLocaleString()}
                </span>
              </div>
            ))}
            {auditLogs.length === 0 && (
              <div className="py-10 text-center text-xs text-slate-500">
                No audit events recorded yet.
              </div>
            )}
          </div>
        </section>
      )}
    </div>
  );
}
