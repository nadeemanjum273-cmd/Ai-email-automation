'use client';

import { useState, useRef } from 'react';
import { useRouter } from 'next/navigation';
import {
  X,
  Upload,
  Copy,
  Check,
  Smartphone,
  Building2,
  Trash2,
  RefreshCw,
  Receipt,
} from 'lucide-react';
import { toast } from 'sonner';
import { PaymentMethod } from '@/types/database';
import { submitRenewalRequest } from '@/app/actions/renewal';

interface RenewalButtonAndModalProps {
  hasPendingRenewal?: boolean;
}

export function RenewalSubscriptionButton({ hasPendingRenewal = false }: RenewalButtonAndModalProps) {
  const router = useRouter();
  const [isOpen, setIsOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('JazzCash');
  const [transactionId, setTransactionId] = useState('');
  const [senderNumber, setSenderNumber] = useState('');
  const [screenshotPreview, setScreenshotPreview] = useState<string | null>(null);
  const [screenshotFileName, setScreenshotFileName] = useState('');
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [isSubmitting, setIsSubmitting] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const copyToClipboard = (text: string, key: string) => {
    navigator.clipboard.writeText(text);
    setCopiedKey(key);
    toast.success(`${key} copied: ${text}`);
    setTimeout(() => setCopiedKey(null), 2500);
  };

  const handleFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    if (!file.type.startsWith('image/')) {
      toast.error('Please upload an image file (JPG, PNG).');
      return;
    }
    if (file.size > 10 * 1024 * 1024) {
      toast.error('File size must be under 10MB.');
      return;
    }

    setScreenshotFileName(file.name);
    const reader = new FileReader();
    reader.onload = (event) => {
      const dataUrl = event.target?.result as string;
      const img = new Image();
      img.onload = () => {
        const maxWidth = 1400;
        let width = img.width;
        let height = img.height;
        if (width > maxWidth) {
          height = Math.round((height * maxWidth) / width);
          width = maxWidth;
        }
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, width, height);
          setScreenshotPreview(canvas.toDataURL('image/jpeg', 0.8));
        } else {
          setScreenshotPreview(dataUrl);
        }
      };
      img.onerror = () => setScreenshotPreview(dataUrl);
      img.src = dataUrl;
    };
    reader.readAsDataURL(file);
  };

  const resetForm = () => {
    setTransactionId('');
    setSenderNumber('');
    setScreenshotPreview(null);
    setScreenshotFileName('');
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!transactionId.trim()) {
      toast.error('Please enter your Transaction ID (TID).');
      return;
    }
    if (!screenshotPreview) {
      toast.error('Please upload your payment receipt screenshot.');
      return;
    }

    setIsSubmitting(true);
    const toastId = toast.loading('Submitting renewal payment proof...');

    try {
      const res = await submitRenewalRequest({
        paymentMethod,
        transactionId: transactionId.trim(),
        senderNumber: senderNumber.trim() || undefined,
        screenshotBase64: screenshotPreview,
      });

      if (res.success) {
        toast.success(res.message || 'Renewal submitted successfully!', {
          id: toastId,
          duration: 6000,
        });
        resetForm();
        setIsOpen(false);
        router.refresh();
      } else {
        toast.error(res.error || 'Failed to submit renewal.', { id: toastId });
      }
    } catch {
      toast.error('Network error submitting renewal.', { id: toastId });
    } finally {
      setIsSubmitting(false);
    }
  };

  return (
    <>
      <div className="pt-2 border-t border-slate-100">
        {hasPendingRenewal ? (
          <div className="w-full py-2 px-3 rounded-xl text-xs font-semibold text-amber-800 bg-amber-50 border border-amber-200 text-center">
            Renewal Pending Admin Approval
          </div>
        ) : (
          <button
            type="button"
            onClick={(e) => {
              e.stopPropagation();
              setIsOpen(true);
            }}
            className="w-full py-2.5 px-4 rounded-xl text-xs font-bold text-white bg-gradient-to-r from-indigo-600 to-sky-600 hover:from-indigo-500 hover:to-sky-500 transition-all shadow-sm flex items-center justify-center gap-1.5"
          >
            <RefreshCw className="w-3.5 h-3.5" />
            <span>Renew Subscription (PKR 3,000)</span>
          </button>
        )}
      </div>

      {isOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          className="fixed inset-0 z-50 overflow-y-auto bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-3 sm:p-4 cursor-default"
        >
          <div className="bg-white rounded-3xl max-w-xl w-full shadow-2xl border border-slate-200 overflow-hidden text-left animate-in fade-in zoom-in-95 duration-200">
            {/* Header */}
            <div className="bg-gradient-to-r from-slate-900 to-indigo-950 text-white p-5 sm:p-6 flex items-center justify-between border-b border-slate-700">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-gradient-to-tr from-sky-500 to-indigo-600 flex items-center justify-center text-white shadow-md">
                  <RefreshCw className="w-5 h-5" />
                </div>
                <div>
                  <h2 className="text-lg font-bold leading-tight">Renew Monthly Subscription</h2>
                  <p className="text-xs text-sky-300 mt-0.5">
                    PKR 3,000 • Extends expiry +30 days &amp; resets monthly quota to 1,500
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setIsOpen(false)}
                className="p-1.5 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/60 transition-colors"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <form onSubmit={handleSubmit} className="p-5 sm:p-6 max-h-[80vh] overflow-y-auto space-y-4">
              {/* Payment Accounts */}
              <div className="space-y-2">
                <div className="text-xs font-bold text-slate-700 uppercase tracking-wider">
                  1. Send PKR 3,000 to Any Account Below
                </div>
                <div className="grid grid-cols-1 gap-2 text-xs">
                  <div className="bg-amber-50/90 border-2 border-amber-300 rounded-xl p-3 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Smartphone className="w-4 h-4 text-amber-600 shrink-0" />
                      <div>
                        <div className="font-bold text-amber-900">JazzCash • 03042280450</div>
                        <div className="text-[11px] text-slate-600">Account Title: Junaid Zia • Primary Method</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyToClipboard('03042280450', 'JazzCash')}
                      className="px-2.5 py-1 bg-white border border-amber-300 rounded-lg text-[11px] font-semibold text-amber-800 hover:bg-amber-100 flex items-center gap-1"
                    >
                      {copiedKey === 'JazzCash' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'JazzCash' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  <div className="bg-emerald-50/70 border border-emerald-200 rounded-xl p-3 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Smartphone className="w-4 h-4 text-emerald-600 shrink-0" />
                      <div>
                        <div className="font-bold text-emerald-900">Easypaisa • 03042280450</div>
                        <div className="text-[11px] text-slate-600">Account Title: Junaid Zia</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyToClipboard('03042280450', 'Easypaisa')}
                      className="px-2.5 py-1 bg-white border border-emerald-300 rounded-lg text-[11px] font-semibold text-emerald-800 hover:bg-emerald-100 flex items-center gap-1"
                    >
                      {copiedKey === 'Easypaisa' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'Easypaisa' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>

                  <div className="bg-blue-50/70 border border-blue-200 rounded-xl p-3 flex items-center justify-between">
                    <div className="flex items-center gap-2.5">
                      <Building2 className="w-4 h-4 text-blue-600 shrink-0" />
                      <div>
                        <div className="font-bold text-blue-900">
                          Faysal Bank • <span className="font-mono">3810525000002043</span>
                        </div>
                        <div className="text-[11px] text-slate-600">Account Title: Junaid Zia • Faysal Bank</div>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => copyToClipboard('3810525000002043', 'Faysal Bank')}
                      className="px-2.5 py-1 bg-white border border-blue-300 rounded-lg text-[11px] font-semibold text-blue-800 hover:bg-blue-100 flex items-center gap-1"
                    >
                      {copiedKey === 'Faysal Bank' ? <Check className="w-3 h-3 text-emerald-600" /> : <Copy className="w-3 h-3" />}
                      <span>{copiedKey === 'Faysal Bank' ? 'Copied' : 'Copy'}</span>
                    </button>
                  </div>
                </div>
              </div>

              {/* Payment Method */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  2. Payment Method Used *
                </label>
                <div className="grid grid-cols-3 gap-2">
                  {(['JazzCash', 'Easypaisa', 'Bank Transfer'] as PaymentMethod[]).map((m) => (
                    <button
                      type="button"
                      key={m}
                      onClick={() => setPaymentMethod(m)}
                      className={`py-2 px-2 text-xs font-bold rounded-xl border transition-all text-center ${
                        paymentMethod === m
                          ? 'bg-sky-50 border-sky-600 text-sky-700 ring-2 ring-sky-500/30'
                          : 'bg-white border-slate-200 text-slate-600 hover:bg-slate-50'
                      }`}
                    >
                      {m}
                    </button>
                  ))}
                </div>
              </div>

              {/* TID & Sender Number */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Transaction ID (TID) *
                  </label>
                  <div className="relative">
                    <Receipt className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                    <input
                      type="text"
                      required
                      value={transactionId}
                      onChange={(e) => setTransactionId(e.target.value)}
                      placeholder="e.g. 1234567890"
                      className="w-full pl-9 pr-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 text-slate-900 font-mono"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-700 mb-1.5">
                    Sender Account / Phone
                  </label>
                  <input
                    type="text"
                    value={senderNumber}
                    onChange={(e) => setSenderNumber(e.target.value)}
                    placeholder="e.g. 03001234567 (Optional)"
                    className="w-full px-3 py-2.5 text-sm bg-slate-50 border border-slate-200 rounded-xl focus:outline-none focus:ring-2 focus:ring-sky-500 text-slate-900 font-mono"
                  />
                </div>
              </div>

              {/* Screenshot Upload */}
              <div>
                <label className="block text-xs font-bold text-slate-700 mb-1.5">
                  3. Upload Payment Screenshot *
                </label>
                <input
                  type="file"
                  accept="image/*"
                  ref={fileInputRef}
                  onChange={handleFileChange}
                  className="hidden"
                />

                {!screenshotPreview ? (
                  <div
                    onClick={() => fileInputRef.current?.click()}
                    className="border-2 border-dashed border-slate-300 hover:border-sky-500 bg-slate-50 hover:bg-sky-50/50 rounded-xl p-5 text-center cursor-pointer transition-all flex flex-col items-center justify-center gap-1.5"
                  >
                    <Upload className="w-6 h-6 text-sky-600" />
                    <div className="text-xs font-bold text-slate-700">
                      Click to upload payment receipt screenshot
                    </div>
                    <div className="text-[11px] text-slate-400">PNG, JPG, JPEG</div>
                  </div>
                ) : (
                  <div className="border border-slate-200 rounded-xl p-3 bg-slate-50 flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      <img
                        src={screenshotPreview}
                        alt="Renewal Receipt Preview"
                        className="h-14 w-14 object-cover rounded-lg border border-slate-300"
                      />
                      <div>
                        <div className="text-xs font-bold text-slate-800 line-clamp-1">
                          {screenshotFileName || 'receipt.jpg'}
                        </div>
                        <span className="text-[11px] text-emerald-600 font-medium flex items-center gap-1">
                          <Check className="w-3 h-3" /> Screenshot ready
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setScreenshotPreview(null);
                        setScreenshotFileName('');
                        if (fileInputRef.current) fileInputRef.current.value = '';
                      }}
                      className="p-1.5 text-rose-600 hover:bg-rose-50 rounded-lg transition-colors"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex items-center gap-3 pt-2">
                <button
                  type="button"
                  disabled={isSubmitting}
                  onClick={() => setIsOpen(false)}
                  className="w-1/3 py-2.5 px-3 rounded-xl text-xs font-semibold text-slate-600 bg-slate-100 hover:bg-slate-200 transition-colors"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={isSubmitting}
                  className="w-2/3 py-2.5 px-4 rounded-xl text-xs font-bold text-white bg-sky-600 hover:bg-sky-700 transition-colors disabled:opacity-50"
                >
                  {isSubmitting ? 'Submitting Renewal...' : 'Submit Renewal Proof'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </>
  );
}
