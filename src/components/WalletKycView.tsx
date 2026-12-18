import { useState } from 'react';
import { CheckCircle2, ShieldCheck, Wallet } from 'lucide-react';
import { formatEtb, formatEthiopianPhoneDisplay } from '../lib/phone';
import { topUpUserWallet, updateKycAndPhone } from '../services/dlsService';
import { TransactionChannel, TransactionRecord, UserPrivate } from '../types/dls';

interface WalletKycViewProps {
  uid: string;
  privateProfile: UserPrivate | null;
  transactions: TransactionRecord[];
  isAdmin: boolean;
  mobileFramePreview?: boolean;
}

export function WalletKycView({
  uid,
  privateProfile,
  transactions,
  isAdmin,
  mobileFramePreview = false,
}: WalletKycViewProps) {
  const [topUpAmount, setTopUpAmount] = useState('500');
  const [channel, setChannel] = useState<TransactionChannel>('CHAPA');
  const [topUpPhone, setTopUpPhone] = useState(
    privateProfile?.phone && privateProfile.phone !== 'UNSET'
      ? privateProfile.phone
      : '0911234567'
  );
  const [toppingUp, setToppingUp] = useState(false);
  const [topUpMsg, setTopUpMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const [kycPhone, setKycPhone] = useState(
    privateProfile?.phone && privateProfile.phone !== 'UNSET'
      ? privateProfile.phone
      : '0911234567'
  );
  const [kycIdNumber, setKycIdNumber] = useState(privateProfile?.kycIdNumber || '');
  const [savingKyc, setSavingKyc] = useState(false);
  const [kycMsg, setKycMsg] = useState<{ type: 'success' | 'error'; text: string } | null>(
    null
  );

  const kycStatusLabel =
    privateProfile?.kycStatus === 'VERIFIED'
      ? 'Verified'
      : privateProfile?.kycStatus === 'PENDING'
      ? 'Pending Review'
      : 'Verification Needed';

  const handleTopUp = async (e: React.FormEvent) => {
    e.preventDefault();
    setTopUpMsg(null);
    setToppingUp(true);
    try {
      const ref = await topUpUserWallet({
        uid,
        amountEtb: Number(topUpAmount),
        channel,
        rawPhone: topUpPhone,
      });
      setTopUpMsg({
        type: 'success',
        text: `Deposited ${formatEtb(Number(topUpAmount))} via ${channel} (${ref}).`,
      });
    } catch (err) {
      setTopUpMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Wallet top-up failed.',
      });
    } finally {
      setToppingUp(false);
    }
  };

  const handleSaveKyc = async (e: React.FormEvent) => {
    e.preventDefault();
    setKycMsg(null);
    setSavingKyc(true);
    try {
      await updateKycAndPhone({
        uid,
        rawPhone: kycPhone,
        kycIdNumber,
        isAdmin,
      });
      setKycMsg({
        type: 'success',
        text: isAdmin
          ? 'Phone & ID verification updated.'
          : 'Submitted for operator verification.',
      });
    } catch (err) {
      setKycMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save verification details.',
      });
    } finally {
      setSavingKyc(false);
    }
  };

  return (
    <div className="space-y-5">
      <div
        className={`grid gap-5 ${
          mobileFramePreview ? 'grid-cols-1' : 'grid-cols-1 lg:grid-cols-2'
        }`}
      >
        {/* My Wallet Card */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs font-medium text-slate-500">My DLS Wallet Balance</p>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {formatEtb(privateProfile?.walletBalanceEtb ?? 0)}
              </p>
            </div>
            <div className="w-10 h-10 rounded-full bg-blue-50 text-blue-700 flex items-center justify-center shrink-0">
              <Wallet className="w-5 h-5" />
            </div>
          </div>

          {isAdmin ? (
            <form onSubmit={handleTopUp} className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Deposit Amount (ETB)
                  </label>
                  <input
                    type="number"
                    min={10}
                    max={1000000}
                    required
                    value={topUpAmount}
                    onChange={(e) => setTopUpAmount(e.target.value)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Payment Channel
                  </label>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as TransactionChannel)}
                    className="w-full min-h-[44px] px-3 py-2 text-sm bg-white border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="CHAPA">Chapa</option>
                    <option value="TELEBIRR">Telebirr</option>
                    <option value="CBE_BIRR">CBE Birr</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Account Phone Number
                </label>
                <input
                  type="tel"
                  required
                  value={topUpPhone}
                  onChange={(e) => setTopUpPhone(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {topUpMsg && (
                <p
                  className={`text-xs px-3 py-2.5 rounded-xl border ${
                    topUpMsg.type === 'success'
                      ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                      : 'bg-red-50 border-red-200 text-red-700'
                  }`}
                >
                  {topUpMsg.text}
                </p>
              )}

              <button
                type="submit"
                disabled={toppingUp}
                className="w-full min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-xl hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {toppingUp ? 'Processing Deposit...' : 'Add Funds to Wallet'}
              </button>
            </form>
          ) : (
            <div className="space-y-2 text-xs text-slate-600 leading-relaxed">
              <p>
                Pay directly at ticket checkout using Chapa, Telebirr, CBE Birr, or Manual Bank transfer, or use your DLS wallet balance for instant confirmation.
              </p>
              <p className="text-slate-500">
                Verified prize payouts can also be settled directly to your Telebirr or bank account.
              </p>
            </div>
          )}
        </section>

        {/* Phone & Identity Verification Card */}
        <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-4">
          <div className="flex items-start justify-between border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs font-medium text-slate-500">Phone &amp; ID Verification</p>
              <div className="flex items-center gap-1.5 mt-1">
                <span
                  className={`text-sm font-semibold ${
                    privateProfile?.kycStatus === 'VERIFIED'
                      ? 'text-emerald-700'
                      : privateProfile?.kycStatus === 'PENDING'
                      ? 'text-amber-700'
                      : 'text-slate-900'
                  }`}
                >
                  {kycStatusLabel}
                </span>
                {privateProfile?.kycStatus === 'VERIFIED' && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                )}
              </div>
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                {formatEthiopianPhoneDisplay(privateProfile?.phone || 'UNSET')}
              </p>
            </div>
            <div className="w-10 h-10 rounded-full bg-emerald-50 text-emerald-700 flex items-center justify-center shrink-0">
              <ShieldCheck className="w-5 h-5" />
            </div>
          </div>

          <p className="text-xs text-slate-500">
            Used for SMS ticket delivery and fast identity checks when you win a prize.
          </p>

          <form onSubmit={handleSaveKyc} className="space-y-4">
            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                Ethiopian Mobile Number
              </label>
              <input
                type="tel"
                required
                value={kycPhone}
                onChange={(e) => setKycPhone(e.target.value)}
                placeholder="0911234567"
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            <div>
              <label className="block text-xs font-medium text-slate-700 mb-1">
                National ID / Kebele ID Number
              </label>
              <input
                type="text"
                required
                value={kycIdNumber}
                onChange={(e) => setKycIdNumber(e.target.value)}
                placeholder="FIN-8829-1042"
                className="w-full min-h-[44px] px-3 py-2 text-sm font-mono border border-slate-300 rounded-xl focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {kycMsg && (
              <p
                className={`text-xs px-3 py-2.5 rounded-xl border ${
                  kycMsg.type === 'success'
                    ? 'bg-emerald-50 border-emerald-200 text-emerald-800'
                    : 'bg-red-50 border-red-200 text-red-700'
                }`}
              >
                {kycMsg.text}
              </p>
            )}

            <button
              type="submit"
              disabled={savingKyc}
              className="w-full min-h-[44px] px-4 py-2 text-xs font-semibold text-white bg-slate-900 rounded-xl hover:bg-slate-800 disabled:opacity-60 cursor-pointer"
            >
              {savingKyc ? 'Saving...' : 'Save Verification Details'}
            </button>
          </form>
        </section>
      </div>

      {/* Recent Account Transactions */}
      <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
        <div className="px-5 py-4 border-b border-slate-200 flex items-center justify-between gap-2">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Recent Account Activity
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Wallet deposits, ticket payments, and prize payouts.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums shrink-0">
            {transactions.length} total
          </span>
        </div>

        {transactions.length === 0 ? (
          <div className="py-10 text-center text-xs text-slate-500">
            No payment transactions recorded yet.
          </div>
        ) : (
          <>
            {/* Mobile Stacked Transaction List (No Horizontal Scroll) */}
            <div className={mobileFramePreview ? 'divide-y divide-slate-100' : 'divide-y divide-slate-100 md:hidden'}>
              {transactions.map((tx) => (
                <div key={tx.id} className="p-4 flex items-center justify-between gap-3 text-xs">
                  <div className="min-w-0 space-y-0.5">
                    <p className="font-mono font-semibold text-slate-900 truncate">{tx.txRef}</p>
                    <p className="text-slate-600 truncate">
                      {tx.type.replace(/_/g, ' ')} · {tx.channel.replace(/_/g, ' ')}
                    </p>
                    <p className="text-[11px] font-mono text-slate-500 tabular-nums">
                      {formatEthiopianPhoneDisplay(tx.phone)}
                    </p>
                  </div>
                  <div className="text-right shrink-0 space-y-0.5">
                    <p className="font-mono font-bold text-slate-900 tabular-nums">
                      {formatEtb(tx.amountEtb)}
                    </p>
                    <p
                      className={`text-[11px] font-semibold ${
                        tx.status === 'PAID'
                          ? 'text-emerald-700'
                          : tx.status === 'PENDING'
                          ? 'text-amber-700'
                          : 'text-red-700'
                      }`}
                    >
                      {tx.status}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            {/* Desktop Ledger Table */}
            {!mobileFramePreview && (
              <div className="hidden md:block overflow-x-auto">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-slate-200 bg-slate-50 text-xs font-medium text-slate-600">
                      <th className="py-2.5 px-4">Reference</th>
                      <th className="py-2.5 px-4">Type</th>
                      <th className="py-2.5 px-4">Channel</th>
                      <th className="py-2.5 px-4">Phone</th>
                      <th className="py-2.5 px-4">Status</th>
                      <th className="py-2.5 px-4 text-right">Amount</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100 text-xs">
                    {transactions.map((tx) => (
                      <tr key={tx.id} className="hover:bg-slate-50">
                        <td className="py-2.5 px-4 font-mono font-medium text-slate-900 whitespace-nowrap">
                          {tx.txRef}
                        </td>
                        <td className="py-2.5 px-4 text-slate-700 whitespace-nowrap">
                          {tx.type.replace(/_/g, ' ')}
                        </td>
                        <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                          {tx.channel.replace(/_/g, ' ')}
                        </td>
                        <td className="py-2.5 px-4 font-mono tabular-nums text-slate-600 whitespace-nowrap">
                          {formatEthiopianPhoneDisplay(tx.phone)}
                        </td>
                        <td className="py-2.5 px-4 whitespace-nowrap">
                          <span
                            className={`font-medium ${
                              tx.status === 'PAID'
                                ? 'text-emerald-700'
                                : tx.status === 'PENDING'
                                ? 'text-amber-700'
                                : 'text-red-700'
                            }`}
                          >
                            {tx.status}
                          </span>
                        </td>
                        <td className="py-2.5 px-4 text-right font-mono font-semibold tabular-nums text-slate-900 whitespace-nowrap">
                          {formatEtb(tx.amountEtb)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </>
        )}
      </section>
    </div>
  );
}
