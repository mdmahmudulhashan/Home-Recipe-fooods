import React, { useMemo } from 'react';
import { Phone, MapPin, Send, User } from 'lucide-react';
import { HomeRecipeLogo } from './HomeRecipeLogo.tsx';
import {
  CloudIdCardSettings,
  DEFAULT_ID_CARD_SETTINGS,
  DEFAULT_ID_CARD_TERMS,
} from '../services/standaloneFirestoreEngine.ts';
import {
  buildOfflineIdCardData,
  buildOfflineQrVectorMatrix,
  calculateIdCardDates,
} from '../utils/offlineQrCode.ts';

export interface IdCardEmployeeData {
  id: number;
  employeeCode: string;
  fullName: string;
  banglaName?: string;
  englishName?: string;
  photoUrl?: string;
  mobile: string;
  emergencyContact?: string;
  bloodGroup?: string;
  email?: string;
  departmentName?: string;
  designationName?: string;
  joiningDate?: string;
  currentAddress?: string;
  permanentAddress?: string;
  employmentStatus?: string;
}

interface IdCardPreviewProps {
  employee: IdCardEmployeeData;
  settings?: CloudIdCardSettings | null;
  side?: 'front' | 'back' | 'both';
  scale?: number;
  showShadow?: boolean;
  className?: string;
  containerId?: string;
  forPrintOrPdf?: boolean;
  printModeMm?: boolean;
  /** When true, visually rotates the back side 180deg (used for A4 landscape sheet print preview & direct print). */
  rotateBack180?: boolean;
}

// Reference Palette (sampled directly from OFFICE_ID_CARD_FRONT & OFFICE_ID_CARD_BACK)
const CHARCOAL = '#1E1F23';
const ORANGE = '#EF7023';
const AMBER = '#F19D23';
const CREAM = '#ECE6C6';

/**
 * Overlapping double-square orange bullet icon matching the original Back Side reference.
 */
const DoubleSquareBullet: React.FC = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 14 14"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="shrink-0 mt-[1.5px]"
    aria-hidden="true"
  >
    <rect x="1.2" y="1.2" width="7.2" height="7.2" stroke={ORANGE} strokeWidth="1.4" />
    <rect x="5.2" y="5.2" width="7.2" height="7.2" stroke={ORANGE} strokeWidth="1.4" />
  </svg>
);

/**
 * Crisp square Facebook icon badge in Orange (#EF7023) with Charcoal 'f' matching the reference.
 */
const FacebookBadgeIcon: React.FC = () => (
  <svg
    width="12"
    height="12"
    viewBox="0 0 16 16"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className="shrink-0"
    aria-hidden="true"
  >
    <rect width="16" height="16" rx="2.5" fill={ORANGE} />
    <path
      d="M9.7 14V8.9H11.4L11.7 6.9H9.7V5.6C9.7 5 9.9 4.6 10.7 4.6H11.8V2.8C11.6 2.8 10.9 2.7 10.1 2.7C8.4 2.7 7.3 3.7 7.3 5.5V6.9H5.5V8.9H7.3V14H9.7Z"
      fill={CHARCOAL}
    />
  </svg>
);

function splitTermRule(rule: string): { title: string; body: string } {
  const clean = String(rule || '').replace(/\s+/g, ' ').trim();
  if (!clean) return { title: '', body: '' };
  const idx = clean.indexOf('।');
  if (idx !== -1 && idx < clean.length - 1) {
    return {
      title: clean.slice(0, idx + 1).trim(),
      body: clean.slice(idx + 1).trim(),
    };
  }
  const periodIdx = clean.indexOf('.');
  if (periodIdx !== -1 && periodIdx < 55 && periodIdx < clean.length - 1) {
    return {
      title: clean.slice(0, periodIdx + 1).trim(),
      body: clean.slice(periodIdx + 1).trim(),
    };
  }
  return { title: clean, body: '' };
}

function splitNameHighlight(fullName: string): { first: string; rest: string } {
  const parts = fullName.trim().split(/\s+/).filter(Boolean);
  if (parts.length <= 1) {
    return { first: '', rest: fullName.trim() };
  }
  return {
    first: parts[0],
    rest: parts.slice(1).join(' '),
  };
}

export const IdCardPreview: React.FC<IdCardPreviewProps> = ({
  employee,
  settings,
  side = 'both',
  scale = 1,
  showShadow = true,
  className = '',
  containerId,
  forPrintOrPdf = false,
  printModeMm = false,
  rotateBack180 = false,
}) => {
  const currentSettings = settings || DEFAULT_ID_CARD_SETTINGS;

  const { issueDateFormatted, expireDateFormatted } = useMemo(() => {
    return calculateIdCardDates(employee.joiningDate, currentSettings.validityYears || 5);
  }, [employee.joiningDate, currentSettings.validityYears]);

  // 100% Offline structured JSON QR code — synchronous vector SVG (crisp at any print DPI)
  const qrVector = useMemo(() => {
    try {
      const payload = buildOfflineIdCardData(employee, currentSettings);
      return buildOfflineQrVectorMatrix(payload, {
        margin: 4,
        errorCorrectionLevel: 'M',
      });
    } catch (err) {
      console.error('Failed to generate offline QR Code:', err);
      return null;
    }
  }, [
    employee.fullName,
    employee.banglaName,
    employee.englishName,
    employee.employeeCode,
    employee.id,
    employee.designationName,
    employee.departmentName,
    employee.bloodGroup,
    employee.mobile,
    employee.employmentStatus,
    employee.joiningDate,
    currentSettings.validityYears,
    currentSettings.companyName,
  ]);

  const primaryName = useMemo(() => {
    return (employee.banglaName || employee.fullName || '').trim();
  }, [employee.banglaName, employee.fullName]);

  const nameParts = useMemo(() => splitNameHighlight(primaryName), [primaryName]);

  const nameFontSize = useMemo(() => {
    const len = primaryName.length;
    if (len > 26) return 17;
    if (len > 20) return 19.5;
    if (len > 15) return 22;
    return 25;
  }, [primaryName]);

  const employeeAddress = (employee.currentAddress || employee.permanentAddress || '').trim();
  const employeePhone = (employee.mobile || '').trim();
  const employeeEmail = (employee.email || '').trim();
  const employeeBlood = (employee.bloodGroup || '').trim();
  const employeeCode = (employee.employeeCode || '').trim();
  const employeeDesignation = (employee.designationName || '').trim();

  const companyEmail = (currentSettings.companyEmail || '').trim();
  const companyPhone = (currentSettings.companyPhone || '').trim();
  const companySocial = (currentSettings.facebookPage || '').trim();
  const officeAddress = (currentSettings.officeAddress || '').trim();

  const termsList = useMemo(() => {
    const configured = (currentSettings.termsAndConditions || [])
      .map((t) => String(t || '').trim())
      .filter(Boolean);
    const source = configured.length > 0 ? configured : DEFAULT_ID_CARD_TERMS;
    return source.slice(0, 5).map(splitTermRule);
  }, [currentSettings.termsAndConditions]);

  // Exact CR80 ratio: 54mm × 85.6mm (screen preview base: 320px × 508px)
  const baseWidth = 320;
  const baseHeight = 508;

  const baseCardStyle: React.CSSProperties = {
    width: printModeMm ? '54mm' : `${baseWidth}px`,
    height: printModeMm ? '85.6mm' : `${baseHeight}px`,
    minWidth: printModeMm ? '54mm' : `${baseWidth}px`,
    minHeight: printModeMm ? '85.6mm' : `${baseHeight}px`,
    maxWidth: printModeMm ? '54mm' : undefined,
    maxHeight: printModeMm ? '85.6mm' : undefined,
    boxSizing: 'border-box',
    transform: !printModeMm && scale !== 1 ? `scale(${scale})` : undefined,
    transformOrigin: 'top left',
    boxShadow: 'none',
    outline: 'none',
    fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
  };

  const backCardStyle: React.CSSProperties = rotateBack180
    ? {
        ...baseCardStyle,
        transform:
          !printModeMm && scale !== 1
            ? `scale(${scale}) rotate(180deg)`
            : 'rotate(180deg)',
        transformOrigin: !printModeMm && scale !== 1 ? 'top left' : 'center center',
      }
    : baseCardStyle;

  const cardContainerClass = `relative overflow-hidden bg-white select-none text-[#1E1F23] ${
    forPrintOrPdf
      ? 'rounded-none border-0'
      : showShadow
      ? 'rounded-[6px] border border-[#D4D4D8]'
      : 'rounded-[6px] border border-[#E5E7EB]'
  }`;

  const renderScaledMmCard = (
    content: React.ReactNode,
    wrapperId: string | undefined,
    isRotatedBack = false
  ) => {
    const mmScale = 54 / (baseWidth * (25.4 / 96));
    return (
      <div
        id={wrapperId}
        style={{
          width: '54mm',
          height: '85.6mm',
          minWidth: '54mm',
          minHeight: '85.6mm',
          maxWidth: '54mm',
          maxHeight: '85.6mm',
          overflow: 'hidden',
          position: 'relative',
          boxSizing: 'border-box',
          backgroundColor: '#FFFFFF',
          transform: isRotatedBack ? 'rotate(180deg)' : undefined,
          transformOrigin: 'center center',
        }}
      >
        <div
          style={{
            width: `${baseWidth}px`,
            height: `${baseHeight}px`,
            transform: `scale(${mmScale})`,
            transformOrigin: 'top left',
            position: 'absolute',
            top: 0,
            left: 0,
          }}
        >
          {content}
        </div>
      </div>
    );
  };

  // =========================================================================
  // FRONT SIDE — Exact Reference Match (Orange, Amber, Cream, Charcoal, White)
  // Top Charcoal + Diagonal Wave Ribbons + Center Circular Photo (Orange ring)
  // + Bold Name (First word Orange) + Designation + Right-Aligned Info Block
  // + Bottom-Left Corner Layered Wave
  // =========================================================================
  const frontCardInner = (styleOverride: React.CSSProperties, domId?: string) => (
    <div id={domId} style={styleOverride} className={cardContainerClass}>
      {/* Background SVG Artwork matching OFFICE_ID_CARD_FRONT pixel-accurately */}
      <svg
        width="320"
        height="508"
        viewBox="0 0 320 508"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      >
        {/* Pure White Canvas */}
        <rect width="320" height="508" fill="#FFFFFF" />

        {/* 1. Soft Cream lower diagonal ribbon lobe (left side sweeping down-right) */}
        <path
          d="M0 96 L320 269 L320 330 C235 305 150 282 125 276 C96 286 68 272 44 252 L0 218 Z"
          fill={CREAM}
        />

        {/* 2. Golden Amber middle ribbon curving nicely into a rounded lobe under the photo */}
        <path
          d="M0 94 L320 260 L320 315 C262 296 232 294 218 299 C185 313 158 300 120 272 L0 186 Z"
          fill={AMBER}
        />

        {/* 3. Bold Brand Orange diagonal sweeping band (top-left down to right edge) */}
        <path
          d="M0 96 L18 110 C22 146 36 172 72 198 L244 316 C272 335 298 352 320 364 L320 250 L0 86 Z"
          fill={ORANGE}
        />

        {/* 4. Dark Charcoal Top Header with smooth diagonal curve & right valley */}
        <path
          d="M0 0 H320 V268 C295 286 268 286 238 265 L0 96 Z"
          fill={CHARCOAL}
        />

        {/* Bottom-Left Corner Layered Wave Accent */}
        <path
          d="M0 440 L48 470 C60 478 68 492 78 508 H0 Z"
          fill={AMBER}
        />
        <path
          d="M0 456 L36 479 C48 487 55 496 62 508 H0 Z"
          fill={ORANGE}
        />
        <path
          d="M0 470 L24 484 C34 490 40 498 46 508 H0 Z"
          fill={CHARCOAL}
        />
      </svg>

      {/* Foreground Content Layer */}
      <div className="relative z-10 w-full h-full flex flex-col">
        {/* Top Company Logo centered inside Dark Charcoal header (enlarged without altering header design) */}
        <div
          className="flex items-center justify-center shrink-0"
          style={{ paddingTop: '18px', height: '90px' }}
        >
          <HomeRecipeLogo
            size="lg"
            customLogoUrl={currentSettings.companyLogo}
            variant="light"
            className="mx-auto"
          />
        </div>

        {/* Center Large Circular Employee Photo with Orange Border & outer Cream hairline ring */}
        <div
          className="flex justify-center items-center shrink-0"
          style={{ marginTop: '6px' }}
        >
          <div
            className="rounded-full flex items-center justify-center"
            style={{
              width: '182px',
              height: '182px',
              border: `1.2px solid ${CREAM}`,
              padding: '5px',
              boxSizing: 'border-box',
            }}
          >
            <div
              className="w-full h-full rounded-full overflow-hidden flex items-center justify-center bg-white"
              style={{
                border: `3.5px solid ${ORANGE}`,
                padding: '2px',
                boxSizing: 'border-box',
              }}
            >
              <div className="w-full h-full rounded-full overflow-hidden bg-[#F1F2F4] flex items-center justify-center">
                {employee.photoUrl ? (
                  <img
                    src={employee.photoUrl}
                    alt={primaryName || 'Employee Photo'}
                    referrerPolicy="no-referrer"
                    className="w-full h-full object-cover object-top block"
                  />
                ) : (
                  <div className="w-full h-full flex items-center justify-center text-[#9CA3AF] bg-[#F3F4F6]">
                    <User className="w-14 h-14 stroke-[1.5]" />
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>

        {/* Spacer below circular photo to keep Employee Name & Designation in exact position with zero overlap */}
        <div style={{ height: '40px' }} className="shrink-0" />

        {/* Employee Name (Bold Hind Siliguri; first word Orange, rest Charcoal) */}
        <div className="px-5 text-center shrink-0">
          {primaryName && (
            <h2
              className="font-bold leading-[1.22] break-words"
              style={{
                fontSize: `${nameFontSize}px`,
                fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
                color: CHARCOAL,
              }}
            >
              {nameParts.first ? (
                <>
                  <span style={{ color: ORANGE }}>{nameParts.first}</span>{' '}
                  <span>{nameParts.rest}</span>
                </>
              ) : (
                <span>{nameParts.rest}</span>
              )}
            </h2>
          )}

          {/* Designation in English flanked by horizontal lines */}
          {employeeDesignation && (
            <div className="flex items-center justify-center gap-2 mt-1">
              <span
                className="block shrink-0"
                style={{ width: '16px', height: '1.4px', backgroundColor: CHARCOAL }}
              />
              <span
                className="text-[11px] font-medium leading-tight truncate max-w-[205px]"
                style={{
                  color: CHARCOAL,
                  fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
                }}
              >
                {employeeDesignation}
              </span>
              <span
                className="block shrink-0"
                style={{ width: '16px', height: '1.4px', backgroundColor: CHARCOAL }}
              />
            </div>
          )}
        </div>

        {/* Clean Aligned Info Section — Always displays all 5 required labels; empty value if missing */}
        <div
          className="mt-2.5 ml-[54px] mr-[36px] space-y-[3.5px] text-[10.2px] leading-[1.28]"
          style={{
            color: CHARCOAL,
            fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
          }}
        >
          <div className="grid grid-cols-[68px_10px_1fr] items-baseline min-h-[13px]">
            <span
              className="font-medium"
              style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif' }}
            >
              ID
            </span>
            <span className="text-center font-semibold">:</span>
            <span
              className="text-right font-semibold tabular-nums truncate"
              style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif', fontVariantNumeric: 'tabular-nums lining-nums' }}
            >
              {employeeCode}
            </span>
          </div>

          <div className="grid grid-cols-[68px_10px_1fr] items-baseline min-h-[13px]">
            <span
              className="font-medium whitespace-nowrap"
              style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif' }}
            >
              Blood Group
            </span>
            <span className="text-center font-semibold">:</span>
            <span
              className="text-right font-semibold truncate"
              style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif' }}
            >
              {employeeBlood}
            </span>
          </div>

          <div className="grid grid-cols-[68px_10px_1fr] items-baseline min-h-[13px]">
            <span
              className="font-medium"
              style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif' }}
            >
              Phone
            </span>
            <span className="text-center font-semibold">:</span>
            <span
              className="text-right font-medium tabular-nums truncate"
              style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif', fontVariantNumeric: 'tabular-nums lining-nums' }}
            >
              {employeePhone}
            </span>
          </div>

          <div className="grid grid-cols-[68px_10px_1fr] items-baseline min-h-[13px]">
            <span
              className="font-medium"
              style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif' }}
            >
              Email
            </span>
            <span className="text-center font-semibold">:</span>
            <span
              className="text-right font-medium truncate"
              style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif', fontSize: '9.5px' }}
            >
              {employeeEmail}
            </span>
          </div>

          <div className="grid grid-cols-[68px_10px_1fr] items-start min-h-[13px]">
            <span
              className="font-medium"
              style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif' }}
            >
              Address
            </span>
            <span className="text-center font-semibold">:</span>
            <span className="text-right font-medium leading-[1.24] line-clamp-2 break-words text-[9.5px]">
              {employeeAddress}
            </span>
          </div>
        </div>
      </div>
    </div>
  );

  // =========================================================================
  // BACK SIDE — Exact Reference Match (OFFICE_ID_CARD_BACK)
  // Top White + Pill 'Terms And Conditions' + 5 Double-Square Orange Bullets
  // + Issue/Expire Dates + Logo + Rising Orange/Amber/Cream Wave
  // + Dark Charcoal Bottom Base + White Pill 'Information' + Orange Icons + QR
  // =========================================================================
  const backCardInner = (styleOverride: React.CSSProperties, domId?: string) => (
    <div id={domId} style={styleOverride} className={cardContainerClass}>
      {/* Background SVG Artwork matching OFFICE_ID_CARD_BACK pixel-accurately */}
      <svg
        width="320"
        height="508"
        viewBox="0 0 320 508"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className="absolute inset-0 w-full h-full pointer-events-none"
        aria-hidden="true"
      >
        {/* Pure White Canvas */}
        <rect width="320" height="508" fill="#FFFFFF" />

        {/* 1. Soft Cream lower-right lobe */}
        <path
          d="M165 368 C215 328 268 284 320 248 V340 L165 395 Z"
          fill={CREAM}
        />

        {/* 2. Golden Amber middle wave rising cleanly underneath orange */}
        <path
          d="M78 382 C142 332 232 262 320 192 V256 C262 306 196 356 124 398 Z"
          fill={AMBER}
        />

        {/* 3. Bold Brand Orange main wave sweeping left-to-right */}
        <path
          d="M0 335 C34 362 72 360 120 330 C186 288 252 226 320 163 V206 C244 274 166 340 88 388 L0 434 Z"
          fill={ORANGE}
        />

        {/* 4. Dark Charcoal Bottom Base */}
        <path
          d="M0 431 C68 395 130 362 184 338 C196 333 203 337 212 343 C236 358 268 342 320 296 V508 H0 Z"
          fill={CHARCOAL}
        />
      </svg>

      {/* Foreground Content Layer */}
      <div className="relative z-10 w-full h-full flex flex-col justify-between">
        {/* Top White Section */}
        <div className="px-[22px] pt-[30px]">
          {/* Pill Heading: Terms And Conditions */}
          <div className="flex justify-center mb-[11px]">
            <div
              className="px-4 py-[4px] rounded-full bg-white text-[12px] font-semibold tracking-[0.02em] leading-none"
              style={{
                border: `1.6px solid ${ORANGE}`,
                color: CHARCOAL,
                fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
              }}
            >
              Terms And Conditions
            </div>
          </div>

          {/* 5 Bengali Rules with overlapping double-square orange bullet icon */}
          <ul className="space-y-[5.5px] pl-[18px] pr-[6px]">
            {termsList.map((rule, index) => (
              <li key={index} className="flex items-start gap-[7px]">
                <DoubleSquareBullet />
                <div
                  className="flex-1 min-w-0"
                  style={{
                    fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
                  }}
                >
                  <div
                    className="text-[9.3px] font-semibold leading-[1.18]"
                    style={{ color: CHARCOAL }}
                  >
                    {rule.title}
                  </div>
                  {rule.body && (
                    <div
                      className="text-[6.8px] font-normal leading-[1.24] mt-[1px]"
                      style={{ color: '#2B2C30' }}
                    >
                      {rule.body}
                    </div>
                  )}
                </div>
              </li>
            ))}
          </ul>

          {/* Issue / Expire Dates (Side-by-side Boxes) & Company Logo + Enlarged Authorized Signature (left, below logo) */}
          <div className="mt-[6px] flex items-start justify-between gap-[6px] pl-[2px]">
            {/* Left: Company Logo + Enlarged Authorized Signature directly underneath in clean white space */}
            <div className="w-[114px] pt-[1px] shrink-0 flex flex-col items-center">
              <div className="flex items-center justify-center w-full">
                <HomeRecipeLogo
                  size="sm"
                  customLogoUrl={currentSettings.companyLogo}
                  variant="dark"
                />
              </div>

              {currentSettings.signatureVisibility !== false && (
                <div
                  className="mt-[5px] w-full bg-white rounded-[4px] px-[6px] pt-[4px] pb-[4px] text-center"
                  style={{
                    border: `1px solid rgba(30, 31, 35, 0.55)`,
                    borderTop: `2px solid ${ORANGE}`,
                  }}
                >
                  <div className="h-[34px] w-full flex items-center justify-center">
                    {currentSettings.authorizedSignatureUrl ? (
                      <img
                        src={currentSettings.authorizedSignatureUrl}
                        alt="Authorized Signature"
                        referrerPolicy="no-referrer"
                        className="max-h-[32px] max-w-[100px] w-auto h-auto object-contain block mx-auto"
                      />
                    ) : (
                      <div
                        className="text-[11px] font-serif italic font-semibold leading-none truncate max-w-full"
                        style={{ color: CHARCOAL }}
                      >
                        {currentSettings.authorizedPersonName || 'Authorized'}
                      </div>
                    )}
                  </div>
                  <div
                    className="w-full mt-[2px] mb-[2px]"
                    style={{ borderTop: '0.8px solid rgba(30, 31, 35, 0.65)' }}
                  />
                  {currentSettings.authorizedPersonName && (
                    <div
                      className="text-[7.2px] font-semibold leading-[1.2] text-center truncate"
                      style={{
                        color: CHARCOAL,
                        fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
                      }}
                    >
                      {currentSettings.authorizedPersonName}
                    </div>
                  )}
                  <div
                    className="text-[6.1px] leading-[1.2] text-center truncate text-[#4B4D52]"
                    style={{
                      fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
                    }}
                  >
                    {currentSettings.authorizedPersonDesignation || 'Authorized Signature'}
                  </div>
                </div>
              )}
            </div>

            {/* Right: Side-by-side Equal-Height Issue Date & Expiry Date Boxes */}
            <div className="w-[126px] shrink-0 pt-[2px]">
              <div className="grid grid-cols-2 gap-[4px]">
                <div
                  className="bg-white rounded-[4px] px-[4px] py-[5px] text-center flex flex-col justify-center min-h-[36px]"
                  style={{
                    border: '1px solid #D6D3D1',
                    borderTop: `2px solid ${ORANGE}`,
                  }}
                >
                  <span
                    className="text-[6.3px] font-semibold uppercase tracking-[0.03em] leading-none text-[#57534E]"
                    style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif' }}
                  >
                    Issue Date
                  </span>
                  <span
                    className="text-[8.6px] font-bold tabular-nums leading-tight mt-[3px] min-h-[10px]"
                    style={{
                      color: CHARCOAL,
                      fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
                      fontVariantNumeric: 'tabular-nums lining-nums',
                    }}
                  >
                    {issueDateFormatted || ''}
                  </span>
                </div>

                <div
                  className="bg-white rounded-[4px] px-[4px] py-[5px] text-center flex flex-col justify-center min-h-[36px]"
                  style={{
                    border: '1px solid #D6D3D1',
                    borderTop: `2px solid ${ORANGE}`,
                  }}
                >
                  <span
                    className="text-[6.3px] font-semibold uppercase tracking-[0.03em] leading-none text-[#57534E]"
                    style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif' }}
                  >
                    Expiry Date
                  </span>
                  <span
                    className="text-[8.6px] font-bold tabular-nums leading-tight mt-[3px] min-h-[10px]"
                    style={{
                      color: CHARCOAL,
                      fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
                      fontVariantNumeric: 'tabular-nums lining-nums',
                    }}
                  >
                    {expireDateFormatted || ''}
                  </span>
                </div>
              </div>
            </div>
          </div>
        </div>

        {/* Bottom Dark Charcoal Information Area */}
        <div className="pl-[20px] pr-[12px] pb-[11px] pt-[6px]">
          {/* White-outlined pill heading: Information (kept centered on the 320px card) */}
          <div className="flex justify-center mb-[5px] pr-[8px]">
            <div
              className="px-5 py-[4px] rounded-full text-[12px] font-semibold text-white tracking-[0.03em] leading-none"
              style={{
                border: '1.6px solid #FFFFFF',
                backgroundColor: CHARCOAL,
                fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
              }}
            >
              Information
            </div>
          </div>

          <div className="flex items-end justify-between gap-2">
            {/* Left Contact List with Orange Icons */}
            <div className="space-y-[5.5px] flex-1 min-w-0 text-white text-[8.8px] leading-[1.28]">
              {companyEmail && (
                <div className="flex items-center gap-[7px] min-w-0">
                  <Send className="w-[11px] h-[11px] shrink-0" style={{ color: ORANGE }} />
                  <span
                    className="truncate"
                    style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif' }}
                  >
                    {companyEmail}
                  </span>
                </div>
              )}

              {companyPhone && (
                <div className="flex items-center gap-[7px]">
                  <Phone className="w-[11px] h-[11px] shrink-0" style={{ color: ORANGE }} />
                  <span
                    className="tabular-nums truncate"
                    style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif', fontVariantNumeric: 'tabular-nums lining-nums' }}
                  >
                    {companyPhone}
                  </span>
                </div>
              )}

              {companySocial && (
                <div className="flex items-center gap-[7px]">
                  <FacebookBadgeIcon />
                  <span
                    className="uppercase tracking-[0.02em] truncate text-[8.3px]"
                    style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif' }}
                  >
                    {companySocial}
                  </span>
                </div>
              )}

              {officeAddress && (
                <div className="flex items-start gap-[7px]">
                  <MapPin
                    className="w-[12px] h-[12px] shrink-0 mt-[1px]"
                    style={{ color: ORANGE }}
                  />
                  <span
                    className="leading-[1.24] line-clamp-2 break-words text-[8.1px]"
                    style={{ fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif' }}
                  >
                    {officeAddress}
                  </span>
                </div>
              )}
            </div>

            {/* Right: High-Contrast Print-Ready Vector Offline QR Code (98px ≈ 16.5mm, ISO 4-module quiet zone) */}
            <div
              className="id-card-qr-box shrink-0 flex items-center justify-center aspect-square w-[98px] h-[98px]"
              style={{
                backgroundColor: '#FFFFFF',
                padding: 0,
                borderRadius: 0,
                border: 'none',
                boxShadow: 'none',
              }}
            >
              {qrVector ? (
                <svg
                  viewBox={`0 0 ${qrVector.viewBoxSize} ${qrVector.viewBoxSize}`}
                  width={98}
                  height={98}
                  shapeRendering="crispEdges"
                  xmlns="http://www.w3.org/2000/svg"
                  role="img"
                  aria-label="Offline Employee Identity QR"
                  className="block w-[98px] h-[98px]"
                  style={{
                    display: 'block',
                    shapeRendering: 'crispEdges',
                    imageRendering: 'pixelated',
                    backgroundColor: '#FFFFFF',
                  }}
                >
                  <rect
                    x={0}
                    y={0}
                    width={qrVector.viewBoxSize}
                    height={qrVector.viewBoxSize}
                    fill="#FFFFFF"
                  />
                  <path
                    d={qrVector.pathData}
                    fill="#000000"
                    shapeRendering="crispEdges"
                  />
                </svg>
              ) : (
                <div className="w-full h-full bg-white flex items-center justify-center text-[8px] text-[#57534E]">
                  QR
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );

  const renderFrontSide = () => {
    if (printModeMm) {
      return renderScaledMmCard(
        frontCardInner(
          {
            width: `${baseWidth}px`,
            height: `${baseHeight}px`,
            boxSizing: 'border-box',
            boxShadow: 'none',
            outline: 'none',
            fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
          },
          undefined
        ),
        containerId ? `${containerId}-front` : undefined,
        false
      );
    }
    return frontCardInner(baseCardStyle, containerId ? `${containerId}-front` : undefined);
  };

  const renderBackSide = () => {
    if (printModeMm) {
      return renderScaledMmCard(
        backCardInner(
          {
            width: `${baseWidth}px`,
            height: `${baseHeight}px`,
            boxSizing: 'border-box',
            boxShadow: 'none',
            outline: 'none',
            fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
          },
          undefined
        ),
        containerId ? `${containerId}-back` : undefined,
        rotateBack180
      );
    }
    return backCardInner(backCardStyle, containerId ? `${containerId}-back` : undefined);
  };

  if (side === 'front') {
    return (
      <div data-no-translate="true" className={`inline-block ${className}`}>
        {renderFrontSide()}
      </div>
    );
  }

  if (side === 'back') {
    return (
      <div data-no-translate="true" className={`inline-block ${className}`}>
        {renderBackSide()}
      </div>
    );
  }

  return (
    <div
      data-no-translate="true"
      className={`flex flex-wrap items-center justify-center gap-6 ${className}`}
    >
      <div className="flex flex-col items-center gap-2">
        <span className="text-[11px] font-semibold text-[#57534E] tracking-wide">
          সামনের অংশ (Front)
        </span>
        {renderFrontSide()}
      </div>
      <div className="flex flex-col items-center gap-2">
        <span className="text-[11px] font-semibold text-[#57534E] tracking-wide">
          পিছনের অংশ (Back)
        </span>
        {renderBackSide()}
      </div>
    </div>
  );
};
