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
}

export function WalletKycView({
  uid,
  privateProfile,
  transactions,
  isAdmin,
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
          ? 'Phone & KYC profile verified.'
          : 'KYC submitted for operator verification.',
      });
    } catch (err) {
      setKycMsg({
        type: 'error',
        text: err instanceof Error ? err.message : 'Unable to save KYC details.',
      });
    } finally {
      setSavingKyc(false);
    }
  };

  return (
    <div className="space-y-8">
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-6">
        {/* Wallet & Chapa / Telebirr Top-Up */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs text-slate-500">Available DLS Wallet</p>
              <p className="font-mono text-2xl font-bold text-slate-900 tabular-nums mt-1">
                {formatEtb(privateProfile?.walletBalanceEtb ?? 0)}
              </p>
            </div>
            <Wallet className="w-5 h-5 text-blue-700" />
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
                    className="w-full px-3 py-2 text-sm font-mono tabular-nums border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  />
                </div>
                <div>
                  <label className="block text-xs font-medium text-slate-700 mb-1">
                    Gateway Channel
                  </label>
                  <select
                    value={channel}
                    onChange={(e) => setChannel(e.target.value as TransactionChannel)}
                    className="w-full px-3 py-2 text-sm bg-white border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                  >
                    <option value="CHAPA">Chapa</option>
                    <option value="TELEBIRR">Telebirr</option>
                    <option value="CBE_BIRR">CBE Birr</option>
                  </select>
                </div>
              </div>

              <div>
                <label className="block text-xs font-medium text-slate-700 mb-1">
                  Account Phone (+251)
                </label>
                <input
                  type="tel"
                  required
                  value={topUpPhone}
                  onChange={(e) => setTopUpPhone(e.target.value)}
                  className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
                />
              </div>

              {topUpMsg && (
                <p
                  className={`text-xs px-3 py-2 rounded-lg border ${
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
                className="px-4 py-2 text-xs font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
              >
                {toppingUp ? 'Processing Deposit...' : 'Credit Wallet via Gateway'}
              </button>
            </form>
          ) : (
            <p className="text-xs text-slate-600">
              Use Chapa, Telebirr, or CBE Birr directly at ticket checkout, or request an operator deposit to fund your wallet.
            </p>
          )}
        </section>

        {/* Ethiopian Phone & KYC Verification */}
        <section className="bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-start justify-between border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs text-slate-500">KYC &amp; Phone Verification</p>
              <div className="flex items-center gap-2 mt-1">
                <span className="text-sm font-semibold text-slate-900">
                  {privateProfile?.kycStatus || 'UNVERIFIED'}
                </span>
                {privateProfile?.kycStatus === 'VERIFIED' && (
                  <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                )}
              </div>
              <p className="text-xs text-slate-500 font-mono mt-0.5">
                {formatEthiopianPhoneDisplay(privateProfile?.phone || 'UNSET')}
              </p>
            </div>
            <ShieldCheck className="w-5 h-5 text-emerald-600" />
          </div>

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
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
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
                className="w-full px-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
              />
            </div>

            {kycMsg && (
              <p
                className={`text-xs px-3 py-2 rounded-lg border ${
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
              className="px-4 py-2 text-xs font-semibold text-slate-900 bg-slate-100 border border-slate-300 rounded-lg hover:bg-slate-200 disabled:opacity-60 cursor-pointer"
            >
              {savingKyc ? 'Saving...' : 'Update Phone & KYC'}
            </button>
          </form>
        </section>
      </div>

      {/* Financial Transactions Ledger */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex items-center justify-between">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Payment &amp; Payout Ledger
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Chapa, Telebirr, CBE Birr, and DLS Treasury payout records.
            </p>
          </div>
          <span className="font-mono text-xs text-slate-500 tabular-nums">
            {transactions.length} entries
          </span>
        </div>

        {transactions.length === 0 ? (
          <div className="py-10 text-center text-sm text-slate-500">
            No payment transactions recorded yet.
          </div>
        ) : (
          <div className="overflow-x-auto">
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
                      {tx.type.replace('_', ' ')}
                    </td>
                    <td className="py-2.5 px-4 text-slate-600 whitespace-nowrap">
                      {tx.channel.replace('_', ' ')}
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
      </section>
    </div>
  );
}
