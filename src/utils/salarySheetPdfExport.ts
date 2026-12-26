import html2canvas from 'html2canvas';
import { jsPDF } from 'jspdf';

export const LEGAL_LANDSCAPE_WIDTH_MM = 355.6; // 14 inch
export const LEGAL_LANDSCAPE_HEIGHT_MM = 215.9; // 8.5 inch
const MARGIN_X_MM = 9;
const MARGIN_TOP_MM = 8;
const MARGIN_BOTTOM_MM = 8;
const PRINTABLE_WIDTH_MM = LEGAL_LANDSCAPE_WIDTH_MM - MARGIN_X_MM * 2; // 337.6mm
const PRINTABLE_HEIGHT_MM = LEGAL_LANDSCAPE_HEIGHT_MM - MARGIN_TOP_MM - MARGIN_BOTTOM_MM; // 199.9mm

// 96 DPI proportional pixel viewport matching Legal Landscape printable area
const STAGE_WIDTH_PX = 1276;
const MAX_PAGE_CONTENT_HEIGHT_PX = 716;

export const SALARY_COLUMN_WIDTHS = [
  '3.5%',  // ক্রমিক
  '21.5%', // কর্মচারীর নাম (বাম পাশে বর্গাকার প্রোফাইল ছবিসহ)
  '7.0%',  // মূল বেতন
  '6.8%',  // দৈনিক বেতন
  '7.2%',  // মাসের কার্যদিবস
  '6.2%',  // মোট শুক্রবার
  '7.3%',  // মাসিক বোনাস
  '8.5%',  // মোট Salary
  '6.5%',  // অগ্রিম
  '6.0%',  // নাস্তা
  '10.0%', // সর্বশেষ প্রদেয় বেতন
  '9.5%',  // গ্রহণকারীর স্বাক্ষর
] as const;

export interface SalaryPdfExportInput {
  companyName: string;
  companyAddress: string;
  monthLabel: string;
  year: number;
  departmentName: string;
  totalCalendarDays: number;
  totalFridays: number;
  rows: any[];
  totals: {
    basicSalary: number;
    monthlyBonus: number;
    grossSalary: number;
    totalAdvance: number;
    totalSnack: number;
    payableSalary: number;
  };
}

/**
 * Ensures Hind Siliguri, Noto Sans Bengali, and Inter fonts are fully loaded
 * before opening the print dialog or generating Legal Landscape PDF.
 */
export async function ensureBengaliPrintFontsLoaded(timeoutMs = 3500): Promise<void> {
  if (typeof document === 'undefined' || !('fonts' in document)) return;
  try {
    const bnSample = 'হোম রেসিপি ফুডস্ মাসিক সেলারি শিট যুক্তাক্ষর';
    const fontLoads = Promise.allSettled([
      document.fonts.load('400 12px "Noto Serif Bengali"', bnSample),
      document.fonts.load('500 12px "Noto Serif Bengali"', bnSample),
      document.fonts.load('600 12px "Noto Serif Bengali"', bnSample),
      document.fonts.load('700 16px "Noto Serif Bengali"', bnSample),
      document.fonts.load('400 12px "Noto Sans Bengali"', bnSample),
      document.fonts.load('600 12px "Noto Sans Bengali"', bnSample),
      document.fonts.load('400 12px "Hind Siliguri"', bnSample),
      document.fonts.load('600 12px "Hind Siliguri"', bnSample),
      document.fonts.load('700 16px "Hind Siliguri"', bnSample),
      document.fonts.ready,
    ]);
    await Promise.race([
      fontLoads,
      new Promise<void>((resolve) => setTimeout(resolve, timeoutMs)),
    ]);
  } catch {
    // Non-fatal fallback if offline
  }
}

function escapeHtml(val: any): string {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

function buildColGroupHtml(): string {
  return `<colgroup>${SALARY_COLUMN_WIDTHS.map((w) => `<col style="width:${w};" />`).join('')}</colgroup>`;
}

function buildHeaderHtml(input: SalaryPdfExportInput, compact = false): string {
  if (compact) {
    return `
      <div style="display:flex;justify-content:space-between;align-items:flex-end;border-bottom:1.5px solid #1C1917;padding-bottom:6px;margin-bottom:8px;">
        <div>
          <span style="font-size:15px;font-weight:700;color:#1C1917;">${escapeHtml(input.companyName)}</span>
          <span style="font-size:11px;font-weight:400;color:#57534E;margin-left:8px;">${escapeHtml(input.companyAddress)}</span>
        </div>
        <div style="font-size:11.5px;font-weight:600;color:#1C1917;border:1px solid #1C1917;border-radius:4px;padding:2px 10px;">
          মাসিক বেতন শিট (Salary Sheet) — ${escapeHtml(input.monthLabel)} ${input.year} · বিভাগ: ${escapeHtml(input.departmentName)}
        </div>
      </div>
    `;
  }
  return `
    <div style="text-align:center;border-bottom:2px solid #1C1917;padding-bottom:8px;margin-bottom:10px;">
      <div style="font-size:21px;font-weight:700;color:#1C1917;line-height:1.22;">${escapeHtml(input.companyName)}</div>
      <div style="font-size:12px;font-weight:400;color:#57534E;margin-top:2px;">${escapeHtml(input.companyAddress)}</div>
      <div style="display:inline-block;margin-top:6px;padding:3px 14px;border:1px solid #1C1917;border-radius:4px;font-size:12px;font-weight:600;color:#1C1917;">
        মাসিক বেতন শিট (Salary Sheet) — ${escapeHtml(input.monthLabel)} ${input.year} · বিভাগ: ${escapeHtml(input.departmentName)}
      </div>
    </div>
  `;
}

function buildTheadHtml(): string {
  const thBase =
    'background:#F5F4EF;border:1px solid #1C1917;padding:6px 5px;font-size:10.5px;font-weight:600;color:#1C1917;vertical-align:middle;line-height:1.25;white-space:normal;word-break:keep-all;';
  return `
    <thead>
      <tr>
        <th style="${thBase}text-align:center;">ক্রমিক</th>
        <th style="${thBase}text-align:left;">কর্মচারীর নাম</th>
        <th style="${thBase}text-align:right;">মূল বেতন</th>
        <th style="${thBase}text-align:right;">দৈনিক বেতন</th>
        <th style="${thBase}text-align:center;">মাসের কার্যদিবস</th>
        <th style="${thBase}text-align:center;">মোট শুক্রবার</th>
        <th style="${thBase}text-align:right;">মাসিক বোনাস</th>
        <th style="${thBase}text-align:right;">মোট Salary</th>
        <th style="${thBase}text-align:right;">অগ্রিম</th>
        <th style="${thBase}text-align:right;">নাস্তা</th>
        <th style="${thBase}text-align:right;">সর্বশেষ প্রদেয় বেতন</th>
        <th style="${thBase}text-align:center;">গ্রহণকারীর স্বাক্ষর</th>
      </tr>
    </thead>
  `;
}

const SHEET_NEUTRAL_USER_SVG = `
  <svg viewBox="0 0 24 24" fill="none" stroke="#6B7280" stroke-width="1.7" stroke-linecap="round" stroke-linejoin="round" style="width:16px;height:16px;display:block;">
    <path d="M19 21v-2a4 4 0 0 0-4-4H9a4 4 0 0 0-4 4v2"></path>
    <circle cx="12" cy="7" r="4"></circle>
  </svg>
`;

/**
 * Offscreen square cover-crop helper matching object-fit: cover + object-position: top center.
 * Prevents html2canvas stretching and gracefully returns null if CORS blocks canvas export.
 */
function cropSheetPhotoToSquareDataUrl(img: HTMLImageElement, targetPx = 128): string | null {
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
      sW = natH;
      sX = Math.round((natW - sW) / 2);
    } else if (natH > natW) {
      sH = natW;
      sY = Math.round((natH - sH) * 0.14);
    }

    ctx.drawImage(img, sX, sY, sW, sH, 0, 0, targetPx, targetPx);
    return canvas.toDataURL('image/jpeg', 0.9);
  } catch {
    return null;
  }
}

async function resolvePreparedPhotoMap(rows: any[]): Promise<Record<string, string>> {
  const uniqueUrls = Array.from(
    new Set(
      rows
        .map((r) => String(r?.photoUrl || '').trim())
        .filter((u) => u.length > 0)
    )
  );
  const result: Record<string, string> = {};
  if (uniqueUrls.length === 0) return result;

  // Load in modest concurrency batches so large payroll sheets stay fast and safe
  const concurrency = 12;
  for (let i = 0; i < uniqueUrls.length; i += concurrency) {
    const slice = uniqueUrls.slice(i, i + concurrency);
    await Promise.all(
      slice.map(
        (url) =>
          new Promise<void>((resolve) => {
            const img = new Image();
            img.crossOrigin = 'anonymous';
            img.referrerPolicy = 'no-referrer';
            let settled = false;
            const done = () => {
              if (settled) return;
              settled = true;
              clearTimeout(timer);
              resolve();
            };
            const timer = setTimeout(done, 4000);
            img.onload = () => {
              const cropped = cropSheetPhotoToSquareDataUrl(img, 128);
              if (cropped) {
                result[url] = cropped;
              }
              done();
            };
            img.onerror = done;
            img.src = url;
          })
      )
    );
  }
  return result;
}

function buildRowHtml(
  r: any,
  idx: number,
  input: SalaryPdfExportInput,
  photoDataMap: Record<string, string>
): string {
  const monthTotalDays = Number(r.totalCalendarDays) || input.totalCalendarDays;
  const monthFridays = Number(r.totalFridaysInMonth) || input.totalFridays;
  const displayEmpCode = r.officialEmployeeNumber || r.employeeCode || '';
  const rowBg = r.isTerminated ? '#FFFBEB' : '#FFFFFF';
  const tdBase = `border:1px solid #44403C;padding:5px 6px;vertical-align:middle;background:${rowBg};color:#1C1917;line-height:1.28;`;
  const numFont = 'font-family:"Times New Roman","Georgia","Noto Serif Bengali","Noto Sans Bengali","Hind Siliguri",serif;font-variant-numeric:tabular-nums lining-nums;white-space:nowrap;';
  const rawPhotoUrl = String(r.photoUrl || '').trim();
  const preparedPhotoSrc = rawPhotoUrl ? photoDataMap[rawPhotoUrl] : '';

  const photoHtml = preparedPhotoSrc
    ? `<img src="${escapeHtml(preparedPhotoSrc)}" alt="${escapeHtml(r.fullName)}" style="width:30px;height:30px;display:block;border-radius:4px;border:1px solid #CBD5E1;object-fit:cover;object-position:top center;" />`
    : `<div style="width:30px;height:30px;border-radius:4px;border:1px solid #CBD5E1;background:#F3F4F6;display:flex;align-items:center;justify-content:center;">${SHEET_NEUTRAL_USER_SVG}</div>`;

  return `
    <tr data-row-idx="${idx}">
      <td style="${tdBase}${numFont}text-align:center;font-size:11px;font-weight:500;color:#57534E;">${idx + 1}</td>
      <td style="${tdBase}text-align:left;vertical-align:middle;">
        <div style="display:flex;align-items:center;gap:8px;min-width:0;">
          <div style="width:30px;height:30px;min-width:30px;min-height:30px;flex-shrink:0;overflow:hidden;border-radius:4px;">${photoHtml}</div>
          <div style="min-width:0;flex:1;word-wrap:break-word;overflow-wrap:break-word;">
            <div style="font-size:11.5px;font-weight:600;color:#1C1917;line-height:1.3;">${escapeHtml(r.fullName)}</div>
            <div style="font-size:9.8px;font-weight:400;color:#78716C;margin-top:1px;${numFont}">ID: ${escapeHtml(displayEmpCode)}</div>
            <div style="font-size:9.8px;font-weight:400;color:#57534E;margin-top:1px;">বিভাগ: ${escapeHtml(r.departmentName || 'অনির্ধারিত')}</div>
            ${
              r.isTerminated
                ? `<div style="font-size:9.3px;font-weight:500;color:#B45309;margin-top:1px;">অব্যাহতি: ${escapeHtml(r.lastWorkingDay || r.terminationDate)}</div>`
                : ''
            }
          </div>
        </div>
      </td>
      <td style="${tdBase}${numFont}text-align:right;font-size:11px;font-weight:500;">${(Number(r.basicSalary) || 0).toLocaleString('en-IN')}</td>
      <td style="${tdBase}${numFont}text-align:right;font-size:11px;font-weight:500;color:#57534E;">${(Number(r.dailySalary) || 0).toLocaleString('en-IN')}</td>
      <td style="${tdBase}${numFont}text-align:center;font-size:11px;font-weight:600;">${monthTotalDays} দিন</td>
      <td style="${tdBase}${numFont}text-align:center;font-size:11px;font-weight:500;">${monthFridays} টি</td>
      <td style="${tdBase}${numFont}text-align:right;font-size:11px;font-weight:500;color:#14532D;">${(Number(r.monthlyBonus) || 0).toLocaleString('en-IN')} ৳</td>
      <td style="${tdBase}${numFont}text-align:right;font-size:11px;font-weight:600;">${(Number(r.grossSalary) || 0).toLocaleString('en-IN')} ৳</td>
      <td style="${tdBase}${numFont}text-align:right;font-size:11px;font-weight:500;color:#B91C1C;">${(Number(r.totalAdvance) || 0).toLocaleString('en-IN')}</td>
      <td style="${tdBase}${numFont}text-align:right;font-size:11px;font-weight:500;color:#B91C1C;">${(Number(r.totalSnack) || 0).toLocaleString('en-IN')}</td>
      <td style="${tdBase}${numFont}text-align:right;font-size:12px;font-weight:700;color:#14532D;">${(Number(r.payableSalary) || 0).toLocaleString('en-IN')} ৳</td>
      <td style="${tdBase}text-align:center;"><div style="height:22px;"></div></td>
    </tr>
  `;
}

function buildTfootHtml(input: SalaryPdfExportInput): string {
  const tfBase =
    'background:#F5F4EF;border:1px solid #1C1917;border-top:2px solid #1C1917;padding:7px 6px;font-weight:700;color:#1C1917;vertical-align:middle;';
  const numFont = 'font-family:"Times New Roman","Georgia","Noto Serif Bengali","Noto Sans Bengali","Hind Siliguri",serif;font-variant-numeric:tabular-nums lining-nums;white-space:nowrap;';
  return `
    <tfoot>
      <tr>
        <td colspan="2" style="${tfBase}text-align:right;font-size:11.5px;">সর্বমোট সারসংক্ষেপ (${input.rows.length} জন):</td>
        <td style="${tfBase}${numFont}text-align:right;font-size:11px;">${input.totals.basicSalary.toLocaleString('en-IN')}</td>
        <td style="${tfBase}${numFont}text-align:right;font-size:11px;">—</td>
        <td style="${tfBase}${numFont}text-align:center;font-size:11px;">${input.totalCalendarDays} দিন</td>
        <td style="${tfBase}${numFont}text-align:center;font-size:11px;">${input.totalFridays} টি</td>
        <td style="${tfBase}${numFont}text-align:right;font-size:11px;color:#14532D;">${input.totals.monthlyBonus.toLocaleString('en-IN')} ৳</td>
        <td style="${tfBase}${numFont}text-align:right;font-size:11px;">${input.totals.grossSalary.toLocaleString('en-IN')} ৳</td>
        <td style="${tfBase}${numFont}text-align:right;font-size:11px;color:#B91C1C;">${input.totals.totalAdvance.toLocaleString('en-IN')}</td>
        <td style="${tfBase}${numFont}text-align:right;font-size:11px;color:#B91C1C;">${input.totals.totalSnack.toLocaleString('en-IN')}</td>
        <td style="${tfBase}${numFont}text-align:right;font-size:12px;color:#14532D;">${input.totals.payableSalary.toLocaleString('en-IN')} ৳</td>
        <td style="${tfBase}text-align:center;font-size:10.5px;font-weight:600;color:#57534E;">অনুমোদিত</td>
      </tr>
    </tfoot>
  `;
}

function buildSignatureHtml(): string {
  const labels = ['প্রস্তুতকারীর স্বাক্ষর', 'যাচাইকারীর স্বাক্ষর', 'অনুমোদনকারীর স্বাক্ষর'];
  return `
    <div style="display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:36px;margin-top:26px;padding-top:10px;color:#1C1917;">
      ${labels
        .map(
          (label) => `
          <div>
            <div style="height:44px;"></div>
            <div style="border-top:1px solid #1C1917;padding-top:6px;text-align:center;font-size:12px;font-weight:700;color:#1C1917;white-space:nowrap;">${label}</div>
            <div style="margin-top:8px;font-size:11px;color:#1C1917;">
              <div style="display:flex;align-items:flex-end;gap:6px;margin-bottom:6px;">
                <span style="font-weight:500;">নাম:</span>
                <span style="flex:1;border-bottom:1px solid #57534E;height:14px;"></span>
              </div>
              <div style="display:flex;align-items:flex-end;gap:6px;">
                <span style="font-weight:500;">পদবি:</span>
                <span style="flex:1;border-bottom:1px solid #57534E;height:14px;"></span>
              </div>
            </div>
          </div>
        `
        )
        .join('')}
    </div>
  `;
}

interface PdfPageSpec {
  compactHeader: boolean;
  rowIndices: number[];
  includeTotals: boolean;
  includeSignature: boolean;
}

export async function exportSalarySheetToLegalLandscapePdf(
  input: SalaryPdfExportInput,
  monthNum: number
): Promise<void> {
  if (!input.rows || input.rows.length === 0) {
    throw new Error('এক্সপোর্ট করার জন্য কোনো বেতন তথ্য পাওয়া যায়নি।');
  }

  await ensureBengaliPrintFontsLoaded();

  const stage = document.createElement('div');
  stage.id = 'salary-pdf-stage';
  stage.style.cssText = `
    position: fixed;
    left: -12000px;
    top: 0;
    width: ${STAGE_WIDTH_PX}px;
    background: #ffffff;
    color: #1C1917;
    font-family: "Times New Roman", "Georgia", "Noto Serif Bengali", "Noto Sans Bengali", "Hind Siliguri", serif;
    z-index: -1;
    pointer-events: none;
    box-sizing: border-box;
  `;
  document.body.appendChild(stage);

  try {
    const photoDataMap = await resolvePreparedPhotoMap(input.rows);
    const rowHtmls = input.rows.map((r, idx) => buildRowHtml(r, idx, input, photoDataMap));
    const colGroup = buildColGroupHtml();
    const thead = buildTheadHtml();
    const tfoot = buildTfootHtml(input);
    const sigHtml = buildSignatureHtml();

    // Step 1: Measure exact rendered heights in the browser DOM
    stage.innerHTML = `
      <div id="m-first-header">${buildHeaderHtml(input, false)}</div>
      <div id="m-next-header">${buildHeaderHtml(input, true)}</div>
      <table style="width:100%;table-layout:fixed;border-collapse:collapse;">
        ${colGroup}
        ${thead}
        <tbody>${rowHtmls.join('')}</tbody>
        ${tfoot}
      </table>
      <div id="m-sig">${sigHtml}</div>
    `;

    const firstHeaderH = (stage.querySelector('#m-first-header') as HTMLElement)?.offsetHeight || 95;
    const nextHeaderH = (stage.querySelector('#m-next-header') as HTMLElement)?.offsetHeight || 42;
    const theadH = (stage.querySelector('thead') as HTMLElement)?.offsetHeight || 34;
    const tfootH = (stage.querySelector('tfoot') as HTMLElement)?.offsetHeight || 34;
    const sigH = (stage.querySelector('#m-sig') as HTMLElement)?.offsetHeight || 135;
    const rowEls = Array.from(stage.querySelectorAll('tbody tr')) as HTMLElement[];
    const rowHeights = rowEls.map((el) => el.offsetHeight || 48);

    // Step 2: Paginate cleanly without splitting any employee row or signature block
    const pages: PdfPageSpec[] = [];
    let currentRows: number[] = [];
    let currentHeaderH = firstHeaderH;
    let usedH = currentHeaderH + theadH;

    for (let i = 0; i < input.rows.length; i++) {
      const rh = rowHeights[i];
      if (currentRows.length > 0 && usedH + rh > MAX_PAGE_CONTENT_HEIGHT_PX) {
        pages.push({
          compactHeader: pages.length > 0,
          rowIndices: currentRows,
          includeTotals: false,
          includeSignature: false,
        });
        currentRows = [i];
        currentHeaderH = nextHeaderH;
        usedH = currentHeaderH + theadH + rh;
      } else {
        currentRows.push(i);
        usedH += rh;
      }
    }

    // Place Totals row & Signature block on the last page (or a clean new final page if tight)
    if (usedH + tfootH <= MAX_PAGE_CONTENT_HEIGHT_PX) {
      usedH += tfootH;
      if (usedH + sigH <= MAX_PAGE_CONTENT_HEIGHT_PX) {
        pages.push({
          compactHeader: pages.length > 0,
          rowIndices: currentRows,
          includeTotals: true,
          includeSignature: true,
        });
      } else {
        pages.push({
          compactHeader: pages.length > 0,
          rowIndices: currentRows,
          includeTotals: true,
          includeSignature: false,
        });
        pages.push({
          compactHeader: true,
          rowIndices: [],
          includeTotals: false,
          includeSignature: true,
        });
      }
    } else {
      pages.push({
        compactHeader: pages.length > 0,
        rowIndices: currentRows,
        includeTotals: false,
        includeSignature: false,
      });
      pages.push({
        compactHeader: true,
        rowIndices: [],
        includeTotals: true,
        includeSignature: true,
      });
    }

    // Step 3: Render each Legal Landscape page into high-DPI canvas -> jsPDF
    const pdf = new jsPDF({
      orientation: 'landscape',
      unit: 'mm',
      format: [LEGAL_LANDSCAPE_WIDTH_MM, LEGAL_LANDSCAPE_HEIGHT_MM],
      compress: true,
    });

    const totalPages = pages.length;

    for (let p = 0; p < totalPages; p++) {
      const spec = pages[p];
      const pageRowsHtml = spec.rowIndices.map((idx) => rowHtmls[idx]).join('');
      const hasTable = spec.rowIndices.length > 0 || spec.includeTotals;

      stage.innerHTML = `
        <div id="pdf-page-canvas" style="width:${STAGE_WIDTH_PX}px;min-height:738px;display:flex;flex-direction:column;justify-content:space-between;background:#ffffff;color:#1C1917;font-family:'Times New Roman','Georgia','Noto Serif Bengali','Noto Sans Bengali','Hind Siliguri',serif;box-sizing:border-box;">
          <div>
            ${buildHeaderHtml(input, spec.compactHeader)}
            ${
              hasTable
                ? `<table style="width:100%;table-layout:fixed;border-collapse:collapse;">
                    ${colGroup}
                    ${thead}
                    ${pageRowsHtml ? `<tbody>${pageRowsHtml}</tbody>` : ''}
                    ${spec.includeTotals ? tfoot : ''}
                  </table>`
                : ''
            }
            ${spec.includeSignature ? sigHtml : ''}
          </div>
          <div style="display:flex;justify-content:space-between;align-items:center;border-top:1px solid #E5E7EB;padding-top:5px;margin-top:8px;font-size:10px;color:#57534E;">
            <span>${escapeHtml(input.companyName)} · মাসিক সেলারি শিট (${escapeHtml(input.monthLabel)} ${input.year})</span>
            <span style="font-weight:600;">পৃষ্ঠা ${p + 1} / ${totalPages}</span>
          </div>
        </div>
      `;

      const pageEl = stage.querySelector('#pdf-page-canvas') as HTMLElement;
      const canvas = await html2canvas(pageEl, {
        scale: 2,
        backgroundColor: '#ffffff',
        useCORS: true,
        logging: false,
      });

      const imgData = canvas.toDataURL('image/png');
      const renderedHeightMm = Math.min(
        PRINTABLE_HEIGHT_MM,
        (canvas.height * PRINTABLE_WIDTH_MM) / canvas.width
      );

      if (p > 0) {
        pdf.addPage([LEGAL_LANDSCAPE_WIDTH_MM, LEGAL_LANDSCAPE_HEIGHT_MM], 'landscape');
      }
      pdf.addImage(
        imgData,
        'PNG',
        MARGIN_X_MM,
        MARGIN_TOP_MM,
        PRINTABLE_WIDTH_MM,
        renderedHeightMm,
        undefined,
        'FAST'
      );
    }

    const fileName = `salary_sheet_${input.year}_${String(monthNum).padStart(2, '0')}_legal_landscape.pdf`;
    pdf.save(fileName);
  } finally {
    stage.remove();
  }
}
