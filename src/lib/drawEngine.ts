import { Lottery, Ticket } from '../types/dls';

/**
 * Generates `pickCount` unique, sorted winning numbers in [1, maxNumber]
 * using Web Crypto API uniform rejection sampling (zero modulo bias).
 */
export function generateCryptographicNumbers(pickCount: number, maxNumber: number): number[] {
  if (pickCount < 1 || pickCount > maxNumber) {
    throw new Error(`Invalid draw bounds: pick=${pickCount}, max=${maxNumber}`);
  }
  const selected = new Set<number>();
  const range = maxNumber;
  const maxValidByte = Math.floor(256 / range) * range;
  const buffer = new Uint8Array(16);

  while (selected.size < pickCount) {
    window.crypto.getRandomValues(buffer);
    for (let i = 0; i < buffer.length && selected.size < pickCount; i++) {
      if (buffer[i] < maxValidByte) {
        selected.add((buffer[i] % range) + 1);
      }
    }
  }

  return Array.from(selected).sort((a, b) => a - b);
}

export function generatePredefinedPool(prefix: string, startNum: number, count: number): string[] {
  const cleanPrefix = prefix.trim().toUpperCase().replace(/[^A-Z0-9]/g, '') || 'TKT';
  const pool: string[] = [];
  for (let i = 0; i < count; i++) {
    pool.push(`${cleanPrefix}-${String(startNum + i).padStart(4, '0')}`);
  }
  return pool;
}

export function pickRandomPredefinedCode(pool: string[]): string {
  if (pool.length === 0) {
    throw new Error('No predefined tickets available in pool.');
  }
  const bytes = new Uint32Array(1);
  window.crypto.getRandomValues(bytes);
  return pool[bytes[0] % pool.length];
}

export async function computeDrawVerificationHash(payload: {
  lotteryId: string;
  winningNumbers: number[];
  winningPredefinedCode?: string;
  drawnAtMs: number;
  totalTicketsEvaluated: number;
}): Promise<string> {
  const canonical = `${payload.lotteryId}|${payload.winningNumbers.join(',')}|${payload.winningPredefinedCode || ''}|${payload.drawnAtMs}|${payload.totalTicketsEvaluated}`;
  if (window.crypto?.subtle) {
    const encoded = new TextEncoder().encode(canonical);
    const digest = await window.crypto.subtle.digest('SHA-256', encoded);
    return Array.from(new Uint8Array(digest))
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  }
  let hash = 2166136261;
  for (let i = 0; i < canonical.length; i++) {
    hash ^= canonical.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fnv1a-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export interface PrizeTierBreakdown {
  matched: number;
  label: string;
  payoutEtb: number;
}

export function getPrizeTiersForLottery(
  lottery: Pick<Lottery, 'mechanism' | 'pickCount' | 'prizeAmountEtb' | 'ticketPriceEtb'>
): PrizeTierBreakdown[] {
  const { mechanism, pickCount, prizeAmountEtb, ticketPriceEtb } = lottery;

  if (mechanism === 'PREDEFINED_TICKETS') {
    return [
      {
        matched: 1,
        label: 'Exact Predefined Ticket Match (Grand Prize)',
        payoutEtb: prizeAmountEtb,
      },
    ];
  }

  const tiers: PrizeTierBreakdown[] = [
    {
      matched: pickCount,
      label: `Match ${pickCount}/${pickCount} (Jackpot)`,
      payoutEtb: prizeAmountEtb,
    },
  ];

  if (pickCount >= 4) {
    tiers.push({
      matched: pickCount - 1,
      label: `Match ${pickCount - 1}/${pickCount} (2nd Tier)`,
      payoutEtb: Math.max(ticketPriceEtb * 50, Math.round(prizeAmountEtb * 0.01)),
    });
  }

  if (pickCount >= 5) {
    tiers.push({
      matched: 3,
      label: `Match 3/${pickCount} (3rd Tier)`,
      payoutEtb: ticketPriceEtb * 10,
    });
  }

  if (pickCount >= 3) {
    tiers.push({
      matched: 2,
      label: `Match 2/${pickCount} (Rebate)`,
      payoutEtb: ticketPriceEtb * 2,
    });
  }

  return tiers;
}

export function evaluateTicketMatch(
  ticket: Pick<Ticket, 'numbers' | 'predefinedTicketCode'>,
  winningNumbers: number[],
  winningPredefinedCode: string | undefined,
  lottery: Pick<Lottery, 'mechanism' | 'pickCount' | 'prizeAmountEtb' | 'ticketPriceEtb'>
): { matchedCount: number; prizeCategory: string; prizeWonEtb: number } {
  if (lottery.mechanism === 'PREDEFINED_TICKETS') {
    const isExact =
      Boolean(winningPredefinedCode) &&
      ticket.predefinedTicketCode === winningPredefinedCode;
    return {
      matchedCount: isExact ? 1 : 0,
      prizeCategory: isExact ? 'Grand Prize (Predefined Ticket)' : 'No Prize',
      prizeWonEtb: isExact ? lottery.prizeAmountEtb : 0,
    };
  }

  const winSet = new Set(winningNumbers);
  let matchedCount = 0;
  for (const n of ticket.numbers) {
    if (winSet.has(n)) matchedCount++;
  }

  const tiers = getPrizeTiersForLottery(lottery);
  const hit = tiers.find((t) => t.matched === matchedCount);
  return {
    matchedCount,
    prizeCategory: hit ? hit.label : 'No Prize',
    prizeWonEtb: hit ? hit.payoutEtb : 0,
  };
}
