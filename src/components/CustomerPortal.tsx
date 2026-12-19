import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeft,
  Award,
  Bell,
  ChevronLeft,
  ChevronRight,
  Clock,
  CreditCard,
  Download,
  Home,
  Receipt,
  Search,
  Ticket as TicketIcon,
  User as UserIcon,
  Wallet,
} from 'lucide-react';
import { getLotteryArtwork, SUPPORT_PROMO_SLIDES } from '../lib/lotteryMedia';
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

function LotteryBannerImage({
  src,
  alt,
  fallbackGradient,
  className = '',
}: {
  src: string;
  alt: string;
  fallbackGradient: string;
  className?: string;
}) {
  const [failed, setFailed] = useState(false);
  if (failed || !src) {
    return (
      <div
        className={`w-full h-full bg-gradient-to-br ${fallbackGradient} flex items-center justify-center ${className}`}
      >
        <Award className="w-8 h-8 text-white/75" />
      </div>
    );
  }
  return (
    <img
      src={src}
      alt={alt}
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`w-full h-full object-cover ${className}`}
    />
  );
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

  // Hero support slide carousel state
  const [heroSlideIndex, setHeroSlideIndex] = useState(0);
  const [heroPaused, setHeroPaused] = useState(false);

  // Results & All Winners unified filter ('CARDS' | 'ALL_WINNERS' | lotteryId)
  const [resultFilter, setResultFilter] = useState<string>('CARDS');
  const [expandedResultDrawId, setExpandedResultDrawId] = useState<string | null>(null);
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

  const resultLotteries = useMemo(() => {
    const map = new Map<string, { lotteryId: string; lotteryTitle: string; lotteryCode: string }>();
    draws.forEach((d) => {
      if (!map.has(d.lotteryId)) {
        map.set(d.lotteryId, {
          lotteryId: d.lotteryId,
          lotteryTitle: d.lotteryTitle,
          lotteryCode: d.lotteryCode,
        });
      }
    });
    publicWinners.forEach((w) => {
      if (!map.has(w.lotteryId)) {
        map.set(w.lotteryId, {
          lotteryId: w.lotteryId,
          lotteryTitle: w.lotteryTitle,
          lotteryCode: w.lotteryCode,
        });
      }
    });
    return Array.from(map.values());
  }, [draws, publicWinners]);

  const isSpecificLotteryFilter =
    resultFilter !== 'CARDS' && resultFilter !== 'ALL_WINNERS';

  const filteredPublicWinners = useMemo(() => {
    const q = winnerSearch.trim().toLowerCase();
    const sorted = [...publicWinners].sort(
      (a, b) => b.wonAtMs - a.wonAtMs || b.prizeAmountEtb - a.prizeAmountEtb
    );
    return sorted.filter((w) => {
      if (isSpecificLotteryFilter && w.lotteryId !== resultFilter) {
        return false;
      }
      if (!q) return true;
      return (
        w.winnerName.toLowerCase().includes(q) ||
        w.ticketSerial.toLowerCase().includes(q) ||
        w.lotteryTitle.toLowerCase().includes(q) ||
        w.lotteryCode.toLowerCase().includes(q) ||
        w.prizeCategory.toLowerCase().includes(q) ||
        (w.predefinedTicketCode || '').toLowerCase().includes(q)
      );
    });
  }, [publicWinners, winnerSearch, resultFilter, isSpecificLotteryFilter]);

  const filteredDraws = useMemo(() => {
    const q = winnerSearch.trim().toLowerCase();
    return draws.filter((d) => {
      if (isSpecificLotteryFilter && d.lotteryId !== resultFilter) {
        return false;
      }
      if (!q) return true;
      const matchesDraw =
        d.lotteryTitle.toLowerCase().includes(q) ||
        d.lotteryCode.toLowerCase().includes(q);
      const matchesWinner = publicWinners.some(
        (w) =>
          w.lotteryId === d.lotteryId &&
          (w.winnerName.toLowerCase().includes(q) ||
            w.ticketSerial.toLowerCase().includes(q) ||
            w.prizeCategory.toLowerCase().includes(q) ||
            (w.predefinedTicketCode || '').toLowerCase().includes(q))
      );
      return matchesDraw || matchesWinner;
    });
  }, [draws, publicWinners, resultFilter, isSpecificLotteryFilter, winnerSearch]);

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

  const downloadTicketReceipt = (t: Ticket) => {
    const numbersLabel = t.predefinedTicketCode
      ? `Predefined Code ${t.predefinedTicketCode}`
      : t.numbers.map((n) => String(n).padStart(2, '0')).join(' · ');
    const text = [
      'DLS — DIGITAL LOTTERY SYSTEM RECEIPT',
      `Transaction Ref: ${t.txRef}`,
      `Ticket Serial: ${t.serialNumber}`,
      `Lottery: ${t.lotteryTitle} (${t.lotteryCode})`,
      `Lottery Numbers: ${numbersLabel}`,
      `Buyer: ${t.buyerName} (${formatEthiopianPhoneDisplay(t.buyerPhone)})`,
      `Payment Method: ${t.paymentMethod} (${t.paymentStatus})`,
      `Total Paid: ${formatEtb(t.totalAmountEtb)}`,
      `Draw Date: ${new Date(t.drawDateMs).toLocaleString()}`,
      `Purchased At: ${new Date(t.purchasedAtMs).toLocaleString()}`,
    ].join('\n');
    const blob = new Blob([text], { type: 'text/plain' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `${t.serialNumber}-receipt.txt`;
    a.click();
    URL.revokeObjectURL(url);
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

  const heroSlides = useMemo(() => {
    const activeOnes = visibleLotteries
      .filter((l) => l.status === 'ACTIVE' && l.closingDateMs > nowMs)
      .slice(0, 3);

    const lotterySlides = activeOnes.map((lot) => {
      const art = getLotteryArtwork(lot);
      return {
        id: `hero-lot-${lot.id}`,
        kicker: `Active Draw · ${lot.code}`,
        headline: lot.title,
        subtitle: `Grand Prize ${formatEtb(lot.prizeAmountEtb)} · Closes in ${formatRemaining(
          lot.closingDateMs,
          nowMs
        )}`,
        imageSrc: art.imageSrc,
        fallbackGradient: art.fallbackGradient,
        actionLabel: `Buy Ticket · ${formatEtb(lot.ticketPriceEtb)}`,
        lottery: lot,
        actionTab: null as CustomerTab | null,
      };
    });

    const promoSlides = SUPPORT_PROMO_SLIDES.map((s) => ({
      id: s.id,
      kicker: s.kicker,
      headline: s.headline,
      subtitle: s.subtitle,
      imageSrc: s.imageSrc,
      fallbackGradient: s.fallbackGradient,
      actionLabel: s.actionLabel,
      lottery: null as Lottery | null,
      actionTab: s.actionTab as CustomerTab,
    }));

    return [...lotterySlides, ...promoSlides].slice(0, 5);
  }, [visibleLotteries, nowMs]);

  useEffect(() => {
    if (heroSlideIndex >= heroSlides.length && heroSlides.length > 0) {
      setHeroSlideIndex(0);
    }
  }, [heroSlideIndex, heroSlides.length]);

  useEffect(() => {
    if (tab !== 'home' || heroPaused || heroSlides.length <= 1) return;
    const timer = setInterval(() => {
      setHeroSlideIndex((prev) => (prev + 1) % heroSlides.length);
    }, 5000);
    return () => clearInterval(timer);
  }, [tab, heroPaused, heroSlides.length]);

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
          ? 'max-w-[412px] mx-auto border border-slate-300 rounded-[2rem] bg-slate-50 shadow-xl overflow-x-clip my-2 flex flex-col'
          : 'pb-24 md:pb-10'
      }
    >
      {/* Mobile App Top Bar (shown in Mobile Preview & small screens) */}
      <div
        className={`bg-white/95 backdrop-blur-md border-b border-slate-200 px-4 h-14 flex items-center justify-between gap-3 shrink-0 ${
          mobileFramePreview
            ? 'flex sticky top-14 z-20 rounded-t-[2rem]'
            : 'flex md:hidden sticky top-14 z-20'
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
        className={`bg-white border-b border-slate-200 ${
          mobileFramePreview ? 'hidden' : 'hidden md:block'
        }`}
      >
        <div className="max-w-7xl mx-auto px-4 sm:px-6 py-2.5 flex items-center justify-between gap-4">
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
      </div>

      {/* Main Content Wrapper */}
      <div>
        {/* Full-Width Wide-Fit Motion Slide Header (Edge-to-Edge, Not a Card) */}
        {tab === 'home' && heroSlides.length > 0 && (
          <section
            onMouseEnter={() => setHeroPaused(true)}
            onMouseLeave={() => setHeroPaused(false)}
            className={`relative w-full overflow-hidden bg-slate-950 text-white ${
              mobileFramePreview
                ? 'h-[235px]'
                : 'h-[250px] sm:h-[330px] md:h-[400px] lg:h-[440px]'
            }`}
          >
            {heroSlides.map((slide, idx) => {
              const isCurrent = idx === heroSlideIndex;
              return (
                <div
                  key={slide.id}
                  aria-hidden={!isCurrent}
                  className={`absolute inset-0 transition-all duration-700 ease-out ${
                    isCurrent
                      ? 'opacity-100 scale-100 pointer-events-auto z-10'
                      : 'opacity-0 scale-105 pointer-events-none z-0'
                  }`}
                >
                  <LotteryBannerImage
                    src={slide.imageSrc}
                    alt={slide.headline}
                    fallbackGradient={slide.fallbackGradient}
                    className="w-full h-full object-cover"
                  />
                  <div className="absolute inset-0 bg-gradient-to-r from-slate-950/90 via-slate-950/65 to-slate-950/25" />

                  <div
                    className={`relative z-10 h-full ${
                      mobileFramePreview
                        ? 'px-4 py-5'
                        : 'max-w-7xl mx-auto px-4 sm:px-6 py-6 sm:py-10 md:py-12'
                    } flex flex-col justify-between`}
                  >
                    <div className="max-w-2xl space-y-2.5">
                      <p className="text-xs sm:text-sm font-mono text-amber-300">{slide.kicker}</p>
                      <h1
                        className={`font-display font-bold tracking-tight text-balance leading-tight ${
                          mobileFramePreview
                            ? 'text-lg'
                            : 'text-2xl sm:text-3xl md:text-4xl'
                        }`}
                      >
                        {slide.headline}
                      </h1>
                      <p className="text-xs sm:text-sm md:text-base text-slate-200 line-clamp-2 max-w-xl">
                        {slide.subtitle}
                      </p>
                    </div>

                    <div className="flex items-center justify-between gap-4 pb-5 sm:pb-4">
                      <button
                        type="button"
                        onClick={() => {
                          if (slide.lottery) {
                            setPurchasingLottery(slide.lottery);
                          } else if (slide.actionTab) {
                            setTab(slide.actionTab);
                          }
                        }}
                        className="inline-flex items-center justify-center min-h-[44px] px-5 py-2.5 text-xs sm:text-sm font-semibold bg-amber-500 hover:bg-amber-400 text-slate-950 rounded-xl whitespace-nowrap cursor-pointer transition-colors"
                      >
                        {slide.actionLabel}
                      </button>

                      {!mobileFramePreview && (
                        <div className="hidden md:flex items-center gap-5 text-xs font-mono tabular-nums text-slate-200 pr-24">
                          <span>
                            Active Tickets:{' '}
                            <strong className="text-white">{activeTicketCount}</strong>
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>
                            Open Claims:{' '}
                            <strong className="text-emerald-300">{openClaimsCount}</strong>
                          </span>
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}

            {/* Slide Arrows & Progress Selectors */}
            {heroSlides.length > 1 && (
              <div
                className={`absolute inset-x-0 bottom-0 z-20 pointer-events-none ${
                  mobileFramePreview ? 'px-4 pb-3' : 'max-w-7xl mx-auto px-4 sm:px-6 pb-4'
                } flex items-center justify-between`}
              >
                <div className="flex items-center gap-1.5 pointer-events-auto">
                  {heroSlides.map((s, idx) => (
                    <button
                      key={s.id}
                      type="button"
                      aria-label={`Show slide ${idx + 1}`}
                      onClick={() => setHeroSlideIndex(idx)}
                      className="py-2 cursor-pointer"
                    >
                      <span
                        className={`block h-1.5 rounded-full transition-all ${
                          idx === heroSlideIndex
                            ? 'w-8 bg-amber-400'
                            : 'w-2.5 bg-white/45 hover:bg-white/75'
                        }`}
                      />
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-1.5 pointer-events-auto">
                  <button
                    type="button"
                    onClick={() =>
                      setHeroSlideIndex(
                        (prev) => (prev - 1 + heroSlides.length) % heroSlides.length
                      )
                    }
                    aria-label="Previous slide"
                    className="w-10 h-10 rounded-full bg-slate-950/70 hover:bg-slate-900 text-white border border-white/20 flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <ChevronLeft className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setHeroSlideIndex((prev) => (prev + 1) % heroSlides.length)}
                    aria-label="Next slide"
                    className="w-10 h-10 rounded-full bg-slate-950/70 hover:bg-slate-900 text-white border border-white/20 flex items-center justify-center cursor-pointer transition-colors"
                  >
                    <ChevronRight className="w-4 h-4" />
                  </button>
                </div>
              </div>
            )}
          </section>
        )}

        {/* Inner Page Container */}
        <div
          className={
            mobileFramePreview
              ? 'p-4 space-y-5'
              : 'max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-6'
          }
        >
        {/* HOME / DISCOVERY */}
        {(tab === 'home' || tab === 'lotteries') && (
          <div className="space-y-5">
            <div className="flex flex-col sm:flex-row sm:items-end justify-between gap-2">
              <div>
                <h2 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
                  Available Lotteries
                </h2>
                <p className="text-xs sm:text-sm text-slate-500 mt-0.5">
                  Select any active draw to buy tickets, or inspect completed draw results.
                </p>
              </div>
              <p className="text-xs font-mono text-slate-500 tabular-nums">
                {visibleLotteries.length} lottery program(s)
              </p>
            </div>

            {/* Attractive Visual Lottery Cards Grid */}
            {visibleLotteries.length === 0 ? (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 text-center text-xs text-slate-500">
                No lottery programs are available right now. Check back soon for the next draw.
              </div>
            ) : (
              <div
                className={`grid gap-5 ${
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
                  const artwork = getLotteryArtwork(lot);

                  return (
                    <article
                      key={lot.id}
                      className="group bg-white border border-slate-200 rounded-2xl overflow-hidden flex flex-col justify-between hover:border-blue-300 hover:shadow-md transition-all"
                    >
                      <div>
                        <div className="relative aspect-[16/9] overflow-hidden bg-slate-900">
                          <LotteryBannerImage
                            src={artwork.imageSrc}
                            alt={lot.title}
                            fallbackGradient={artwork.fallbackGradient}
                            className="group-hover:scale-[1.03] transition-transform duration-500"
                          />
                          <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/25 to-transparent" />
                          <div className="absolute inset-x-0 bottom-0 p-4 flex items-end justify-between gap-2 text-white">
                            <div>
                              <p className="text-[11px] text-amber-300 font-medium">Grand Prize</p>
                              <p className="font-mono text-xl font-bold tabular-nums leading-tight">
                                {formatEtb(lot.prizeAmountEtb)}
                              </p>
                            </div>
                            <p className="font-mono text-xs font-semibold text-white/95 tabular-nums">
                              {formatEtb(lot.ticketPriceEtb)} / ticket
                            </p>
                          </div>
                        </div>

                        <div className="p-4 sm:p-5 space-y-2.5">
                          <div>
                            <h3 className="font-display text-base font-bold text-slate-900 leading-snug">
                              {lot.title}
                            </h3>
                            <p className="text-xs text-slate-500 mt-0.5">
                              <span className="font-mono font-medium text-slate-700">{lot.code}</span>
                              {lot.amharicTitle ? ` · ${lot.amharicTitle}` : ''}
                            </p>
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
                      </div>

                      <div className="px-4 sm:px-5 pb-4 sm:pb-5 pt-3 border-t border-slate-100 flex items-center gap-2">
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
                            onClick={() => {
                              setResultFilter(lot.id);
                              const matchingDraw = draws.find((d) => d.lotteryId === lot.id);
                              setExpandedResultDrawId(matchingDraw ? matchingDraw.id : null);
                              setTab('results');
                            }}
                            className="flex-1 min-h-[44px] py-2 px-3 text-xs font-semibold text-white bg-amber-600 rounded-xl hover:bg-amber-700 cursor-pointer"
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
                        <button
                          type="button"
                          onClick={() => downloadTicketReceipt(t)}
                          className="inline-flex items-center gap-1.5 px-2.5 py-1 text-[11px] font-medium text-slate-700 bg-slate-100 hover:bg-slate-200 rounded-lg cursor-pointer"
                        >
                          <Download className="w-3 h-3" />
                          <span>Download Receipt</span>
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </section>
          </div>
        )}

        {/* OFFICIAL LOTTERY RESULTS & ALL WINNERS */}
        {tab === 'results' && (() => {
          const selectedDraw =
            resultFilter === 'ALL_WINNERS'
              ? null
              : filteredDraws.find((d) => d.id === expandedResultDrawId) ||
                (isSpecificLotteryFilter ? filteredDraws[0] || null : null);

          return (
            <section className="space-y-5">
              <div
                className={`bg-white border border-slate-200 rounded-2xl space-y-4 ${
                  mobileFramePreview ? 'p-4' : 'p-4 sm:p-5'
                }`}
              >
                <div className="text-center space-y-1">
                  <h2
                    className={`font-display font-bold text-slate-900 ${
                      mobileFramePreview ? 'text-xl' : 'text-xl sm:text-2xl'
                    }`}
                  >
                    Results
                  </h2>
                  <p className="text-xs text-slate-500">
                    Click any lottery card to view its winning numbers and official winner tickets, or filter below.
                  </p>
                </div>

                <div
                  className={
                    mobileFramePreview
                      ? 'flex flex-col gap-2.5 w-full min-w-0 pt-1'
                      : 'flex flex-col sm:flex-row sm:items-center justify-center gap-2.5 w-full min-w-0 pt-1'
                  }
                >
                  <select
                    aria-label="Filter results"
                    value={resultFilter}
                    onChange={(e) => {
                      const val = e.target.value;
                      setResultFilter(val);
                      if (val === 'CARDS' || val === 'ALL_WINNERS') {
                        setExpandedResultDrawId(null);
                      } else {
                        const matchingDraw = draws.find((d) => d.lotteryId === val);
                        setExpandedResultDrawId(matchingDraw ? matchingDraw.id : null);
                      }
                    }}
                    className={`w-full min-w-0 min-h-[44px] px-3 py-2 text-xs border border-slate-300 rounded-xl bg-white text-slate-800 focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                      mobileFramePreview ? '' : 'sm:w-auto sm:min-w-[230px] sm:min-h-[38px]'
                    }`}
                  >
                    <option value="CARDS">Result Cards ({draws.length})</option>
                    <option value="ALL_WINNERS">All Winners ({publicWinners.length})</option>
                    {resultLotteries.length > 0 && (
                      <optgroup label="By Lottery">
                        {resultLotteries.map((lot) => (
                          <option key={lot.lotteryId} value={lot.lotteryId}>
                            {lot.lotteryTitle} ({lot.lotteryCode})
                          </option>
                        ))}
                      </optgroup>
                    )}
                  </select>

                  <div
                    className={`relative w-full min-w-0 ${
                      mobileFramePreview ? '' : 'sm:flex-1 sm:max-w-sm'
                    }`}
                  >
                    <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                    <input
                      type="text"
                      value={winnerSearch}
                      onChange={(e) => setWinnerSearch(e.target.value)}
                      placeholder="Search winner, ticket serial, or draw..."
                      className={`w-full min-w-0 min-h-[44px] pl-9 pr-3 py-2 text-xs border border-slate-300 rounded-xl bg-white text-slate-800 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-amber-500 ${
                        mobileFramePreview ? '' : 'sm:min-h-[38px]'
                      }`}
                    />
                  </div>

                  {(resultFilter !== 'CARDS' ||
                    expandedResultDrawId !== null ||
                    winnerSearch.trim() !== '') && (
                    <button
                      type="button"
                      onClick={() => {
                        setResultFilter('CARDS');
                        setExpandedResultDrawId(null);
                        setWinnerSearch('');
                      }}
                      className={`w-full min-h-[44px] px-3.5 py-2 text-xs font-medium text-slate-700 bg-slate-50 border border-slate-300 rounded-xl hover:bg-slate-100 whitespace-nowrap cursor-pointer ${
                        mobileFramePreview ? '' : 'sm:w-auto sm:min-h-[38px] sm:bg-white'
                      }`}
                    >
                      Reset Filters
                    </button>
                  )}
                </div>
              </div>

              {resultFilter === 'ALL_WINNERS' ? (
                <div className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  {filteredPublicWinners.length === 0 ? (
                    <div className="py-10 text-center text-xs text-slate-500">
                      {publicWinners.length === 0
                        ? 'No official winners have been recorded yet.'
                        : 'No winners match your current lottery or search filter.'}
                    </div>
                  ) : (
                    <>
                      <div
                        className={
                          mobileFramePreview
                            ? 'divide-y divide-slate-200'
                            : 'divide-y divide-slate-200 md:hidden'
                        }
                      >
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
                      {!mobileFramePreview && (
                        <div className="hidden md:block overflow-x-auto">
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
                      )}
                    </>
                  )}
                </div>
              ) : filteredDraws.length === 0 ? (
                <div className="bg-white border border-slate-200 rounded-2xl py-10 text-center text-xs text-slate-500">
                  {draws.length === 0
                    ? 'No official results have been published yet.'
                    : 'No lottery draws match your current filter.'}
                </div>
              ) : selectedDraw ? (
                /* Selected Single Lottery Result & Winners Detail View */
                (() => {
                  const matchedLot = lotteries.find((l) => l.id === selectedDraw.lotteryId);
                  const art = getLotteryArtwork({
                    code: selectedDraw.lotteryCode,
                    title: selectedDraw.lotteryTitle,
                    bannerTheme: matchedLot?.bannerTheme,
                    category: matchedLot?.category,
                    mechanism: matchedLot?.mechanism,
                  });
                  const userMatched = myTickets.filter((t) => t.lotteryId === selectedDraw.lotteryId);
                  const drawWinners = filteredPublicWinners.filter(
                    (w) => w.lotteryId === selectedDraw.lotteryId
                  );

                  return (
                    <div className="space-y-4">
                      <button
                        type="button"
                        onClick={() => {
                          setExpandedResultDrawId(null);
                          setResultFilter('CARDS');
                        }}
                        className="inline-flex items-center gap-2 min-h-[44px] px-4 py-2 text-xs font-semibold text-slate-800 bg-white border border-slate-300 rounded-xl hover:bg-slate-50 cursor-pointer"
                      >
                        <ArrowLeft className="w-4 h-4" />
                        <span>Back to All Result Cards</span>
                      </button>

                      <div className="bg-white border border-amber-300 rounded-2xl overflow-hidden">
                        <div className="relative bg-slate-900 overflow-hidden">
                          <div className="absolute inset-0">
                            <LotteryBannerImage
                              src={art.imageSrc}
                              alt={selectedDraw.lotteryTitle}
                              fallbackGradient={art.fallbackGradient}
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/92 via-slate-950/60 to-slate-950/25" />
                          </div>
                          <div
                            className={`relative z-10 text-white flex justify-end gap-3.5 ${
                              mobileFramePreview
                                ? 'min-h-[190px] p-4 flex-col'
                                : 'min-h-[190px] sm:min-h-[210px] p-4 sm:p-5 flex-col sm:flex-row sm:items-end sm:justify-between'
                            }`}
                          >
                            <div className="min-w-0">
                              <p className="text-xs font-mono text-amber-300 break-words">
                                {selectedDraw.lotteryCode} · Drawn{' '}
                                {new Date(selectedDraw.drawnAtMs).toLocaleString()}
                              </p>
                              <h3 className="font-display text-lg sm:text-xl font-bold mt-0.5 leading-snug">
                                {selectedDraw.lotteryTitle}
                              </h3>
                              <p className="text-xs font-mono text-slate-200 tabular-nums mt-1">
                                {drawWinners.length} winning ticket(s) · Total payout{' '}
                                {formatEtb(selectedDraw.totalPayoutEtb)}
                              </p>
                            </div>
                            <div className="flex flex-wrap gap-2 shrink-0">
                              {selectedDraw.winningPredefinedCode ? (
                                <span className="px-3.5 py-2 bg-amber-500 text-slate-950 font-mono text-xs font-bold rounded-xl">
                                  Winning Code: {selectedDraw.winningPredefinedCode}
                                </span>
                              ) : (
                                selectedDraw.winningNumbers.map((n) => (
                                  <span
                                    key={n}
                                    className="w-9 h-9 sm:w-10 sm:h-10 rounded-full bg-amber-500 text-slate-950 font-mono text-xs sm:text-sm font-bold flex items-center justify-center tabular-nums shadow-sm"
                                  >
                                    {String(n).padStart(2, '0')}
                                  </span>
                                ))
                              )}
                            </div>
                          </div>
                        </div>

                        <div className={mobileFramePreview ? 'p-4 space-y-4' : 'p-4 sm:p-5 space-y-4'}>
                          {userMatched.length > 0 && (
                            <div className="bg-slate-50 border border-slate-200 rounded-xl p-3.5 text-xs space-y-1">
                              <p className="font-semibold text-slate-800">Your Ticket Check:</p>
                              {userMatched.map((ut) => (
                                <p key={ut.id} className="font-mono tabular-nums text-slate-700 break-words">
                                  {ut.serialNumber}: {getTicketWinningStatusLabel(ut)}
                                  {ut.prizeWonEtb > 0 ? ` — ${formatEtb(ut.prizeWonEtb)}` : ''}
                                </p>
                              ))}
                            </div>
                          )}

                          <div className="border border-slate-200 rounded-xl overflow-hidden">
                            <div className="px-4 py-2.5 bg-slate-50 border-b border-slate-200 flex items-center justify-between gap-2 text-xs">
                              <span className="font-semibold text-slate-800 min-w-0 truncate">
                                Official Winning Tickets — {selectedDraw.lotteryTitle}
                              </span>
                              <span className="font-mono text-slate-500 tabular-nums shrink-0">
                                {drawWinners.length} ticket(s)
                              </span>
                            </div>

                            {drawWinners.length === 0 ? (
                              <div className="px-4 py-6 text-center text-xs text-slate-500">
                                {selectedDraw.winnerCount === 0
                                  ? 'No winning tickets matched in this draw.'
                                  : winnerSearch.trim()
                                  ? 'No winning tickets in this lottery match your search.'
                                  : 'Winner list is syncing from official draw records...'}
                              </div>
                            ) : (
                              <>
                                <div
                                  className={
                                    mobileFramePreview
                                      ? 'divide-y divide-slate-100'
                                      : 'divide-y divide-slate-100 md:hidden'
                                  }
                                >
                                  {drawWinners.map((w) => (
                                    <div
                                      key={w.id}
                                      className="p-3.5 flex items-center justify-between gap-2 text-xs"
                                    >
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
                                            : w.numbers
                                                .map((n) => String(n).padStart(2, '0'))
                                                .join(' · ')}
                                        </p>
                                      </div>
                                      <div className="text-right shrink-0 space-y-0.5">
                                        <p className="font-mono font-bold text-emerald-700 tabular-nums">
                                          {formatEtb(w.prizeAmountEtb)}
                                        </p>
                                        <p
                                          className={`text-[11px] font-semibold ${
                                            w.payoutStatus === 'PAID'
                                              ? 'text-emerald-700'
                                              : 'text-amber-700'
                                          }`}
                                        >
                                          {w.payoutStatus === 'PAID' ? 'Paid' : 'Pending'}
                                        </p>
                                      </div>
                                    </div>
                                  ))}
                                </div>
                                {!mobileFramePreview && (
                                  <div className="hidden md:block overflow-x-auto">
                                    <table className="w-full text-left border-collapse text-xs">
                                      <thead>
                                        <tr className="border-b border-slate-200 text-slate-500">
                                          <th className="py-2.5 px-4 font-medium">Winner</th>
                                          <th className="py-2.5 px-4 font-medium">Ticket Serial</th>
                                          <th className="py-2.5 px-4 font-medium">Numbers / Code</th>
                                          <th className="py-2.5 px-4 font-medium">Prize Tier</th>
                                          <th className="py-2.5 px-4 font-medium text-right">Prize</th>
                                          <th className="py-2.5 px-4 font-medium text-right">Payout</th>
                                        </tr>
                                      </thead>
                                      <tbody className="divide-y divide-slate-100">
                                        {drawWinners.map((w) => (
                                          <tr key={w.id} className="hover:bg-slate-50/70">
                                            <td className="py-2.5 px-4 font-semibold text-slate-900">
                                              {w.winnerName}
                                            </td>
                                            <td className="py-2.5 px-4 font-mono text-slate-700">
                                              {w.ticketSerial}
                                            </td>
                                            <td className="py-2.5 px-4 font-mono text-slate-700 tabular-nums">
                                              {w.predefinedTicketCode
                                                ? w.predefinedTicketCode
                                                : w.numbers
                                                    .map((n) => String(n).padStart(2, '0'))
                                                    .join(' · ')}
                                            </td>
                                            <td className="py-2.5 px-4 text-slate-700">
                                              {w.prizeCategory}
                                            </td>
                                            <td className="py-2.5 px-4 text-right font-mono font-bold text-emerald-700 tabular-nums">
                                              {formatEtb(w.prizeAmountEtb)}
                                            </td>
                                            <td className="py-2.5 px-4 text-right">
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
                              </>
                            )}
                          </div>
                        </div>
                      </div>
                    </div>
                  );
                })()
              ) : (
                /* Lottery Results Cards Grid (Inspired by Reference Layout) */
                <div
                  className={`grid gap-5 ${
                    mobileFramePreview ? 'grid-cols-1' : 'grid-cols-1 sm:grid-cols-2 lg:grid-cols-3'
                  }`}
                >
                  {filteredDraws.map((d) => {
                    const matchedLot = lotteries.find((l) => l.id === d.lotteryId);
                    const art = getLotteryArtwork({
                      code: d.lotteryCode,
                      title: d.lotteryTitle,
                      bannerTheme: matchedLot?.bannerTheme,
                      category: matchedLot?.category,
                      mechanism: matchedLot?.mechanism,
                    });
                    const drawWinners = filteredPublicWinners.filter(
                      (w) => w.lotteryId === d.lotteryId
                    );

                    return (
                      <article
                        key={d.id}
                        className="group bg-white border border-amber-300 rounded-2xl p-4 flex flex-col justify-between gap-3.5 hover:border-amber-500 hover:shadow-md transition-all"
                      >
                        <div className="space-y-3">
                          <div>
                            <h3 className="font-display text-base font-bold text-slate-900 leading-snug">
                              {d.lotteryTitle}
                            </h3>
                            <p className="text-xs font-mono text-slate-500 mt-0.5 tabular-nums">
                              {d.lotteryCode} · {new Date(d.drawnAtMs).toLocaleDateString()} ·{' '}
                              {drawWinners.length} winner(s)
                            </p>
                          </div>

                          <button
                            type="button"
                            onClick={() => {
                              setExpandedResultDrawId(d.id);
                              setResultFilter(d.lotteryId);
                            }}
                            className="block w-full text-left relative aspect-[16/9] rounded-xl overflow-hidden bg-slate-900 cursor-pointer"
                          >
                            <LotteryBannerImage
                              src={art.imageSrc}
                              alt={d.lotteryTitle}
                              fallbackGradient={art.fallbackGradient}
                              className="group-hover:scale-[1.03] transition-transform duration-500"
                            />
                            <div className="absolute inset-0 bg-gradient-to-t from-slate-950/90 via-slate-950/20 to-transparent" />
                            <div className="absolute inset-x-0 bottom-0 p-3 flex items-center justify-between gap-2 text-white">
                              <span className="font-mono text-xs font-semibold tabular-nums truncate">
                                {d.winningPredefinedCode
                                  ? `Code: ${d.winningPredefinedCode}`
                                  : d.winningNumbers
                                      .map((n) => String(n).padStart(2, '0'))
                                      .join(' · ')}
                              </span>
                              <span className="font-mono text-xs font-bold text-amber-300 tabular-nums shrink-0">
                                {formatEtb(d.totalPayoutEtb)}
                              </span>
                            </div>
                          </button>
                        </div>

                        <button
                          type="button"
                          onClick={() => {
                            setExpandedResultDrawId(d.id);
                            setResultFilter(d.lotteryId);
                          }}
                          className="w-full min-h-[44px] py-2.5 px-4 text-xs font-semibold text-white bg-amber-600 hover:bg-amber-700 rounded-xl transition-colors cursor-pointer"
                        >
                          Click here to view the results
                        </button>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          );
        })()}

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

        {/* PROFILE & ACCOUNT */}
        {tab === 'profile' && (() => {
          const displayName = publicProfile?.displayName || 'DLS Member';
          const initials = displayName
            .split(' ')
            .filter(Boolean)
            .slice(0, 2)
            .map((part) => part[0]?.toUpperCase() || '')
            .join('') || 'DL';
          const kycStatusText =
            privateProfile?.kycStatus === 'VERIFIED'
              ? 'ID Verified'
              : privateProfile?.kycStatus === 'PENDING'
              ? 'Verification Pending'
              : 'ID Not Verified';

          return (
            <div className="space-y-5">
              {/* Clear Account Profile Summary */}
              <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
                <div className="flex items-center gap-3.5">
                  <div className="w-12 h-12 rounded-full bg-blue-700 text-white font-display text-base font-bold flex items-center justify-center shrink-0">
                    {initials}
                  </div>
                  <div className="min-w-0">
                    <h2 className="font-display text-base font-bold text-slate-900 truncate">
                      {displayName}
                    </h2>
                    <p className="text-xs text-slate-500 truncate">
                      {privateProfile?.email || 'Registered Customer'}
                    </p>
                    <p className="text-xs text-slate-600 font-mono mt-0.5">
                      {formatEthiopianPhoneDisplay(privateProfile?.phone || 'UNSET')} ·{' '}
                      <span
                        className={
                          privateProfile?.kycStatus === 'VERIFIED'
                            ? 'text-emerald-700 font-semibold'
                            : 'text-amber-700 font-medium'
                        }
                      >
                        {kycStatusText}
                      </span>
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-3 pt-3 border-t border-slate-100 text-xs">
                  <div>
                    <p className="text-slate-500">Wallet Balance</p>
                    <p className="font-mono text-base font-bold text-slate-900 tabular-nums mt-0.5">
                      {formatEtb(privateProfile?.walletBalanceEtb ?? 0)}
                    </p>
                  </div>
                  <div>
                    <p className="text-slate-500">Active Tickets &amp; Claims</p>
                    <p className="font-mono text-base font-bold text-slate-900 tabular-nums mt-0.5">
                      {activeTicketCount} · {openClaimsCount} claim(s)
                    </p>
                  </div>
                </div>
              </section>

              {/* Clear Account Shortcuts (Mobile & Tablet) */}
              <section
                className={`bg-white border border-slate-200 rounded-2xl overflow-hidden ${
                  mobileFramePreview ? 'block' : 'md:hidden'
                }`}
              >
                <div className="px-4 py-3 border-b border-slate-100">
                  <h3 className="text-xs font-semibold text-slate-700">Account Services</h3>
                </div>
                <div className="divide-y divide-slate-100">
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
                            ? `${openClaimsCount} claim(s) waiting for details`
                            : 'Submit claims and check payouts'}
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
                          Ticket purchases &amp; prize payouts
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>

                  <button
                    type="button"
                    onClick={() => setTab('notifications')}
                    className="w-full px-4 min-h-[56px] flex items-center justify-between gap-3 text-left hover:bg-slate-50 cursor-pointer"
                  >
                    <div className="flex items-center gap-3 min-w-0">
                      <div className="w-9 h-9 rounded-full bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                        <Bell className="w-4 h-4" />
                      </div>
                      <div className="min-w-0">
                        <p className="text-xs font-semibold text-slate-900">Alerts &amp; SMS Log</p>
                        <p className="text-[11px] text-slate-500 truncate">
                          {unreadNotifications > 0
                            ? `${unreadNotifications} unread notification(s)`
                            : 'All alerts caught up'}
                        </p>
                      </div>
                    </div>
                    <ChevronRight className="w-4 h-4 text-slate-400 shrink-0" />
                  </button>
                </div>
              </section>

              <WalletKycView
                uid={userId}
                privateProfile={privateProfile}
                transactions={transactions.filter((tx) => tx.ownerId === userId)}
                isAdmin={publicProfile?.role === 'ADMIN'}
                mobileFramePreview={mobileFramePreview}
              />
            </div>
          );
        })()}
        </div>
      </div>

      {/* Mobile Bottom Tab Bar (Thumb-Zone Ergonomics) */}
      <nav
        className={`${
          mobileFramePreview
            ? 'grid grid-cols-5 bg-white/95 backdrop-blur-md border-t border-slate-200 h-16 sticky bottom-0 z-30 rounded-b-[2rem]'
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
