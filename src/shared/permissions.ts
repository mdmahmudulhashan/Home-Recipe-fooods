/**
 * Canonical Granular Module & Action Permission System
 * Single source of truth for Frontend UI, Express Backend, and Firestore Engine.
 */

export const SUPER_ADMIN_EMAIL = 'mdmahmudulhashan0@gmail.com';

export type PermissionModuleKey =
  | 'dashboard'
  | 'employees'
  | 'employee_profile'
  | 'departments'
  | 'designations'
  | 'attendance'
  | 'absences'
  | 'leaves'
  | 'snacks'
  | 'advances'
  | 'salary_management'
  | 'salary_finalize'
  | 'salary_sheet'
  | 'salary_slip'
  | 'employee_documents'
  | 'reports'
  | 'id_card'
  | 'users'
  | 'activity_logs'
  | 'settings';

export type PermissionActionMap = {
  dashboard: 'view';
  employees: 'view' | 'add' | 'edit' | 'delete';
  employee_profile: 'view' | 'edit';
  departments: 'view' | 'add' | 'edit' | 'delete';
  designations: 'view' | 'add' | 'edit' | 'delete';
  attendance: 'view' | 'add' | 'edit' | 'delete' | 'approve';
  absences: 'view' | 'add' | 'edit' | 'delete';
  leaves: 'view' | 'add' | 'edit' | 'delete' | 'approve';
  snacks: 'view' | 'add' | 'edit' | 'delete';
  advances: 'view' | 'add' | 'edit' | 'delete' | 'approve';
  salary_management: 'view' | 'create' | 'edit' | 'calculate';
  salary_finalize: 'view' | 'finalize' | 'reopen';
  salary_sheet: 'view' | 'print' | 'pdf_export' | 'excel_export';
  salary_slip: 'view' | 'print' | 'pdf_export' | 'individual_print' | 'bulk_print';
  employee_documents: 'view' | 'upload' | 'edit' | 'delete' | 'download';
  reports: 'view' | 'print' | 'pdf_export' | 'excel_export';
  id_card:
    | 'view'
    | 'card_view'
    | 'create'
    | 'edit'
    | 'print'
    | 'bulk_print'
    | 'pdf_export'
    | 'template_manage';
  users: 'view' | 'add' | 'edit' | 'disable';
  activity_logs: 'view';
  settings: 'view' | 'edit';
};

export type UserPermissions = {
  [K in PermissionModuleKey]: Record<PermissionActionMap[K], boolean>;
};

export interface PermissionActionMeta {
  key: string;
  label: string;
}

export interface PermissionModuleDefinition<K extends PermissionModuleKey = PermissionModuleKey> {
  key: K;
  label: string;
  description: string;
  actions: ReadonlyArray<{ key: PermissionActionMap[K]; label: string }>;
}

export const PERMISSION_ACTION_LABELS: Record<string, string> = {
  view: 'দেখা (View)',
  add: 'যুক্ত করা (Add)',
  create: 'তৈরি করা (Create)',
  edit: 'সম্পাদনা (Edit)',
  delete: 'মুছে ফেলা (Delete)',
  approve: 'অনুমোদন (Approve)',
  calculate: 'হিসাব/পুনর্গণনা (Calculate)',
  finalize: 'চূড়ান্ত করা (Finalize)',
  reopen: 'পুনরায় খোলা (Reopen)',
  print: 'প্রিন্ট (Print)',
  individual_print: 'একক স্লিপ প্রিন্ট (Individual Slip Print)',
  bulk_print: 'বাল্ক স্লিপ প্রিন্ট (Bulk Slip Print)',
  bulk_print_id: 'বাল্ক প্রিন্ট (Bulk Print)',
  pdf_export: 'PDF ডাউনলোড (PDF Export)',
  excel_export: 'Excel এক্সপোর্ট (Excel Export)',
  upload: 'আপলোড (Upload)',
  download: 'ডাউনলোড (Download)',
  card_view: 'কার্ড প্রিভিউ ও QR দেখা',
  template_manage: 'টেমপ্লেট / লোগো / স্বাক্ষর সেটিংস',
  disable: 'নিষ্ক্রিয়/সক্রিয় করা (Disable)',
};

export const PERMISSION_MODULES: ReadonlyArray<PermissionModuleDefinition> = [
  {
    key: 'dashboard',
    label: '১. ড্যাশবোর্ড (Dashboard)',
    description: 'মূল পরিসংখ্যান, উপস্থিতি ও সাম্প্রতিক কার্যক্রমের সারসংক্ষেপ',
    actions: [{ key: 'view', label: 'দেখা (View)' }],
  },
  {
    key: 'employees',
    label: '২. কর্মচারী ব্যবস্থাপনা (Employees)',
    description: 'কর্মচারীর তালিকা, নতুন কর্মচারী যোগ, তথ্য পরিবর্তন ও মুছে ফেলা',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'add', label: 'যুক্ত করা (Add)' },
      { key: 'edit', label: 'সম্পাদনা (Edit)' },
      { key: 'delete', label: 'মুছে ফেলা (Delete)' },
    ],
  },
  {
    key: 'employee_profile',
    label: '৩. কর্মচারী প্রোফাইল (Employee Profile)',
    description: 'কর্মচারীর বিস্তারিত প্রোফাইল দেখা ও প্রোফাইল/নীতিমালা সম্পাদনা',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'edit', label: 'সম্পাদনা (Edit)' },
    ],
  },
  {
    key: 'departments',
    label: '৪. বিভাগ (Departments)',
    description: 'প্রতিষ্ঠানের বিভাগ দেখা, তৈরি, সম্পাদনা ও মুছে ফেলা',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'add', label: 'যুক্ত করা (Add)' },
      { key: 'edit', label: 'সম্পাদনা (Edit)' },
      { key: 'delete', label: 'মুছে ফেলা (Delete)' },
    ],
  },
  {
    key: 'designations',
    label: '৫. পদবি (Designations)',
    description: 'কর্মচারীদের পদবি তালিকা পরিচালনা',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'add', label: 'যুক্ত করা (Add)' },
      { key: 'edit', label: 'সম্পাদনা (Edit)' },
      { key: 'delete', label: 'মুছে ফেলা (Delete)' },
    ],
  },
  {
    key: 'attendance',
    label: '৬. উপস্থিতি (Attendance)',
    description: 'মাসিক উপস্থিতি সারসংক্ষেপ, শুক্রবার ডিউটি ও অনুমোদন পরিচালনা',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'add', label: 'যুক্ত করা (Add)' },
      { key: 'edit', label: 'সম্পাদনা (Edit)' },
      { key: 'delete', label: 'মুছে ফেলা (Delete)' },
      { key: 'approve', label: 'অনুমোদন (Approve)' },
    ],
  },
  {
    key: 'absences',
    label: '৭. অনুপস্থিতি (Absences)',
    description: 'দৈনিক অনুপস্থিতির রেকর্ড দেখা, যোগ ও সংশোধন',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'add', label: 'যুক্ত করা (Add)' },
      { key: 'edit', label: 'সম্পাদনা (Edit)' },
      { key: 'delete', label: 'মুছে ফেলা (Delete)' },
    ],
  },
  {
    key: 'leaves',
    label: '৮. ছুটি (Leaves)',
    description: 'কর্মচারীদের ছুটির আবেদন দেখা, যোগ, পরিবর্তন ও অনুমোদন',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'add', label: 'যুক্ত করা (Add)' },
      { key: 'edit', label: 'সম্পাদনা (Edit)' },
      { key: 'delete', label: 'মুছে ফেলা (Delete)' },
      { key: 'approve', label: 'অনুমোদন (Approve)' },
    ],
  },
  {
    key: 'snacks',
    label: '৯. নাস্তা (Snacks)',
    description: 'নাস্তা ক্রয় ও বেতন কর্তনের হিসাব পরিচালনা',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'add', label: 'যুক্ত করা (Add)' },
      { key: 'edit', label: 'সম্পাদনা (Edit)' },
      { key: 'delete', label: 'মুছে ফেলা (Delete)' },
    ],
  },
  {
    key: 'advances',
    label: '১০. অগ্রিম (Advances)',
    description: 'অগ্রিম টাকার রেকর্ড পরিচালনা ও অনুমোদন',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'add', label: 'যুক্ত করা (Add)' },
      { key: 'edit', label: 'সম্পাদনা (Edit)' },
      { key: 'delete', label: 'মুছে ফেলা (Delete)' },
      { key: 'approve', label: 'অনুমোদন (Approve)' },
    ],
  },
  {
    key: 'salary_management',
    label: '১১. সেলারি ব্যবস্থাপনা (Salary Management)',
    description: 'বেতন হিসাব, সমন্বয়, ও বোনাস/কর্তন পুনর্গণনা',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'create', label: 'তৈরি করা (Create)' },
      { key: 'edit', label: 'সম্পাদনা (Edit)' },
      { key: 'calculate', label: 'হিসাব/পুনর্গণনা (Calculate)' },
    ],
  },
  {
    key: 'salary_finalize',
    label: '১২. সেলারি চূড়ান্তকরণ (Salary Finalize)',
    description: 'মাসিক বেতন শিট চূড়ান্ত সংরক্ষণ ও পুনরায় খোলার ক্ষমতা',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'finalize', label: 'চূড়ান্ত করা (Finalize)' },
      { key: 'reopen', label: 'পুনরায় খোলা (Reopen)' },
    ],
  },
  {
    key: 'salary_sheet',
    label: '১৩. সেলারি শিট (Salary Sheet)',
    description: 'মাসিক সেলারি শিট দেখা, প্রিন্ট (Legal), PDF ও Excel ডাউনলোড',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'print', label: 'প্রিন্ট (Print)' },
      { key: 'pdf_export', label: 'PDF ডাউনলোড' },
      { key: 'excel_export', label: 'Excel এক্সপোর্ট' },
    ],
  },
  {
    key: 'salary_slip',
    label: '১৩ক. সেলারি স্লিপ প্রিন্ট (Salary Slip 3×3")',
    description: 'কর্মচারীভিত্তিক ৩×৩ ইঞ্চি Salary Slip দেখা, একক/বাল্ক প্রিন্ট (A4) ও PDF ডাউনলোড',
    actions: [
      { key: 'view', label: 'স্লিপ দেখা (Salary Slip View)' },
      { key: 'print', label: 'স্লিপ প্রিন্ট (Salary Slip Print)' },
      { key: 'pdf_export', label: 'PDF ডাউনলোড (Salary Slip PDF Export)' },
      { key: 'individual_print', label: 'একক স্লিপ প্রিন্ট (Individual Slip Print)' },
      { key: 'bulk_print', label: 'বাল্ক স্লিপ প্রিন্ট (Bulk Slip Print)' },
    ],
  },
  {
    key: 'employee_documents',
    label: '১৪. কর্মচারীর নথিপত্র (Employee Documents)',
    description: 'NID, চুক্তিপত্র ও অফিশিয়াল ডকুমেন্ট আপলোড, সম্পাদনা ও ডাউনলোড',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'upload', label: 'আপলোড (Upload)' },
      { key: 'edit', label: 'সম্পাদনা (Edit)' },
      { key: 'delete', label: 'মুছে ফেলা (Delete)' },
      { key: 'download', label: 'ডাউনলোড (Download)' },
    ],
  },
  {
    key: 'reports',
    label: '১৫. রিপোর্ট (Reports)',
    description: 'বিভাগীয় ও মাসিক পে-রোল রিপোর্ট দেখা, প্রিন্ট ও এক্সপোর্ট',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'print', label: 'প্রিন্ট (Print)' },
      { key: 'pdf_export', label: 'PDF ডাউনলোড' },
      { key: 'excel_export', label: 'Excel এক্সপোর্ট' },
    ],
  },
  {
    key: 'id_card',
    label: '১৬. আইডি কার্ড (ID Card)',
    description: 'আইডি কার্ড দেখা, QR প্রিভিউ, প্রিন্ট, বাল্ক প্রিন্ট, PDF ও টেমপ্লেট সেটিংস',
    actions: [
      { key: 'view', label: 'তালিকা দেখা (View)' },
      { key: 'card_view', label: 'কার্ড ও QR প্রিভিউ দেখা' },
      { key: 'create', label: 'তৈরি করা (Create)' },
      { key: 'edit', label: 'কার্ডের তথ্য সম্পাদনা (Edit)' },
      { key: 'print', label: 'সিঙ্গেল প্রিন্ট (Print)' },
      { key: 'bulk_print', label: 'বাল্ক প্রিন্ট (Bulk Print)' },
      { key: 'pdf_export', label: 'PDF ডাউনলোড (CR80 / A4)' },
      { key: 'template_manage', label: 'টেমপ্লেট / লোগো / স্বাক্ষর সেটিংস' },
    ],
  },
  {
    key: 'users',
    label: '১৭. ইউজার ও পারমিশন (User Management)',
    description: 'সিস্টেম ইউজার দেখা, নতুন ইউজার তৈরি, পারমিশন পরিবর্তন ও নিষ্ক্রিয় করা',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'add', label: 'যুক্ত করা (Add)' },
      { key: 'edit', label: 'পারমিশন সম্পাদনা (Edit)' },
      { key: 'disable', label: 'নিষ্ক্রিয়/সক্রিয় করা (Disable)' },
    ],
  },
  {
    key: 'activity_logs',
    label: '১৮. অ্যাক্টিভিটি ও অডিট লগ (Activity Logs)',
    description: 'সিস্টেমের অপরিবর্তনীয় কার্যক্রম ও পারমিশন পরিবর্তনের ইতিহাস দেখা',
    actions: [{ key: 'view', label: 'দেখা (View)' }],
  },
  {
    key: 'settings',
    label: '১৯. সিস্টেম সেটিংস (Settings)',
    description: 'কোম্পানির নাম, ঠিকানা, ক্যালেন্ডার ও সিস্টেম কনফিগারেশন',
    actions: [
      { key: 'view', label: 'দেখা (View)' },
      { key: 'edit', label: 'সম্পাদনা (Edit)' },
    ],
  },
];

export function createEmptyPermissions(): UserPermissions {
  return {
    dashboard: { view: false },
    employees: { view: false, add: false, edit: false, delete: false },
    employee_profile: { view: false, edit: false },
    departments: { view: false, add: false, edit: false, delete: false },
    designations: { view: false, add: false, edit: false, delete: false },
    attendance: { view: false, add: false, edit: false, delete: false, approve: false },
    absences: { view: false, add: false, edit: false, delete: false },
    leaves: { view: false, add: false, edit: false, delete: false, approve: false },
    snacks: { view: false, add: false, edit: false, delete: false },
    advances: { view: false, add: false, edit: false, delete: false, approve: false },
    salary_management: { view: false, create: false, edit: false, calculate: false },
    salary_finalize: { view: false, finalize: false, reopen: false },
    salary_sheet: { view: false, print: false, pdf_export: false, excel_export: false },
    salary_slip: {
      view: false,
      print: false,
      pdf_export: false,
      individual_print: false,
      bulk_print: false,
    },
    employee_documents: {
      view: false,
      upload: false,
      edit: false,
      delete: false,
      download: false,
    },
    reports: { view: false, print: false, pdf_export: false, excel_export: false },
    id_card: {
      view: false,
      card_view: false,
      create: false,
      edit: false,
      print: false,
      bulk_print: false,
      pdf_export: false,
      template_manage: false,
    },
    users: { view: false, add: false, edit: false, disable: false },
    activity_logs: { view: false },
    settings: { view: false, edit: false },
  };
}

export function createFullPermissions(): UserPermissions {
  return {
    dashboard: { view: true },
    employees: { view: true, add: true, edit: true, delete: true },
    employee_profile: { view: true, edit: true },
    departments: { view: true, add: true, edit: true, delete: true },
    designations: { view: true, add: true, edit: true, delete: true },
    attendance: { view: true, add: true, edit: true, delete: true, approve: true },
    absences: { view: true, add: true, edit: true, delete: true },
    leaves: { view: true, add: true, edit: true, delete: true, approve: true },
    snacks: { view: true, add: true, edit: true, delete: true },
    advances: { view: true, add: true, edit: true, delete: true, approve: true },
    salary_management: { view: true, create: true, edit: true, calculate: true },
    salary_finalize: { view: true, finalize: true, reopen: true },
    salary_sheet: { view: true, print: true, pdf_export: true, excel_export: true },
    salary_slip: {
      view: true,
      print: true,
      pdf_export: true,
      individual_print: true,
      bulk_print: true,
    },
    employee_documents: {
      view: true,
      upload: true,
      edit: true,
      delete: true,
      download: true,
    },
    reports: { view: true, print: true, pdf_export: true, excel_export: true },
    id_card: {
      view: true,
      card_view: true,
      create: true,
      edit: true,
      print: true,
      bulk_print: true,
      pdf_export: true,
      template_manage: true,
    },
    users: { view: true, add: true, edit: true, disable: true },
    activity_logs: { view: true },
    settings: { view: true, edit: true },
  };
}

/**
 * Backward-compatibility default mapping ONLY for pre-existing Firestore/DB user documents
 * created before individual permissions were stored. NEVER called for new users or role updates.
 */
export function createLegacyCompatPermissions(role: string): UserPermissions {
  const upper = String(role || 'MANAGER').toUpperCase();
  if (upper === 'SUPER_ADMIN') {
    return createFullPermissions();
  }
  if (upper === 'ADMIN') {
    return {
      dashboard: { view: true },
      employees: { view: true, add: true, edit: true, delete: true },
      employee_profile: { view: true, edit: true },
      departments: { view: true, add: true, edit: true, delete: true },
      designations: { view: true, add: true, edit: true, delete: true },
      attendance: { view: true, add: true, edit: true, delete: true, approve: true },
      absences: { view: true, add: true, edit: true, delete: true },
      leaves: { view: true, add: true, edit: true, delete: true, approve: true },
      snacks: { view: true, add: true, edit: true, delete: true },
      advances: { view: true, add: true, edit: true, delete: true, approve: true },
      salary_management: { view: true, create: true, edit: true, calculate: true },
      salary_finalize: { view: true, finalize: true, reopen: false },
      salary_sheet: { view: true, print: true, pdf_export: true, excel_export: true },
      salary_slip: {
        view: true,
        print: true,
        pdf_export: true,
        individual_print: true,
        bulk_print: true,
      },
      employee_documents: {
        view: true,
        upload: true,
        edit: true,
        delete: true,
        download: true,
      },
      reports: { view: true, print: true, pdf_export: true, excel_export: true },
      id_card: {
        view: true,
        card_view: true,
        create: true,
        edit: true,
        print: true,
        bulk_print: true,
        pdf_export: true,
        template_manage: true,
      },
      users: { view: false, add: false, edit: false, disable: false },
      activity_logs: { view: false },
      settings: { view: true, edit: false },
    };
  }
  return {
    ...createEmptyPermissions(),
    dashboard: { view: true },
    employees: { view: true, add: false, edit: false, delete: false },
    employee_profile: { view: true, edit: false },
    departments: { view: true, add: false, edit: false, delete: false },
    designations: { view: true, add: false, edit: false, delete: false },
    attendance: { view: true, add: false, edit: false, delete: false, approve: false },
    absences: { view: true, add: true, edit: false, delete: false },
    leaves: { view: true, add: true, edit: true, delete: false, approve: false },
    id_card: {
      view: true,
      card_view: true,
      create: false,
      edit: false,
      print: false,
      bulk_print: false,
      pdf_export: false,
      template_manage: false,
    },
  };
}

export function normalizePermissions(raw: unknown): UserPermissions {
  const base = createEmptyPermissions();
  if (!raw || typeof raw !== 'object') {
    return base;
  }
  const source = raw as Record<string, unknown>;
  for (const mod of PERMISSION_MODULES) {
    const modVal = source[mod.key];
    if (!modVal || typeof modVal !== 'object') continue;
    const modRecord = modVal as Record<string, unknown>;
    const target = base[mod.key] as Record<string, boolean>;
    for (const act of mod.actions) {
      target[act.key] = modRecord[act.key] === true;
    }
  }
  return base;
}

export function resolveUserPermissions(params: {
  email?: string;
  role?: string;
  rawPermissions?: unknown;
}): UserPermissions {
  const cleanEmail = String(params.email || '').trim().toLowerCase();
  if (cleanEmail === SUPER_ADMIN_EMAIL) {
    return createFullPermissions();
  }
  if (
    params.rawPermissions &&
    typeof params.rawPermissions === 'object' &&
    !Array.isArray(params.rawPermissions)
  ) {
    return normalizePermissions(params.rawPermissions);
  }
  return createLegacyCompatPermissions(params.role || 'MANAGER');
}

export interface PermissionSubject {
  email?: string;
  role?: string;
  permissions?: UserPermissions | null;
}

export function isSuperAdminUser(user: PermissionSubject | null | undefined): boolean {
  if (!user) return false;
  return (
    String(user.email || '').trim().toLowerCase() === SUPER_ADMIN_EMAIL &&
    String(user.role || '').toUpperCase() === 'SUPER_ADMIN'
  );
}

export function hasPermission<K extends PermissionModuleKey>(
  user: PermissionSubject | null | undefined,
  moduleKey: K,
  actionKey: PermissionActionMap[K]
): boolean {
  if (!user) return false;
  if (isSuperAdminUser(user)) return true;
  if (!user.permissions || typeof user.permissions !== 'object') return false;
  const mod = user.permissions[moduleKey] as Record<string, boolean> | undefined;
  return Boolean(mod && mod[actionKey] === true);
}

export function hasAnyPermission<K extends PermissionModuleKey>(
  user: PermissionSubject | null | undefined,
  checks: ReadonlyArray<[K, PermissionActionMap[K]]>
): boolean {
  return checks.some(([m, a]) => hasPermission(user, m, a));
}

export function countEnabledPermissions(perms: UserPermissions | null | undefined): {
  enabled: number;
  total: number;
} {
  let enabled = 0;
  let total = 0;
  for (const mod of PERMISSION_MODULES) {
    const modPerms = (perms?.[mod.key] || {}) as Record<string, boolean>;
    for (const act of mod.actions) {
      total += 1;
      if (modPerms[act.key] === true) enabled += 1;
    }
  }
  return { enabled, total };
}

export function countModuleEnabledPermissions<K extends PermissionModuleKey>(
  perms: UserPermissions | null | undefined,
  moduleKey: K
): { enabled: number; total: number } {
  const def = PERMISSION_MODULES.find((m) => m.key === moduleKey);
  if (!def) return { enabled: 0, total: 0 };
  const modPerms = (perms?.[moduleKey] || {}) as Record<string, boolean>;
  let enabled = 0;
  for (const act of def.actions) {
    if (modPerms[act.key] === true) enabled += 1;
  }
  return { enabled, total: def.actions.length };
}

export function diffPermissions(
  prev: UserPermissions,
  next: UserPermissions
): Array<{ module: PermissionModuleKey; moduleLabel: string; action: string; from: boolean; to: boolean }> {
  const changes: Array<{
    module: PermissionModuleKey;
    moduleLabel: string;
    action: string;
    from: boolean;
    to: boolean;
  }> = [];
  for (const mod of PERMISSION_MODULES) {
    const prevMod = (prev[mod.key] || {}) as Record<string, boolean>;
    const nextMod = (next[mod.key] || {}) as Record<string, boolean>;
    for (const act of mod.actions) {
      const from = Boolean(prevMod[act.key]);
      const to = Boolean(nextMod[act.key]);
      if (from !== to) {
        changes.push({
          module: mod.key,
          moduleLabel: mod.label,
          action: act.key,
          from,
          to,
        });
      }
    }
  }
  return changes;
}

export function formatPermissionDiffSummary(
  prev: UserPermissions,
  next: UserPermissions,
  limit = 12
): string {
  const changes = diffPermissions(prev, next);
  if (changes.length === 0) return 'কোনো মডিউল পারমিশন পরিবর্তন হয়নি';
  const parts = changes.slice(0, limit).map(
    (c) => `${c.module}.${c.action}: ${c.from ? 'চালু' : 'বন্ধ'} -> ${c.to ? 'চালু' : 'বন্ধ'}`
  );
  if (changes.length > limit) {
    parts.push(`আরও ${changes.length - limit}টি পরিবর্তন`);
  }
  return parts.join(', ');
}
