export interface PasswordCheck {
  hasLength: boolean;
  hasLower: boolean;
  hasUpper: boolean;
  hasDigit: boolean;
  hasSymbol: boolean;
}

export function checkPassword(pw: string): PasswordCheck {
  return {
    hasLength: pw.length >= 10,
    hasLower: /[a-z]/.test(pw),
    hasUpper: /[A-Z]/.test(pw),
    hasDigit: /[0-9]/.test(pw),
    hasSymbol: /[^A-Za-z0-9]/.test(pw),
  };
}

export function passwordMeetsPolicy(pw: string): boolean {
  const c = checkPassword(pw);
  return c.hasLength && c.hasLower && c.hasUpper && c.hasDigit && c.hasSymbol;
}

export function passwordStrength(pw: string): number {
  if (!pw) return 0;
  const c = checkPassword(pw);
  const kinds =
    Number(c.hasLower) + Number(c.hasUpper) + Number(c.hasDigit) + Number(c.hasSymbol);
  if (!c.hasLength) return Math.min(kinds, 1);
  return Math.max(1, kinds);
}

export type PolicyItem = 'length' | 'case' | 'digit' | 'symbol';

export function missingPolicyItems(pw: string): PolicyItem[] {
  const c = checkPassword(pw);
  const missing: PolicyItem[] = [];
  if (!c.hasLength) missing.push('length');
  if (!(c.hasLower && c.hasUpper)) missing.push('case');
  if (!c.hasDigit) missing.push('digit');
  if (!c.hasSymbol) missing.push('symbol');
  return missing;
}

export type ConfirmProblem = 'mismatch' | 'whitespace' | null;

export function confirmProblem(pw: string, confirm: string): ConfirmProblem {
  if (confirm === '' || confirm === pw) return null;
  return pw.trim() === confirm.trim() ? 'whitespace' : 'mismatch';
}
