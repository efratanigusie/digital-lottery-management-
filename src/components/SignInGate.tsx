import { useState } from 'react';
import { signInWithPopup } from 'firebase/auth';
import { ArrowRight, ShieldCheck } from 'lucide-react';
import { auth, googleProvider } from '../lib/firebase';

export function SignInGate() {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleGoogleSignIn = async () => {
    setError(null);
    setLoading(true);
    try {
      await signInWithPopup(auth, googleProvider);
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Sign-in could not be completed. Please try again.'
      );
      setLoading(false);
    }
  };

  return (
    <div className="min-h-screen bg-slate-50 flex flex-col justify-between p-6 md:p-12">
      <header className="max-w-5xl w-full mx-auto flex items-center justify-between border-b border-slate-200 pb-4">
        <span className="font-display text-lg font-bold tracking-tight text-slate-900">
          DLS
        </span>
        <span className="text-xs font-medium text-slate-500">
          Digital Lottery System
        </span>
      </header>

      <main className="max-w-5xl w-full mx-auto my-auto py-12 grid grid-cols-1 lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-7 space-y-6">
          <p className="text-xs font-medium text-blue-700 tracking-wide">
            Ethiopia National &amp; Express Lottery Operations
          </p>
          <h1 className="font-display text-3xl sm:text-4xl font-bold text-slate-900 tracking-tight leading-tight text-balance">
            Track ticket sales, settle ETB payments, and automate winning number draws.
          </h1>
          <p className="text-base text-slate-600 leading-relaxed max-w-xl">
            Unified operator and player workspace for managing Daily 1,000,000 ETB and 60,000,000 ETB draws, issuing serialized tickets across Chapa, Telebirr, and CBE Birr, and running scheduled cryptographic draws.
          </p>

          <div className="pt-2 flex flex-wrap items-center gap-4">
            <button
              type="button"
              onClick={handleGoogleSignIn}
              disabled={loading}
              className="inline-flex items-center gap-2.5 px-5 py-2.5 text-sm font-semibold text-white bg-blue-700 rounded-lg hover:bg-blue-800 disabled:opacity-60 transition-colors cursor-pointer whitespace-nowrap"
            >
              <span>{loading ? 'Signing in...' : 'Sign in with Google'}</span>
              <ArrowRight className="w-4 h-4" />
            </button>
            <div className="flex items-center gap-2 text-xs text-slate-500">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              <span>Verified Firestore access &amp; SHA-256 draw audit</span>
            </div>
          </div>

          {error && (
            <p className="text-sm text-red-600 bg-red-50 border border-red-200 rounded-lg px-4 py-2.5">
              {error}
            </p>
          )}
        </div>

        <div className="lg:col-span-5 bg-white border border-slate-200 rounded-xl p-6 space-y-5">
          <div className="flex items-center justify-between border-b border-slate-100 pb-4">
            <div>
              <p className="text-xs text-slate-500">Featured Programs</p>
              <p className="text-sm font-semibold text-slate-900 mt-0.5">
                Active DLS Draw Schedule
              </p>
            </div>
            <span className="font-mono text-xs text-slate-500 tabular-nums">
              ETB
            </span>
          </div>

          <div className="space-y-4 divide-y divide-slate-100">
            <div className="pt-1">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-slate-900">
                  Daily Million Lottery
                </span>
                <span className="font-mono text-sm font-semibold text-blue-700 tabular-nums">
                  1,000,000 ETB
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                ዕለታዊ ሎተሪ · Ticket 5 ETB · Pick 5 of 35 · Auto-Draw
              </p>
            </div>

            <div className="pt-4">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-slate-900">
                  60 Million Grand Lottery
                </span>
                <span className="font-mono text-sm font-semibold text-blue-700 tabular-nums">
                  60,000,000 ETB
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                60 ሚሊዮን ሎተሪ · Ticket 100 ETB · Pick 6 of 49 · Auto-Draw
              </p>
            </div>

            <div className="pt-4">
              <div className="flex items-baseline justify-between">
                <span className="text-sm font-semibold text-slate-900">
                  Express Auto-Draw
                </span>
                <span className="font-mono text-sm font-semibold text-blue-700 tabular-nums">
                  50,000 ETB
                </span>
              </div>
              <p className="text-xs text-slate-500 mt-1">
                ፈጣን ዕጣ · Ticket 10 ETB · Pick 4 of 20 · Live Countdown
              </p>
            </div>
          </div>
        </div>
      </main>

      <footer className="max-w-5xl w-full mx-auto border-t border-slate-200 pt-4 flex items-center justify-between text-xs text-slate-500">
        <span>DLS Digital Lottery Management</span>
        <span>Chapa · Telebirr · CBE Birr</span>
      </footer>
    </div>
  );
}
