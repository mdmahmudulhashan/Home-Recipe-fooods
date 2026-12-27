import {
  BiometricReadinessFields,
  ProfileCompletionStatus,
} from '../types/bulkImport.ts';

export interface ProfileCompletenessResult {
  status: ProfileCompletionStatus;
  label: string;
  missingFields: string[];
  filledFieldsCount: number;
  totalTrackedFields: number;
  percent: number;
}

export function computeProfileCompleteness(emp: {
  fullName?: string;
  name?: string;
  mobile?: string;
  currentAddress?: string;
  permanentAddress?: string;
  dateOfBirth?: string;
  nid?: string;
  photoUrl?: string;
  profilePhotoUrl?: string;
  emergencyContact?: string;
  joiningDate?: string;
  hasOfficialEmployeeNumber?: boolean;
  officialEmployeeNumber?: string;
  employeeCode?: string;
  employeeId?: string;
}): ProfileCompletenessResult {
  const missingFields: string[] = [];

  const hasMobile = Boolean(String(emp.mobile || '').trim());
  const hasCurrentAddr = Boolean(String(emp.currentAddress || '').trim());
  const hasPermanentAddr = Boolean(String(emp.permanentAddress || '').trim());
  const hasDob = Boolean(String(emp.dateOfBirth || '').trim());
  const hasNid = Boolean(String(emp.nid || '').trim());
  const hasPhoto = Boolean(String(emp.photoUrl || emp.profilePhotoUrl || '').trim());
  const hasEmergency = Boolean(String(emp.emergencyContact || '').trim());
  const hasJoining = Boolean(String(emp.joiningDate || '').trim());

  const hasOfficialNumber =
    emp.hasOfficialEmployeeNumber === false
      ? false
      : Boolean(
          String(
            emp.officialEmployeeNumber || emp.employeeCode || emp.employeeId || ''
          ).trim()
        );

  if (!hasMobile) missingFields.push('মোবাইল নম্বর');
  if (!hasJoining) missingFields.push('যোগদানের তারিখ');
  if (!hasCurrentAddr) missingFields.push('বর্তমান ঠিকানা');
  if (!hasPermanentAddr) missingFields.push('স্থায়ী ঠিকানা');
  if (!hasDob) missingFields.push('জন্মতারিখ');
  if (!hasNid) missingFields.push('জাতীয় পরিচয়পত্র (NID)');
  if (!hasPhoto) missingFields.push('প্রোফাইল ছবি');
  if (!hasEmergency) missingFields.push('জরুরি যোগাযোগ');
  if (!hasOfficialNumber) missingFields.push('অফিসিয়াল নম্বর (নং)');

  const totalTrackedFields = 9;
  const filledFieldsCount = totalTrackedFields - missingFields.length;
  const percent = Math.round((filledFieldsCount / totalTrackedFields) * 100);

  let status: ProfileCompletionStatus = 'PARTIAL';
  if (missingFields.length === 0 || (hasMobile && hasJoining && hasCurrentAddr && hasNid)) {
    // Complete if all essential HR fields + photo/address or all 9 tracked fields
    status = missingFields.length <= 2 && hasMobile && hasJoining && hasCurrentAddr && hasNid
      ? 'COMPLETE'
      : missingFields.length === 0
      ? 'COMPLETE'
      : 'PARTIAL';
  }
  if (!hasMobile && !hasJoining && !hasCurrentAddr && !hasNid) {
    status = 'INCOMPLETE';
  } else if (missingFields.length >= 6) {
    status = 'INCOMPLETE';
  }

  const label =
    status === 'COMPLETE'
      ? 'সম্পূর্ণ প্রোফাইল'
      : status === 'PARTIAL'
      ? 'আংশিক পূরণ'
      : 'অসম্পূর্ণ তথ্য';

  return {
    status,
    label,
    missingFields,
    filledFieldsCount,
    totalTrackedFields,
    percent,
  };
}

export function createDefaultBiometricReadiness(): BiometricReadinessFields {
  return {
    biometricUserId: '',
    deviceEmployeeId: '',
    assignedAttendanceLocation: '',
    faceEnrollmentStatus: 'NOT_ENROLLED',
    fingerprintEnrollmentStatus: 'NOT_ENROLLED',
  };
}

export function getBiometricStatusLabel(status?: string): string {
  switch (status) {
    case 'ENROLLED':
      return 'এনরোল্ড (Enrolled)';
    case 'PENDING':
      return 'প্রক্রিয়াধীন (Pending)';
    case 'NOT_ENROLLED':
    default:
      return 'অসংযুক্ত (Unenrolled)';
  }
}

export function formatEmployeeNumberDisplay(emp: {
  hasOfficialEmployeeNumber?: boolean;
  officialEmployeeNumber?: string;
  employeeCode?: string;
  systemEmployeeId?: string;
  docId?: string;
}): {
  display: string;
  isOfficial: boolean;
  systemId: string;
} {
  const isOfficial = emp.hasOfficialEmployeeNumber !== false;
  const officialNum = String(emp.officialEmployeeNumber || '').trim();
  const code = String(emp.employeeCode || '').trim();
  const systemId = String(emp.systemEmployeeId || emp.docId || '').trim();

  const canonicalMatch = [officialNum, code].find((v) => /^HRF\d{5,}$/.test(v));
  if (canonicalMatch) {
    return {
      display: canonicalMatch,
      isOfficial: true,
      systemId: '',
    };
  }

  if (!isOfficial) {
    return {
      display: 'নম্বর নেই',
      isOfficial: false,
      systemId: systemId || code,
    };
  }

  if (officialNum) {
    // If officialNum is pure numeric/short like "3" or "19", format nicely as "নং 3"
    const formatted = /^\d+$/.test(officialNum) ? `নং ${officialNum}` : officialNum;
    return {
      display: formatted,
      isOfficial: true,
      systemId,
    };
  }

  return {
    display: code || 'নম্বর নেই',
    isOfficial: Boolean(code),
    systemId,
  };
}
