import React, { useState, useEffect } from 'react';
import { User } from 'lucide-react';
import {
  SLIP_LAYOUT,
  SLIP_CARD_METRICS,
  SalarySlipItem,
  formatSlipMonthYear,
  formatSlipTaka,
  getCompanyNameFontPt,
  getEmployeeNameFontPt,
  getNetPayableValueFontPt,
} from '../shared/salarySlipLayout.ts';

interface SalarySlipCardProps {
  slip: SalarySlipItem;
  companyName?: string;
  companyLogo?: string;
  showCutLine?: boolean;
  /** Render at exact physical 76.2mm × 76.2mm (for A4 preview & print) */
  exactMm?: boolean;
}

export const SalarySlipCard: React.FC<SalarySlipCardProps> = ({
  slip,
  companyName = 'Home Recipe Foods',
  companyLogo = '',
  showCutLine = true,
  exactMm = true,
}) => {
  const [imgFailed, setImgFailed] = useState(false);
  const [logoFailed, setLogoFailed] = useState(false);

  useEffect(() => {
    setImgFailed(false);
  }, [slip.employeeId, slip.photoUrl]);

  useEffect(() => {
    setLogoFailed(false);
  }, [companyLogo]);

  const resolvedCompanyName = (companyName || 'Home Recipe Foods').trim();
  const hasValidPhoto = Boolean(slip.photoUrl && slip.photoUrl.trim()) && !imgFailed;
  const hasValidLogo = Boolean(companyLogo && companyLogo.trim()) && !logoFailed;
  const monthYearText = formatSlipMonthYear(slip.month, slip.year);
  const displayCode = slip.officialEmployeeNumber || slip.employeeCode || '';
  const payableFormatted = formatSlipTaka(slip.payableSalary);

  const companyFontPt = getCompanyNameFontPt(resolvedCompanyName);
  const empNameFontPt = getEmployeeNameFontPt(slip.fullName);
  const netValueFontPt = getNetPayableValueFontPt(payableFormatted);

  const widthCss = exactMm ? `${SLIP_LAYOUT.slipWidthMm}mm` : '288px';
  const heightCss = exactMm ? `${SLIP_LAYOUT.slipHeightMm}mm` : '288px';

  return (
    <div
      className="salary-slip-card"
      data-employee-id={slip.employeeId}
      style={{
        width: widthCss,
        height: heightCss,
        minWidth: widthCss,
        minHeight: heightCss,
        maxWidth: widthCss,
        maxHeight: heightCss,
        boxSizing: 'border-box',
        backgroundColor: '#FFFFFF',
        color: '#111827',
        border: showCutLine
          ? `${SLIP_CARD_METRICS.borderMm}mm dashed #6B7280`
          : '0.3mm solid #CBD5E1',
        padding: `${SLIP_CARD_METRICS.padTopMm}mm ${SLIP_CARD_METRICS.padXMm}mm ${SLIP_CARD_METRICS.padBottomMm}mm ${SLIP_CARD_METRICS.padXMm}mm`,
        display: 'flex',
        flexDirection: 'column',
        justifyContent: 'space-between',
        fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
        overflow: 'hidden',
        position: 'relative',
        pageBreakInside: 'avoid',
        breakInside: 'avoid',
      }}
    >
      {/* 1. Clean Company Header (Logo + Name side-by-side, Month/Year below, generous divider gap) */}
      <div
        style={{
          flexShrink: 0,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
          borderBottom: '0.3mm solid #1F2937',
          paddingBottom: '1.4mm',
          overflow: 'visible',
        }}
      >
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            gap: '1.8mm',
            width: '100%',
            overflow: 'visible',
          }}
        >
          {hasValidLogo ? (
            <img
              src={companyLogo}
              alt="Logo"
              crossOrigin="anonymous"
              referrerPolicy="no-referrer"
              onError={() => setLogoFailed(true)}
              style={{
                height: `${SLIP_CARD_METRICS.logoMaxHeightMm}mm`,
                maxWidth: `${SLIP_CARD_METRICS.logoMaxWidthMm}mm`,
                width: 'auto',
                objectFit: 'contain',
                display: 'block',
                flexShrink: 0,
              }}
            />
          ) : null}
          <div
            style={{
              fontSize: `${companyFontPt}pt`,
              fontWeight: 700,
              lineHeight: 1.38,
              color: '#111827',
              textAlign: hasValidLogo ? 'left' : 'center',
              overflow: 'visible',
              whiteSpace: 'normal',
              wordBreak: 'keep-all',
              overflowWrap: 'break-word',
            }}
          >
            {resolvedCompanyName}
          </div>
        </div>
        <div
          style={{
            fontSize: '6.6pt',
            fontWeight: 500,
            lineHeight: 1.35,
            color: '#374151',
            marginTop: '0.35mm',
            textAlign: 'center',
            overflow: 'visible',
          }}
        >
          মাস: {monthYearText}
          {!slip.isFinalizedSnapshot ? ' · খসড়া' : ''}
        </div>
      </div>

      {/* 2. Enlarged Employee Profile Photo (18×18 mm square) + Name & ID */}
      <div
        style={{
          flexShrink: 0,
          display: 'flex',
          alignItems: 'center',
          gap: '2.6mm',
          paddingTop: '1.8mm',
          paddingBottom: '1.8mm',
          borderBottom: '0.25mm solid #CBD5E1',
          overflow: 'visible',
        }}
      >
        <div
          style={{
            width: `${SLIP_CARD_METRICS.photoSizeMm}mm`,
            height: `${SLIP_CARD_METRICS.photoSizeMm}mm`,
            minWidth: `${SLIP_CARD_METRICS.photoSizeMm}mm`,
            minHeight: `${SLIP_CARD_METRICS.photoSizeMm}mm`,
            borderRadius: `${SLIP_CARD_METRICS.photoRadiusMm}mm`,
            overflow: 'hidden',
            border: '0.3mm solid #94A3B8',
            backgroundColor: '#F3F4F6',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            flexShrink: 0,
          }}
        >
          {hasValidPhoto ? (
            <img
              src={slip.photoUrl}
              alt={slip.fullName}
              crossOrigin="anonymous"
              referrerPolicy="no-referrer"
              onError={() => setImgFailed(true)}
              style={{
                width: '100%',
                height: '100%',
                objectFit: 'cover',
                objectPosition: 'top center',
                display: 'block',
              }}
            />
          ) : (
            <User
              style={{
                width: '9.5mm',
                height: '9.5mm',
                color: '#6B7280',
              }}
              strokeWidth={1.6}
            />
          )}
        </div>

        <div
          style={{
            minWidth: 0,
            flex: 1,
            display: 'flex',
            flexDirection: 'column',
            justifyContent: 'center',
            overflow: 'visible',
          }}
        >
          <div
            style={{
              fontSize: `${empNameFontPt}pt`,
              fontWeight: 700,
              lineHeight: 1.38,
              color: '#111827',
              whiteSpace: 'normal',
              overflowWrap: 'break-word',
              wordBreak: 'break-word',
              overflow: 'visible',
            }}
          >
            {slip.fullName}
          </div>
          {displayCode && (
            <div
              style={{
                fontSize: '6.8pt',
                fontWeight: 600,
                lineHeight: 1.35,
                color: '#4B5563',
                marginTop: '0.6mm',
                fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
                fontVariantNumeric: 'tabular-nums lining-nums',
                whiteSpace: 'normal',
                overflowWrap: 'break-word',
                overflow: 'visible',
              }}
            >
              ID: {displayCode}
            </div>
          )}
        </div>
      </div>

      {/* 3. Salary Breakdown Rows */}
      <div
        style={{
          display: 'flex',
          flexDirection: 'column',
          justifyContent: 'space-evenly',
          flex: 1,
          paddingTop: '1mm',
          paddingBottom: '1mm',
          overflow: 'visible',
        }}
      >
        {[
          {
            label: 'মোট বেতনের দিন',
            value: `${Number.isFinite(Number(slip.totalDays)) ? Number(slip.totalDays) : 0} দিন`,
          },
          {
            label: 'মাসিক বোনাস',
            value: formatSlipTaka(slip.monthlyBonus ?? 0),
          },
          {
            label: 'মোট বেতন',
            value: formatSlipTaka(slip.grossSalary ?? 0),
            boldValue: true,
          },
          {
            label: 'অগ্রিম টাকা',
            value: formatSlipTaka(slip.totalAdvance ?? 0),
          },
          {
            label: 'নাস্তার বিল',
            value: formatSlipTaka(slip.totalSnack ?? 0),
          },
        ].map((item, idx, arr) => (
          <div
            key={item.label}
            style={{
              display: 'flex',
              alignItems: 'baseline',
              justifyContent: 'space-between',
              gap: '2mm',
              fontSize: '7.4pt',
              lineHeight: 1.36,
              borderBottom:
                idx < arr.length - 1 ? '0.18mm dotted #D1D5DB' : 'none',
              paddingTop: '0.35mm',
              paddingBottom: '0.5mm',
              overflow: 'visible',
            }}
          >
            <span
              style={{
                color: '#374151',
                fontWeight: 500,
                whiteSpace: 'nowrap',
                overflow: 'visible',
              }}
            >
              {item.label}:
            </span>
            <span
              style={{
                color: '#111827',
                fontWeight: item.boldValue ? 700 : 600,
                fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
                fontVariantNumeric: 'tabular-nums lining-nums',
                whiteSpace: 'nowrap',
                overflow: 'visible',
              }}
            >
              {item.value}
            </span>
          </div>
        ))}
      </div>

      {/* 4. Highlighted Net Payable Bar (generous vertical padding so ৳ and digits never touch borders) */}
      <div
        style={{
          flexShrink: 0,
          display: 'flex',
          alignItems: 'baseline',
          justifyContent: 'space-between',
          gap: '2mm',
          backgroundColor: '#F3F4F6',
          border: '0.4mm solid #111827',
          borderRadius: '1.2mm',
          paddingTop: `${SLIP_CARD_METRICS.netBoxPadTopMm}mm`,
          paddingBottom: `${SLIP_CARD_METRICS.netBoxPadBottomMm}mm`,
          paddingLeft: `${SLIP_CARD_METRICS.netBoxPadXMm}mm`,
          paddingRight: `${SLIP_CARD_METRICS.netBoxPadXMm}mm`,
          marginTop: '0.4mm',
          overflow: 'visible',
        }}
      >
        <span
          style={{
            fontSize: '8.2pt',
            fontWeight: 700,
            color: '#111827',
            lineHeight: 1.32,
            whiteSpace: 'nowrap',
            overflow: 'visible',
          }}
        >
          পাওনা টাকা:
        </span>
        <span
          style={{
            fontSize: `${netValueFontPt}pt`,
            fontWeight: 700,
            color: '#111827',
            lineHeight: 1.32,
            fontFamily: '"Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif',
            fontVariantNumeric: 'tabular-nums lining-nums',
            whiteSpace: 'nowrap',
            overflow: 'visible',
          }}
        >
          {payableFormatted}
        </span>
      </div>
    </div>
  );
};
