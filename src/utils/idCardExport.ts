import { toPng } from 'html-to-image';
import { jsPDF } from 'jspdf';
import { IdCardEmployeeData } from '../components/IdCardPreview.tsx';

// Standard CR80 Card Dimensions in millimeters (Portrait)
export const CR80_WIDTH_MM = 54;
export const CR80_HEIGHT_MM = 85.6;

// A4 Landscape Sheet Geometry (Exact millimeter constants shared by Print, Preview & PDF)
export const A4_LANDSCAPE_W_MM = 297;
export const A4_LANDSCAPE_H_MM = 210;
export const A4_COLS = 5;
export const CARDS_PER_A4_LANDSCAPE_PAGE = A4_COLS; // 5 employees per page (5 Back + 5 Front)
export const A4_COL_GAP_MM = 2.5; // 5*54 + 4*2.5 = 280mm
export const A4_ROW_GAP_MM = 12; // 2*85.6 + 12 = 183.2mm
export const A4_MARGIN_X_MM = (A4_LANDSCAPE_W_MM - (A4_COLS * CR80_WIDTH_MM + (A4_COLS - 1) * A4_COL_GAP_MM)) / 2; // 8.5mm
export const A4_MARGIN_Y_MM = (A4_LANDSCAPE_H_MM - (2 * CR80_HEIGHT_MM + A4_ROW_GAP_MM)) / 2; // 13.4mm
export const A4_CENTER_FOLD_Y_MM = A4_LANDSCAPE_H_MM / 2; // 105mm (exact midpoint)

export function getTotalA4LandscapePages(employeeCount: number): number {
  if (employeeCount <= 0) return 0;
  return Math.ceil(employeeCount / CARDS_PER_A4_LANDSCAPE_PAGE);
}

/**
 * Waits until Bangla/English web fonts and all <img> elements in a container
 * are fully loaded and decoded before starting Print or PDF capture.
 */
export async function ensurePrintFontsAndImagesReady(
  container?: HTMLElement | null
): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts) {
    try {
      const bnSample = 'হোম রেসিপি ফুডস্ যুক্তাক্ষর কখগঘ';
      await Promise.allSettled([
        document.fonts.load('400 14px "Noto Serif Bengali"', bnSample),
        document.fonts.load('500 14px "Noto Serif Bengali"', bnSample),
        document.fonts.load('600 14px "Noto Serif Bengali"', bnSample),
        document.fonts.load('700 16px "Noto Serif Bengali"', bnSample),
        document.fonts.load('400 14px "Noto Sans Bengali"', bnSample),
        document.fonts.load('600 14px "Noto Sans Bengali"', bnSample),
        document.fonts.load('700 16px "Noto Sans Bengali"', bnSample),
        document.fonts.load('400 14px "Hind Siliguri"', bnSample),
        document.fonts.load('600 14px "Hind Siliguri"', bnSample),
        document.fonts.load('700 16px "Hind Siliguri"', bnSample),
      ]);
      await document.fonts.ready;
    } catch {
      // Proceed gracefully if browser blocks explicit font loading
    }
  }

  if (container) {
    const imgs = Array.from(container.querySelectorAll('img'));
    await Promise.all(
      imgs.map(async (img) => {
        if (!img.complete) {
          await new Promise<void>((resolve) => {
            const done = () => {
              img.removeEventListener('load', done);
              img.removeEventListener('error', done);
              resolve();
            };
            img.addEventListener('load', done, { once: true });
            img.addEventListener('error', done, { once: true });
            window.setTimeout(done, 4000);
          });
        }
        if (typeof img.decode === 'function') {
          try {
            await img.decode();
          } catch {
            // Ignore decode errors on placeholder/broken external URLs
          }
        }
      })
    );
  }
}

/**
 * Captures an HTML element into a lossless, high-DPI PNG data URL.
 * Attempts font embedding first for accurate Hind Siliguri/Inter shaping,
 * falling back cleanly to skipFonts: true if CORS restricts cssRules.
 */
export async function captureElementToImageData(element: HTMLElement): Promise<string> {
  const baseOptions = {
    pixelRatio: 4, // High-resolution 4x DPI (~600 DPI on CR80 card) for razor-sharp print & PDF text/QR
    backgroundColor: '#FFFFFF',
    cacheBust: false,
    imagePlaceholder:
      'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
  };

  try {
    return await toPng(element, {
      ...baseOptions,
      skipFonts: false,
    });
  } catch {
    return await toPng(element, {
      ...baseOptions,
      skipFonts: true,
      fontEmbedCSS: '',
    });
  }
}

/**
 * Physically rotates a PNG data URL by 180 degrees using an off-screen HTML5 Canvas.
 * Ensures the Back Side is genuinely upside-down inside the exported PDF bytes,
 * not merely rotated visually with CSS.
 */
export async function rotateImageDataUrl180(dataUrl: string): Promise<string> {
  return new Promise<string>((resolve, reject) => {
    const img = new Image();
    img.onload = () => {
      const canvas = document.createElement('canvas');
      canvas.width = img.naturalWidth || img.width;
      canvas.height = img.naturalHeight || img.height;
      const ctx = canvas.getContext('2d');
      if (!ctx) {
        reject(new Error('Canvas 2D context unavailable'));
        return;
      }
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.imageSmoothingEnabled = false;
      ctx.translate(canvas.width, canvas.height);
      ctx.rotate(Math.PI);
      ctx.drawImage(img, 0, 0);
      resolve(canvas.toDataURL('image/png'));
    };
    img.onerror = () => reject(new Error('Failed to load image for 180° rotation'));
    img.src = dataUrl;
  });
}

export interface BulkExportItem {
  employee: IdCardEmployeeData;
  frontElement: HTMLElement | null;
  backElement: HTMLElement | null;
}

/**
 * Draws crisp vector crop marks and subtle dashed cut/fold lines outside card boundaries
 * on an A4 Landscape page without ever touching or clipping card artwork.
 */
function drawA4LandscapeCutAndAlignmentMarks(pdf: jsPDF, cardsOnThisPage: number): void {
  const markOffset = 0.3;
  const markLen = 0.9;

  // Center horizontal dashed fold/cut line across sheet (exact midpoint: 105mm)
  pdf.setDrawColor(148, 163, 184); // #94A3B8
  pdf.setLineWidth(0.2);
  pdf.setLineDashPattern([2, 1.5], 0);
  pdf.line(
    A4_MARGIN_X_MM - 4,
    A4_CENTER_FOLD_Y_MM,
    A4_LANDSCAPE_W_MM - A4_MARGIN_X_MM + 4,
    A4_CENTER_FOLD_Y_MM
  );

  // Subtle corner alignment ticks at sheet margins
  pdf.setLineDashPattern([], 0);
  pdf.setDrawColor(100, 116, 139); // #64748B
  pdf.setLineWidth(0.18);

  const drawCardCropMarks = (x: number, y: number) => {
    const w = CR80_WIDTH_MM;
    const h = CR80_HEIGHT_MM;

    // Subtle hairline trim frame right outside the card
    pdf.setDrawColor(203, 213, 225); // #CBD5E1
    pdf.setLineWidth(0.15);
    pdf.rect(x, y, w, h, 'S');

    // Crisp dark corner alignment marks (strictly outside card area)
    pdf.setDrawColor(71, 85, 105); // #475569
    pdf.setLineWidth(0.22);

    // Top-left
    pdf.line(x - markOffset - markLen, y, x - markOffset, y);
    pdf.line(x, y - markOffset - markLen, x, y - markOffset);
    // Top-right
    pdf.line(x + w + markOffset, y, x + w + markOffset + markLen, y);
    pdf.line(x + w, y - markOffset - markLen, x + w, y - markOffset);
    // Bottom-left
    pdf.line(x - markOffset - markLen, y + h, x - markOffset, y + h);
    pdf.line(x, y + h + markOffset, x, y + h + markOffset + markLen);
    // Bottom-right
    pdf.line(x + w + markOffset, y + h, x + w + markOffset + markLen, y + h);
    pdf.line(x + w, y + h + markOffset, x + w, y + h + markOffset + markLen);
  };

  for (let col = 0; col < cardsOnThisPage; col++) {
    const x = A4_MARGIN_X_MM + col * (CR80_WIDTH_MM + A4_COL_GAP_MM);
    const backY = A4_MARGIN_Y_MM;
    const frontY = A4_MARGIN_Y_MM + CR80_HEIGHT_MM + A4_ROW_GAP_MM;
    drawCardCropMarks(x, backY);
    drawCardCropMarks(x, frontY);
  }
}

/**
 * Downloads a single-employee CR80 portrait PDF (54mm × 85.6mm).
 */
export async function downloadIdCardPdf(
  frontElement: HTMLElement | null,
  backElement: HTMLElement | null,
  employee: IdCardEmployeeData,
  mode: 'both' | 'front' | 'back' = 'both'
): Promise<void> {
  await ensurePrintFontsAndImagesReady(frontElement?.parentElement || backElement?.parentElement);

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [CR80_WIDTH_MM, CR80_HEIGHT_MM],
    compress: true,
  });

  let pageAdded = false;

  if ((mode === 'both' || mode === 'front') && frontElement) {
    const imgData = await captureElementToImageData(frontElement);
    pdf.addImage(imgData, 'PNG', 0, 0, CR80_WIDTH_MM, CR80_HEIGHT_MM, undefined, 'FAST');
    pageAdded = true;
  }

  if ((mode === 'both' || mode === 'back') && backElement) {
    const imgData = await captureElementToImageData(backElement);
    if (pageAdded) {
      pdf.addPage([CR80_WIDTH_MM, CR80_HEIGHT_MM], 'portrait');
    }
    pdf.addImage(imgData, 'PNG', 0, 0, CR80_WIDTH_MM, CR80_HEIGHT_MM, undefined, 'FAST');
  }

  const cleanName = (employee.fullName || 'employee')
    .replace(/[^\w\s\u0980-\u09FF]/gi, '')
    .trim()
    .replace(/\s+/g, '_');
  pdf.save(`ID_Card_${employee.employeeCode || employee.id}_${cleanName || 'Employee'}.pdf`);
}

/**
 * Downloads a multi-page CR80 portrait PDF (one card side per page).
 */
export async function downloadBulkIdCardPdf(
  items: BulkExportItem[],
  mode: 'both' | 'front' | 'back' = 'both',
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  if (items.length === 0) return;
  await ensurePrintFontsAndImagesReady(items[0]?.frontElement?.parentElement?.parentElement);

  const pdf = new jsPDF({
    orientation: 'portrait',
    unit: 'mm',
    format: [CR80_WIDTH_MM, CR80_HEIGHT_MM],
    compress: true,
  });

  let isFirstPage = true;
  const total = items.length;

  for (let i = 0; i < total; i++) {
    const item = items[i];
    if (onProgress) onProgress(i + 1, total);

    if ((mode === 'both' || mode === 'front') && item.frontElement) {
      const imgData = await captureElementToImageData(item.frontElement);
      if (!isFirstPage) pdf.addPage([CR80_WIDTH_MM, CR80_HEIGHT_MM], 'portrait');
      pdf.addImage(imgData, 'PNG', 0, 0, CR80_WIDTH_MM, CR80_HEIGHT_MM, undefined, 'FAST');
      isFirstPage = false;
    }

    if ((mode === 'both' || mode === 'back') && item.backElement) {
      const imgData = await captureElementToImageData(item.backElement);
      if (!isFirstPage) pdf.addPage([CR80_WIDTH_MM, CR80_HEIGHT_MM], 'portrait');
      pdf.addImage(imgData, 'PNG', 0, 0, CR80_WIDTH_MM, CR80_HEIGHT_MM, undefined, 'FAST');
      isFirstPage = false;
    }
  }

  pdf.save(`HomeRecipeFoods_ID_Cards_CR80_${items.length}_Employees.pdf`);
}

/**
 * Downloads an A4 Landscape (297mm × 210mm) sheet PDF with EXACTLY 5 employees per page:
 *   - Top row:    5 Back Sides — PHYSICALLY rotated 180° inside the bitmap image!
 *   - Bottom row: Same 5 Front Sides — upright (0°)!
 *   - Same column = same employee (top Back aligns directly with bottom Front)
 *   - Includes crop marks, hairline card cut borders, and center horizontal fold/cut line.
 *   - Partial last page renders ONLY selected employees (no blank placeholder cards).
 */
export async function downloadA4LandscapeIdCardPdf(
  items: BulkExportItem[],
  onProgress?: (current: number, total: number) => void
): Promise<void> {
  if (items.length === 0) return;
  await ensurePrintFontsAndImagesReady(items[0]?.frontElement?.parentElement?.parentElement);

  const pdf = new jsPDF({
    orientation: 'landscape',
    unit: 'mm',
    format: [A4_LANDSCAPE_W_MM, A4_LANDSCAPE_H_MM],
    compress: true,
  });

  const totalPages = getTotalA4LandscapePages(items.length);
  const total = items.length;

  for (let pageIdx = 0; pageIdx < totalPages; pageIdx++) {
    if (pageIdx > 0) {
      pdf.addPage([A4_LANDSCAPE_W_MM, A4_LANDSCAPE_H_MM], 'landscape');
    }

    const start = pageIdx * CARDS_PER_A4_LANDSCAPE_PAGE;
    const pageItems = items.slice(start, start + CARDS_PER_A4_LANDSCAPE_PAGE);

    for (let col = 0; col < pageItems.length; col++) {
      const item = pageItems[col];
      if (onProgress) onProgress(start + col + 1, total);

      const x = A4_MARGIN_X_MM + col * (CR80_WIDTH_MM + A4_COL_GAP_MM);
      const backY = A4_MARGIN_Y_MM;
      const frontY = A4_MARGIN_Y_MM + CR80_HEIGHT_MM + A4_ROW_GAP_MM;

      // Top Row: Back Side — physically rotated 180° on canvas
      if (item.backElement) {
        const backRaw = await captureElementToImageData(item.backElement);
        const backRotated180 = await rotateImageDataUrl180(backRaw);
        pdf.addImage(backRotated180, 'PNG', x, backY, CR80_WIDTH_MM, CR80_HEIGHT_MM, undefined, 'FAST');
      }

      // Bottom Row: Front Side — upright (0°)
      if (item.frontElement) {
        const frontData = await captureElementToImageData(item.frontElement);
        pdf.addImage(frontData, 'PNG', x, frontY, CR80_WIDTH_MM, CR80_HEIGHT_MM, undefined, 'FAST');
      }
    }

    // Crisp vector crop marks & center fold/cut line around ONLY active cards
    drawA4LandscapeCutAndAlignmentMarks(pdf, pageItems.length);
  }

  pdf.save(`HomeRecipeFoods_ID_Cards_A4_Landscape_${items.length}_Employees.pdf`);
}

// Keep alias so any existing callers remain compatible
export const downloadA4SheetIdCardPdf = downloadA4LandscapeIdCardPdf;

/**
 * Injects dynamic CSS @page and body-scoped layout overrides for in-browser printing.
 * Guarantees ZERO browser margins/headers/footers, exact physical dimensions, and
 * strict isolation from Legal Landscape Salary Sheet printing.
 */
export function injectIdCardPrintStyles(format: 'a4-landscape' | 'cr80'): void {
  const existing = document.getElementById('id-card-print-styles-override');
  if (existing) existing.remove();

  document.body.classList.add('printing-id-cards');

  const styleEl = document.createElement('style');
  styleEl.id = 'id-card-print-styles-override';

  if (format === 'cr80') {
    styleEl.innerHTML = `
      @page {
        size: 54mm 85.6mm portrait;
        margin: 0mm;
      }
      @media print {
        html, body.printing-id-cards {
          width: 54mm !important;
          height: auto !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #FFFFFF !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        body.printing-id-cards #root,
        body.printing-id-cards .no-print,
        body.printing-id-cards header,
        body.printing-id-cards nav,
        body.printing-id-cards aside,
        body.printing-id-cards footer {
          display: none !important;
        }
        body.printing-id-cards #id-card-print-portal {
          display: block !important;
          position: static !important;
          width: 54mm !important;
          margin: 0 !important;
          padding: 0 !important;
        }
        .id-card-page-cr80 {
          width: 54mm !important;
          height: 85.6mm !important;
          box-sizing: border-box !important;
          margin: 0 !important;
          padding: 0 !important;
          overflow: hidden !important;
          break-after: page !important;
          page-break-after: always !important;
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }
        .id-card-page-cr80:last-child {
          break-after: auto !important;
          page-break-after: auto !important;
        }
        .id-card-qr-box,
        .id-card-qr-box svg,
        .id-card-qr-box img {
          aspect-ratio: 1 / 1 !important;
          background-color: #FFFFFF !important;
          shape-rendering: crispEdges !important;
          image-rendering: pixelated !important;
          image-rendering: crisp-edges !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
          filter: none !important;
          opacity: 1 !important;
        }
      }
    `;
  } else {
    // A4 Landscape (297mm × 210mm) — 5 Columns × 2 Rows (Top Back 180°, Bottom Front 0°)
    styleEl.innerHTML = `
      @page {
        size: 297mm 210mm landscape;
        margin: 0mm;
      }
      @media print {
        html, body.printing-id-cards {
          width: 297mm !important;
          height: auto !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #FFFFFF !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
        }
        body.printing-id-cards #root,
        body.printing-id-cards .no-print,
        body.printing-id-cards header,
        body.printing-id-cards nav,
        body.printing-id-cards aside,
        body.printing-id-cards footer {
          display: none !important;
        }
        body.printing-id-cards #id-card-print-portal {
          display: block !important;
          position: static !important;
          width: 297mm !important;
          margin: 0 !important;
          padding: 0 !important;
          background: #FFFFFF !important;
        }
        .id-card-sheet-a4-landscape {
          width: 297mm !important;
          height: 209.6mm !important;
          position: relative !important;
          box-sizing: border-box !important;
          margin: 0 !important;
          padding: ${A4_MARGIN_Y_MM}mm ${A4_MARGIN_X_MM}mm !important;
          background: #FFFFFF !important;
          overflow: hidden !important;
          break-after: page !important;
          page-break-after: always !important;
          break-inside: avoid !important;
          page-break-inside: avoid !important;
        }
        .id-card-sheet-a4-landscape:last-child {
          break-after: auto !important;
          page-break-after: auto !important;
        }
        .id-card-qr-box,
        .id-card-qr-box svg,
        .id-card-qr-box img {
          aspect-ratio: 1 / 1 !important;
          background-color: #FFFFFF !important;
          shape-rendering: crispEdges !important;
          image-rendering: pixelated !important;
          image-rendering: crisp-edges !important;
          -webkit-print-color-adjust: exact !important;
          print-color-adjust: exact !important;
          filter: none !important;
          opacity: 1 !important;
        }
      }
    `;
  }

  document.head.appendChild(styleEl);
}

/**
 * Removes injected print override styles and body scoping class after printing finishes.
 */
export function removeIdCardPrintStyles(): void {
  const existing = document.getElementById('id-card-print-styles-override');
  if (existing) existing.remove();
  document.body.classList.remove('printing-id-cards');
}
