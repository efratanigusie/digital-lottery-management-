import { useMemo, useState } from 'react';
import {
  Award,
  Bell,
  CheckCircle2,
  Clock,
  CreditCard,
  Home,
  Receipt,
  Search,
  Ticket as TicketIcon,
  User as UserIcon,
} from 'lucide-react';
import { formatEtb, formatEthiopianPhoneDisplay } from '../lib/phone';
import { markNotificationRead, submitWinnerClaimForm } from '../services/dlsService';
import {
  DrawRecord,
  Lottery,
  NotificationRecord,
  PublicWinner,
  Ticket,
  TransactionRecord,
  UserPrivate,
  UserPublic,
  WinnerClaim,
} from '../types/dls';
import { CustomerPurchaseFlow } from './CustomerPurchaseFlow';
import { WalletKycView } from './WalletKycView';

export type CustomerTab =
  | 'home'
  | 'lotteries'
  | 'tickets'
  | 'results'
  | 'claims'
  | 'payments'
  | 'notifications'
  | 'profile';

interface CustomerPortalProps {
  userId: string;
  isAdmin?: boolean;
  publicProfile: UserPublic | null;
  privateProfile: UserPrivate | null;
  lotteries: Lottery[];
  tickets: Ticket[];
  draws: DrawRecord[];
  claims: WinnerClaim[];
  publicWinners: PublicWinner[];
  notifications: NotificationRecord[];
  transactions: TransactionRecord[];
  nowMs: number;
  mobileFramePreview: boolean;
}

function formatRemaining(targetMs: number, nowMs: number): string {
  const diffSec = Math.max(0, Math.floor((targetMs - nowMs) / 1000));
  const days = Math.floor(diffSec / 86400);
  const hours = Math.floor((diffSec % 86400) / 3600);
  const mins = Math.floor((diffSec % 3600) / 60);
  const secs = diffSec % 60;
  if (days > 0) return `${days}d ${hours}h ${mins}m`;
  return `${String(hours).padStart(2, '0')}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function CustomerPortal({
  userId,
  isAdmin,
  publicProfile,
  privateProfile,
  lotteries,
  tickets,
  draws,
  claims,
  publicWinners,
  notifications,
  transactions,
  nowMs,
  mobileFramePreview,
}: CustomerPortalProps) {
  const [tab, setTab] = useState<CustomerTab>('home');
  const [discoveryFilter, setDiscoveryFilter] = useState<
    'ALL' | 'FEATURED' | 'ACTIVE' | 'UPCOMING' | 'CLOSING_SOON' | 'COMPLETED'
  >('ALL');
  const [purchasingLottery, setPurchasingLottery] = useState<Lottery | null>(null);
  const [detailLottery, setDetailLottery] = useState<Lottery | null>(null);

  // My Tickets history filters
  const [ticketFilterStatus, setTicketFilterStatus] = useState<'ALL' | 'ACTIVE' | 'WON' | 'LOST'>('ALL');
  const [ticketSearch, setTicketSearch] = useState('');

  // Results & All Winners filters
  const [resultsViewMode, setResultsViewMode] = useState<'BY_DRAW' | 'ALL_WINNERS'>('BY_DRAW');
  const [winnerSearch, setWinnerSearch] = useState('');

  // Claim form modal state
  const [activeClaim, setActiveClaim] = useState<WinnerClaim | null>(null);
  const [claimFullName, setClaimFullName] = useState(publicProfile?.displayName || '');
  const [claimIdNumber, setClaimIdNumber] = useState(privateProfile?.kycIdNumber || '');
  const [claimPayoutMethod, setClaimPayoutMethod] = useState('TELEBIRR');
  const [claimBankOrProvider, setClaimBankOrProvider] = useState('Telebirr');
  const [claimAccountHolder, setClaimAccountHolder] = useState(publicProfile?.displayName || '');
  const [claimAccountNumber, setClaimAccountNumber] = useState(
    privateProfile?.phone && privateProfile.phone !== 'UNSET' ? privateProfile.phone : ''
  );
  const [claimDocRef, setClaimDocRef] = useState('');
  const [submittingClaim, setSubmittingClaim] = useState(false);

  const visibleLotteries = useMemo(
    () => lotteries.filter((l) => l.status !== 'DRAFT'),
    [lotteries]
  );

  const filteredDiscovery = useMemo(() => {
    return visibleLotteries.filter((l) => {
      if (discoveryFilter === 'FEATURED') return l.featured;
      if (discoveryFilter === 'ACTIVE') return l.status === 'ACTIVE';
      if (discoveryFilter === 'UPCOMING') return l.status === 'UPCOMING';
      if (discoveryFilter === 'CLOSING_SOON') {
        return l.status === 'ACTIVE' && l.closingDateMs - nowMs <= 6 * 3600 * 1000;
      }
      if (discoveryFilter === 'COMPLETED') {
        return l.status === 'COMPLETED' || l.status === 'DRAWN';
      }
      return true;
    });
  }, [visibleLotteries, discoveryFilter, nowMs]);

  const myTickets = useMemo(
    () => tickets.filter((t) => t.ownerId === userId),
    [tickets, userId]
  );

  const myActiveLotteryIds = useMemo(
    () => new Set(myTickets.filter((t) => t.status === 'ACTIVE' || t.status === 'RESERVED').map((t) => t.lotteryId)),
    [myTickets]
  );

  const myFilteredTickets = useMemo(() => {
    const q = ticketSearch.trim().toLowerCase();
    return myTickets.filter((t) => {
      if (ticketFilterStatus !== 'ALL' && t.status !== ticketFilterStatus) return false;
      if (!q) return true;
      return (
        t.serialNumber.toLowerCase().includes(q) ||
        t.lotteryTitle.toLowerCase().includes(q) ||
        t.lotteryCode.toLowerCase().includes(q)
      );
    });
  }, [myTickets, ticketFilterStatus, ticketSearch]);

  const myClaims = useMemo(
    () => claims.filter((c) => c.ownerId === userId),
    [claims, userId]
  );

  const filteredPublicWinners = useMemo(() => {
    const q = winnerSearch.trim().toLowerCase();
    const sorted = [...publicWinners].sort(
      (a, b) => b.wonAtMs - a.wonAtMs || b.prizeAmountEtb - a.prizeAmountEtb
    );
    if (!q) return sorted;
    return sorted.filter(
      (w) =>
        w.winnerName.toLowerCase().includes(q) ||
        w.ticketSerial.toLowerCase().includes(q) ||
        w.lotteryTitle.toLowerCase().includes(q) ||
        w.lotteryCode.toLowerCase().includes(q) ||
        w.prizeCategory.toLowerCase().includes(q) ||
        (w.predefinedTicketCode || '').toLowerCase().includes(q)
    );
  }, [publicWinners, winnerSearch]);

  const unreadNotifications = useMemo(
    () => notifications.filter((n) => !n.read).length,
    [notifications]
  );

  const ticketPayments = useMemo(
    () => transactions.filter((tx) => tx.ownerId === userId && tx.type !== 'PRIZE_PAYOUT'),
    [transactions, userId]
  );

  const prizePayments = useMemo(
    () => transactions.filter((tx) => tx.ownerId === userId && tx.type === 'PRIZE_PAYOUT'),
    [transactions, userId]
  );

  const getTicketWinningStatusLabel = (t: Ticket): string => {
    const claim = myClaims.find((c) => c.ticketId === t.id);
    if (t.status === 'RESERVED') return 'Pending Payment Verification';
    if (t.status === 'CANCELLED') return 'Cancelled';
    if (t.status === 'ACTIVE') return 'Waiting for Draw';
    if (t.status === 'LOST') return 'Not a Winner';
    if (claim) {
      if (claim.payoutStatus === 'PAID') return 'Prize Paid';
      if (claim.winnerStatus === 'VERIFIED') return 'Prize Payment Pending';
      if (claim.winnerStatus === 'CLAIM_SUBMITTED' || claim.winnerStatus === 'UNDER_VERIFICATION') {
        return 'Potential Winner / Under Verification';
      }
      return 'Winner — Complete Claim';
    }
    if (t.status === 'CLAIMED') return 'Prize Paid';
    return 'Winner';
  };

  const handleSubmitClaim = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!activeClaim) return;
    setSubmittingClaim(true);
    try {
      await submitWinnerClaimForm({
        claimId: activeClaim.id,
        claimFullName,
        claimIdNumber,
        claimPayoutMethod,
        claimBankOrProvider,
        claimAccountHolder,
        claimAccountNumber,
        claimDocRef,
      });
      setActiveClaim(null);
    } finally {
      setSubmittingClaim(false);
    }
  };

  const navButtons: { id: CustomerTab; label: string; icon: typeof Home; badge?: number }[] = [
    { id: 'home', label: 'Home', icon: Home },
    { id: 'lotteries', label: 'Lotteries', icon: TicketIcon },
    { id: 'tickets', label: 'My Tickets', icon: Search },
    { id: 'results', label: 'Results', icon: Award },
    { id: 'claims', label: 'Claims', icon: CheckCircle2, badge: myClaims.filter((c) => c.payoutStatus !== 'PAID').length },
    { id: 'payments', label: 'History', icon: CreditCard },
    { id: 'notifications', label: 'Alerts', icon: Bell, badge: unreadNotifications },
    { id: 'profile', label: 'Profile', icon: UserIcon },
  ];

  return (
    <div
      className={
        mobileFramePreview
          ? 'max-w-[430px] mx-auto border border-slate-300 rounded-3xl bg-slate-50 shadow-xl overflow-hidden my-2 flex flex-col min-h-[760px]'
          : 'space-y-6 pb-20 md:pb-6'
      }
    >
      {/* Customer Top Navigation Bar (Desktop & Tablet) */}
      <div
        className={`bg-white border border-slate-200 rounded-xl px-4 py-2.5 flex items-center justify-between gap-4 ${
          mobileFramePreview ? 'rounded-none border-x-0 border-t-0' : 'hidden md:flex'
        }`}
      >
        <div className="flex items-center gap-1 overflow-x-auto">
          {navButtons.map((item) => {
            const Icon = item.icon;
            const isActive = tab === item.id;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => setTab(item.id)}
                className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg whitespace-nowrap shrink-0 cursor-pointer transition-colors ${
                  isActive
                    ? 'bg-blue-700 text-white'
                    : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                }`}
              >
                <Icon className="w-3.5 h-3.5" />
                <span>{item.label}</span>
                {item.badge ? (
                  <span className="ml-1 font-mono text-[10px] font-bold">({item.badge})</span>
                ) : null}
              </button>
            );
          })}
        </div>
        <div className="text-xs text-slate-600 whitespace-nowrap shrink-0 font-mono tabular-nums">
          Wallet: <strong className="text-slate-900">{formatEtb(privateProfile?.walletBalanceEtb ?? 0)}</strong>
        </div>
      </div>

      {/* Main Content Body */}
      <div className={mobileFramePreview ? 'p-4 flex-1 overflow-y-auto space-y-5' : 'space-y-6'}>
        {/* HOME / DISCOVERY */}
        {(tab === 'home' || tab === 'lotteries') && (
          <div className="space-y-6">
            {tab === 'home' && (
              <section className="bg-slate-900 text-white rounded-2xl p-6 flex flex-col md:flex-row md:items-center justify-between gap-6">
                <div className="space-y-2 max-w-xl">
                  <p className="text-xs font-medium text-blue-300">
                    DLS Customer Web &amp; Mobile Portal
                  </p>
                  <h1 className="font-display text-2xl font-bold tracking-tight">
                    Play licensed Ethiopian digital lotteries with instant ticket verification.
                  </h1>
                  <p className="text-xs text-slate-300">
                    Choose your own numbers, let the system auto-generate, or pick predefined serial tickets. Pay via Chapa, Telebirr, CBE Birr, or Manual Bank transfer.
                  </p>
                </div>
                <div className="grid grid-cols-2 gap-4 shrink-0 text-xs">
                  <div className="bg-slate-800 border border-slate-700 rounded-xl p-3.5">
                    <p className="text-slate-400">My Active Tickets</p>
                    <p className="font-mono text-xl font-bold tabular-nums mt-1">
                      {myTickets.filter((t) => t.status === 'ACTIVE').length}
                    </p>
                  </div>
                  <div className="bg-slate-800 border border-slate-700 rounded-xl p-3.5">
                    <p className="text-slate-400">Open Claims</p>
                    <p className="font-mono text-xl font-bold tabular-nums mt-1 text-emerald-400">
                      {myClaims.filter((c) => c.payoutStatus !== 'PAID').length}
                    </p>
                  </div>
                </div>
              </section>
            )}

            {/* Discovery Filter Tabs */}
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-1 p-1 bg-slate-200/70 rounded-lg overflow-x-auto">
                {(
                  [
                    ['ALL', 'All'],
                    ['FEATURED', 'Featured'],
                    ['ACTIVE', 'Active'],
                    ['UPCOMING', 'Upcoming'],
                    ['CLOSING_SOON', 'Closing Soon'],
                    ['COMPLETED', 'Results'],
                  ] as const
                ).map(([key, label]) => (
                  <button
                    key={key}
                    type="button"
                    onClick={() => setDiscoveryFilter(key)}
                    className={`px-3 py-1.5 text-xs font-medium rounded-md whitespace-nowrap cursor-pointer ${
                      discoveryFilter === key
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
              <span className="text-xs text-slate-500 tabular-nums">
                {filteredDiscovery.length} lottery program(s)
              </span>
            </div>

            {/* Lottery Cards Grid */}
            <div
              className={`grid gap-4 ${
                mobileFramePreview ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
              }`}
            >
              {filteredDiscovery.map((lot) => {
                const canBuy = lot.status === 'ACTIVE' && lot.closingDateMs > nowMs;
                const availPoolCount =
                  lot.mechanism === 'PREDEFINED_TICKETS'
                    ? (lot.predefinedPool || []).length - (lot.soldPredefinedTickets || []).length
                    : null;

                return (
                  <article
                    key={lot.id}
                    className="bg-white border border-slate-200 rounded-xl p-5 flex flex-col justify-between gap-4"
                  >
                    <div className="space-y-2">
                      <div className="flex items-center justify-between text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-800">{lot.code}</span>
                        <span
                          className={`font-semibold ${
                            lot.status === 'ACTIVE'
                              ? 'text-emerald-700'
                              : lot.status === 'UPCOMING'
                              ? 'text-amber-700'
                              : 'text-slate-600'
                          }`}
                        >
                          {lot.status}
                        </span>
                      </div>

                      <div>
                        <h3 className="font-display text-base font-semibold text-slate-900">
                          {lot.title}
                        </h3>
                        {lot.amharicTitle && (
                          <p className="text-xs text-slate-500">{lot.amharicTitle}</p>
                        )}
                      </div>

                      <p className="font-mono text-xl font-bold text-blue-700 tabular-nums">
                        {formatEtb(lot.prizeAmountEtb)}
                      </p>

                      <div className="text-xs text-slate-600 space-y-1 pt-1">
                        <p>
                          Rule: <strong className="text-slate-800">{lot.mechanism.replace('_', ' ')}</strong> · Ticket{' '}
                          <span className="font-mono font-semibold">{formatEtb(lot.ticketPriceEtb)}</span>
                        </p>
                        {availPoolCount !== null && (
                          <p className="font-mono tabular-nums text-emerald-700">
                            {availPoolCount} predefined tickets remaining
                          </p>
                        )}
                        <p className="flex items-center gap-1.5 font-mono tabular-nums text-slate-500">
                          <Clock className="w-3.5 h-3.5" />
                          <span>
                            {lot.status === 'COMPLETED' || lot.status === 'DRAWN'
                              ? `Drawn ${new Date(lot.drawDateMs).toLocaleDateString()}`
                              : `Closes in ${formatRemaining(lot.closingDateMs, nowMs)}`}
                          </span>
                        </p>
                      </div>
                    </div>

                    <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
                      <button
                        type="button"
                        onClick={() => setDetailLottery(lot)}
                        className="flex-1 py-2 px-3 text-xs font-medium text-slate-700 border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
                      >
                        Details &amp; Rules
                      </button>
                      {canBuy ? (
                        <button
                          type="button"
                          onClick={() => setPurchasingLottery(lot)}
                          className="flex-1 py-2 px-3 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
                        >
                          Buy Ticket
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setTab('results')}
                          className="flex-1 py-2 px-3 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
                        >
                          View Results
                        </button>
                      )}
                    </div>
                  </article>
                );
              })}
            </div>
          </div>
        )}

        {/* MY TICKETS & ACTIVE LOTTERIES */}
        {tab === 'tickets' && (
          <div className="space-y-6">
            <section className="bg-white border border-slate-200 rounded-xl p-5">
              <h2 className="font-display text-base font-semibold text-slate-900">
                My Active Lotteries ({myActiveLotteryIds.size})
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Lotteries where you hold confirmed or reserved tickets awaiting draw results.
              </p>
              <div className="mt-4 flex flex-wrap gap-3">
                {visibleLotteries
                  .filter((l) => myActiveLotteryIds.has(l.id))
                  .map((l) => (
                    <div
                      key={l.id}
                      className="border border-slate-200 rounded-lg px-4 py-2.5 text-xs space-y-0.5"
                    >
                      <p className="font-semibold text-slate-900">{l.title}</p>
                      <p className="font-mono text-slate-500 tabular-nums">
                        Draw in {formatRemaining(l.drawDateMs, nowMs)}
                      </p>
                    </div>
                  ))}
                {myActiveLotteryIds.size === 0 && (
                  <p className="text-xs text-slate-500">No active tickets yet.</p>
                )}
              </div>
            </section>

            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-slate-200 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="font-display text-base font-semibold text-slate-900">
                    My Tickets &amp; Lottery History
                  </h2>
                  <p className="text-xs text-slate-500">
                    {myFilteredTickets.length} ticket(s)
                  </p>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={ticketSearch}
                    onChange={(e) => setTicketSearch(e.target.value)}
                    placeholder="Filter serial or lottery..."
                    className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg"
                  />
                  {(['ALL', 'ACTIVE', 'WON', 'LOST'] as const).map((st) => (
                    <button
                      key={st}
                      type="button"
                      onClick={() => setTicketFilterStatus(st)}
                      className={`px-2.5 py-1 text-xs rounded-md border cursor-pointer ${
                        ticketFilterStatus === st
                          ? 'bg-slate-900 text-white border-slate-900'
                          : 'bg-white text-slate-600 border-slate-300'
                      }`}
                    >
                      {st}
                    </button>
                  ))}
                </div>
              </div>

              {myFilteredTickets.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  No tickets found. Browse active lotteries to purchase your first ticket.
                </div>
              ) : (
                <div className="divide-y divide-slate-100">
                  {myFilteredTickets.map((t) => (
                    <div
                      key={t.id}
                      className="p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3 text-xs"
                    >
                      <div className="space-y-1">
                        <div className="flex items-center gap-2">
                          <span className="font-mono font-semibold text-slate-900">
                            {t.serialNumber}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span className="font-medium text-slate-700">{t.lotteryTitle}</span>
                        </div>
                        <p className="font-mono text-slate-700 tabular-nums">
                          {t.predefinedTicketCode
                            ? `Predefined Ticket: ${t.predefinedTicketCode}`
                            : `Numbers: ${t.numbers.map((n) => String(n).padStart(2, '0')).join(' · ')}`}
                        </p>
                        <p className="text-slate-500 tabular-nums">
                          Purchased {new Date(t.purchasedAtMs).toLocaleString()} · Payment:{' '}
                          {t.paymentMethod} ({t.paymentStatus})
                        </p>
                      </div>
                      <div className="sm:text-right space-y-1">
                        <p
                          className={`font-semibold ${
                            t.status === 'WON' || t.status === 'CLAIMED'
                              ? 'text-emerald-700'
                              : t.status === 'RESERVED'
                              ? 'text-amber-700'
                              : 'text-slate-700'
                          }`}
                        >
                          {getTicketWinningStatusLabel(t)}
                        </p>
                        {t.prizeWonEtb > 0 && (
                          <p className="font-mono font-bold text-emerald-700 tabular-nums">
                            {formatEtb(t.prizeWonEtb)}
                          </p>
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* OFFICIAL LOTTERY RESULTS & ALL WINNERS */}
        {tab === 'results' && (
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200 flex flex-col lg:flex-row lg:items-center justify-between gap-4">
              <div>
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Official Published Lottery Results &amp; Winners
                </h2>
                <p className="text-xs text-slate-500 mt-0.5">
                  View official winning numbers, check your tickets, and browse all draw winners.
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={winnerSearch}
                    onChange={(e) => setWinnerSearch(e.target.value)}
                    placeholder="Search winner, ticket, or draw..."
                    className="pl-8 pr-3 py-1.5 text-xs border border-slate-300 rounded-lg w-56"
                  />
                </div>
                <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg text-xs">
                  <button
                    type="button"
                    onClick={() => setResultsViewMode('BY_DRAW')}
                    className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                      resultsViewMode === 'BY_DRAW'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    By Draw ({draws.length})
                  </button>
                  <button
                    type="button"
                    onClick={() => setResultsViewMode('ALL_WINNERS')}
                    className={`px-2.5 py-1 rounded-md font-medium cursor-pointer ${
                      resultsViewMode === 'ALL_WINNERS'
                        ? 'bg-white text-slate-900 shadow-sm'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    All Winners ({publicWinners.length})
                  </button>
                </div>
              </div>
            </div>

            {resultsViewMode === 'ALL_WINNERS' ? (
              filteredPublicWinners.length === 0 ? (
                <div className="py-10 text-center text-xs text-slate-500">
                  {publicWinners.length === 0
                    ? 'No official winners have been recorded yet.'
                    : 'No winners match your search query.'}
                </div>
              ) : mobileFramePreview ? (
                <div className="divide-y divide-slate-200">
                  {filteredPublicWinners.map((w) => (
                    <div key={w.id} className="p-4 space-y-1.5 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <span className="font-semibold text-slate-900">{w.winnerName}</span>
                        <span className="font-mono font-bold text-emerald-700 tabular-nums">
                          {formatEtb(w.prizeAmountEtb)}
                        </span>
                      </div>
                      <p className="font-mono text-slate-700">
                        {w.ticketSerial} · {w.lotteryCode}
                      </p>
                      <p className="text-slate-500">
                        {w.lotteryTitle} · {w.prizeCategory}
                      </p>
                      <div className="flex items-center justify-between text-slate-500 pt-0.5">
                        <span className="font-mono">
                          {w.predefinedTicketCode
                            ? w.predefinedTicketCode
                            : w.numbers.map((n) => String(n).padStart(2, '0')).join(' · ')}
                        </span>
                        <span
                          className={`font-semibold ${
                            w.payoutStatus === 'PAID' ? 'text-emerald-700' : 'text-amber-700'
                          }`}
                        >
                          {w.payoutStatus === 'PAID' ? 'Paid' : 'Pending Payout'}
                        </span>
                      </div>
                    </div>
                  ))}
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 bg-slate-50 text-slate-600">
                        <th className="py-2.5 px-4">Draw / Date</th>
                        <th className="py-2.5 px-4">Winner</th>
                        <th className="py-2.5 px-4">Ticket Serial</th>
                        <th className="py-2.5 px-4">Numbers / Code</th>
                        <th className="py-2.5 px-4">Prize Tier</th>
                        <th className="py-2.5 px-4 text-right">Prize Amount</th>
                        <th className="py-2.5 px-4 text-right">Payout</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredPublicWinners.map((w) => (
                        <tr key={w.id} className="hover:bg-slate-50">
                          <td className="py-2.5 px-4">
                            <div className="font-medium text-slate-900">{w.lotteryTitle}</div>
                            <div className="font-mono text-[11px] text-slate-500 tabular-nums">
                              {w.lotteryCode} · {new Date(w.wonAtMs).toLocaleDateString()}
                            </div>
                          </td>
                          <td className="py-2.5 px-4 font-semibold text-slate-900">
                            {w.winnerName}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-800">
                            {w.ticketSerial}
                          </td>
                          <td className="py-2.5 px-4 font-mono text-slate-700 tabular-nums">
                            {w.predefinedTicketCode
                              ? w.predefinedTicketCode
                              : w.numbers.map((n) => String(n).padStart(2, '0')).join(' · ')}
                          </td>
                          <td className="py-2.5 px-4 text-slate-700">{w.prizeCategory}</td>
                          <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700 tabular-nums">
                            {formatEtb(w.prizeAmountEtb)}
                          </td>
                          <td className="py-2.5 px-4 text-right">
                            <span
                              className={`font-semibold ${
                                w.payoutStatus === 'PAID' ? 'text-emerald-700' : 'text-amber-700'
                              }`}
                            >
                              {w.payoutStatus === 'PAID' ? 'Paid' : 'Pending'}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )
            ) : draws.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No official results have been published yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {draws.map((d) => {
                  const userMatched = myTickets.filter((t) => t.lotteryId === d.lotteryId);
                  const drawWinners = filteredPublicWinners.filter(
                    (w) => w.lotteryId === d.lotteryId
                  );
                  return (
                    <div key={d.id} className="p-5 space-y-4">
                      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
                        <div>
                          <p className="text-xs font-mono text-slate-500">
                            {d.lotteryCode} · Drawn {new Date(d.drawnAtMs).toLocaleString()}
                          </p>
                          <h3 className="font-display text-base font-semibold text-slate-900">
                            {d.lotteryTitle}
                          </h3>
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {d.winningPredefinedCode ? (
                            <span className="px-3 py-1.5 bg-slate-900 text-white font-mono text-xs font-bold rounded-lg">
                              Winning Code: {d.winningPredefinedCode}
                            </span>
                          ) : (
                            d.winningNumbers.map((n) => (
                              <span
                                key={n}
                                className="w-9 h-9 rounded-full bg-slate-900 text-white font-mono text-xs font-bold flex items-center justify-center tabular-nums"
                              >
                                {String(n).padStart(2, '0')}
                              </span>
                            ))
                          )}
                        </div>
                      </div>

                      {userMatched.length > 0 && (
                        <div className="bg-slate-50 border border-slate-200 rounded-lg p-3 text-xs space-y-1">
                          <p className="font-semibold text-slate-800">Your Ticket Check:</p>
                          {userMatched.map((ut) => (
                            <p key={ut.id} className="font-mono tabular-nums text-slate-700">
                              {ut.serialNumber}: {getTicketWinningStatusLabel(ut)}
                              {ut.prizeWonEtb > 0 ? ` — ${formatEtb(ut.prizeWonEtb)}` : ''}
                            </p>
                          ))}
                        </div>
                      )}

                      {/* Full List of Winners for This Draw */}
                      <div className="border border-slate-200 rounded-lg overflow-hidden">
                        <div className="px-3.5 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                          <span className="font-semibold text-slate-800">
                            Official Winners List
                          </span>
                          <span className="font-mono text-slate-500 tabular-nums">
                            {drawWinners.length} winner(s)
                            {winnerSearch.trim() ? ` matching` : ` · Total prize pool: ${formatEtb(d.totalPayoutEtb)}`}
                          </span>
                        </div>

                        {drawWinners.length === 0 ? (
                          <div className="px-3.5 py-3 text-xs text-slate-500">
                            {d.winnerCount === 0
                              ? 'No winning tickets matched in this draw.'
                              : winnerSearch.trim()
                              ? 'No winners in this draw match your search.'
                              : 'Winner list is syncing from official draw records...'}
                          </div>
                        ) : mobileFramePreview ? (
                          <div className="divide-y divide-slate-100">
                            {drawWinners.map((w) => (
                              <div key={w.id} className="p-3 flex items-center justify-between gap-2 text-xs">
                                <div className="space-y-0.5 min-w-0">
                                  <p className="font-semibold text-slate-900 truncate">
                                    {w.winnerName}
                                  </p>
                                  <p className="font-mono text-[11px] text-slate-600">
                                    {w.ticketSerial} · {w.prizeCategory}
                                  </p>
                                  <p className="font-mono text-[11px] text-slate-500 tabular-nums">
                                    {w.predefinedTicketCode
                                      ? w.predefinedTicketCode
                                      : w.numbers.map((n) => String(n).padStart(2, '0')).join(' · ')}
                                  </p>
                                </div>
                                <div className="text-right shrink-0 space-y-0.5">
                                  <p className="font-mono font-bold text-emerald-700 tabular-nums">
                                    {formatEtb(w.prizeAmountEtb)}
                                  </p>
                                  <p
                                    className={`text-[11px] font-semibold ${
                                      w.payoutStatus === 'PAID' ? 'text-emerald-700' : 'text-amber-700'
                                    }`}
                                  >
                                    {w.payoutStatus === 'PAID' ? 'Paid' : 'Pending'}
                                  </p>
                                </div>
                              </div>
                            ))}
                          </div>
                        ) : (
                          <div className="overflow-x-auto">
                            <table className="w-full text-left border-collapse text-xs">
                              <thead>
                                <tr className="border-b border-slate-200 text-slate-500">
                                  <th className="py-2 px-3.5 font-medium">Winner</th>
                                  <th className="py-2 px-3.5 font-medium">Ticket Serial</th>
                                  <th className="py-2 px-3.5 font-medium">Numbers / Code</th>
                                  <th className="py-2 px-3.5 font-medium">Prize Tier</th>
                                  <th className="py-2 px-3.5 font-medium text-right">Prize</th>
                                  <th className="py-2 px-3.5 font-medium text-right">Payout</th>
                                </tr>
                              </thead>
                              <tbody className="divide-y divide-slate-100">
                                {drawWinners.map((w) => (
                                  <tr key={w.id} className="hover:bg-slate-50/70">
                                    <td className="py-2 px-3.5 font-semibold text-slate-900">
                                      {w.winnerName}
                                    </td>
                                    <td className="py-2 px-3.5 font-mono text-slate-700">
                                      {w.ticketSerial}
                                    </td>
                                    <td className="py-2 px-3.5 font-mono text-slate-700 tabular-nums">
                                      {w.predefinedTicketCode
                                        ? w.predefinedTicketCode
                                        : w.numbers.map((n) => String(n).padStart(2, '0')).join(' · ')}
                                    </td>
                                    <td className="py-2 px-3.5 text-slate-700">
                                      {w.prizeCategory}
                                    </td>
                                    <td className="py-2 px-3.5 text-right font-mono font-bold text-emerald-700 tabular-nums">
                                      {formatEtb(w.prizeAmountEtb)}
                                    </td>
                                    <td className="py-2 px-3.5 text-right">
                                      <span
                                        className={`font-semibold ${
                                          w.payoutStatus === 'PAID'
                                            ? 'text-emerald-700'
                                            : 'text-amber-700'
                                        }`}
                                      >
                                        {w.payoutStatus === 'PAID' ? 'Paid' : 'Pending'}
                                      </span>
                                    </td>
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* MY WINNERS & PRIZE CLAIMS */}
        {tab === 'claims' && (
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">
                My Winning Tickets &amp; Prize Claims
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Complete your Prize Claim Form for administrator identity verification and payout.
              </p>
            </div>
            {myClaims.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No winning claims yet. Winning tickets appear here automatically after official draws.
              </div>
            ) : (
              <div className="divide-y divide-slate-200">
                {myClaims.map((claim) => (
                  <div
                    key={claim.id}
                    className="p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 text-xs"
                  >
                    <div className="space-y-1">
                      <p className="font-mono font-semibold text-slate-900">
                        {claim.ticketSerial} · {claim.lotteryTitle}
                      </p>
                      <p className="text-slate-600">
                        {claim.prizeCategory} · Prize:{' '}
                        <strong className="font-mono text-emerald-700">
                          {formatEtb(claim.prizeAmountEtb)}
                        </strong>
                      </p>
                      <p className="text-slate-500">
                        Verification: <strong>{claim.winnerStatus.replace('_', ' ')}</strong> · Payout:{' '}
                        <strong>{claim.payoutStatus}</strong>
                        {claim.payoutTxRef ? ` (${claim.payoutTxRef})` : ''}
                      </p>
                    </div>
                    {claim.payoutStatus !== 'PAID' &&
                      (claim.winnerStatus === 'IDENTIFIED' ||
                        claim.winnerStatus === 'NOTIFICATION_SENT' ||
                        claim.winnerStatus === 'CLAIM_PENDING') && (
                        <button
                          type="button"
                          onClick={() => {
                            setClaimFullName(publicProfile?.displayName || claim.winnerName || '');
                            setClaimIdNumber(privateProfile?.kycIdNumber || '');
                            setClaimAccountHolder(publicProfile?.displayName || claim.winnerName || '');
                            setClaimAccountNumber(
                              privateProfile?.phone && privateProfile.phone !== 'UNSET'
                                ? privateProfile.phone
                                : claim.winnerPhone || ''
                            );
                            setActiveClaim(claim);
                          }}
                          className="px-4 py-2 text-xs font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 cursor-pointer whitespace-nowrap"
                        >
                          Submit Prize Claim Form
                        </button>
                      )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* CUSTOMER FINANCIAL HISTORY */}
        {tab === 'payments' && (
          <div className="space-y-6">
            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-slate-200 flex items-center justify-between">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Ticket Purchase History
                </h2>
                <Receipt className="w-4 h-4 text-slate-400" />
              </div>
              {ticketPayments.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No ticket purchase transactions yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {ticketPayments.map((tx) => (
                    <div key={tx.id} className="p-4 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-mono font-semibold text-slate-900">{tx.txRef}</p>
                        <p className="text-slate-600">
                          {tx.lotteryTitle || tx.type} · {tx.ticketNumbersText || tx.channel}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-semibold text-slate-900 tabular-nums">
                          {formatEtb(tx.amountEtb)}
                        </p>
                        <p className="text-slate-500">{tx.status}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>

            <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
              <div className="p-5 border-b border-slate-200">
                <h2 className="font-display text-base font-semibold text-slate-900">
                  Prize Payment History
                </h2>
              </div>
              {prizePayments.length === 0 ? (
                <div className="py-8 text-center text-xs text-slate-500">
                  No prize payouts received yet.
                </div>
              ) : (
                <div className="divide-y divide-slate-100 text-xs">
                  {prizePayments.map((tx) => (
                    <div key={tx.id} className="p-4 flex items-center justify-between gap-4">
                      <div>
                        <p className="font-mono font-semibold text-emerald-700">{tx.txRef}</p>
                        <p className="text-slate-600">
                          {tx.lotteryTitle || 'Prize Payout'} · {tx.ticketNumbersText || ''}
                        </p>
                      </div>
                      <div className="text-right">
                        <p className="font-mono font-bold text-emerald-700 tabular-nums">
                          +{formatEtb(tx.amountEtb)}
                        </p>
                        <p className="text-slate-500">{tx.status}</p>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* SMS & IN-APP NOTIFICATIONS */}
        {tab === 'notifications' && (
          <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
            <div className="p-5 border-b border-slate-200">
              <h2 className="font-display text-base font-semibold text-slate-900">
                SMS &amp; In-App Notifications
              </h2>
              <p className="text-xs text-slate-500 mt-0.5">
                Ticket confirmations, payment updates, winner notices, and payout alerts.
              </p>
            </div>
            {notifications.length === 0 ? (
              <div className="py-10 text-center text-xs text-slate-500">
                No notifications yet.
              </div>
            ) : (
              <div className="divide-y divide-slate-100">
                {notifications.map((n) => (
                  <div
                    key={n.id}
                    className={`p-4 flex items-start justify-between gap-4 text-xs ${
                      n.read ? 'bg-white' : 'bg-blue-50/40'
                    }`}
                  >
                    <div className="space-y-1">
                      <div className="flex items-center gap-2 text-slate-500">
                        <span className="font-mono font-semibold text-slate-800">{n.channel}</span>
                        <span aria-hidden="true">·</span>
                        <span>{n.deliveryStatus}</span>
                        {n.recipientPhone && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span className="font-mono">
                              {formatEthiopianPhoneDisplay(n.recipientPhone)}
                            </span>
                          </>
                        )}
                      </div>
                      <p className="font-semibold text-slate-900">{n.title}</p>
                      <p className="text-slate-700">{n.message}</p>
                    </div>
                    {!n.read && (
                      <button
                        type="button"
                        onClick={() => markNotificationRead(n.id)}
                        className="text-blue-700 font-medium hover:underline whitespace-nowrap cursor-pointer"
                      >
                        Mark read
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
        )}

        {/* PROFILE & KYC */}
        {tab === 'profile' && (
          <WalletKycView
            uid={userId}
            privateProfile={privateProfile}
            transactions={transactions.filter((tx) => tx.ownerId === userId)}
            isAdmin={publicProfile?.role === 'ADMIN'}
          />
        )}
      </div>

      {/* Mobile Bottom Tab Bar (Thumb-Zone Ergonomics) */}
      <nav
        className={`${
          mobileFramePreview
            ? 'grid grid-cols-5 bg-white border-t border-slate-200 h-16'
            : 'md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 h-16'
        }`}
      >
        {(
          [
            ['home', 'Home', Home],
            ['lotteries', 'Lotteries', TicketIcon],
            ['tickets', 'Tickets', Search],
            ['claims', 'Claims', Award],
            ['notifications', 'Alerts', Bell],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex flex-col items-center justify-center min-h-[44px] cursor-pointer ${
                active ? 'text-blue-700' : 'text-slate-500'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[10px] font-medium mt-0.5">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Lottery Details Modal */}
      {detailLottery && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-mono text-slate-500">{detailLottery.code}</p>
                <h3 className="font-display text-lg font-semibold text-slate-900">
                  {detailLottery.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setDetailLottery(null)}
                className="text-xs text-slate-500 hover:text-slate-900 cursor-pointer"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-slate-600">{detailLottery.description}</p>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs space-y-1.5">
              <p>
                <strong>Mechanism:</strong> {detailLottery.mechanism.replace('_', ' ')}
              </p>
              <p>
                <strong>Draw Method:</strong> {detailLottery.drawMethod.replace('_', ' ')}
              </p>
              <p>
                <strong>Rules:</strong> {detailLottery.rulesText || 'Standard DLS draw rules apply.'}
              </p>
              <p>
                <strong>Eligibility:</strong> {detailLottery.minAge}+ years ·{' '}
                {detailLottery.jurisdiction}
              </p>
              <p>
                <strong>Closing:</strong> {new Date(detailLottery.closingDateMs).toLocaleString()}
              </p>
              <p>
                <strong>Draw Time:</strong> {new Date(detailLottery.drawDateMs).toLocaleString()}
              </p>
            </div>
            {detailLottery.status === 'ACTIVE' && (
              <button
                type="button"
                onClick={() => {
                  const lot = detailLottery;
                  setDetailLottery(null);
                  setPurchasingLottery(lot);
                }}
                className="w-full py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 cursor-pointer"
              >
                Proceed to Purchase Ticket
              </button>
            )}
          </div>
        </div>
      )}

      {/* Dynamic Purchase Modal */}
      {purchasingLottery && (
        <CustomerPurchaseFlow
          lottery={purchasingLottery}
          userId={userId}
          isAdmin={isAdmin || publicProfile?.role === 'ADMIN'}
          defaultBuyerName={publicProfile?.displayName || 'DLS Customer'}
          privateProfile={privateProfile}
          onClose={() => setPurchasingLottery(null)}
        />
      )}

      {/* Winner Prize Claim Form Modal */}
      {activeClaim && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 flex items-center justify-center p-4">
          <div className="bg-white border border-slate-200 rounded-2xl max-w-lg w-full p-6 space-y-4">
            <h3 className="font-display text-base font-semibold text-slate-900">
              Prize Claim Form — {activeClaim.ticketSerial}
            </h3>
            <p className="text-xs text-slate-600">
              Prize: <strong className="font-mono text-emerald-700">{formatEtb(activeClaim.prizeAmountEtb)}</strong>
            </p>
            <form onSubmit={handleSubmitClaim} className="space-y-3 text-xs">
              <input
                type="text"
                required
                value={claimFullName}
                onChange={(e) => setClaimFullName(e.target.value)}
                placeholder="Full Legal Name"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                required
                value={claimIdNumber}
                onChange={(e) => setClaimIdNumber(e.target.value)}
                placeholder="National / Kebele ID Number"
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={claimPayoutMethod}
                  onChange={(e) => setClaimPayoutMethod(e.target.value)}
                  className="px-3 py-2 border border-slate-300 rounded-lg bg-white"
                >
                  <option value="TELEBIRR">Telebirr</option>
                  <option value="BANK_TRANSFER">Bank Transfer</option>
                  <option value="CBE_BIRR">CBE Birr</option>
                  <option value="DLS_WALLET">DLS Wallet</option>
                </select>
                <input
                  type="text"
                  required
                  value={claimBankOrProvider}
                  onChange={(e) => setClaimBankOrProvider(e.target.value)}
                  placeholder="Bank / Provider Name"
                  className="px-3 py-2 border border-slate-300 rounded-lg"
                />
              </div>
              <input
                type="text"
                required
                value={claimAccountHolder}
                onChange={(e) => setClaimAccountHolder(e.target.value)}
                placeholder="Account Holder Name"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                required
                value={claimAccountNumber}
                onChange={(e) => setClaimAccountNumber(e.target.value)}
                placeholder="Account or Wallet Number"
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
              />
              <input
                type="text"
                value={claimDocRef}
                onChange={(e) => setClaimDocRef(e.target.value)}
                placeholder="ID Document Reference (optional)"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveClaim(null)}
                  className="px-4 py-2 border border-slate-300 rounded-lg cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingClaim}
                  className="px-4 py-2 font-semibold text-white bg-emerald-600 rounded-lg hover:bg-emerald-700 cursor-pointer"
                >
                  {submittingClaim ? 'Submitting...' : 'Submit Claim for Verification'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
