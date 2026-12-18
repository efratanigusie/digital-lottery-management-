import { motion } from 'motion/react';
import { CheckCircle2, X } from 'lucide-react';
import { DrawRecord } from '../types/dls';
import { formatEtb } from '../lib/phone';

interface DrawRevealBannerProps {
  draw: DrawRecord;
  onDismiss: () => void;
}

export function DrawRevealBanner({ draw, onDismiss }: DrawRevealBannerProps) {
  return (
    <motion.div
      initial={{ opacity: 0, y: -8 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ duration: 0.2, ease: [0.16, 1, 0.3, 1] }}
      className="bg-slate-900 text-white rounded-xl border border-slate-800 p-5"
    >
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-5">
        <div className="space-y-1.5">
          <div className="flex items-center gap-2 text-xs font-medium text-emerald-400">
            <CheckCircle2 className="w-4 h-4" />
            <span>
              {draw.triggerMode === 'AUTO_SCHEDULED'
                ? 'Automated Draw Executed'
                : 'Operator Draw Executed'}
            </span>
            <span aria-hidden="true">·</span>
            <span className="font-mono text-slate-300">{draw.lotteryCode}</span>
          </div>
          <h3 className="font-display text-lg font-semibold text-white">
            {draw.lotteryTitle} — Official Winning Numbers
          </h3>
          <p className="text-xs text-slate-300 tabular-nums">
            Evaluated {draw.totalTicketsEvaluated} active tickets · {draw.winnerCount}{' '}
            winner(s) · Total payout {formatEtb(draw.totalPayoutEtb)}
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {draw.winningNumbers.map((num, idx) => (
            <motion.div
              key={`${draw.id}-${num}`}
              initial={{ opacity: 0, scale: 0.85 }}
              animate={{ opacity: 1, scale: 1 }}
              transition={{
                delay: idx * 0.08,
                duration: 0.2,
                ease: [0.16, 1, 0.3, 1],
              }}
              className="w-11 h-11 rounded-full bg-white text-slate-900 font-mono text-base font-bold flex items-center justify-center tabular-nums shadow-sm"
            >
              {String(num).padStart(2, '0')}
            </motion.div>
          ))}
          <button
            type="button"
            onClick={onDismiss}
            className="ml-2 p-2 text-slate-400 hover:text-white rounded-lg cursor-pointer"
            aria-label="Dismiss draw result banner"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      <div className="mt-4 pt-3 border-t border-slate-800 flex flex-wrap items-center justify-between gap-2 text-xs text-slate-400">
        <span className="font-mono truncate max-w-xl">
          SHA-256: {draw.verificationHash}
        </span>
        <span className="tabular-nums">
          {new Date(draw.drawnAtMs).toLocaleString()}
        </span>
      </div>
    </motion.div>
  );
}
