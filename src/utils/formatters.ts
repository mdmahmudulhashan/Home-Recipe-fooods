import { Language, MONTHS_I18N, TRANSLATIONS } from '../i18n/translations.ts';

export const BENGALI_MONTHS = MONTHS_I18N.bn;

export function getMonthLabel(month: number, lang: Language = 'en'): string {
  const list = MONTHS_I18N[lang] || MONTHS_I18N.en;
  return list.find((m) => m.value === Number(month))?.label || String(month);
}

export function formatTaka(amount: number | string | undefined): string {
  const num = Number(amount) || 0;
  return `৳ ${num.toLocaleString('en-IN')}`;
}

export function getRoleLabel(role: string, lang: Language = 'en'): string {
  const dict = TRANSLATIONS[lang]?.roles || TRANSLATIONS.en.roles;
  switch (role) {
    case 'SUPER_ADMIN':
      return dict.SUPER_ADMIN;
    case 'ADMIN':
      return dict.ADMIN;
    case 'MANAGER':
      return dict.MANAGER;
    default:
      return role;
  }
}

export function getLeaveTypeLabel(type: string, lang: Language = 'en'): string {
  const dict = TRANSLATIONS[lang]?.leaveTypes || TRANSLATIONS.en.leaveTypes;
  switch (type) {
    case 'Casual':
      return dict.Casual;
    case 'Sick':
      return dict.Sick;
    case 'Annual':
      return dict.Annual;
    case 'Emergency':
      return dict.Emergency;
    default:
      return dict.Other;
  }
}

export function getEmploymentStatusLabel(status: string, lang: Language = 'en'): string {
  const dict = TRANSLATIONS[lang]?.empStatus || TRANSLATIONS.en.empStatus;
  switch (status) {
    case 'Active':
      return dict.Active;
    case 'Inactive':
      return dict.Inactive;
    case 'Resigned':
      return dict.Resigned;
    case 'Terminated':
      return dict.Terminated;
    default:
      return status;
  }
}
