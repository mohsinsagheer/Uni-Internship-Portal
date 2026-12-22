import { useEffect, useState } from 'react';
import { Send } from 'lucide-react';
import { usePortal } from '../../context/PortalContext';

export default function PasswordResetForm({ initialEmail, onBack }) {
  const { requestPasswordReset } = usePortal();
  const [email, setEmail] = useState(initialEmail);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState('');
  const [receipt, setReceipt] = useState(null);
  const [seconds, setSeconds] = useState(0);

  useEffect(() => {
    if (!seconds) return;
    const timer = setTimeout(() => setSeconds(seconds - 1), 1000);
    return () => clearTimeout(timer);
  }, [seconds]);

  const sameAddress = receipt?.email === email.trim().toLowerCase();
  const waiting = sameAddress && seconds > 0;
  async function submit(event) {
    event.preventDefault();
    if (pending || waiting) return;
    setError('');
    setPending(true);
    try {
      const result = await requestPasswordReset(email);
      if (!result.success) {
        setError(result.error);
        return;
      }
      setEmail(result.email);
      setReceipt(result);
      setSeconds(60);
    } finally {
      setPending(false);
    }
  }

  return (
    <form onSubmit={submit} className="space-y-4" aria-busy={pending}>
      <div>
        <label htmlFor="reset-email" className="block text-xs font-bold text-slate-700 mb-2">Personal email</label>
        <input id="reset-email" type="email" value={email} autoComplete="email" required disabled={pending}
          onChange={event => { setEmail(event.target.value); setError(''); }}
          className="w-full px-3 py-2.5 text-sm border border-slate-300 rounded-xl focus:ring-2 focus:ring-cui-navy" />
      </div>
      {error ? <p role="alert" className="p-3 rounded-xl bg-red-50 text-red-800">{error}</p> : sameAddress && (
        <div role="status" className="rounded-xl border border-sky-200 bg-sky-50 p-4 text-sm text-slate-800 space-y-2">
          {receipt.emulated ? (
            <p>Local test mode is active. Open the reset link in the Firebase Auth emulator terminal. No email goes to your inbox.</p>
          ) : (
            <>
              <p>If <strong className="break-all">{receipt.email}</strong> belongs to a portal account, look for a password reset link in your inbox or spam folder.</p>
              <p>Allow a few minutes. If nothing arrives, check the address above against your signup email, then retry. Use the newest link.</p>
            </>
          )}
        </div>
      )}
      <button type="submit" disabled={pending || waiting}
        className="w-full py-3 rounded-xl bg-[#002147] text-white font-bold inline-flex items-center justify-center gap-2 disabled:opacity-60">
        <Send size={16} aria-hidden="true" />
        {pending ? 'Requesting…' : waiting ? `Resend in ${seconds}s` : sameAddress ? 'Resend reset email' : 'Send password reset email'}
      </button>
      <button type="button" onClick={() => onBack(email.trim())} className="w-full font-bold text-cui-navy py-2">
        Return to sign in
      </button>
    </form>
  );
}
