import { useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signOut, User } from 'firebase/auth';
import {
  collection,
  doc,
  limit,
  onSnapshot,
  query,
  where,
} from 'firebase/firestore';
import {
  Award,
  Bell,
  CreditCard,
  FileCheck2,
  LayoutDashboard,
  LogOut,
  Menu,
  Monitor,
  Plus,
  ShieldAlert,
  Smartphone,
  Ticket as TicketIcon,
  Trophy,
  Users,
  X,
} from 'lucide-react';
import { AdminManagementViews, AdminSection } from './components/AdminManagementViews';
import { CreateLotteryModal } from './components/CreateLotteryModal';
import { CustomerPortal } from './components/CustomerPortal';
import { DrawRevealBanner } from './components/DrawRevealBanner';
import { SignInGate } from './components/SignInGate';
import {
  auth,
  BOOTSTRAPPED_ADMIN_EMAIL,
  db,
  handleFirestoreError,
  OperationType,
  testConnection,
} from './lib/firebase';
import { formatEtb } from './lib/phone';
import {
  backfillPublicWinners,
  ensureUserProfile,
  executeLotteryDraw,
  isLegacyLotteryRaw,
  isLegacyTicketRaw,
  migrateLegacyRecords,
  normalizeLotteryDoc,
  normalizeTicketDoc,
  seedInitialDlsCatalog,
  updateLotteryStatus,
} from './services/dlsService';
import {
  AuditLog,
  DrawRecord,
  Lottery,
  NotificationRecord,
  PaymentSubmission,
  PublicWinner,
  Ticket,
  TransactionRecord,
  UserPrivate,
  UserPublic,
  WinnerClaim,
} from './types/dls';

type InterfaceMode = 'admin' | 'customer_web' | 'customer_mobile';

const ADMIN_NAV_ITEMS: { id: AdminSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: 'dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { id: 'lotteries', label: 'All Lotteries', icon: Trophy },
  { id: 'tickets', label: 'Ticket Management', icon: TicketIcon },
  { id: 'customers', label: 'Customer Management', icon: Users },
  { id: 'payments', label: 'Payment Management', icon: CreditCard },
  { id: 'draws', label: 'Draw Management', icon: Award },
  { id: 'winners', label: 'Winner Management', icon: FileCheck2 },
  { id: 'notifications', label: 'Notifications', icon: Bell },
  { id: 'audit', label: 'Audit Logs', icon: ShieldAlert },
];

export default function App() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [publicProfile, setPublicProfile] = useState<UserPublic | null>(null);
  const [privateProfile, setPrivateProfile] = useState<UserPrivate | null>(null);

  const [lotteries, setLotteries] = useState<Lottery[]>([]);
  const [tickets, setTickets] = useState<Ticket[]>([]);
  const [customers, setCustomers] = useState<UserPublic[]>([]);
  const [payments, setPayments] = useState<PaymentSubmission[]>([]);
  const [draws, setDraws] = useState<DrawRecord[]>([]);
  const [winnerClaims, setWinnerClaims] = useState<WinnerClaim[]>([]);
  const [publicWinners, setPublicWinners] = useState<PublicWinner[]>([]);
  const [publicWinnersLoaded, setPublicWinnersLoaded] = useState(false);
  const [notifications, setNotifications] = useState<NotificationRecord[]>([]);
  const [transactions, setTransactions] = useState<TransactionRecord[]>([]);
  const [auditLogs, setAuditLogs] = useState<AuditLog[]>([]);
  const [loadingData, setLoadingData] = useState(true);

  const [interfaceMode, setInterfaceMode] = useState<InterfaceMode>('customer_web');
  const [adminSection, setAdminSection] = useState<AdminSection>('dashboard');
  const [mobileNavOpen, setMobileNavOpen] = useState(false);
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [latestRevealDraw, setLatestRevealDraw] = useState<DrawRecord | null>(null);
  const [seeding, setSeeding] = useState(false);
  const [actionError, setActionError] = useState<string | null>(null);
  const [nowMs, setNowMs] = useState(() => Date.now());

  const drawingInProgressRef = useRef<Set<string>>(new Set());
  const lifecycleInProgressRef = useRef<Set<string>>(new Set());
  const migratedDocsRef = useRef<Set<string>>(new Set());
  const backfilledWinnerIdsRef = useRef<Set<string>>(new Set());
  const initializedModeForUidRef = useRef<string | null>(null);

  const isAdmin = useMemo(() => {
    if (!user) return false;
    return (
      (Boolean(user.emailVerified) &&
        user.email?.toLowerCase() === BOOTSTRAPPED_ADMIN_EMAIL) ||
      publicProfile?.role === 'ADMIN'
    );
  }, [user, publicProfile]);

  const operatorName = useMemo(() => {
    const candidate = publicProfile?.displayName || user?.displayName || user?.email?.split('@')[0] || 'DLS Operator';
    return candidate.trim() || 'DLS Operator';
  }, [publicProfile, user]);

  // 1. Startup connection validation
  useEffect(() => {
    testConnection();
  }, []);

  // 2. Auth Readiness Gate
  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (firebaseUser) => {
      setUser(firebaseUser);
      if (firebaseUser) {
        try {
          const { publicProfile: pub, privateProfile: priv } =
            await ensureUserProfile(firebaseUser);
          setPublicProfile(pub);
          setPrivateProfile(priv);
        } catch (err) {
          setActionError(
            err instanceof Error ? err.message : 'Unable to load user profile.'
          );
        }
      } else {
        initializedModeForUidRef.current = null;
        backfilledWinnerIdsRef.current.clear();
        setPublicProfile(null);
        setPrivateProfile(null);
        setLotteries([]);
        setTickets([]);
        setCustomers([]);
        setPayments([]);
        setDraws([]);
        setWinnerClaims([]);
        setPublicWinners([]);
        setPublicWinnersLoaded(false);
        setNotifications([]);
        setTransactions([]);
        setAuditLogs([]);
        setInterfaceMode('customer_web');
      }
      setAuthReady(true);
    });
    return unsub;
  }, []);

  // Default Admins into Admin Dashboard once per login session; enforce customer view for non-admins
  useEffect(() => {
    if (!user || !authReady) return;
    if (!isAdmin) {
      if (interfaceMode === 'admin') {
        setInterfaceMode('customer_web');
      }
      return;
    }
    if (initializedModeForUidRef.current !== user.uid) {
      initializedModeForUidRef.current = user.uid;
      setInterfaceMode('admin');
    }
  }, [user, authReady, isAdmin, interfaceMode]);

  // 3. Live 1s countdown tick
  useEffect(() => {
    const timer = setInterval(() => {
      setNowMs(Date.now());
    }, 1000);
    return () => clearInterval(timer);
  }, []);

  // 4. Scoped Firestore subscriptions (only after authReady && user)
  useEffect(() => {
    if (!authReady || !user) return;
    setLoadingData(true);

    const uid = user.uid;

    const privUnsub = onSnapshot(
      doc(db, 'users', uid, 'private', 'info'),
      (snap) => {
        if (snap.exists()) {
          setPrivateProfile(snap.data() as UserPrivate);
        }
      },
      (err) => handleFirestoreError(err, OperationType.GET, `users/${uid}/private/info`)
    );

    const lotteriesQuery = query(
      collection(db, 'lotteries'),
      where('status', 'in', [
        'DRAFT',
        'UPCOMING',
        'ACTIVE',
        'OPEN',
        'CLOSED',
        'DRAWN',
        'COMPLETED',
        'CANCELLED',
      ]),
      limit(60)
    );
    const lotteriesUnsub = onSnapshot(
      lotteriesQuery,
      (snap) => {
        if (isAdmin) {
          const legacyLotteries: Array<{ id: string; raw: Record<string, unknown> }> = [];
          for (const d of snap.docs) {
            const raw = d.data() as Record<string, unknown>;
            const key = `lot:${d.id}`;
            if (isLegacyLotteryRaw(raw) && !migratedDocsRef.current.has(key)) {
              migratedDocsRef.current.add(key);
              legacyLotteries.push({ id: d.id, raw });
            }
          }
          if (legacyLotteries.length > 0) {
            migrateLegacyRecords(legacyLotteries, []).catch(() => {});
          }
        }
        const items = snap.docs
          .map((d) => normalizeLotteryDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => a.drawDateMs - b.drawDateMs);
        setLotteries(items);
        setLoadingData(false);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'lotteries')
    );

    const ticketsQuery = isAdmin
      ? query(collection(db, 'tickets'), limit(250))
      : query(collection(db, 'tickets'), where('ownerId', '==', uid), limit(200));
    const ticketsUnsub = onSnapshot(
      ticketsQuery,
      (snap) => {
        if (isAdmin) {
          const legacyTickets: Array<{ id: string; raw: Record<string, unknown> }> = [];
          for (const d of snap.docs) {
            const raw = d.data() as Record<string, unknown>;
            const key = `tkt:${d.id}`;
            if (isLegacyTicketRaw(raw) && !migratedDocsRef.current.has(key)) {
              migratedDocsRef.current.add(key);
              legacyTickets.push({ id: d.id, raw });
            }
          }
          if (legacyTickets.length > 0) {
            migrateLegacyRecords([], legacyTickets).catch(() => {});
          }
        }
        const items = snap.docs
          .map((d) => normalizeTicketDoc(d.id, d.data() as Record<string, unknown>))
          .sort((a, b) => b.purchasedAtMs - a.purchasedAtMs);
        setTickets(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'tickets')
    );

    const drawsQuery = query(
      collection(db, 'draws'),
      where('triggerMode', 'in', ['AUTO_SCHEDULED', 'MANUAL_OPERATOR']),
      limit(60)
    );
    const drawsUnsub = onSnapshot(
      drawsQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<DrawRecord, 'id'>) }))
          .sort((a, b) => b.drawnAtMs - a.drawnAtMs);
        setDraws(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'draws')
    );

    const paymentsQuery = isAdmin
      ? query(collection(db, 'payments'), limit(200))
      : query(collection(db, 'payments'), where('ownerId', '==', uid), limit(100));
    const paymentsUnsub = onSnapshot(
      paymentsQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PaymentSubmission, 'id'>) }))
          .sort((a, b) => b.submittedAtMs - a.submittedAtMs);
        setPayments(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'payments')
    );

    const claimsQuery = isAdmin
      ? query(collection(db, 'winnerClaims'), limit(200))
      : query(collection(db, 'winnerClaims'), where('ownerId', '==', uid), limit(100));
    const claimsUnsub = onSnapshot(
      claimsQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<WinnerClaim, 'id'>) }))
          .sort((a, b) => b.wonAtMs - a.wonAtMs);
        setWinnerClaims(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'winnerClaims')
    );

    const publicWinnersQuery = query(
      collection(db, 'publicWinners'),
      where('prizeAmountEtb', '>', 0),
      limit(200)
    );
    const publicWinnersUnsub = onSnapshot(
      publicWinnersQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<PublicWinner, 'id'>) }))
          .sort((a, b) => b.wonAtMs - a.wonAtMs || b.prizeAmountEtb - a.prizeAmountEtb);
        setPublicWinners(items);
        setPublicWinnersLoaded(true);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'publicWinners')
    );

    const notifQuery = isAdmin
      ? query(collection(db, 'notifications'), limit(200))
      : query(collection(db, 'notifications'), where('recipientUid', '==', uid), limit(100));
    const notifUnsub = onSnapshot(
      notifQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => ({ id: d.id, ...(d.data() as Omit<NotificationRecord, 'id'>) }))
          .sort((a, b) => b.createdAtMs - a.createdAtMs);
        setNotifications(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'notifications')
    );

    const txQuery = isAdmin
      ? query(collection(db, 'transactions'), limit(200))
      : query(collection(db, 'transactions'), where('ownerId', '==', uid), limit(100));
    const txUnsub = onSnapshot(
      txQuery,
      (snap) => {
        const items = snap.docs
          .map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TransactionRecord, 'id'>),
          }))
          .sort((a, b) => (b.createdAtMs || 0) - (a.createdAtMs || 0));
        setTransactions(items);
      },
      (err) => handleFirestoreError(err, OperationType.LIST, 'transactions')
    );

    let usersUnsub: (() => void) | undefined;
    let auditUnsub: (() => void) | undefined;

    if (isAdmin) {
      usersUnsub = onSnapshot(
        query(collection(db, 'users'), limit(100)),
        (snap) => {
          setCustomers(snap.docs.map((d) => d.data() as UserPublic));
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'users')
      );

      auditUnsub = onSnapshot(
        query(collection(db, 'auditLogs'), limit(150)),
        (snap) => {
          const items = snap.docs
            .map((d) => ({ id: d.id, ...(d.data() as Omit<AuditLog, 'id'>) }))
            .sort((a, b) => b.timestampMs - a.timestampMs);
          setAuditLogs(items);
        },
        (err) => handleFirestoreError(err, OperationType.LIST, 'auditLogs')
      );
    }

    return () => {
      privUnsub();
      lotteriesUnsub();
      ticketsUnsub();
      drawsUnsub();
      paymentsUnsub();
      claimsUnsub();
      publicWinnersUnsub();
      notifUnsub();
      txUnsub();
      if (usersUnsub) usersUnsub();
      if (auditUnsub) auditUnsub();
    };
  }, [authReady, user, isAdmin]);

  // Backfill sanitized publicWinners records for historical draws when Admin is online
  useEffect(() => {
    if (!authReady || !user || !isAdmin || !publicWinnersLoaded || winnerClaims.length === 0) {
      return;
    }
    const existingIds = new Set(publicWinners.map((w) => w.ticketId));
    const missing = winnerClaims.filter(
      (c) => !existingIds.has(c.ticketId) && !backfilledWinnerIdsRef.current.has(c.ticketId)
    );
    if (missing.length === 0) return;

    for (const c of missing) {
      backfilledWinnerIdsRef.current.add(c.ticketId);
    }
    backfillPublicWinners(missing, lotteries, tickets, existingIds).catch(() => {});
  }, [
    authReady,
    user,
    isAdmin,
    publicWinnersLoaded,
    winnerClaims,
    publicWinners,
    lotteries,
    tickets,
  ]);

  // 5. Automated Lifecycle Transitions & Winning Number Draw Scheduler (§2.4 & §5)
  useEffect(() => {
    if (!authReady || !user || !isAdmin) return;

    // Auto-activate UPCOMING lotteries whose start date has arrived
    const toActivate = lotteries.filter(
      (lot) =>
        lot.status === 'UPCOMING' &&
        nowMs >= lot.startDateMs &&
        nowMs < lot.closingDateMs &&
        !lifecycleInProgressRef.current.has(lot.id)
    );
    for (const lot of toActivate) {
      lifecycleInProgressRef.current.add(lot.id);
      updateLotteryStatus(lot, 'ACTIVE', user.uid, operatorName)
        .catch(() => {})
        .finally(() => lifecycleInProgressRef.current.delete(lot.id));
    }

    // Auto-close non-autoDraw ACTIVE lotteries whose closing date has passed
    const toClose = lotteries.filter(
      (lot) =>
        lot.status === 'ACTIVE' &&
        !lot.autoDraw &&
        nowMs >= lot.closingDateMs &&
        !lifecycleInProgressRef.current.has(lot.id)
    );
    for (const lot of toClose) {
      lifecycleInProgressRef.current.add(lot.id);
      updateLotteryStatus(lot, 'CLOSED', user.uid, operatorName)
        .catch(() => {})
        .finally(() => lifecycleInProgressRef.current.delete(lot.id));
    }

    // Auto-draw ACTIVE or CLOSED lotteries configured with autoDraw when draw time arrives
    const dueLotteries = lotteries.filter(
      (lot) =>
        (lot.status === 'ACTIVE' || lot.status === 'CLOSED') &&
        lot.autoDraw &&
        nowMs >= lot.drawDateMs &&
        !drawingInProgressRef.current.has(lot.id)
    );

    for (const lot of dueLotteries) {
      drawingInProgressRef.current.add(lot.id);
      executeLotteryDraw(lot, 'AUTO_SCHEDULED', user.uid, operatorName)
        .then((record) => {
          setLatestRevealDraw(record);
        })
        .catch((err) => {
          setActionError(
            err instanceof Error ? err.message : 'Automated draw failed.'
          );
        })
        .finally(() => {
          drawingInProgressRef.current.delete(lot.id);
        });
    }
  }, [authReady, user, isAdmin, lotteries, nowMs, operatorName]);

  const handleSeedCatalog = async () => {
    if (!user || !isAdmin) return;
    setActionError(null);
    setSeeding(true);
    try {
      await seedInitialDlsCatalog(user.uid, operatorName);
    } catch (err) {
      setActionError(err instanceof Error ? err.message : 'Unable to seed sample data.');
    } finally {
      setSeeding(false);
    }
  };

  if (!authReady) {
    return (
      <div className="min-h-screen bg-slate-50 flex items-center justify-center">
        <p className="text-sm text-slate-500">Initializing DLS workspace...</p>
      </div>
    );
  }

  if (!user) {
    return <SignInGate />;
  }

  const effectiveMode: InterfaceMode = isAdmin
    ? interfaceMode
    : interfaceMode === 'customer_mobile'
    ? 'customer_mobile'
    : 'customer_web';

  const currentAdminLabel =
    ADMIN_NAV_ITEMS.find((n) => n.id === adminSection)?.label || 'Dashboard';

  const headerTitle =
    effectiveMode === 'admin'
      ? currentAdminLabel
      : effectiveMode === 'customer_mobile'
      ? 'Customer Mobile App'
      : 'Customer Web App';

  return (
    <div className="min-h-screen bg-slate-50 flex">
      {/* Admin Desktop Sidebar */}
      {effectiveMode === 'admin' && isAdmin && (
        <aside className="hidden lg:flex lg:w-64 lg:flex-col lg:fixed lg:inset-y-0 bg-white border-r border-slate-200">
          <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200">
            <span className="font-display text-lg font-bold tracking-tight text-slate-900">
              DLS Admin
            </span>
            <span className="font-mono text-[11px] font-semibold text-blue-700">
              INTERNAL
            </span>
          </div>

          <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
            {ADMIN_NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = adminSection === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setAdminSection(item.id)}
                  className={`w-full flex items-center gap-3 px-3 py-2 text-xs font-medium rounded-lg transition-colors cursor-pointer whitespace-nowrap ${
                    active
                      ? 'bg-blue-50 text-blue-800'
                      : 'text-slate-600 hover:bg-slate-100 hover:text-slate-900'
                  }`}
                >
                  <Icon className="w-4 h-4 shrink-0" />
                  <span>{item.label}</span>
                </button>
              );
            })}
          </nav>

          <div className="p-4 border-t border-slate-200 space-y-3">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-slate-900 truncate">
                {operatorName}
              </p>
              <p className="text-[11px] text-slate-500">
                Operator Admin ·{' '}
                <span className="font-mono tabular-nums">
                  {formatEtb(privateProfile?.walletBalanceEtb ?? 0)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={() => signOut(auth)}
              className="w-full inline-flex items-center justify-center gap-2 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 transition-colors cursor-pointer"
            >
              <LogOut className="w-3.5 h-3.5" />
              <span>Sign Out</span>
            </button>
          </div>
        </aside>
      )}

      {/* Admin Mobile Drawer */}
      {effectiveMode === 'admin' && isAdmin && mobileNavOpen && (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div
            className="fixed inset-0 bg-slate-900/40"
            onClick={() => setMobileNavOpen(false)}
          />
          <aside className="relative w-64 bg-white h-full border-r border-slate-200 flex flex-col z-10">
            <div className="h-14 px-5 flex items-center justify-between border-b border-slate-200">
              <span className="font-display text-lg font-bold text-slate-900">DLS Admin</span>
              <button
                type="button"
                onClick={() => setMobileNavOpen(false)}
                className="p-1.5 text-slate-500"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <nav className="flex-1 p-3 space-y-1 overflow-y-auto">
              {ADMIN_NAV_ITEMS.map((item) => {
                const Icon = item.icon;
                const active = adminSection === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setAdminSection(item.id);
                      setMobileNavOpen(false);
                    }}
                    className={`w-full flex items-center gap-3 px-3 py-2 text-xs font-medium rounded-lg ${
                      active ? 'bg-blue-50 text-blue-800' : 'text-slate-600'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span>{item.label}</span>
                  </button>
                );
              })}
            </nav>
            <div className="p-4 border-t border-slate-200">
              <button
                type="button"
                onClick={() => signOut(auth)}
                className="w-full inline-flex items-center justify-center gap-2 px-3 py-2 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span>Sign Out</span>
              </button>
            </div>
          </aside>
        </div>
      )}

      {/* Main Content Area */}
      <div
        className={`flex-1 flex flex-col min-w-0 ${
          effectiveMode === 'admin' && isAdmin ? 'lg:pl-64' : ''
        }`}
      >
        {/* Top Workspace Bar */}
        <header className="h-14 bg-white border-b border-slate-200 px-4 sm:px-6 flex items-center justify-between gap-3 sticky top-0 z-30">
          <div className="flex items-center gap-3 min-w-0">
            {effectiveMode === 'admin' && isAdmin && (
              <button
                type="button"
                onClick={() => setMobileNavOpen(true)}
                className="lg:hidden p-1.5 text-slate-600 hover:text-slate-900 rounded-lg"
                aria-label="Open navigation"
              >
                <Menu className="w-5 h-5" />
              </button>
            )}
            <div className="flex items-center gap-2 text-sm truncate">
              <span className="font-display font-bold text-slate-900">
                {effectiveMode === 'admin' ? 'DLS Operations' : 'DLS'}
              </span>
              <span className="text-slate-400">/</span>
              <span className="font-medium text-slate-700 truncate">{headerTitle}</span>
            </div>
          </div>

          <div className="flex items-center gap-2 sm:gap-3 shrink-0">
            {/* Interface Switcher */}
            <div className="flex items-center gap-1 p-1 bg-slate-100 border border-slate-200 rounded-lg text-xs">
              {isAdmin && (
                <button
                  type="button"
                  onClick={() => setInterfaceMode('admin')}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                    effectiveMode === 'admin'
                      ? 'bg-white text-slate-900 shadow-sm'
                      : 'text-slate-600 hover:text-slate-900'
                  }`}
                >
                  <LayoutDashboard className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Admin Dashboard</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setInterfaceMode('customer_web')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  effectiveMode === 'customer_web'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Monitor className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Customer Web</span>
              </button>
              <button
                type="button"
                onClick={() => setInterfaceMode('customer_mobile')}
                className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md font-medium cursor-pointer transition-colors ${
                  effectiveMode === 'customer_mobile'
                    ? 'bg-white text-slate-900 shadow-sm'
                    : 'text-slate-600 hover:text-slate-900'
                }`}
              >
                <Smartphone className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Mobile View</span>
              </button>
            </div>

            {effectiveMode === 'admin' && isAdmin ? (
              <button
                type="button"
                onClick={() => setShowCreateModal(true)}
                className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 transition-colors whitespace-nowrap shrink-0 cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Create Lottery</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => signOut(auth)}
                title="Sign Out"
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium text-slate-700 bg-slate-100 rounded-lg hover:bg-slate-200 cursor-pointer"
              >
                <LogOut className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">Sign Out</span>
              </button>
            )}
          </div>
        </header>

        <main
          className={`flex-1 w-full mx-auto ${
            effectiveMode === 'customer_web'
              ? ''
              : effectiveMode === 'customer_mobile'
              ? 'max-w-7xl p-2 sm:p-4 space-y-6'
              : 'max-w-7xl p-4 sm:p-6 space-y-6'
          }`}
        >
          {(actionError || latestRevealDraw) && (
            <div
              className={
                effectiveMode === 'customer_web'
                  ? 'max-w-7xl mx-auto px-4 sm:px-6 pt-4 space-y-4'
                  : 'space-y-4'
              }
            >
              {actionError && (
                <div className="bg-red-50 border border-red-200 text-red-700 text-xs px-4 py-3 rounded-lg flex items-center justify-between gap-4">
                  <span>{actionError}</span>
                  <button
                    type="button"
                    onClick={() => setActionError(null)}
                    className="text-red-700 font-medium underline cursor-pointer"
                  >
                    Dismiss
                  </button>
                </div>
              )}

              {latestRevealDraw && (
                <DrawRevealBanner
                  draw={latestRevealDraw}
                  onDismiss={() => setLatestRevealDraw(null)}
                />
              )}
            </div>
          )}

          {loadingData ? (
            <div
              className={
                effectiveMode === 'customer_web'
                  ? 'max-w-7xl mx-auto px-4 sm:px-6 py-6 space-y-4'
                  : 'space-y-4'
              }
            >
              {[1, 2, 3].map((row) => (
                <div
                  key={row}
                  className="h-24 bg-white border border-slate-200 rounded-xl animate-pulse"
                />
              ))}
            </div>
          ) : effectiveMode === 'admin' && isAdmin ? (
            <AdminManagementViews
              section={adminSection}
              adminUid={user.uid}
              adminName={operatorName}
              lotteries={lotteries}
              tickets={tickets}
              customers={customers}
              payments={payments}
              draws={draws}
              winnerClaims={winnerClaims}
              publicWinners={publicWinners}
              notifications={notifications}
              transactions={transactions}
              auditLogs={auditLogs}
              nowMs={nowMs}
              onOpenCreateModal={() => setShowCreateModal(true)}
              onSeedCatalog={handleSeedCatalog}
              seeding={seeding}
              onDrawExecuted={(record) => setLatestRevealDraw(record)}
            />
          ) : (
            <CustomerPortal
              userId={user.uid}
              isAdmin={isAdmin}
              publicProfile={publicProfile}
              privateProfile={privateProfile}
              lotteries={lotteries}
              tickets={tickets}
              draws={draws}
              claims={winnerClaims}
              publicWinners={publicWinners}
              notifications={notifications}
              transactions={transactions}
              nowMs={nowMs}
              mobileFramePreview={effectiveMode === 'customer_mobile'}
            />
          )}
        </main>
      </div>

      {showCreateModal && isAdmin && (
        <CreateLotteryModal
          operatorUid={user.uid}
          operatorName={operatorName}
          onClose={() => setShowCreateModal(false)}
          onCreated={() => setAdminSection('lotteries')}
        />
      )}
    </div>
  );
}
