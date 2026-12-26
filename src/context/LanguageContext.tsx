import React, {
  createContext,
  useContext,
  useState,
  useEffect,
  useCallback,
  useMemo,
} from 'react';
import {
  Language,
  TRANSLATIONS,
  TranslationDict,
  BN_TO_EN_EXACT,
} from '../i18n/translations.ts';
import { useAuth } from './AuthContext.tsx';

const GUEST_LANG_KEY = 'hrf_lang_guest';
const USER_LANG_PREFIX = 'hrf_lang_user:';

function getStoredLangForUser(userKey?: string | null): Language {
  try {
    if (userKey) {
      const saved = window.localStorage.getItem(`${USER_LANG_PREFIX}${userKey}`);
      if (saved === 'bn' || saved === 'en') return saved;
      // Default for any new user who has not chosen yet is English ('en')
      return 'en';
    }
    const guest = window.localStorage.getItem(GUEST_LANG_KEY);
    if (guest === 'bn' || guest === 'en') return guest;
  } catch {
    // Ignore storage access errors
  }
  return 'en';
}

function persistLangForUser(lang: Language, userKey?: string | null): void {
  try {
    if (userKey) {
      window.localStorage.setItem(`${USER_LANG_PREFIX}${userKey}`, lang);
    } else {
      window.localStorage.setItem(GUEST_LANG_KEY, lang);
    }
  } catch {
    // Ignore storage access errors
  }
}

function normalizeUiText(text: string): string {
  return text.replace(/\s+/g, ' ').trim();
}

function translateUiPhraseToEn(raw: string): string | null {
  if (!raw || !/[\u0980-\u09FF]/.test(raw)) return null;
  const trimmed = normalizeUiText(raw);
  if (!trimmed) return null;

  // Direct exact match
  if (BN_TO_EN_EXACT[trimmed]) {
    const leading = raw.match(/^\s*/)?.[0] || '';
    const trailing = raw.match(/\s*$/)?.[0] || '';
    return `${leading}${BN_TO_EN_EXACT[trimmed]}${trailing}`;
  }

  // Handle common trailing colon or ellipsis cleanly
  const noColon = trimmed.endsWith(':') ? trimmed.slice(0, -1).trim() : '';
  if (noColon && BN_TO_EN_EXACT[noColon]) {
    const leading = raw.match(/^\s*/)?.[0] || '';
    const trailing = raw.match(/\s*$/)?.[0] || '';
    return `${leading}${BN_TO_EN_EXACT[noColon]}:${trailing}`;
  }

  const noEllipsis = trimmed.endsWith('...') ? trimmed.slice(0, -3).trim() : '';
  if (noEllipsis && BN_TO_EN_EXACT[noEllipsis]) {
    const leading = raw.match(/^\s*/)?.[0] || '';
    const trailing = raw.match(/\s*$/)?.[0] || '';
    return `${leading}${BN_TO_EN_EXACT[noEllipsis]}...${trailing}`;
  }

  // Common dynamic counter & header patterns (strictly UI units, never employee names)
  const countPatterns: Array<[RegExp, string]> = [
    [/^সব নির্বাচন করুন \((\d+)\)$/, 'Select All ($1)'],
    [/^সবাইকে প্রিন্ট \((\d+)\)$/, 'Print All ($1)'],
    [/^নির্বাচিত (\d+) জন প্রিন্ট \/ PDF$/, 'Print / PDF Selected ($1)'],
    [/^নির্বাচিত কর্মচারী: (\d+) জন · মোট পৃষ্ঠা: (\d+)$/, 'Selected: $1 · Total Pages: $2'],
    [/^নির্বাচিত কর্মচারী: (\d+) জন$/, 'Selected Employees: $1'],
    [/^সকল কর্মচারী \((\d+)\)$/, 'All Employees ($1)'],
    [/^শুধুমাত্র সক্রিয় \((\d+)\)$/, 'Active Only ($1)'],
    [/^শুধুমাত্র অব্যাহতিপ্রাপ্ত \((\d+)\)$/, 'Separated Only ($1)'],
    [/^শুধু অনুমোদিত \((\d+)\)$/, 'Approved Only ($1)'],
    [/^অনুপস্থিতির রেকর্ড \((\d+)\)$/, 'Absence Records ($1)'],
    [/^সর্বমোট সারসংক্ষেপ \((\d+)\)$/, 'Summary Total ($1)'],
    [/^প্রিভিউ \((\d+)\)$/, 'Preview ($1)'],
    [/^নির্বাচিত: (\d+) জন$/, 'Selected: $1'],
    [/^মোট বিভাগ: (\d+)$/, 'Total Departments: $1'],
    [/^মোট পৃষ্ঠা: (\d+)$/, 'Total Pages: $1'],
    [/^মোট কর্মচারী: (\d+)$/, 'Total Employees: $1'],
    [/^মোট (\d+) টি$/, 'Total $1'],
    [/^(\d+) জন$/, '$1'],
    [/^(\d+) দিন$/, '$1 days'],
    [/^(\d+) টি শুক্রবার$/, '$1 Fridays'],
    [/^(\d+) টি স্লিপ$/, '$1 slips'],
    [/^(\d+) টি পরিবর্তন$/, '$1 changes'],
    [/^(\d+) পৃষ্ঠা$/, '$1 pages'],
    [/^পৃষ্ঠা (\d+) \/ (\d+)$/, 'Page $1 / $2'],
    [/^প্রিন্ট প্রিভিউ — পৃষ্ঠা (\d+) \/ (\d+) \(এই পৃষ্ঠায় (\d+) জন\)$/, 'Print Preview — Page $1 / $2 ($3 employees)'],
    [/^PDF তৈরি হচ্ছে\.\.\. (\d+)\/(\d+)$/, 'Generating PDF... $1/$2'],
    [/^মাসিক ক্যালেন্ডার — (.+)$/, 'Monthly Calendar — $1'],
    [/^আজকের উপস্থিতি \((.+)\)$/, 'Today\'s Attendance ($1)'],
    [/^মাসিক বেতন শিট \(Salary Sheet\) — (.+)$/, 'Monthly Salary Sheet — $1'],
    [/^মাসিক বেতন ও ওভারটাইম প্রতিবেদন — (.+)$/, 'Monthly Salary & Overtime Report — $1'],
    [/^মাস: (.+)$/, 'Month: $1'],
    [/^বেতনযোগ্য: (.+)$/, 'Payable: $1'],
    [/^অনুপস্থিত: (.+)$/, 'Absent: $1'],
    [/^অব্যাহতি: (.+)$/, 'Separated: $1'],
    [/^যোগ্য: (.+)$/, 'Eligible: $1'],
    [/^বোনাস: (.+)$/, 'Bonus: $1'],
    [/^নোট: (.+)$/, 'Note: $1'],
    [/^অগ্রিম টাকা \((\d+)\)$/, 'Advances ($1)'],
    [/^নাস্তা ক্রয় \((\d+)\)$/, 'Snack Purchases ($1)'],
    [/^ছুটির ইতিহাস \((\d+)\)$/, 'Leave History ($1)'],
    [/^অনুপস্থিতির ইতিহাস \((\d+)\)$/, 'Absence History ($1)'],
    [/^নথিপত্র \((\d+)\)$/, 'Documents ($1)'],
    [/^পূর্ববর্তী পে-রোল রেকর্ড \((\d+)\)$/, 'Historical Payroll Records ($1)'],
    [/^(\d+) জন কর্মচারীর Friday Bonus Policy সফলভাবে আপডেট করা হয়েছে।$/, '$1 employee Friday Bonus Policies updated.'],
    [/^বাল্ক আপডেট সফল হয়েছে \((\d+) জন আপডেট\)$/, 'Bulk update complete ($1 updated)'],
    [/^(\d+) জন কর্মচারীর CR80 PDF ডাউনলোড সম্পন্ন।$/, 'CR80 PDF downloaded for $1 employee(s).'],
    [/^(.+) এর চূড়ান্ত বেতন পরিশোধ সম্পন্ন চিহ্নিত করতে চান\?$/, 'Mark final settlement for $1 as paid?'],
    [/^(.+) এর তথ্য মুছে ফেলতে চান\?$/, 'Delete record for $1?'],
    [/^(.+) ইউজারটিকে স্থায়ীভাবে মুছে ফেলতে চান\?$/, 'Permanently delete user $1?'],
    [/^(.+) কে সফলভাবে সংস্থায় পুনর্বহাল \(Rehired\) করা হয়েছে।$/, '$1 has been rehired successfully.'],
    [/^(.+) এর চূড়ান্ত বেতন সফলভাবে পরিশোধিত হিসেবে চিহ্নিত করা হয়েছে।$/, 'Final settlement marked paid for $1.'],
  ];

  for (const [regex, replacement] of countPatterns) {
    if (regex.test(trimmed)) {
      const leading = raw.match(/^\s*/)?.[0] || '';
      const trailing = raw.match(/\s*$/)?.[0] || '';
      let out = trimmed.replace(regex, replacement);
      // Cleanly normalize known bilingual month tokens inside matched UI headings only
      out = out
        .replace(/জানুয়ারি \(January\)|জানুয়ারি/g, 'January')
        .replace(/ফেব্রুয়ারি \(February\)|ফেব্রুয়ারি/g, 'February')
        .replace(/মার্চ \(March\)|মার্চ/g, 'March')
        .replace(/এপ্রিল \(April\)|এপ্রিল/g, 'April')
        .replace(/মে \(May\)/g, 'May')
        .replace(/জুন \(June\)|জুন/g, 'June')
        .replace(/জুলাই \(July\)|জুলাই/g, 'July')
        .replace(/আগস্ট \(August\)|আগস্ট/g, 'August')
        .replace(/সেপ্টেম্বর \(September\)|সেপ্টেম্বর/g, 'September')
        .replace(/অক্টোবর \(October\)|অক্টোবর/g, 'October')
        .replace(/নভেম্বর \(November\)|নভেম্বর/g, 'November')
        .replace(/ডিসেম্বর \(December\)|ডিসেম্বর/g, 'December')
        .replace(/বিভাগ:/g, 'Department:')
        .replace(/চট্টগ্রাম, বাংলাদেশ/g, 'Chattogram, Bangladesh');
      return `${leading}${out}${trailing}`;
    }
  }

  return null;
}

/**
 * Picks the appropriate employee name for the selected UI language WITHOUT fabricating translations.
 * Falls back cleanly to the existing database name when only one language version exists.
 */
export function pickEmployeeName(
  emp: {
    fullName?: string;
    name?: string;
    banglaName?: string;
    nameBn?: string;
    fullNameBn?: string;
    englishName?: string;
    nameEn?: string;
    fullNameEn?: string;
  } | null | undefined,
  language: Language
): string {
  if (!emp) return '';
  if (language === 'en') {
    return (
      emp.englishName ||
      emp.nameEn ||
      emp.fullNameEn ||
      emp.fullName ||
      emp.name ||
      ''
    ).trim();
  }
  return (
    emp.banglaName ||
    emp.nameBn ||
    emp.fullNameBn ||
    emp.fullName ||
    emp.name ||
    ''
  ).trim();
}

/**
 * Picks the localized department/designation name when bilingual fields exist.
 * Falls back cleanly to the stored `name` without inventing translations.
 */
export function pickLocalizedName(
  item: {
    name?: string;
    nameEn?: string;
    englishName?: string;
    nameBn?: string;
    banglaName?: string;
  } | null | undefined,
  language: Language
): string {
  if (!item) return '';
  if (language === 'en') {
    return (item.nameEn || item.englishName || item.name || '').trim();
  }
  return (item.nameBn || item.banglaName || item.name || '').trim();
}

interface LanguageContextType {
  language: Language;
  setLanguage: (lang: Language) => void;
  t: TranslationDict;
  isEnglish: boolean;
  isBangla: boolean;
  pickEmployeeName: (emp: Parameters<typeof pickEmployeeName>[0]) => string;
  pickLocalizedName: (item: Parameters<typeof pickLocalizedName>[0]) => string;
}

const LanguageContext = createContext<LanguageContextType | undefined>(undefined);

const originalTextMap = new WeakMap<Text, string>();
const originalPlaceholderMap = new WeakMap<HTMLInputElement | HTMLTextAreaElement, string>();
const originalTitleMap = new WeakMap<HTMLElement, string>();

function shouldSkipElement(el: Element | null): boolean {
  if (!el) return true;
  const tag = el.tagName;
  if (tag === 'SCRIPT' || tag === 'STYLE' || tag === 'NOSCRIPT' || tag === 'TEXTAREA' || tag === 'CODE' || tag === 'PRE') {
    return true;
  }
  if (el.closest('[data-no-translate="true"]')) {
    return true;
  }
  return false;
}

function applyDomLanguage(lang: Language): void {
  if (typeof document === 'undefined' || !document.body) return;

  // Text nodes
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
  let node = walker.nextNode();
  while (node) {
    const textNode = node as Text;
    if (!shouldSkipElement(textNode.parentElement)) {
      const currentVal = textNode.nodeValue || '';
      if (lang === 'en') {
        if (/[\u0980-\u09FF]/.test(currentVal)) {
          const translated = translateUiPhraseToEn(currentVal);
          if (translated && translated !== currentVal) {
            if (!originalTextMap.has(textNode)) {
              originalTextMap.set(textNode, currentVal);
            }
            textNode.nodeValue = translated;
          }
        }
      } else {
        const orig = originalTextMap.get(textNode);
        if (orig !== undefined && textNode.nodeValue !== orig) {
          textNode.nodeValue = orig;
        }
      }
    }
    node = walker.nextNode();
  }

  // Input / textarea placeholders
  const inputs = document.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
    'input[placeholder], textarea[placeholder]'
  );
  inputs.forEach((el) => {
    if (shouldSkipElement(el)) return;
    if (lang === 'en') {
      const ph = el.placeholder || '';
      if (/[\u0980-\u09FF]/.test(ph)) {
        const translated = translateUiPhraseToEn(ph);
        if (translated && translated !== ph) {
          if (!originalPlaceholderMap.has(el)) {
            originalPlaceholderMap.set(el, ph);
          }
          el.placeholder = translated;
        }
      }
    } else {
      const orig = originalPlaceholderMap.get(el);
      if (orig !== undefined && el.placeholder !== orig) {
        el.placeholder = orig;
      }
    }
  });

  // Title attributes (tooltips)
  const titled = document.querySelectorAll<HTMLElement>('[title]');
  titled.forEach((el) => {
    if (shouldSkipElement(el)) return;
    if (lang === 'en') {
      const title = el.getAttribute('title') || '';
      if (/[\u0980-\u09FF]/.test(title)) {
        const translated = translateUiPhraseToEn(title);
        if (translated && translated !== title) {
          if (!originalTitleMap.has(el)) {
            originalTitleMap.set(el, title);
          }
          el.setAttribute('title', translated);
        }
      }
    } else {
      const orig = originalTitleMap.get(el);
      if (orig !== undefined && el.getAttribute('title') !== orig) {
        el.setAttribute('title', orig);
      }
    }
  });
}

export const LanguageProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user } = useAuth();
  const userKey = user?.uid || user?.email?.toLowerCase() || null;

  const [language, setLanguageState] = useState<Language>(() =>
    getStoredLangForUser(null)
  );

  // Sync user-wise language preference on login / account switch / refresh
  useEffect(() => {
    const resolved = getStoredLangForUser(userKey);
    setLanguageState(resolved);
  }, [userKey]);

  // Apply <html lang>, data-lang font variable, and document.title
  useEffect(() => {
    document.documentElement.lang = language;
    document.documentElement.dataset.lang = language;
    document.title = TRANSLATIONS[language].brand.appTitle;
  }, [language]);

  // Apply safe exact-UI-label localization when English is active & restore cleanly on Bangla
  useEffect(() => {
    applyDomLanguage(language);

    if (language !== 'en') return;

    let scheduled = false;
    const schedulePass = () => {
      if (scheduled) return;
      scheduled = true;
      window.requestAnimationFrame(() => {
        scheduled = false;
        applyDomLanguage('en');
      });
    };

    const observer = new MutationObserver(() => {
      schedulePass();
    });

    observer.observe(document.body, {
      childList: true,
      subtree: true,
      characterData: true,
    });

    return () => {
      observer.disconnect();
    };
  }, [language]);

  const setLanguage = useCallback(
    (lang: Language) => {
      persistLangForUser(lang, userKey);
      setLanguageState(lang);
    },
    [userKey]
  );

  const value = useMemo<LanguageContextType>(
    () => ({
      language,
      setLanguage,
      t: TRANSLATIONS[language],
      isEnglish: language === 'en',
      isBangla: language === 'bn',
      pickEmployeeName: (emp) => pickEmployeeName(emp, language),
      pickLocalizedName: (item) => pickLocalizedName(item, language),
    }),
    [language, setLanguage]
  );

  return (
    <LanguageContext.Provider value={value}>{children}</LanguageContext.Provider>
  );
};

export function useLanguage(): LanguageContextType {
  const ctx = useContext(LanguageContext);
  if (!ctx) {
    throw new Error('useLanguage must be used within a LanguageProvider');
  }
  return ctx;
}
