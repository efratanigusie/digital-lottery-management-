import { useMemo, useState } from 'react';
import { CheckCircle2, ChevronDown, Search } from 'lucide-react';
import { formatEtb } from '../lib/phone';
import { DrawRecord, PublicWinner, Ticket } from '../types/dls';

interface DrawsAuditViewProps {
  draws: DrawRecord[];
  tickets: Ticket[];
  publicWinners?: PublicWinner[];
}

export function DrawsAuditView({ draws, tickets, publicWinners = [] }: DrawsAuditViewProps) {
  const [serialLookup, setSerialLookup] = useState('');
  const [selectedLotteryId, setSelectedLotteryId] = useState<string>('ALL');
  const [expandedDrawId, setExpandedDrawId] = useState<string | null>(null);

  const matchedTicket = useMemo(() => {
    const clean = serialLookup.trim().toUpperCase();
    if (!clean) return null;
    return tickets.find((t) => t.serialNumber.toUpperCase() === clean) || 'NOT_FOUND';
  }, [serialLookup, tickets]);

  const drawLotteries = useMemo(() => {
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
    return Array.from(map.values());
  }, [draws]);

  const filteredDraws = useMemo(() => {
    if (selectedLotteryId === 'ALL') return draws;
    return draws.filter((d) => d.lotteryId === selectedLotteryId);
  }, [draws, selectedLotteryId]);

  return (
    <div className="space-y-8">
      {/* Ticket Serial Verification Bar */}
      <section className="bg-white border border-slate-200 rounded-xl p-6">
        <h2 className="font-display text-base font-semibold text-slate-900">
          Official Ticket Verification
        </h2>
        <p className="text-xs text-slate-500 mt-0.5">
          Look up any serialized ticket (e.g. DLS-EXP1-8421) to inspect draw match and payout status.
        </p>

        <div className="mt-4 flex flex-col sm:flex-row gap-3 max-w-xl">
          <div className="relative flex-1">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={serialLookup}
              onChange={(e) => setSerialLookup(e.target.value.toUpperCase())}
              placeholder="Enter ticket serial (DLS-...)"
              className="w-full pl-9 pr-3 py-2 text-sm font-mono border border-slate-300 rounded-lg focus:outline-none focus:ring-2 focus:ring-blue-600"
            />
          </div>
        </div>

        {matchedTicket === 'NOT_FOUND' && (
          <p className="mt-3 text-xs text-red-600">
            No ticket found with serial <span className="font-mono">{serialLookup}</span>.
          </p>
        )}

        {matchedTicket && matchedTicket !== 'NOT_FOUND' && (
          <div className="mt-4 pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-4 gap-4 text-xs">
            <div>
              <p className="text-slate-500">Ticket &amp; Draw</p>
              <p className="font-mono font-semibold text-slate-900 mt-0.5">
                {matchedTicket.serialNumber}
              </p>
              <p className="text-slate-600">{matchedTicket.lotteryTitle}</p>
            </div>
            <div>
              <p className="text-slate-500">Picked Numbers</p>
              <p className="font-mono font-semibold text-slate-900 mt-0.5 tabular-nums">
                {matchedTicket.numbers.map((n) => String(n).padStart(2, '0')).join(' · ')}
              </p>
            </div>
            <div>
              <p className="text-slate-500">Verification Status</p>
              <p className="font-semibold text-slate-900 mt-0.5">
                {matchedTicket.status} · {matchedTicket.matchedCount} matched
              </p>
            </div>
            <div>
              <p className="text-slate-500">Prize Entitlement</p>
              <p className="font-mono font-semibold text-emerald-700 mt-0.5 tabular-nums">
                {matchedTicket.prizeWonEtb > 0
                  ? formatEtb(matchedTicket.prizeWonEtb)
                  : '0 ETB'}
              </p>
            </div>
          </div>
        )}
      </section>

      {/* Immutable Draw Audit Records */}
      <section className="bg-white border border-slate-200 rounded-xl overflow-hidden">
        <div className="px-6 py-4 border-b border-slate-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-base font-semibold text-slate-900">
              Completed Draw Audit Log
            </h2>
            <p className="text-xs text-slate-500 mt-0.5">
              Click a lottery draw or use the filter to inspect its winning tickets.
            </p>
          </div>
          <div className="flex items-center gap-3">
            <select
              aria-label="Filter draws by lottery"
              value={selectedLotteryId}
              onChange={(e) => {
                const val = e.target.value;
                setSelectedLotteryId(val);
                if (val === 'ALL') {
                  setExpandedDrawId(null);
                } else {
                  const found = draws.find((d) => d.lotteryId === val);
                  setExpandedDrawId(found ? found.id : null);
                }
              }}
              className="px-3 py-1.5 text-xs border border-slate-300 rounded-lg bg-white text-slate-800"
            >
              <option value="ALL">All Lotteries ({draws.length})</option>
              {drawLotteries.map((lot) => (
                <option key={lot.lotteryId} value={lot.lotteryId}>
                  {lot.lotteryTitle} ({lot.lotteryCode})
                </option>
              ))}
            </select>
            <span className="font-mono text-xs text-slate-500 tabular-nums whitespace-nowrap">
              {filteredDraws.length} draw(s)
            </span>
          </div>
        </div>

        {filteredDraws.length === 0 ? (
          <div className="py-12 text-center text-sm text-slate-500">
            No draws have been executed yet. Wait for a scheduled countdown or run a draw from Overview.
          </div>
        ) : (
          <div className="divide-y divide-slate-200">
            {filteredDraws.map((draw) => {
              const drawWinners = publicWinners.filter((w) => w.lotteryId === draw.lotteryId);
              const isExpanded =
                selectedLotteryId !== 'ALL' || expandedDrawId === draw.id;
              return (
                <div key={draw.id} className="p-6 space-y-4">
                  <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-6">
                    <div className="space-y-1.5">
                      <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
                        <span className="font-mono font-semibold text-slate-900">
                          {draw.lotteryCode}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="inline-flex items-center gap-1 text-emerald-700 font-medium">
                          <CheckCircle2 className="w-3.5 h-3.5" />
                          {draw.triggerMode === 'AUTO_SCHEDULED'
                            ? 'Auto-Scheduled Draw'
                            : 'Manual Operator Draw'}
                        </span>
                        <span aria-hidden="true">·</span>
                        <span className="tabular-nums">
                          {new Date(draw.drawnAtMs).toLocaleString()}
                        </span>
                      </div>

                      <h3 className="font-display text-base font-semibold text-slate-900">
                        {draw.lotteryTitle}
                      </h3>

                      <p className="text-xs text-slate-600 tabular-nums">
                        Tickets evaluated: {draw.totalTicketsEvaluated} · Winners:{' '}
                        {draw.winnerCount} · Gross sales: {formatEtb(draw.totalRevenueEtb)} ·
                        Payouts: {formatEtb(draw.totalPayoutEtb)}
                      </p>

                      <p className="font-mono text-[11px] text-slate-400 break-all">
                        SHA-256: {draw.verificationHash}
                      </p>
                    </div>

                    <div className="flex flex-col lg:items-end gap-3 shrink-0">
                      <div className="flex flex-wrap items-center gap-2">
                        {draw.winningPredefinedCode ? (
                          <span className="px-3 py-1.5 bg-slate-900 text-white font-mono text-xs font-bold rounded-lg">
                            Winning Code: {draw.winningPredefinedCode}
                          </span>
                        ) : (
                          draw.winningNumbers.map((num) => (
                            <div
                              key={`${draw.id}-${num}`}
                              className="w-10 h-10 rounded-full bg-slate-900 text-white font-mono text-sm font-bold flex items-center justify-center tabular-nums"
                            >
                              {String(num).padStart(2, '0')}
                            </div>
                          ))
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          if (selectedLotteryId !== 'ALL') {
                            setSelectedLotteryId('ALL');
                            setExpandedDrawId(null);
                          } else {
                            setExpandedDrawId(isExpanded ? null : draw.id);
                          }
                        }}
                        className={`inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-semibold rounded-lg border cursor-pointer ${
                          isExpanded
                            ? 'bg-slate-900 text-white border-slate-900'
                            : 'bg-slate-50 text-slate-800 border-slate-300 hover:bg-slate-100'
                        }`}
                      >
                        <span>
                          {isExpanded
                            ? 'Hide Winning Tickets'
                            : `View Winning Tickets (${drawWinners.length})`}
                        </span>
                        <ChevronDown
                          className={`w-3.5 h-3.5 transition-transform ${
                            isExpanded ? 'rotate-180' : ''
                          }`}
                        />
                      </button>
                    </div>
                  </div>

                  {isExpanded && (
                    <div className="border border-slate-200 rounded-lg overflow-hidden">
                      <div className="px-4 py-2 bg-slate-50 border-b border-slate-200 flex items-center justify-between text-xs">
                        <span className="font-semibold text-slate-800">
                          Draw Winners List — {draw.lotteryTitle}
                        </span>
                        <span className="font-mono text-slate-500 tabular-nums">
                          {drawWinners.length} winner(s)
                        </span>
                      </div>
                      {drawWinners.length === 0 ? (
                        <div className="px-4 py-3 text-xs text-slate-500">
                          {draw.winnerCount === 0
                            ? 'No winning tickets matched in this draw.'
                            : 'Winner records syncing...'}
                        </div>
                      ) : (
                        <div className="overflow-x-auto">
                          <table className="w-full text-left border-collapse text-xs">
                            <thead>
                              <tr className="border-b border-slate-200 text-slate-500">
                                <th className="py-2 px-4 font-medium">Winner</th>
                                <th className="py-2 px-4 font-medium">Ticket Serial</th>
                                <th className="py-2 px-4 font-medium">Numbers / Code</th>
                                <th className="py-2 px-4 font-medium">Prize Tier</th>
                                <th className="py-2 px-4 font-medium text-right">Prize</th>
                                <th className="py-2 px-4 font-medium text-right">Payout</th>
                              </tr>
                            </thead>
                            <tbody className="divide-y divide-slate-100">
                              {drawWinners.map((w) => (
                                <tr key={w.id}>
                                  <td className="py-2 px-4 font-semibold text-slate-900">
                                    {w.winnerName}
                                  </td>
                                  <td className="py-2 px-4 font-mono text-slate-700">
                                    {w.ticketSerial}
                                  </td>
                                  <td className="py-2 px-4 font-mono text-slate-700 tabular-nums">
                                    {w.predefinedTicketCode
                                      ? w.predefinedTicketCode
                                      : w.numbers.map((n) => String(n).padStart(2, '0')).join(' · ')}
                                  </td>
                                  <td className="py-2 px-4 text-slate-700">{w.prizeCategory}</td>
                                  <td className="py-2 px-4 text-right font-mono font-bold text-emerald-700 tabular-nums">
                                    {formatEtb(w.prizeAmountEtb)}
                                  </td>
                                  <td className="py-2 px-4 text-right">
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
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
