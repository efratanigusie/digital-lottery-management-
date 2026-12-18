/**
 * Ethiopian phone number validator & formatter ported from DLS backend phone.util.js
 * Supports both Ethio Telecom (09...) and Safaricom Ethiopia (07...) numbers.
 */
export function validateAndFormatEthiopianPhone(phone: string): string | null {
  if (!phone) return null;
  let cleaned = phone.replace(/\D/g, '');
  if (cleaned.startsWith('251')) {
    cleaned = cleaned.slice(3);
  }
  if (cleaned.startsWith('0')) {
    cleaned = cleaned.slice(1);
  }
  const phoneRegex = /^[79]\d{8}$/;
  if (!phoneRegex.test(cleaned)) {
    return null;
  }
  return `251${cleaned}`;
}

export function formatEthiopianPhoneDisplay(phone: string): string {
  if (!phone || phone === 'UNSET') return 'Not linked';
  const digits = phone.replace(/\D/g, '');
  const local = digits.startsWith('251') ? digits.slice(3) : digits;
  if (local.length === 9) {
    return `+251 ${local.slice(0, 2)} ${local.slice(2, 5)} ${local.slice(5)}`;
  }
  return phone;
}

export function formatEtb(amount: number): string {
  return `${new Intl.NumberFormat('en-US', {
    maximumFractionDigits: 2,
  }).format(amount)} ETB`;
}
