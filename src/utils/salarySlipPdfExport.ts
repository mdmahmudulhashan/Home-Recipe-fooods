import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';
import {
  SLIP_LAYOUT,
  SLIP_CARD_METRICS,
  SalarySlipItem,
  formatSlipMonthYear,
  formatSlipTaka,
  getCompanyNameFontPt,
  getEmployeeNameFontPt,
  getNetPayableValueFontPt,
  paginateSalarySlips,
} from '../shared/salarySlipLayout.ts';
import { ensureBengaliPrintFontsLoaded } from './salarySheetPdfExport.ts';

export interface SalarySlipPdfOptions {
  companyName: string;
  companyLogo?: string;
  showCutLine?: boolean;
  month: number;
  year: number;
  slips: SalarySlipItem[];
  fileNameSuffix?: string;
  onProgress?: (currentPage: number, totalPages: number) => void;
}

// 96 DPI exact pixel equivalents (1 mm = 96 / 25.4 px = 3.779527559 px)
const MM_TO_PX = 96 / 25.4;
// 1 CSS pt = 4/3 CSS px at 96 DPI
const PT_TO_PX = 4 / 3;

function mm(val: number): string {
  return (val * MM_TO_PX).toFixed(2);
}

function pt(val: number): string {
  return (val * PT_TO_PX).toFixed(2);
}

function escapeHtml(val: any): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

const NEUTRAL_USER_SVG = `
  <svg viewBox="0 0 24 24" fill="none" stroke="#6B7280" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" style="width:${mm(9.5)}px;height:${mm(9.5)}px;display:block;">
    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"></path>
    <circle cx="12" cy="7" r="4"></circle>
  </svg>
`;

/**
 * Crops any loaded image (portrait/landscape/square) into a crisp square JPEG
 * using object-fit: cover + top-biased vertical alignment (ideal for employee headshots),
 * avoiding html2canvas 1.4.1's known object-fit: cover stretching bug.
 * Returns null if CORS prevents canvas export.
 */
function cropImageToSquareCoverDataUrl(img: HTMLImageElement, targetPx = 256): string | null {
  try {
    const natW = img.naturalWidth;
    const natH = img.naturalHeight;
    if (!natW || !natH) return null;

    const canvas = document.createElement('canvas');
    canvas.width = targetPx;
    canvas.height = targetPx;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    ctx.fillStyle = '#F3F4F6';
    ctx.fillRect(0, 0, targetPx, targetPx);

    let sX = 0;
    let sY = 0;
    let sW = natW;
    let sH = natH;

    if (natW > natH) {
      // Landscape -> crop sides equally
      sW = natH;
      sX = Math.round((natW - sW) / 2);
    } else if (natH > natW) {
      // Portrait -> top-biased crop so face/head stays centered and uncut
      sH = natW;
      sY = Math.round((natH - sH) * 0.14);
    }

    ctx.drawImage(img, sX, sY, sW, sH, 0, 0, targetPx, targetPx);
    return canvas.toDataURL('image/jpeg', 0.92);
  } catch {
    return null;
  }
}

function buildSlipHtml(
  slip: SalarySlipItem,
  companyName: string,
  companyLogo: string,
  showCutLine: boolean
): string {
  const resolvedCompanyName = (companyName || 'Home Recipe Foods').trim();
  const slipW = mm(SLIP_LAYOUT.slipWidthMm);
  const slipH = mm(SLIP_LAYOUT.slipHeightMm);
  const padX = mm(SLIP_CARD_METRICS.padXMm);
  const padTop = mm(SLIP_CARD_METRICS.padTopMm);
  const padBot = mm(SLIP_CARD_METRICS.padBottomMm);
  const photoSz = mm(SLIP_CARD_METRICS.photoSizeMm);
  const photoRadius = mm(SLIP_CARD_METRICS.photoRadiusMm);
  const logoH = mm(SLIP_CARD_METRICS.logoMaxHeightMm);
  const logoMaxW = mm(SLIP_CARD_METRICS.logoMaxWidthMm);

  const monthYearText = formatSlipMonthYear(slip.month, slip.year);
  const displayCode = slip.officialEmployeeNumber || slip.employeeCode || '';
  const hasPhoto = Boolean(slip.photoUrl && slip.photoUrl.trim());
  const hasLogo = Boolean(companyLogo && companyLogo.trim());
  const payableFormatted = formatSlipTaka(slip.payableSalary);

  const companyFontPx = pt(getCompanyNameFontPt(resolvedCompanyName));
  const empNameFontPx = pt(getEmployeeNameFontPt(slip.fullName));
  const netValueFontPx = pt(getNetPayableValueFontPt(payableFormatted));

  const borderCss = showCutLine
    ? `${mm(SLIP_CARD_METRICS.borderMm)}px dashed #6B7280`
    : '1px solid #CBD5E1';

  const logoHtml = hasLogo
    ? `<img data-slip-logo="true" src="${escapeHtml(companyLogo)}" alt="Logo" crossOrigin="anonymous" referrerPolicy="no-referrer" style="height:${logoH}px;max-width:${logoMaxW}px;width:auto;object-fit:contain;display:block;flex-shrink:0;" />`
    : '';

  const photoHtml = hasPhoto
    ? `<img data-slip-photo="true" src="${escapeHtml(slip.photoUrl)}" alt="${escapeHtml(slip.fullName)}" crossOrigin="anonymous" referrerPolicy="no-referrer" style="width:100%;height:100%;display:block;" />`
    : NEUTRAL_USER_SVG;

  const rows = [
    {
      label: 'মোট বেতনের দিন',
      value: `${Number.isFinite(Number(slip.totalDays)) ? Number(slip.totalDays) : 0} দিন`,
      bold: false,
    },
    { label: 'মাসিক বোনাস', value: formatSlipTaka(slip.monthlyBonus ?? 0), bold: false },
    { label: 'মোট বেতন', value: formatSlipTaka(slip.grossSalary ?? 0), bold: true },
    { label: 'অগ্রিম টাকা', value: formatSlipTaka(slip.totalAdvance ?? 0), bold: false },
    { label: 'নাস্তার বিল', value: formatSlipTaka(slip.totalSnack ?? 0), bold: false },
  ];

  // Note: Strictly NO overflow:hidden, NO text-overflow:ellipsis, and NO -webkit-line-clamp
  // on any text container because html2canvas 1.4.1 slices Bengali glyph descenders horizontally.
  return `
    <div style="
      width:${slipW}px;
      height:${slipH}px;
      min-width:${slipW}px;
      min-height:${slipH}px;
      max-width:${slipW}px;
      max-height:${slipH}px;
      box-sizing:border-box;
      background:#FFFFFF;
      color:#111827;
      border:${borderCss};
      padding:${padTop}px ${padX}px ${padBot}px ${padX}px;
      display:flex;
      flex-direction:column;
      justify-content:space-between;
      font-family:'Times New Roman','Georgia','Noto Serif Bengali','Noto Sans Bengali','Hind Siliguri',serif;
      overflow:hidden;
      position:relative;
    ">
      <!-- 1. Company Header -->
      <div style="
        flex-shrink:0;
        display:flex;
        flex-direction:column;
        align-items:center;
        justify-content:center;
        border-bottom:1.1px solid #1F2937;
        padding-bottom:${mm(1.4)}px;
        overflow:visible;
      ">
        <div style="
          display:flex;
          align-items:center;
          justify-content:center;
          gap:${mm(1.8)}px;
          width:100%;
          overflow:visible;
        ">
          ${logoHtml}
          <div style="
            font-size:${companyFontPx}px;
            font-weight:700;
            line-height:1.42;
            color:#111827;
            text-align:${hasLogo ? 'left' : 'center'};
            white-space:normal;
            overflow-wrap:break-word;
            overflow:visible;
            padding-bottom:1px;
          ">${escapeHtml(resolvedCompanyName)}</div>
        </div>
        <div style="
          font-size:${pt(6.6)}px;
          font-weight:500;
          line-height:1.38;
          color:#374151;
          margin-top:${mm(0.35)}px;
          text-align:center;
          overflow:visible;
        ">মাস: ${escapeHtml(monthYearText)}${!slip.isFinalizedSnapshot ? ' · খসড়া' : ''}</div>
      </div>

      <!-- 2. Enlarged Employee Photo (18x18 mm square) + Name & ID -->
      <div style="
        flex-shrink:0;
        display:flex;
        align-items:center;
        gap:${mm(2.6)}px;
        padding-top:${mm(1.8)}px;
        padding-bottom:${mm(1.8)}px;
        border-bottom:1px solid #CBD5E1;
        overflow:visible;
      ">
        <div class="slip-photo-box" style="
          width:${photoSz}px;
          height:${photoSz}px;
          min-width:${photoSz}px;
          min-height:${photoSz}px;
          border-radius:${photoRadius}px;
          overflow:hidden;
          border:1.1px solid #94A3B8;
          background:#F3F4F6;
          display:flex;
          align-items:center;
          justify-content:center;
          flex-shrink:0;
        ">${photoHtml}</div>
        <div style="
          min-width:0;
          flex:1;
          display:flex;
          flex-direction:column;
          justify-content:center;
          overflow:visible;
        ">
          <div style="
            font-size:${empNameFontPx}px;
            font-weight:700;
            line-height:1.42;
            color:#111827;
            white-space:normal;
            overflow-wrap:break-word;
            word-break:break-word;
            overflow:visible;
            padding-bottom:1px;
          ">${escapeHtml(slip.fullName)}</div>
          ${
            displayCode
              ? `<div style="
                  font-size:${pt(6.8)}px;
                  font-weight:600;
                  line-height:1.38;
                  color:#4B5563;
                  margin-top:${mm(0.55)}px;
                  font-family:'Times New Roman','Georgia','Noto Serif Bengali','Noto Sans Bengali','Hind Siliguri',serif;
                  font-variant-numeric:tabular-nums lining-nums;
                  white-space:normal;
                  overflow-wrap:break-word;
                  overflow:visible;
                  padding-bottom:1px;
                ">ID: ${escapeHtml(displayCode)}</div>`
              : ''
          }
        </div>
      </div>

      <!-- 3. Salary Breakdown Rows -->
      <div style="
        display:flex;
        flex-direction:column;
        justify-content:space-evenly;
        flex:1;
        padding-top:${mm(1.0)}px;
        padding-bottom:${mm(1.0)}px;
        overflow:visible;
      ">
        ${rows
          .map(
            (r, idx) => `
          <div style="
            display:flex;
            align-items:baseline;
            justify-content:space-between;
            gap:${mm(2.0)}px;
            font-size:${pt(7.4)}px;
            line-height:1.4;
            border-bottom:${idx < rows.length - 1 ? '0.7px dotted #D1D5DB' : 'none'};
            padding-top:${mm(0.35)}px;
            padding-bottom:${mm(0.55)}px;
            overflow:visible;
          ">
            <span style="color:#374151;font-weight:500;white-space:nowrap;overflow:visible;">${r.label}:</span>
            <span style="color:#111827;font-weight:${r.bold ? 700 : 600};font-family:'Times New Roman','Georgia','Noto Serif Bengali','Noto Sans Bengali','Hind Siliguri',serif;font-variant-numeric:tabular-nums lining-nums;white-space:nowrap;overflow:visible;">${escapeHtml(r.value)}</span>
          </div>`
          )
          .join('')}
      </div>

      <!-- 4. Highlighted Net Payable Bar (extra bottom padding offsets html2canvas Bengali baseline) -->
      <div style="
        flex-shrink:0;
        display:flex;
        align-items:baseline;
        justify-content:space-between;
        gap:${mm(2.0)}px;
        background:#F3F4F6;
        border:1.5px solid #111827;
        border-radius:${mm(1.2)}px;
        padding-top:${mm(1.3)}px;
        padding-bottom:${mm(2.3)}px;
        padding-left:${mm(SLIP_CARD_METRICS.netBoxPadXMm)}px;
        padding-right:${mm(SLIP_CARD_METRICS.netBoxPadXMm)}px;
        margin-top:${mm(0.4)}px;
        overflow:visible;
      ">
        <span style="font-size:${pt(8.2)}px;font-weight:700;color:#111827;line-height:1.35;white-space:nowrap;overflow:visible;">পাওনা টাকা:</span>
        <span style="font-size:${netValueFontPx}px;font-weight:700;color:#111827;line-height:1.35;font-family:'Times New Roman','Georgia','Noto Serif Bengali','Noto Sans Bengali','Hind Siliguri',serif;font-variant-numeric:tabular-nums lining-nums;white-space:nowrap;overflow:visible;">${escapeHtml(payableFormatted)}</span>
      </div>
    </div>
  `;
}

async function prepareImagesForPdf(container: HTMLElement, timeoutMs = 4500): Promise<void> {
  const imgs = Array.from(container.querySelectorAll('img'));
  await Promise.all(
    imgs.map(
      (img) =>
        new Promise<void>((resolve) => {
          const isPhoto = img.getAttribute('data-slip-photo') === 'true';

          const fallback = () => {
            if (isPhoto && img.parentElement) {
              img.parentElement.innerHTML = NEUTRAL_USER_SVG;
            } else {
              img.remove();
            }
            resolve();
          };

          const handleLoaded = async () => {
            if (img.naturalWidth === 0 || img.naturalHeight === 0) {
              fallback();
              return;
            }
            try {
              if (typeof img.decode === 'function') {
                await Promise.race([
                  img.decode(),
                  new Promise<void>((r) => setTimeout(r, 1200)),
                ]);
              }
            } catch {
              // ignore decode warning
            }
            if (isPhoto) {
              const cropped = cropImageToSquareCoverDataUrl(img, 256);
              if (cropped) {
                img.src = cropped;
                img.style.width = '100%';
                img.style.height = '100%';
              }
            }
            resolve();
          };

          if (img.complete) {
            void handleLoaded();
            return;
          }

          const timer = setTimeout(fallback, timeoutMs);
          img.addEventListener(
            'load',
            () => {
              clearTimeout(timer);
              void handleLoaded();
            },
            { once: true }
          );
          img.addEventListener(
            'error',
            () => {
              clearTimeout(timer);
              fallback();
            },
            { once: true }
          );
        })
    )
  );
}

/**
 * Exports exact A4 Portrait (210mm × 297mm) PDF where every Salary Slip is
 * physically 76.2mm × 76.2mm (3×3 inch), 6 slips per page (2 cols × 3 rows).
 * Print at 100% / Actual Size to preserve exact 3×3 inch physical dimensions.
 */
export async function exportSalarySlipsToA4Pdf(opts: SalarySlipPdfOptions): Promise<void> {
  const pages = paginateSalarySlips(opts.slips, SLIP_LAYOUT.slipsPerPage);
  if (pages.length === 0) {
    throw new Error('PDF তৈরি করার জন্য কোনো Salary Slip নির্বাচন করা হয়নি।');
  }

  await ensureBengaliPrintFontsLoaded(4000);

  const pageW = SLIP_LAYOUT.a4WidthMm * MM_TO_PX; // ~793.7 px
  const pageH = SLIP_LAYOUT.a4HeightMm * MM_TO_PX; // ~1122.5 px
  const padX = SLIP_LAYOUT.pagePadXMm * MM_TO_PX;
  const padY = SLIP_LAYOUT.pagePadYMm * MM_TO_PX;
  const gapX = SLIP_LAYOUT.gapXMm * MM_TO_PX;
  const gapY = SLIP_LAYOUT.gapYMm * MM_TO_PX;
  const slipW = SLIP_LAYOUT.slipWidthMm * MM_TO_PX;
  const slipH = SLIP_LAYOUT.slipHeightMm * MM_TO_PX;

  const stage = document.createElement('div');
  stage.id = 'salary-slip-pdf-stage';
  stage.style.cssText = `
    position: fixed;
    left: -14000px;
    top: 0;
    width: ${pageW.toFixed(2)}px;
    height: ${pageH.toFixed(2)}px;
    background: #FFFFFF;
    z-index: -1;
    pointer-events: none;
    box-sizing: border-box;
  `;
  document.body.appendChild(stage);

  try {
    const pdf = new jsPDF({
      orientation: 'portrait',
      unit: 'mm',
      format: [SLIP_LAYOUT.a4WidthMm, SLIP_LAYOUT.a4HeightMm],
      compress: true,
    });

    for (let p = 0; p < pages.length; p++) {
      opts.onProgress?.(p + 1, pages.length);
      const pageSlips = pages[p];

      const cardsHtml = pageSlips
        .map((slip) =>
          buildSlipHtml(slip, opts.companyName, opts.companyLogo || '', opts.showCutLine !== false)
        )
        .join('');

      stage.innerHTML = `
        <div id="slip-pdf-page" style="
          width:${pageW.toFixed(2)}px;
          height:${pageH.toFixed(2)}px;
          box-sizing:border-box;
          background:#FFFFFF;
          padding:${padY.toFixed(2)}px ${padX.toFixed(2)}px;
          display:grid;
          grid-template-columns:repeat(2, ${slipW.toFixed(2)}px);
          grid-template-rows:repeat(3, ${slipH.toFixed(2)}px);
          column-gap:${gapX.toFixed(2)}px;
          row-gap:${gapY.toFixed(2)}px;
          justify-content:center;
          align-content:center;
          font-family:'Times New Roman','Georgia','Noto Serif Bengali','Noto Sans Bengali','Hind Siliguri',serif;
        ">
          ${cardsHtml}
        </div>
      `;

      const pageEl = stage.querySelector('#slip-pdf-page') as HTMLElement;
      await prepareImagesForPdf(pageEl, 4500);

      // Brief tick so replaced data URLs commit before rasterization
      await new Promise<void>((resolve) =>
        requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
      );

      const canvas = await html2canvas(pageEl, {
        scale: 2,
        backgroundColor: '#FFFFFF',
        useCORS: true,
        allowTaint: false,
        logging: false,
        scrollX: 0,
        scrollY: 0,
        width: Math.round(pageW),
        height: Math.round(pageH),
      });

      const imgData = canvas.toDataURL('image/jpeg', 0.95);

      if (p > 0) {
        pdf.addPage([SLIP_LAYOUT.a4WidthMm, SLIP_LAYOUT.a4HeightMm], 'portrait');
      }
      pdf.addImage(
        imgData,
        'JPEG',
        0,
        0,
        SLIP_LAYOUT.a4WidthMm,
        SLIP_LAYOUT.a4HeightMm,
        undefined,
        'FAST'
      );
    }

    const suffix = opts.fileNameSuffix ? `_${opts.fileNameSuffix}` : '';
    const fileName = `salary_slips_${opts.year}_${String(opts.month).padStart(2, '0')}${suffix}_3x3_A4.pdf`;
    pdf.save(fileName);
  } finally {
    stage.remove();
  }
}
