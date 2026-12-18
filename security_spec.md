# DLS Lottery Security Specification (Phase 0 TDD)

## 1. Data Invariants
1. **Identity Integrity**: Users can only create `users/{userId}` with `role == 'PLAYER'` and cannot self-escalate to `ADMIN` or `AGENT`.
2. **PII Isolation**: Phone numbers, email addresses, KYC IDs, and wallet balances live in `users/{userId}/private/info` and are strictly readable/writable only by the owner (`request.auth.uid == userId`) or a verified Admin.
3. **Lottery Integrity**: Only verified Admins can create or delete lotteries or finalize winning numbers (`status == 'DRAWN'`). Once a lottery reaches `status == 'DRAWN'` or `'CANCELLED'`, its `winningNumbers` and outcome fields are locked against non-admin modification.
4. **Ticket Sale Atomicity & Bounds**: Tickets can only be created for an existing `OPEN` lottery (`exists(/databases/$(database)/documents/lotteries/$(incoming().lotteryId))`), must have `status == 'ACTIVE'`, `prizeWonEtb == 0`, `matchedCount == 0`, `ownerId == request.auth.uid`, valid Ethiopian phone (`^251[79][0-9]{8}$`), and bounded `numbers` list (`size() >= 1 && size() <= 10`). Non-admin buyers cannot forge `WON` or `CLAIMED` status or inflate `prizeWonEtb`.
5. **Immutable Draw Audit**: `draws/{drawId}` records are Admin-only creations and immutable once written (`allow update, delete: if false`).
6. **Temporal Integrity**: All `createdAt` and `updatedAt` timestamps must match `request.time`.

## 2. The "Dirty Dozen" Adversarial Payloads (Must Return PERMISSION_DENIED)
1. **Self-Role Escalation**: Player creates `/users/{uid}` with `role: "ADMIN"`.
2. **Shadow Field Injection**: Player creates `/tickets/{ticketId}` with extra ghost field `isWinnerOverride: true`.
3. **Path ID Poisoning**: User attempts to write `/tickets/` with a 200-char junk ID or invalid characters `../admin`.
4. **PII Cross-Read**: User A tries `get(/users/{userB}/private/info)` to scrape User B's phone and KYC ID.
5. **Query Scraping (`allow list`)**: User A executes `list` on `/tickets` without filtering `ownerId == userA.uid`.
6. **Ticket Outcome Forgery**: User creates a ticket with `status: "WON"` and `prizeWonEtb: 1000000`.
7. **Orphaned Ticket**: User creates a ticket pointing to a non-existent `lotteryId: "fake_lottery_999"`.
8. **Closed Lottery Purchase**: User tries to create a ticket on a lottery whose `status` is `"DRAWN"`.
9. **Wallet Balance Tampering**: User updates `users/{uid}/private/info` directly to set `walletBalanceEtb: 9999999` without valid action or attempts negative amount transaction.
10. **Draw Record Tampering**: Non-admin attempts to create or update `/draws/{drawId}` to forge winning numbers.
11. **Timestamp Spoofing**: Client submits `createdAt` from the past (`2020-01-01`) instead of `serverTimestamp()` (`request.time`).
12. **Unverified Email Admin Spoof**: Token has admin email string but `email_verified: false`.
