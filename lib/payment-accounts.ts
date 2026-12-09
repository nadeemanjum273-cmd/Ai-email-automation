export interface PaymentAccountOption {
  id: 'jazzcash' | 'easypaisa' | 'bank';
  method: string;
  accountTitle: string;
  accountNumber: string;
  subtitle: string;
  copyLabel: string;
  isPrimary?: boolean;
}

export const PAYMENT_ACCOUNTS: PaymentAccountOption[] = [
  {
    id: 'jazzcash',
    method: 'JazzCash',
    accountTitle: 'Junaid Zia',
    accountNumber: '03042280450',
    subtitle: 'Account Title: Junaid Zia • Primary Method',
    copyLabel: 'JazzCash Number',
    isPrimary: true,
  },
  {
    id: 'easypaisa',
    method: 'Easypaisa',
    accountTitle: 'Junaid Zia',
    accountNumber: '03042280450',
    subtitle: 'Account Title: Junaid Zia',
    copyLabel: 'Easypaisa Number',
  },
  {
    id: 'bank',
    method: 'Faysal Bank',
    accountTitle: 'Junaid Zia',
    accountNumber: '3810525000002043',
    subtitle: 'Account Title: Junaid Zia • Faysal Bank',
    copyLabel: 'Faysal Bank Account',
  },
];
