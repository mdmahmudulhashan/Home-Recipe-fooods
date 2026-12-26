import React from 'react';
import { IdCardPreview, IdCardEmployeeData } from './IdCardPreview.tsx';
import { CloudIdCardSettings } from '../services/standaloneFirestoreEngine.ts';
import {
  A4_LANDSCAPE_W_MM,
  A4_LANDSCAPE_H_MM,
  CR80_WIDTH_MM,
  CR80_HEIGHT_MM,
  A4_COL_GAP_MM,
  A4_ROW_GAP_MM,
  A4_MARGIN_X_MM,
  A4_MARGIN_Y_MM,
  A4_CENTER_FOLD_Y_MM,
} from '../utils/idCardExport.ts';

interface A4LandscapeIdCardSheetProps {
  /** Up to 5 employees for this single A4 Landscape sheet. */
  employees: IdCardEmployeeData[];
  settings: CloudIdCardSettings;
  /** Preview mode scales the 297×210mm sheet down cleanly to fit viewport width. Print uses exact 1:1 mm. */
  previewMode?: boolean;
  /** Visual scale when previewMode is true (default ~0.72 fits desktop modal nicely). */
  previewScale?: number;
}

const MARK_OFFSET_MM = 0.3;
const MARK_LEN_MM = 0.9;

const CardCropMarks: React.FC<{ xMm: number; yMm: number }> = ({ xMm, yMm }) => {
  const w = CR80_WIDTH_MM;
  const h = CR80_HEIGHT_MM;
  const tickStyle: React.CSSProperties = {
    position: 'absolute',
    backgroundColor: '#475569',
    pointerEvents: 'none',
  };

  return (
    <>
      {/* Subtle hairline cut frame exactly on card perimeter */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: `${xMm}mm`,
          top: `${yMm}mm`,
          width: `${w}mm`,
          height: `${h}mm`,
          border: '0.15mm solid #CBD5E1',
          boxSizing: 'border-box',
          pointerEvents: 'none',
        }}
      />

      {/* Top-Left L-mark */}
      <div
        aria-hidden="true"
        style={{
          ...tickStyle,
          left: `${xMm - MARK_OFFSET_MM - MARK_LEN_MM}mm`,
          top: `${yMm}mm`,
          width: `${MARK_LEN_MM}mm`,
          height: '0.2mm',
        }}
      />
      <div
        aria-hidden="true"
        style={{
          ...tickStyle,
          left: `${xMm}mm`,
          top: `${yMm - MARK_OFFSET_MM - MARK_LEN_MM}mm`,
          width: '0.2mm',
          height: `${MARK_LEN_MM}mm`,
        }}
      />

      {/* Top-Right L-mark */}
      <div
        aria-hidden="true"
        style={{
          ...tickStyle,
          left: `${xMm + w + MARK_OFFSET_MM}mm`,
          top: `${yMm}mm`,
          width: `${MARK_LEN_MM}mm`,
          height: '0.2mm',
        }}
      />
      <div
        aria-hidden="true"
        style={{
          ...tickStyle,
          left: `${xMm + w}mm`,
          top: `${yMm - MARK_OFFSET_MM - MARK_LEN_MM}mm`,
          width: '0.2mm',
          height: `${MARK_LEN_MM}mm`,
        }}
      />

      {/* Bottom-Left L-mark */}
      <div
        aria-hidden="true"
        style={{
          ...tickStyle,
          left: `${xMm - MARK_OFFSET_MM - MARK_LEN_MM}mm`,
          top: `${yMm + h}mm`,
          width: `${MARK_LEN_MM}mm`,
          height: '0.2mm',
        }}
      />
      <div
        aria-hidden="true"
        style={{
          ...tickStyle,
          left: `${xMm}mm`,
          top: `${yMm + h + MARK_OFFSET_MM}mm`,
          width: '0.2mm',
          height: `${MARK_LEN_MM}mm`,
        }}
      />

      {/* Bottom-Right L-mark */}
      <div
        aria-hidden="true"
        style={{
          ...tickStyle,
          left: `${xMm + w + MARK_OFFSET_MM}mm`,
          top: `${yMm + h}mm`,
          width: `${MARK_LEN_MM}mm`,
          height: '0.2mm',
        }}
      />
      <div
        aria-hidden="true"
        style={{
          ...tickStyle,
          left: `${xMm + w}mm`,
          top: `${yMm + h + MARK_OFFSET_MM}mm`,
          width: '0.2mm',
          height: `${MARK_LEN_MM}mm`,
        }}
      />
    </>
  );
};

export const A4LandscapeIdCardSheet: React.FC<A4LandscapeIdCardSheetProps> = ({
  employees,
  settings,
  previewMode = false,
  previewScale = 0.68,
}) => {
  const sheetEmployees = employees.slice(0, 5);

  const sheetNode = (
    <div
      className={previewMode ? '' : 'id-card-sheet-a4-landscape'}
      style={{
        width: `${A4_LANDSCAPE_W_MM}mm`,
        height: previewMode ? `${A4_LANDSCAPE_H_MM}mm` : '209.6mm',
        position: 'relative',
        backgroundColor: '#FFFFFF',
        boxSizing: 'border-box',
        overflow: 'hidden',
        transform: previewMode ? `scale(${previewScale})` : undefined,
        transformOrigin: previewMode ? 'top left' : undefined,
        border: previewMode ? '1px solid #D6D3D1' : 'none',
      }}
    >
      {/* Horizontal Center Fold / Cut Line (Exact 105mm midpoint) */}
      <div
        aria-hidden="true"
        style={{
          position: 'absolute',
          left: `${A4_MARGIN_X_MM - 4}mm`,
          right: `${A4_MARGIN_X_MM - 4}mm`,
          top: `${A4_CENTER_FOLD_Y_MM}mm`,
          borderTop: '0.2mm dashed #94A3B8',
          pointerEvents: 'none',
        }}
      />

      {/* Up to 5 Employees: Top Row = Back (180° rotated), Bottom Row = Front (upright) */}
      {sheetEmployees.map((emp, col) => {
        const xMm = A4_MARGIN_X_MM + col * (CR80_WIDTH_MM + A4_COL_GAP_MM);
        const backYMm = A4_MARGIN_Y_MM;
        const frontYMm = A4_MARGIN_Y_MM + CR80_HEIGHT_MM + A4_ROW_GAP_MM;

        return (
          <React.Fragment key={emp.id}>
            {/* Top Row: Back Side rotated 180° */}
            <div
              style={{
                position: 'absolute',
                left: `${xMm}mm`,
                top: `${backYMm}mm`,
                width: `${CR80_WIDTH_MM}mm`,
                height: `${CR80_HEIGHT_MM}mm`,
                overflow: 'hidden',
              }}
            >
              <IdCardPreview
                employee={emp}
                settings={settings}
                side="back"
                showShadow={false}
                forPrintOrPdf={true}
                printModeMm={true}
                rotateBack180={true}
              />
            </div>

            {/* Bottom Row: Front Side upright */}
            <div
              style={{
                position: 'absolute',
                left: `${xMm}mm`,
                top: `${frontYMm}mm`,
                width: `${CR80_WIDTH_MM}mm`,
                height: `${CR80_HEIGHT_MM}mm`,
                overflow: 'hidden',
              }}
            >
              <IdCardPreview
                employee={emp}
                settings={settings}
                side="front"
                showShadow={false}
                forPrintOrPdf={true}
                printModeMm={true}
                rotateBack180={false}
              />
            </div>

            {/* Crisp crop marks & trim frame outside card bounds */}
            <CardCropMarks xMm={xMm} yMm={backYMm} />
            <CardCropMarks xMm={xMm} yMm={frontYMm} />
          </React.Fragment>
        );
      })}
    </div>
  );

  if (!previewMode) {
    return sheetNode;
  }

  // Reserve exact scaled box dimensions in DOM flow for clean centered preview scrolling
  const pxPerMm = 96 / 25.4;
  return (
    <div
      style={{
        width: `${A4_LANDSCAPE_W_MM * pxPerMm * previewScale}px`,
        height: `${A4_LANDSCAPE_H_MM * pxPerMm * previewScale}px`,
        overflow: 'hidden',
        flexShrink: 0,
      }}
    >
      {sheetNode}
    </div>
  );
};
