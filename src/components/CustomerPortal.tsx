import { useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Bell,
  ChevronRight,
  Clock,
  CreditCard,
  Home,
  Receipt,
  Search,
  Ticket as TicketIcon,
  User as UserIcon,
  Wallet,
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
    { id: 'claims', label: 'Claims', icon: Receipt, badge: myClaims.filter((c) => c.payoutStatus !== 'PAID').length },
    { id: 'payments', label: 'History', icon: CreditCard },
    { id: 'notifications', label: 'Alerts', icon: Bell, badge: unreadNotifications },
    { id: 'profile', label: 'Profile', icon: UserIcon },
  ];

  const openClaimsCount = myClaims.filter((c) => c.payoutStatus !== 'PAID').length;
  const activeTicketCount = myTickets.filter((t) => t.status === 'ACTIVE').length;
  const primaryActiveLottery = useMemo(
    () => visibleLotteries.find((l) => l.status === 'ACTIVE' && l.closingDateMs > nowMs) || null,
    [visibleLotteries, nowMs]
  );

  const mobilePageTitleMap: Record<CustomerTab, string> = {
    home: 'DLS Mobile',
    lotteries: 'Lotteries',
    tickets: 'My Tickets',
    results: 'Results & Winners',
    claims: 'Prize Claims',
    payments: 'Payment History',
    notifications: 'Alerts',
    profile: 'Wallet & Account',
  };

  const isSecondaryMobileTab =
    tab === 'claims' || tab === 'payments' || tab === 'notifications';

  return (
    <div
      className={
        mobileFramePreview
          ? 'max-w-[412px] mx-auto border border-slate-300 rounded-[2rem] bg-slate-50 shadow-xl overflow-hidden my-1 flex flex-col h-[calc(100vh-7.5rem)] min-h-[640px] max-h-[820px]'
          : 'space-y-6 pb-24 md:pb-6'
      }
    >
      {/* Mobile App Top Bar (shown in Mobile Preview & small screens) */}
      <div
        className={`bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 h-14 flex items-center justify-between gap-3 shrink-0 ${
          mobileFramePreview ? 'flex' : 'flex md:hidden sticky top-14 z-20 -mx-4 sm:-mx-6'
        }`}
      >
        <div className="flex items-center gap-2 min-w-0">
          {isSecondaryMobileTab && (
            <button
              type="button"
              onClick={() => setTab('home')}
              aria-label="Back to Home"
              className="w-10 h-10 -ml-2 flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 cursor-pointer shrink-0"
            >
              <ArrowLeft className="w-5 h-5" />
            </button>
          )}
          <h1 className="font-display text-base font-bold text-slate-900 truncate">
            {mobilePageTitleMap[tab]}
          </h1>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => setTab('profile')}
            className="inline-flex items-center gap-1.5 px-2.5 h-10 rounded-xl bg-slate-100 hover:bg-slate-200 text-xs font-mono font-semibold text-slate-900 tabular-nums cursor-pointer"
            title="Wallet & Profile"
          >
            <Wallet className="w-3.5 h-3.5 text-blue-700" />
            <span>{formatEtb(privateProfile?.walletBalanceEtb ?? 0)}</span>
          </button>
          <button
            type="button"
            onClick={() => setTab('notifications')}
            aria-label="Notifications"
            className="relative w-10 h-10 flex items-center justify-center rounded-xl text-slate-700 hover:bg-slate-100 cursor-pointer"
          >
            <Bell className="w-5 h-5" />
            {unreadNotifications > 0 && (
              <span className="absolute top-1.5 right-1.5 min-w-[16px] h-4 px-1 rounded-full bg-blue-700 text-white font-mono text-[10px] font-bold flex items-center justify-center tabular-nums">
                {unreadNotifications > 9 ? '9+' : unreadNotifications}
              </span>
            )}
          </button>
        </div>
      </div>

      {/* Desktop Top Navigation Bar */}
      <div
        className={`bg-white border border-slate-200 rounded-xl px-4 py-2.5 items-center justify-between gap-4 ${
          mobileFramePreview ? 'hidden' : 'hidden md:flex'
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
          <div className="space-y-5">
            {tab === 'home' && (
              <>
                {/* Mobile-Optimized Crisp Next Draw Card & Quick Access */}
                <div className={mobileFramePreview ? 'space-y-4' : 'space-y-4 md:hidden'}>
                  {primaryActiveLottery && (
                    <section className="bg-slate-900 text-white rounded-2xl p-5 space-y-4">
                      <div className="space-y-1">
                        <p className="text-xs font-mono text-blue-300">
                          Next Featured Draw · {primaryActiveLottery.code}
                        </p>
                        <h2 className="font-display text-lg font-bold tracking-tight">
                          {primaryActiveLottery.title}
                        </h2>
                        <p className="font-mono text-2xl font-bold text-white tabular-nums">
                          {formatEtb(primaryActiveLottery.prizeAmountEtb)}
                        </p>
                      </div>
                      <div className="flex items-center justify-between gap-3 pt-1">
                        <span className="text-xs font-mono text-slate-300 tabular-nums">
                          Closes in {formatRemaining(primaryActiveLottery.closingDateMs, nowMs)}
                        </span>
                        <button
                          type="button"
                          onClick={() => setPurchasingLottery(primaryActiveLottery)}
                          className="px-4 h-11 text-xs font-semibold bg-blue-600 hover:bg-blue-500 text-white rounded-xl whitespace-nowrap cursor-pointer"
                        >
                          Buy · {formatEtb(primaryActiveLottery.ticketPriceEtb)}
                        </button>
                      </div>
                    </section>
                  )}

                  {/* Quick Tap Navigation Rows for Secondary Mobile Flows */}
                  <div className="bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden">
                    <button
                      type="button"
                      onClick={() => setTab('claims')}
                      className="w-full px-4 min-h-[56px] flex items-center justify-between gap-3 text-left hover:bg-slate-50 cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
                          <Award className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900">Prize Claims</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            {openClaimsCount > 0
                              ? `${openClaimsCount} winning claim(s) awaiting action`
                              : 'Track verified wins and payouts'}
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setTab('payments')}
                      className="w-full px-4 min-h-[56px] flex items-center justify-between gap-3 text-left hover:bg-slate-50 cursor-pointer"
                    >
                      <div className="flex items-center gap-3 min-w-0">
                        <div className="w-9 h-9 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
                          <CreditCard className="w-4 h-4" />
                        </div>
                        <div className="min-w-0">
                          <p className="text-xs font-semibold text-slate-900">Payment History</p>
                          <p className="text-[11px] text-slate-500 truncate">
                            Ticket receipts and prize payouts
                          </p>
                        </div>
                      </div>
                      <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                    </button>
                  </div>
                </div>

                {/* Desktop Hero Banner */}
                <section
                  className={
                    mobileFramePreview
                      ? 'hidden'
                      : 'hidden md:flex bg-slate-900 text-white rounded-2xl p-6 flex-row items-center justify-between gap-6'
                  }
                >
                  <div className="space-y-2 max-w-xl">
                    <p className="text-xs font-medium text-blue-300">
                      DLS Customer Web Portal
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
                        {activeTicketCount}
                      </p>
                    </div>
                    <div className="bg-slate-800 border border-slate-700 rounded-xl p-3.5">
                      <p className="text-slate-400">Open Claims</p>
                      <p className="font-mono text-xl font-bold tabular-nums mt-1 text-emerald-400">
                        {openClaimsCount}
                      </p>
                    </div>
                  </div>
                </section>
              </>
            )}

            {/* Lottery Cards Grid (Clean title-first layout without status label above lottery) */}
            {visibleLotteries.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
                No lottery programs are available right now. Check back soon for the next draw.
              </div>
            ) : (
              <div
                className={`grid gap-4 ${
                  mobileFramePreview ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2 xl:grid-cols-3'
                }`}
              >
                {visibleLotteries.map((lot) => {
                  const canBuy = lot.status === 'ACTIVE' && lot.closingDateMs > nowMs;
                  const isResultsReady = lot.status === 'COMPLETED' || lot.status === 'DRAWN';
                  const availPoolCount =
                    lot.mechanism === 'PREDEFINED_TICKETS'
                      ? (lot.predefinedPool || []).length - (lot.soldPredefinedTickets || []).length
                      : null;
                  const howToPlayText =
                    lot.mechanism === 'NUMBER_SELECTION'
                      ? `Pick ${lot.pickCount} numbers (1–${lot.maxNumber})`
                      : lot.mechanism === 'AUTO_GENERATED'
                      ? `Auto-picked ${lot.pickCount} numbers (1–${lot.maxNumber})`
                      : 'Choose a pre-printed ticket code';

                  return (
                    <article
                      key={lot.id}
                      className="bg-white border border-slate-200 rounded-2xl p-5 flex flex-col justify-between gap-4"
                    >
                      <div className="space-y-2.5">
                        <div>
                          <h3 className="font-display text-base font-bold text-slate-900 leading-snug">
                            {lot.title}
                          </h3>
                          <p className="text-xs text-slate-500 mt-0.5">
                            <span className="font-mono font-medium text-slate-700">{lot.code}</span>
                            {lot.amharicTitle ? ` · ${lot.amharicTitle}` : ''}
                          </p>
                        </div>

                        <div className="flex items-baseline justify-between gap-2 pt-0.5">
                          <p className="font-mono text-2xl font-bold text-blue-700 tabular-nums">
                            {formatEtb(lot.prizeAmountEtb)}
                          </p>
                          <span className="font-mono text-xs font-semibold text-slate-800 tabular-nums">
                            {formatEtb(lot.ticketPriceEtb)} / ticket
                          </span>
                        </div>

                        <div className="text-xs text-slate-600 space-y-1">
                          <p>{howToPlayText}</p>
                          {availPoolCount !== null && (
                            <p className="font-mono tabular-nums text-emerald-700">
                              {availPoolCount} predefined tickets remaining
                            </p>
                          )}
                          <p className="flex items-center gap-1.5 font-mono tabular-nums text-slate-500">
                            <Clock className="w-3.5 h-3.5 shrink-0" />
                            <span>
                              {isResultsReady
                                ? `Drawn ${new Date(lot.drawDateMs).toLocaleDateString()}`
                                : lot.status === 'UPCOMING'
                                ? `Opens ${new Date(lot.startDateMs).toLocaleDateString()}`
                                : `Closes in ${formatRemaining(lot.closingDateMs, nowMs)}`}
                            </span>
                          </p>
                        </div>
                      </div>

                      <div className="flex items-center gap-2 pt-3 border-t border-slate-100">
                        <button
                          type="button"
                          onClick={() => setDetailLottery(lot)}
                          className="flex-1 min-h-[44px] py-2 px-3 text-xs font-medium text-slate-700 border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer"
                        >
                          Rules
                        </button>
                        {canBuy ? (
                          <button
                            type="button"
                            onClick={() => setPurchasingLottery(lot)}
                            className="flex-1 min-h-[44px] py-2 px-3 text-xs font-semibold text-white bg-blue-700 rounded-xl hover:bg-blue-800 cursor-pointer"
                          >
                            Buy Ticket
                          </button>
                        ) : isResultsReady ? (
                          <button
                            type="button"
                            onClick={() => setTab('results')}
                            className="flex-1 min-h-[44px] py-2 px-3 text-xs font-medium text-slate-700 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
                          >
                            View Results
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setDetailLottery(lot)}
                            className="flex-1 min-h-[44px] py-2 px-3 text-xs font-medium text-slate-600 bg-slate-100 rounded-xl hover:bg-slate-200 cursor-pointer"
                          >
                            {lot.status === 'UPCOMING' ? 'Opens Soon' : 'Sales Closed'}
                          </button>
                        )}
                      </div>
                    </article>
                  );
                })}
              </div>
            )}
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
          <div className="space-y-4">
            <div
              className={`bg-white border border-slate-200 rounded-2xl divide-y divide-slate-100 overflow-hidden ${
                mobileFramePreview ? 'block' : 'md:hidden'
              }`}
            >
              <button
                type="button"
                onClick={() => setTab('claims')}
                className="w-full px-4 min-h-[56px] flex items-center justify-between gap-3 text-left hover:bg-slate-50 cursor-pointer"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-900">Prize Claims</p>
                  <p className="text-[11px] text-slate-500">
                    {openClaimsCount > 0 ? `${openClaimsCount} open claim(s)` : 'View winning claims'}
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
              <button
                type="button"
                onClick={() => setTab('payments')}
                className="w-full px-4 min-h-[56px] flex items-center justify-between gap-3 text-left hover:bg-slate-50 cursor-pointer"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-900">Payment History</p>
                  <p className="text-[11px] text-slate-500">Ticket purchases &amp; prize payouts</p>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
              <button
                type="button"
                onClick={() => setTab('notifications')}
                className="w-full px-4 min-h-[56px] flex items-center justify-between gap-3 text-left hover:bg-slate-50 cursor-pointer"
              >
                <div>
                  <p className="text-xs font-semibold text-slate-900">Alerts &amp; SMS Log</p>
                  <p className="text-[11px] text-slate-500">
                    {unreadNotifications > 0 ? `${unreadNotifications} unread alert(s)` : 'All caught up'}
                  </p>
                </div>
                <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
              </button>
            </div>

            <WalletKycView
              uid={userId}
              privateProfile={privateProfile}
              transactions={transactions.filter((tx) => tx.ownerId === userId)}
              isAdmin={publicProfile?.role === 'ADMIN'}
            />
          </div>
        )}
      </div>

      {/* Mobile Bottom Tab Bar (Thumb-Zone Ergonomics) */}
      <nav
        className={`${
          mobileFramePreview
            ? 'grid grid-cols-5 bg-white/95 backdrop-blur-md border-t border-slate-200 h-16 shrink-0'
            : 'md:hidden fixed bottom-0 left-0 right-0 z-40 bg-white/95 backdrop-blur-md border-t border-slate-200 grid grid-cols-5 h-16'
        }`}
      >
        {(
          [
            ['home', 'Home', Home],
            ['lotteries', 'Lotteries', TicketIcon],
            ['tickets', 'Tickets', Search],
            ['results', 'Results', Award],
            ['profile', 'Account', UserIcon],
          ] as const
        ).map(([id, label, Icon]) => {
          const active = tab === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setTab(id)}
              className={`flex flex-col items-center justify-center min-h-[44px] cursor-pointer transition-colors ${
                active ? 'text-blue-700' : 'text-slate-500 hover:text-slate-800'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span className="text-[11px] font-medium tracking-tight mt-0.5">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Lottery Details Modal (Mobile Bottom Sheet / Desktop Centered Modal) */}
      {detailLottery && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto sm:hidden" />
            <div className="flex items-start justify-between gap-4">
              <div>
                <h3 className="font-display text-lg font-bold text-slate-900">
                  {detailLottery.title}
                </h3>
                <p className="text-xs font-mono text-slate-500 mt-0.5">{detailLottery.code}</p>
              </div>
              <button
                type="button"
                onClick={() => setDetailLottery(null)}
                className="min-h-[40px] px-3 text-xs font-medium text-slate-600 hover:text-slate-900 rounded-lg hover:bg-slate-100 cursor-pointer"
              >
                Close
              </button>
            </div>
            <p className="text-xs text-slate-600 leading-relaxed">{detailLottery.description}</p>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 text-xs space-y-1.5">
              <p>
                <strong>Mechanism:</strong> {detailLottery.mechanism.replace(/_/g, ' ')}
              </p>
              <p>
                <strong>Draw Method:</strong> {detailLottery.drawMethod.replace(/_/g, ' ')}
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
            {detailLottery.status === 'ACTIVE' && detailLottery.closingDateMs > nowMs && (
              <button
                type="button"
                onClick={() => {
                  const lot = detailLottery;
                  setDetailLottery(null);
                  setPurchasingLottery(lot);
                }}
                className="w-full min-h-[48px] py-2.5 text-xs font-semibold text-white bg-blue-700 rounded-xl hover:bg-blue-800 cursor-pointer"
              >
                Buy Ticket · {formatEtb(detailLottery.ticketPriceEtb)}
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
          onViewMyTickets={() => setTab('tickets')}
        />
      )}

      {/* Winner Prize Claim Form Modal */}
      {activeClaim && (
        <div className="fixed inset-0 z-50 bg-slate-900/50 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4">
          <div className="bg-white border border-slate-200 rounded-t-3xl sm:rounded-2xl max-w-lg w-full p-5 sm:p-6 space-y-4 max-h-[90vh] overflow-y-auto">
            <div className="w-10 h-1 bg-slate-300 rounded-full mx-auto sm:hidden" />
            <h3 className="font-display text-base font-bold text-slate-900">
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
                className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl"
              />
              <input
                type="text"
                required
                value={claimIdNumber}
                onChange={(e) => setClaimIdNumber(e.target.value)}
                placeholder="National / Kebele ID Number"
                className="w-full min-h-[44px] px-3 py-2 font-mono border border-slate-300 rounded-xl"
              />
              <div className="grid grid-cols-2 gap-3">
                <select
                  value={claimPayoutMethod}
                  onChange={(e) => setClaimPayoutMethod(e.target.value)}
                  className="min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl bg-white"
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
                  className="min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl"
                />
              </div>
              <input
                type="text"
                required
                value={claimAccountHolder}
                onChange={(e) => setClaimAccountHolder(e.target.value)}
                placeholder="Account Holder Name"
                className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl"
              />
              <input
                type="text"
                required
                value={claimAccountNumber}
                onChange={(e) => setClaimAccountNumber(e.target.value)}
                placeholder="Account or Wallet Number"
                className="w-full min-h-[44px] px-3 py-2 font-mono border border-slate-300 rounded-xl"
              />
              <input
                type="text"
                value={claimDocRef}
                onChange={(e) => setClaimDocRef(e.target.value)}
                placeholder="ID Document Reference (optional)"
                className="w-full min-h-[44px] px-3 py-2 border border-slate-300 rounded-xl"
              />
              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setActiveClaim(null)}
                  className="min-h-[44px] px-4 py-2 border border-slate-300 rounded-xl cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={submittingClaim}
                  className="min-h-[44px] px-4 py-2 font-semibold text-white bg-emerald-600 rounded-xl hover:bg-emerald-700 cursor-pointer"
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
