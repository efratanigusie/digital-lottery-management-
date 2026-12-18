import { useState } from 'react';
import { X } from 'lucide-react';
import { generatePredefinedPool } from '../lib/drawEngine';
import { createLottery } from '../services/dlsService';
import {
  BannerTheme,
  DrawMethod,
  LotteryCategory,
  LotteryMechanism,
  LotteryStatus,
  PaymentMethod,
} from '../types/dls';

interface CreateLotteryModalProps {
  operatorUid: string;
  operatorName: string;
  onClose: () => void;
  onCreated: () => void;
}

const ALL_PAYMENT_METHODS: { id: PaymentMethod; label: string }[] = [
  { id: 'CHAPA', label: 'Chapa' },
  { id: 'TELEBIRR', label: 'Telebirr' },
  { id: 'CBE_BIRR', label: 'CBE Birr' },
  { id: 'WALLET', label: 'DLS Wallet' },
  { id: 'MANUAL_BANK', label: 'Manual Bank Transfer' },
  { id: 'AGENT_CASH', label: 'Agent Cash' },
];

export function CreateLotteryModal({
  operatorUid,
  operatorName,
  onClose,
  onCreated,
}: CreateLotteryModalProps) {
  const [code, setCode] = useState(`DLS-${Math.floor(100 + Math.random() * 900)}`);
  const [title, setTitle] = useState('');
  const [amharicTitle, setAmharicTitle] = useState('');
  const [description, setDescription] = useState('');
  const [category, setCategory] = useState<LotteryCategory>('DAILY');
  const [mechanism, setMechanism] = useState<LotteryMechanism>('NUMBER_SELECTION');
  const [drawMethod, setDrawMethod] = useState<DrawMethod>('CRYPTO_RANDOM');
  const [bannerTheme, setBannerTheme] = useState<BannerTheme>('ROYAL_BLUE');
  const [featured, setFeatured] = useState(true);
  const [initialStatus, setInitialStatus] = useState<LotteryStatus>('ACTIVE');

  const [ticketPriceEtb, setTicketPriceEtb] = useState('20');
  const [prizeAmountEtb, setPrizeAmountEtb] = useState('500000');
  const [minTicketsPerOrder, setMinTicketsPerOrder] = useState('1');
  const [maxTicketsPerOrder, setMaxTicketsPerOrder] = useState('10');
  const [maxTotalTickets, setMaxTotalTickets] = useState('0');
  const [pickCount, setPickCount] = useState('5');
  const [maxNumber, setMaxNumber] = useState('35');

  const [poolPrefix, setPoolPrefix] = useState('DLS');
  const [poolStart, setPoolStart] = useState('1001');
  const [poolCount, setPoolCount] = useState('30');

  const [allowedPaymentMethods, setAllowedPaymentMethods] = useState<PaymentMethod[]>([
    'CHAPA',
    'TELEBIRR',
    'CBE_BIRR',
    'WALLET',
    'MANUAL_BANK',
  ]);
  const [minutesUntilClose, setMinutesUntilClose] = useState('60');
  const [autoDraw, setAutoDraw] = useState(true);

  const [minAge, setMinAge] = useState('18');
  const [jurisdiction, setJurisdiction] = useState('Ethiopia National');
  const [requireKyc, setRequireKyc] = useState(false);
  const [rulesText, setRulesText] = useState('');
  const [purchasingInstructions, setPurchasingInstructions] = useState('');
  const [responsiblePlayNotice, setResponsiblePlayNotice] = useState(
    'Participants must be 18+ and comply with national lottery regulations.'
  );

  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const togglePaymentMethod = (method: PaymentMethod) => {
    setAllowedPaymentMethods((prev) =>
      prev.includes(method) ? prev.filter((m) => m !== method) : [...prev, method]
    );
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    const price = Number(ticketPriceEtb);
    const prize = Number(prizeAmountEtb);
    const minOrder = Number(minTicketsPerOrder);
    const maxOrder = Number(maxTicketsPerOrder);
    const maxTotal = Number(maxTotalTickets);
    const picks = Number(pickCount);
    const maxNum = Number(maxNumber);
    const mins = Number(minutesUntilClose);

    if (!Number.isFinite(price) || price < 1) return setError('Ticket price must be >= 1 ETB.');
    if (!Number.isFinite(prize) || prize < 10) return setError('Prize amount must be >= 10 ETB.');
    if (minOrder < 1 || maxOrder < minOrder) return setError('Invalid min/max order limits.');
    if (mechanism !== 'PREDEFINED_TICKETS' && (picks < 1 || picks > 10 || maxNum < picks || maxNum > 99)) {
      return setError('Pick count must be 1–10 and max number must be >= pick count (max 99).');
    }
    if (allowedPaymentMethods.length === 0) {
      return setError('Select at least one allowed payment method.');
    }

    const now = Date.now();
    const closingMs = now + Math.max(1, mins) * 60 * 1000;
    const predefinedPool =
      mechanism === 'PREDEFINED_TICKETS'
        ? generatePredefinedPool(
            poolPrefix,
            Number(poolStart) || 1001,
            Math.min(200, Math.max(2, Number(poolCount) || 20))
          )
        : undefined;

    setSubmitting(true);
    try {
      await createLottery({
        code,
        title,
        amharicTitle,
        description,
        category,
        mechanism,
        drawMethod: mechanism === 'PREDEFINED_TICKETS' ? 'PREDEFINED_POOL_DRAW' : drawMethod,
        bannerTheme,
        featured,
        ticketPriceEtb: price,
        minTicketsPerOrder: minOrder,
        maxTicketsPerOrder: maxOrder,
        maxTotalTickets: mechanism === 'PREDEFINED_TICKETS' && predefinedPool ? predefinedPool.length : maxTotal,
        prizeAmountEtb: prize,
        pickCount: mechanism === 'PREDEFINED_TICKETS' ? 1 : picks,
        maxNumber: mechanism === 'PREDEFINED_TICKETS' ? 24 : maxNum,
        predefinedPool,
        allowedPaymentMethods,
        rulesText,
        purchasingInstructions,
        minAge: Number(minAge) || 18,
        jurisdiction,
        requireKyc,
        responsiblePlayNotice,
        startDateMs: initialStatus === 'UPCOMING' ? now + 3600 * 1000 : now,
        closingDateMs: closingMs,
        drawDateMs: closingMs,
        resultPublishDateMs: closingMs,
        autoDraw,
        status: initialStatus,
        operatorUid,
        operatorName,
      });
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create lottery draw.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 bg-slate-900/55 flex items-center justify-center p-4">
      <div className="bg-white border border-slate-200 rounded-2xl max-w-2xl w-full max-h-[92vh] flex flex-col overflow-hidden shadow-xl">
        <div className="flex items-center justify-between px-6 py-4 border-b border-slate-200">
          <h2 className="font-display text-base font-semibold text-slate-900">
            Create Configurable Lottery
          </h2>
          <button
            type="button"
            onClick={onClose}
            className="p-1.5 text-slate-400 hover:text-slate-700 rounded-lg cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <form onSubmit={handleSubmit} className="p-6 overflow-y-auto space-y-5 text-xs">
          {/* Basic Identity */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Lottery Code</label>
              <input
                type="text"
                required
                value={code}
                onChange={(e) => setCode(e.target.value.toUpperCase())}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Category</label>
              <select
                value={category}
                onChange={(e) => setCategory(e.target.value as LotteryCategory)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
              >
                <option value="DAILY">Daily</option>
                <option value="JACKPOT">Jackpot</option>
                <option value="EXPRESS">Express</option>
                <option value="CHARITY">Charity</option>
                <option value="SPECIAL">Special</option>
              </select>
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Initial Status</label>
              <select
                value={initialStatus}
                onChange={(e) => setInitialStatus(e.target.value as LotteryStatus)}
                className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
              >
                <option value="ACTIVE">Active (Open for Sales)</option>
                <option value="UPCOMING">Upcoming</option>
                <option value="DRAFT">Draft</option>
              </select>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Lottery Title</label>
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Addis Weekly Jackpot"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Amharic Title (Optional)</label>
              <input
                type="text"
                value={amharicTitle}
                onChange={(e) => setAmharicTitle(e.target.value)}
                placeholder="ሳምንታዊ ሎተሪ"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Description</label>
            <input
              type="text"
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Prize details, schedule, and eligibility summary"
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>

          {/* Configurable Mechanism & Drawing Rules */}
          <div className="bg-slate-50 border border-slate-200 rounded-xl p-4 space-y-3">
            <p className="font-semibold text-slate-900">Configurable Purchasing &amp; Drawing Rules</p>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block font-medium text-slate-700 mb-1">Purchasing Mechanism</label>
                <select
                  value={mechanism}
                  onChange={(e) => setMechanism(e.target.value as LotteryMechanism)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                >
                  <option value="NUMBER_SELECTION">Number Selection</option>
                  <option value="AUTO_GENERATED">Auto-Generated Numbers</option>
                  <option value="PREDEFINED_TICKETS">Predefined Ticket Pool</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Draw Method</label>
                <select
                  value={drawMethod}
                  onChange={(e) => setDrawMethod(e.target.value as DrawMethod)}
                  disabled={mechanism === 'PREDEFINED_TICKETS'}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg disabled:opacity-60"
                >
                  <option value="CRYPTO_RANDOM">Cryptographic RNG</option>
                  <option value="OPERATOR_MANUAL_ENTRY">Operator Manual Entry</option>
                </select>
              </div>
              <div>
                <label className="block font-medium text-slate-700 mb-1">Banner Theme</label>
                <select
                  value={bannerTheme}
                  onChange={(e) => setBannerTheme(e.target.value as BannerTheme)}
                  className="w-full px-3 py-2 bg-white border border-slate-300 rounded-lg"
                >
                  <option value="ROYAL_BLUE">Royal Blue</option>
                  <option value="EMERALD">Emerald</option>
                  <option value="AMBER_GOLD">Amber Gold</option>
                  <option value="SLATE_OBSIDIAN">Slate Obsidian</option>
                </select>
              </div>
            </div>

            {mechanism === 'PREDEFINED_TICKETS' ? (
              <div className="grid grid-cols-3 gap-3 pt-1">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Ticket Prefix</label>
                  <input
                    type="text"
                    value={poolPrefix}
                    onChange={(e) => setPoolPrefix(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Start Number</label>
                  <input
                    type="number"
                    value={poolStart}
                    onChange={(e) => setPoolStart(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Pool Size (Max 200)</label>
                  <input
                    type="number"
                    min={2}
                    max={200}
                    value={poolCount}
                    onChange={(e) => setPoolCount(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-1">
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Pick Count</label>
                  <input
                    type="number"
                    min={1}
                    max={10}
                    value={pickCount}
                    onChange={(e) => setPickCount(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Max Ball Number</label>
                  <input
                    type="number"
                    min={2}
                    max={99}
                    value={maxNumber}
                    onChange={(e) => setMaxNumber(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Min Order Qty</label>
                  <input
                    type="number"
                    min={1}
                    max={50}
                    value={minTicketsPerOrder}
                    onChange={(e) => setMinTicketsPerOrder(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
                <div>
                  <label className="block font-medium text-slate-700 mb-1">Max Order Qty</label>
                  <input
                    type="number"
                    min={1}
                    max={100}
                    value={maxTicketsPerOrder}
                    onChange={(e) => setMaxTicketsPerOrder(e.target.value)}
                    className="w-full px-3 py-2 font-mono bg-white border border-slate-300 rounded-lg"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Pricing, Capacity & Schedule */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Ticket Price (ETB)</label>
              <input
                type="number"
                min={1}
                required
                value={ticketPriceEtb}
                onChange={(e) => setTicketPriceEtb(e.target.value)}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Jackpot Prize (ETB)</label>
              <input
                type="number"
                min={10}
                required
                value={prizeAmountEtb}
                onChange={(e) => setPrizeAmountEtb(e.target.value)}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Max Cap (0=Unlim)</label>
              <input
                type="number"
                min={0}
                value={maxTotalTickets}
                onChange={(e) => setMaxTotalTickets(e.target.value)}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Draw Delay (Min)</label>
              <input
                type="number"
                min={1}
                value={minutesUntilClose}
                onChange={(e) => setMinutesUntilClose(e.target.value)}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          {/* Allowed Payment Gateways */}
          <div>
            <label className="block font-medium text-slate-700 mb-1.5">Allowed Payment Methods</label>
            <div className="flex flex-wrap gap-2">
              {ALL_PAYMENT_METHODS.map((pm) => {
                const selected = allowedPaymentMethods.includes(pm.id);
                return (
                  <button
                    key={pm.id}
                    type="button"
                    onClick={() => togglePaymentMethod(pm.id)}
                    className={`px-3 py-1.5 rounded-lg border font-medium cursor-pointer ${
                      selected
                        ? 'bg-blue-700 text-white border-blue-700'
                        : 'bg-white text-slate-700 border-slate-300'
                    }`}
                  >
                    {pm.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compliance & Eligibility */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-1">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Min Age</label>
              <input
                type="number"
                min={18}
                max={25}
                value={minAge}
                onChange={(e) => setMinAge(e.target.value)}
                className="w-full px-3 py-2 font-mono border border-slate-300 rounded-lg"
              />
            </div>
            <div className="sm:col-span-2">
              <label className="block font-medium text-slate-700 mb-1">Jurisdiction</label>
              <input
                type="text"
                value={jurisdiction}
                onChange={(e) => setJurisdiction(e.target.value)}
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div>
              <label className="block font-medium text-slate-700 mb-1">Purchasing Instructions</label>
              <input
                type="text"
                value={purchasingInstructions}
                onChange={(e) => setPurchasingInstructions(e.target.value)}
                placeholder="Instructions shown to customers"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
            <div>
              <label className="block font-medium text-slate-700 mb-1">Rules &amp; Prize Notes</label>
              <input
                type="text"
                value={rulesText}
                onChange={(e) => setRulesText(e.target.value)}
                placeholder="Winning criteria and prize rules"
                className="w-full px-3 py-2 border border-slate-300 rounded-lg"
              />
            </div>
          </div>

          <div>
            <label className="block font-medium text-slate-700 mb-1">Responsible Play Notice</label>
            <input
              type="text"
              value={responsiblePlayNotice}
              onChange={(e) => setResponsiblePlayNotice(e.target.value)}
              className="w-full px-3 py-2 border border-slate-300 rounded-lg"
            />
          </div>

          <div className="flex flex-wrap gap-5 pt-1">
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={autoDraw}
                onChange={(e) => setAutoDraw(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700"
              />
              <span>Auto-draw when countdown finishes</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={featured}
                onChange={(e) => setFeatured(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700"
              />
              <span>Feature on Customer Home</span>
            </label>
            <label className="flex items-center gap-2 cursor-pointer">
              <input
                type="checkbox"
                checked={requireKyc}
                onChange={(e) => setRequireKyc(e.target.checked)}
                className="w-4 h-4 rounded border-slate-300 text-blue-700"
              />
              <span>Require Verified KYC</span>
            </label>
          </div>

          {error && (
            <p className="text-red-600 bg-red-50 border border-red-200 rounded-lg px-3 py-2">
              {error}
            </p>
          )}

          <div className="flex items-center justify-end gap-3 pt-3 border-t border-slate-200">
            <button
              type="button"
              onClick={onClose}
              className="px-4 py-2 font-medium text-slate-700 bg-white border border-slate-300 rounded-lg hover:bg-slate-50 cursor-pointer"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting}
              className="px-5 py-2 font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 cursor-pointer"
            >
              {submitting ? 'Creating...' : 'Publish Lottery'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
