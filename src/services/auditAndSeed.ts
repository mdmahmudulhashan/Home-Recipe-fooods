import { db } from '../db/index.ts';
import { activityLogs } from '../db/schema.ts';
import { AuthenticatedUser } from '../middleware/auth.ts';
import { syncDocToFirestore } from '../lib/firebase-admin.ts';

export async function logActivity(params: {
  user?: AuthenticatedUser;
  action: string;
  module: string;
  recordInfo: string;
  departmentId?: number | null;
  previousValue?: string;
  newValue?: string;
}) {
  try {
    const [inserted] = await db
      .insert(activityLogs)
      .values({
        userId: params.user?.id || null,
        userName: params.user?.name || 'System',
        userRole: params.user?.role || 'SYSTEM',
        action: params.action,
        module: params.module,
        recordInfo: params.recordInfo,
        departmentId: params.departmentId ?? null,
        previousValue: params.previousValue || '',
        newValue: params.newValue || '',
      })
      .returning();

    if (inserted) {
      await syncDocToFirestore(
        'activity_logs',
        `log_${inserted.id}`,
        {
          userId: String(params.user?.uid || params.user?.id || 'system'),
          userName: params.user?.name || 'System',
          role: params.user?.role || 'SYSTEM',
          action: params.action,
          module: params.module,
          recordId: String(inserted.id),
          employeeId: params.recordInfo.slice(0, 64),
          previousValue: (params.previousValue || '').slice(0, 1900),
          newValue: (params.newValue || '').slice(0, 1900),
        },
        true
      );
    }
  } catch (err) {
    console.error('Failed to write activity log:', err);
  }
}

export async function ensureInitialData() {
  // Production mode: automatic demo user/employee/attendance/payroll seeding is permanently disabled.
  return;
}
