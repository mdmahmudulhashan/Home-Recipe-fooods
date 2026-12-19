import { useEffect, useRef } from 'react';
import {
  collection,
  doc,
  onSnapshot,
  query,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import { auth, firestoreDb } from '../lib/firebase.ts';

interface UsePayrollLiveSyncOptions {
  enabled: boolean;
  userRole?: string;
  assignedDepartmentIds?: number[];
  onDataChanged: () => void;
  debounceMs?: number;
}

const DEPT_SCOPED_COLLECTIONS = [
  'employees',
  'leaves',
  'absences',
  'advances',
  'snack_purchases',
] as const;

/**
 * Real-time Cloud Firestore listener hook for payroll views (Salary Sheet & Salary Slip).
 * Automatically triggers a single debounced recalculation whenever ANY relevant record
 * (employee, leave, absence, advance, snack purchase, approval, or company setting) changes.
 *
 * Strictly read-only, auth-gated, skips initial snapshot bursts, and cleans up all
 * subscriptions on unmount to stay well within Firestore quota limits.
 */
export function usePayrollLiveSync({
  enabled,
  userRole,
  assignedDepartmentIds = [],
  onDataChanged,
  debounceMs = 350,
}: UsePayrollLiveSyncOptions): void {
  const callbackRef = useRef(onDataChanged);
  callbackRef.current = onDataChanged;

  const deptKey = [...assignedDepartmentIds]
    .map(Number)
    .filter((n) => Number.isFinite(n) && n > 0)
    .sort((a, b) => a - b)
    .join(',');

  useEffect(() => {
    if (!enabled || !auth.currentUser) return;

    const unsubs: Unsubscribe[] = [];
    let debounceTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const scheduleRefresh = () => {
      if (disposed) return;
      if (debounceTimer) clearTimeout(debounceTimer);
      debounceTimer = setTimeout(() => {
        if (!disposed) {
          callbackRef.current();
        }
      }, debounceMs);
    };

    const deptIds = deptKey
      ? deptKey
          .split(',')
          .map(Number)
          .filter((n) => Number.isFinite(n) && n > 0)
      : [];
    const isScopedManager = userRole === 'MANAGER' && deptIds.length > 0;

    for (const colName of DEPT_SCOPED_COLLECTIONS) {
      const colRef = collection(firestoreDb, colName);
      if (isScopedManager) {
        for (let i = 0; i < deptIds.length; i += 30) {
          const chunk = deptIds.slice(i, i + 30);
          let isInitial = true;
          const unsub = onSnapshot(
            query(colRef, where('departmentId', 'in', chunk)),
            () => {
              if (isInitial) {
                isInitial = false;
                return;
              }
              scheduleRefresh();
            },
            (err) => {
              console.warn(`[LiveSync] ${colName} listener skipped:`, err?.message || err);
            }
          );
          unsubs.push(unsub);
        }
      } else {
        let isInitial = true;
        const unsub = onSnapshot(
          colRef,
          () => {
            if (isInitial) {
              isInitial = false;
              return;
            }
            scheduleRefresh();
          },
          (err) => {
            console.warn(`[LiveSync] ${colName} listener skipped:`, err?.message || err);
          }
        );
        unsubs.push(unsub);
      }
    }

    // Listen to company settings (e.g. standardMonthDays / company name)
    let isInitialSettings = true;
    unsubs.push(
      onSnapshot(
        doc(firestoreDb, 'settings', 'company_config'),
        () => {
          if (isInitialSettings) {
            isInitialSettings = false;
            return;
          }
          scheduleRefresh();
        },
        (err) => {
          console.warn('[LiveSync] settings listener skipped:', err?.message || err);
        }
      )
    );

    // Listen to payroll approval updates (salary_records)
    let isInitialSalaryRecs = true;
    unsubs.push(
      onSnapshot(
        collection(firestoreDb, 'salary_records'),
        () => {
          if (isInitialSalaryRecs) {
            isInitialSalaryRecs = false;
            return;
          }
          scheduleRefresh();
        },
        (err) => {
          console.warn('[LiveSync] salary_records listener skipped:', err?.message || err);
        }
      )
    );

    return () => {
      disposed = true;
      if (debounceTimer) clearTimeout(debounceTimer);
      for (const unsub of unsubs) {
        try {
          unsub();
        } catch {
          // ignore unsubscribe error
        }
      }
    };
  }, [enabled, userRole, deptKey, debounceMs]);
}
