/**
 * Phase 0 Security Verification Suite for DLS (Digital Lottery System)
 * Verifies the "Dirty Dozen" adversarial payloads against firestore.rules expectations.
 */

export interface DirtyDozenTestCase {
  id: string;
  title: string;
  collection: string;
  operation: 'get' | 'list' | 'create' | 'update' | 'delete';
  payload: Record<string, unknown>;
  expectedOutcome: 'PERMISSION_DENIED';
  enforcedByRule: string;
}

export const DIRTY_DOZEN_CASES: DirtyDozenTestCase[] = [
  {
    id: 'DD-01',
    title: 'Self-Role Escalation',
    collection: '/users/attacker_uid',
    operation: 'create',
    payload: { uid: 'attacker_uid', displayName: 'Eve', role: 'ADMIN' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "incoming().role == 'PLAYER' || isAdmin()",
  },
  {
    id: 'DD-02',
    title: 'Shadow Field Injection',
    collection: '/tickets/t_shadow',
    operation: 'create',
    payload: { serialNumber: 'DLS-1001', isWinnerOverride: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidTicket() keys().hasOnly(...)',
  },
  {
    id: 'DD-03',
    title: 'Path ID Poisoning',
    collection: `/tickets/${'a'.repeat(200)}`,
    operation: 'create',
    payload: { serialNumber: 'DLS-1002' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isValidId(ticketId) <= 128 chars regex guard',
  },
  {
    id: 'DD-04',
    title: 'PII Cross-Read',
    collection: '/users/victim_uid/private/info',
    operation: 'get',
    payload: { requesterUid: 'attacker_uid' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isOwner(userId) || isAdmin()',
  },
  {
    id: 'DD-05',
    title: 'Unscoped Query Scraping',
    collection: '/tickets',
    operation: 'list',
    payload: { queryWithoutOwnerFilter: true },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'allow list: resource.data.ownerId == request.auth.uid || isAdmin()',
  },
  {
    id: 'DD-06',
    title: 'Ticket Outcome Forgery',
    collection: '/tickets/t_forge',
    operation: 'create',
    payload: { status: 'WON', prizeWonEtb: 1000000, matchedCount: 6 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "incoming().status == 'ACTIVE' && incoming().matchedCount == 0 && incoming().prizeWonEtb == 0",
  },
  {
    id: 'DD-07',
    title: 'Orphaned Ticket Creation',
    collection: '/tickets/t_orphan',
    operation: 'create',
    payload: { lotteryId: 'non_existent_lottery' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'exists(/databases/$(database)/documents/lotteries/$(incoming().lotteryId))',
  },
  {
    id: 'DD-08',
    title: 'Closed Lottery Purchase',
    collection: '/tickets/t_closed',
    operation: 'create',
    payload: { lotteryId: 'already_drawn_lottery' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: "get(.../lotteries/...).data.status == 'OPEN'",
  },
  {
    id: 'DD-09',
    title: 'Wallet Balance Tampering',
    collection: '/users/attacker_uid/private/info',
    operation: 'update',
    payload: { walletBalanceEtb: 9999999 },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().walletBalanceEtb <= existing().walletBalanceEtb',
  },
  {
    id: 'DD-10',
    title: 'Draw Record Forgery',
    collection: '/draws/d_forge',
    operation: 'create',
    payload: { winningNumbers: [1, 2, 3, 4, 5, 6] },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'allow create: isAdmin()',
  },
  {
    id: 'DD-11',
    title: 'Timestamp Spoofing',
    collection: '/tickets/t_time',
    operation: 'create',
    payload: { createdAt: '2020-01-01T00:00:00Z' },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'incoming().createdAt == request.time',
  },
  {
    id: 'DD-12',
    title: 'Unverified Email Admin Spoof',
    collection: '/lotteries/l_spoof',
    operation: 'create',
    payload: { email: 'edennigusie346@gmail.com', email_verified: false },
    expectedOutcome: 'PERMISSION_DENIED',
    enforcedByRule: 'isVerifiedUser() requires request.auth.token.email_verified == true',
  },
];
