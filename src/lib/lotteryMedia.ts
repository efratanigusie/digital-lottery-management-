import emeraldExpressImg from '../assets/images/lottery_emerald_express_1797594169347.jpg';
import festivalGoldImg from '../assets/images/lottery_festival_gold_1797594170407.jpg';
import jackpotGoldImg from '../assets/images/lottery_jackpot_gold_1797594170178.jpg';
import royalBlueImg from '../assets/images/lottery_royal_blue_1797594169676.jpg';
import tombollaPrizesImg from '../assets/images/lottery_tombolla_prizes_1797594171156.jpg';
import { BannerTheme, LotteryCategory, LotteryMechanism } from '../types/dls';

export interface LotteryVisualPreset {
  imageSrc: string;
  fallbackGradient: string;
  alt: string;
}

const THEME_PRESETS: Record<BannerTheme, LotteryVisualPreset> = {
  AMBER_GOLD: {
    imageSrc: jackpotGoldImg,
    fallbackGradient: 'from-amber-700 via-red-800 to-slate-900',
    alt: 'Grand jackpot golden draw spheres and prize vault',
  },
  ROYAL_BLUE: {
    imageSrc: royalBlueImg,
    fallbackGradient: 'from-blue-800 via-indigo-900 to-slate-950',
    alt: 'Digital lottery numbered spheres on cobalt glass',
  },
  EMERALD: {
    imageSrc: emeraldExpressImg,
    fallbackGradient: 'from-emerald-800 via-teal-900 to-slate-950',
    alt: 'Emerald and brushed gold lucky draw spheres',
  },
  SLATE_OBSIDIAN: {
    imageSrc: tombollaPrizesImg,
    fallbackGradient: 'from-slate-800 via-teal-900 to-slate-950',
    alt: 'Grand prize vehicle showcase on illuminated stage',
  },
};

const ROTATION_POOL: LotteryVisualPreset[] = [
  {
    imageSrc: jackpotGoldImg,
    fallbackGradient: 'from-amber-700 via-red-800 to-slate-900',
    alt: 'Grand jackpot golden draw spheres and prize vault',
  },
  {
    imageSrc: royalBlueImg,
    fallbackGradient: 'from-blue-800 via-indigo-900 to-slate-950',
    alt: 'Digital lottery numbered spheres on cobalt glass',
  },
  {
    imageSrc: festivalGoldImg,
    fallbackGradient: 'from-amber-600 via-teal-800 to-slate-900',
    alt: 'Festive golden trophy and geometric celebration pattern',
  },
  {
    imageSrc: tombollaPrizesImg,
    fallbackGradient: 'from-slate-800 via-teal-900 to-slate-950',
    alt: 'Grand prize showcase on illuminated stage',
  },
  {
    imageSrc: emeraldExpressImg,
    fallbackGradient: 'from-emerald-800 via-teal-900 to-slate-950',
    alt: 'Emerald and brushed gold lucky draw spheres',
  },
];

export function getLotteryArtwork(input: {
  code?: string;
  title?: string;
  bannerTheme?: BannerTheme;
  category?: LotteryCategory;
  mechanism?: LotteryMechanism;
}): LotteryVisualPreset {
  const titleLower = (input.title || '').toLowerCase();
  const codeLower = (input.code || '').toLowerCase();

  if (
    titleLower.includes('tombol') ||
    titleLower.includes('car') ||
    input.mechanism === 'PREDEFINED_TICKETS'
  ) {
    return ROTATION_POOL[3];
  }
  if (
    titleLower.includes('tinsae') ||
    titleLower.includes('enkut') ||
    titleLower.includes('special') ||
    input.category === 'SPECIAL' ||
    input.category === 'CHARITY'
  ) {
    return ROTATION_POOL[2];
  }
  if (input.bannerTheme && THEME_PRESETS[input.bannerTheme]) {
    return THEME_PRESETS[input.bannerTheme];
  }
  if (input.category === 'JACKPOT') return ROTATION_POOL[0];
  if (input.category === 'EXPRESS' || input.category === 'DAILY') return ROTATION_POOL[4];

  let hash = 0;
  for (let i = 0; i < codeLower.length; i += 1) {
    hash = (hash * 31 + codeLower.charCodeAt(i)) % ROTATION_POOL.length;
  }
  return ROTATION_POOL[Math.abs(hash) % ROTATION_POOL.length];
}

export const SUPPORT_PROMO_SLIDES = [
  {
    id: 'support-instant-verify',
    kicker: 'Licensed Digital Lottery Service',
    headline: 'Play verified national draws with instant ticket protection.',
    subtitle:
      'Pick your lucky numbers, auto-generate entries, or choose official pre-printed Tombola codes.',
    imageSrc: jackpotGoldImg,
    fallbackGradient: 'from-amber-700 via-red-800 to-slate-900',
    actionLabel: 'Browse Active Draws',
    actionTab: 'lotteries' as const,
  },
  {
    id: 'support-payments',
    kicker: 'Fast Ethiopian Payment Support',
    headline: 'Pay seamlessly with Telebirr, CBE Birr, Chapa, or Wallet.',
    subtitle:
      'Instant digital receipts with every ticket serial and automatic SMS confirmation after verification.',
    imageSrc: festivalGoldImg,
    fallbackGradient: 'from-amber-600 via-teal-800 to-slate-900',
    actionLabel: 'Check Official Results',
    actionTab: 'results' as const,
  },
  {
    id: 'support-tombola',
    kicker: 'Grand Jackpots & Special Draws',
    headline: 'Transparent scheduled draws with public winner verification.',
    subtitle:
      'Every completed draw publishes official winning numbers and downloadable payout records.',
    imageSrc: tombollaPrizesImg,
    fallbackGradient: 'from-slate-800 via-teal-900 to-slate-950',
    actionLabel: 'View My Tickets',
    actionTab: 'tickets' as const,
  },
];
