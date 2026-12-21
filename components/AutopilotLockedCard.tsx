'use client';

import { useState } from 'react';
import {
  Lock,
  Sparkles,
  Globe2,
  ShieldCheck,
  Rocket,
  Copy,
  Check,
  X,
  Upload,
  Clock,
} from 'lucide-react';
import { toast } from 'sonner';
import { PAYMENT_ACCOUNTS } from '@/lib/payment-accounts';
import { PaymentMethod } from '@/types/database';
import { submitAutopilotUpgradeRequest } from '@/app/actions/autopilot';

interface AutopilotLockedCardProps {
  hasPendingUpgrade?: boolean;
}

export function AutopilotLockedCard({ hasPendingUpgrade = false }: AutopilotLockedCardProps) {
  const [isModalOpen, setIsModalOpen] = useState(false);
  const [selectedMethod, setSelectedMethod] = useState<PaymentMethod>('JazzCash');
  const [senderNumber, setSenderNumber] = useState('');
  const [transactionId, setTransactionId] = useState('');
  const [screenshotBase64, setScreenshotBase64] = useState('');
  const [fileName, setFileName] = useState('');
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [pendingSubmitted, setPendingSubmitted] = useState(hasPendingUpgrade);

  const handleCopy = (accountNumber: string, id: string, label: string) => {
    navigator.clipboard.writeText(accountNumber);
    setCopiedId(id);
    toast.success(`${label} copied: ${accountNumber}`);
    setTimeout(() => setCopiedId(null), 2000);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setFileName(file.name);

    const reader = new FileReader();
    reader.onload = () => {
      const img = new Image();
      img.onload = () => {
        const canvas = document.createElement('canvas');
        const maxDim = 1200;
        let { width, height } = img;
        if (width > maxDim || height > maxDim) {
          if (width > height) {
            height = Math.round((height * maxDim) / width);
            width = maxDim;
          } else {
            width = Math.round((width * maxDim) / height);
            height = maxDim;
          }
        }
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx?.drawImage(img, 0, 0, width, height);
        setScreenshotBase64(canvas.toDataURL('image/jpeg', 0.78));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transactionId.trim() || !screenshotBase64) {
      toast.error('Please enter your Transaction ID (TID) and attach the payment screenshot.');
      return;
    }

    setIsSubmitting(true);
    const tid = toast.loading('Submitting Autopilot Pro upgrade proof...');
    try {
      const res = await submitAutopilotUpgradeRequest({
        paymentMethod: selectedMethod,
        transactionId: transactionId.trim(),
        senderNumber: senderNumber.trim(),
        screenshotBase64,
      });

      if (!res.success) {
        toast.error(res.error || 'Failed to submit upgrade request.', { id: tid });
        return;
      }

      toast.success(res.message || 'Upgrade proof submitted!', { id: tid });
      setPendingSubmitted(true);
      setIsModalOpen(false);
    } catch {
      toast.error('Network error while submitting upgrade proof.', { id: tid });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <section className="bg-white rounded-3xl border border-indigo-200/80 shadow-sm p-6 sm:p-8 space-y-6 relative overflow-hidden">
        <div className="flex flex-col lg:flex-row lg:items-center lg:justify-between gap-6 border-b border-slate-100 pb-6">
          <div className="space-y-2.5 max-w-2xl">
            <div className="inline-flex flex-wrap items-center gap-2">
              <span className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-bold bg-amber-50 text-amber-800 border border-amber-200">
                <Lock className="w-3.5 h-3.5" /> Autopilot Pro Add-On
              </span>
              <span className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-xs font-bold bg-indigo-50 text-indigo-700 border border-indigo-200">
                <Sparkles className="w-3.5 h-3.5" /> Mode 2 Hands-Free Engine
              </span>
            </div>

            <h3 className="text-xl sm:text-2xl font-black text-slate-900">
              Unlock AI Daily Store Researcher & Full Autopilot
            </h3>
            <p className="text-xs sm:text-sm text-slate-600 leading-relaxed">
              Your <strong>Starter Plan (PKR 3,000/mo)</strong> includes manual Google Sheet outreach & Gemini personalization. Upgrade to <strong>Autopilot Pro</strong> to automatically discover 6–12 month old e-commerce stores across 8 countries every morning, sync verified emails to your Google Sheet, and auto-send via QStash even while your browser is closed.
            </p>
          </div>

          <div className="bg-slate-900 text-white rounded-2xl p-5 text-center min-w-[235px] shrink-0 space-y-2">
            <div className="text-xs text-slate-400 font-semibold">Autopilot Pro Plan</div>
            <div className="text-2xl font-black">
              PKR 6,500 <span className="text-xs font-normal text-slate-400">/ mo</span>
            </div>
            <div className="text-[11px] text-emerald-400 font-medium">
              Daily AI Research + Hands-Free QStash
            </div>
            {pendingSubmitted ? (
              <div className="mt-2 inline-flex items-center justify-center gap-1.5 w-full py-2.5 px-4 rounded-xl bg-amber-500/20 text-amber-300 border border-amber-400/30 text-xs font-bold">
                <Clock className="w-3.5 h-3.5" /> Upgrade Pending Admin Review
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setIsModalOpen(true)}
                className="mt-2 w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-sky-500 to-indigo-600 hover:from-sky-600 hover:to-indigo-700 text-white text-xs font-extrabold shadow-sm transition-all"
              >
                Upgrade to Autopilot Pro
              </button>
            )}
          </div>
        </div>

        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
              <Globe2 className="w-4 h-4 text-indigo-600" />
              8 High-Value Global Markets
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Target cities in USA, UK, UAE, Saudi Arabia, Germany (<code className="font-mono">/impressum</code>), Canada, France (<code className="font-mono">/mentions-legales</code>), and Italy (<code className="font-mono">/contatti</code>).
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
              <ShieldCheck className="w-4 h-4 text-emerald-600" />
              6–12m RDAP Age & MX Check
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Filters stores by domain registration age, blocks duplicate domains forever, and verifies live DNS mail servers before syncing to your Sheet.
            </p>
          </div>
          <div className="p-4 rounded-2xl bg-slate-50 border border-slate-200/80 space-y-1.5">
            <div className="flex items-center gap-2 text-xs font-extrabold text-slate-800">
              <Rocket className="w-4 h-4 text-sky-600" />
              Auto-Send or Review Mode
            </div>
            <p className="text-xs text-slate-500 leading-relaxed">
              Choose full hands-free QStash sending (45–90s anti-spam delays with browser closed) or save leads as Pending for your manual approval.
            </p>
          </div>
        </div>
      </section>

      {/* Upgrade Payment Proof Modal */}
      {isModalOpen && (
        <div className="fixed inset-0 z-50 bg-slate-950/60 backdrop-blur-xs flex items-center justify-center p-4 overflow-y-auto">
          <div className="bg-white rounded-3xl max-w-lg w-full p-6 border border-slate-200 shadow-2xl space-y-5 my-8">
            <div className="flex items-center justify-between border-b border-slate-100 pb-3">
              <div>
                <h4 className="text-base font-extrabold text-slate-900">
                  Upgrade to Autopilot Pro (PKR 6,500 / Month)
                </h4>
                <p className="text-xs text-slate-500">
                  Send payment to any official account below and submit your TID + receipt.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsModalOpen(false)}
                className="p-1.5 rounded-xl text-slate-400 hover:text-slate-700 hover:bg-slate-100"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Official Payment Accounts */}
            <div className="space-y-2.5">
              {PAYMENT_ACCOUNTS.map((acc) => {
                const methodValue: PaymentMethod =
                  acc.id === 'jazzcash'
                    ? 'JazzCash'
                    : acc.id === 'easypaisa'
                    ? 'Easypaisa'
                    : 'Bank Transfer';
                const active = selectedMethod === methodValue;
                return (
                  <div
                    key={acc.id}
                    onClick={() => setSelectedMethod(methodValue)}
                    className={`p-3 rounded-2xl border cursor-pointer transition-all flex items-center justify-between gap-3 ${
                      active
                        ? 'border-indigo-500 bg-indigo-50/50 ring-2 ring-indigo-500/15'
                        : 'border-slate-200 hover:border-slate-300'
                    }`}
                  >
                    <div>
                      <div className="text-xs font-extrabold text-slate-900">{acc.method}</div>
                      <div className="text-[11px] text-slate-500">{acc.subtitle}</div>
                      <div className="text-xs font-mono font-bold text-indigo-700 mt-0.5">
                        {acc.accountNumber}
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleCopy(acc.accountNumber, acc.id, acc.copyLabel);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-white border border-slate-200 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      {copiedId === acc.id ? (
                        <Check className="w-3.5 h-3.5 text-emerald-600" />
                      ) : (
                        <Copy className="w-3.5 h-3.5" />
                      )}
                      <span>{copiedId === acc.id ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                );
              })}
            </div>

            <form onSubmit={handleSubmit} className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Transaction ID (TID) *
                  </label>
                  <input
                    type="text"
                    required
                    value={transactionId}
                    onChange={(e) => setTransactionId(e.target.value)}
                    placeholder="e.g. 049281746512"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs font-mono text-slate-800"
                  />
                </div>
                <div>
                  <label className="text-xs font-bold text-slate-700 block mb-1">
                    Sender Number / Account
                  </label>
                  <input
                    type="text"
                    value={senderNumber}
                    onChange={(e) => setSenderNumber(e.target.value)}
                    placeholder="03XX-XXXXXXX"
                    className="w-full rounded-xl border border-slate-200 px-3 py-2 text-xs text-slate-800"
                  />
                </div>
              </div>

              <div>
                <label className="text-xs font-bold text-slate-700 block mb-1">
                  Payment Receipt Screenshot *
                </label>
                <label className="flex items-center justify-center gap-2 border-2 border-dashed border-slate-200 hover:border-indigo-400 rounded-2xl p-4 cursor-pointer text-xs text-slate-600">
                  <Upload className="w-4 h-4 text-indigo-600" />
                  <span>{fileName || 'Click to upload payment screenshot (JPG/PNG)'}</span>
                  <input
                    type="file"
                    accept="image/*"
                    onChange={handleFileChange}
                    className="hidden"
                  />
                </label>
              </div>

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setIsModalOpen(false)}
                  className="px-4 py-2 rounded-xl border border-slate-200 text-xs font-bold text-slate-600"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="px-5 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-extrabold disabled:opacity-50"
                >
                  {isSubmitting ? 'Submitting...' : 'Submit Upgrade Proof'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
