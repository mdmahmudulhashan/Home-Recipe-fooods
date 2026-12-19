import { Request, Response, NextFunction } from 'express';
import { adminAuth } from '../lib/firebase-admin.ts';
import { verifySessionToken } from '../lib/crypto.ts';
import { db } from '../db/index.ts';
import { users } from '../db/schema.ts';
import { eq } from 'drizzle-orm';
import {
  PermissionActionMap,
  PermissionModuleKey,
  SUPER_ADMIN_EMAIL,
  UserPermissions,
  hasAnyPermission,
  hasPermission,
  resolveUserPermissions,
} from '../shared/permissions.ts';

export type UserRole = 'SUPER_ADMIN' | 'ADMIN' | 'MANAGER';

export interface AuthenticatedUser {
  id: number;
  uid: string;
  name: string;
  email: string;
  role: UserRole;
  assignedDepartmentIds: number[];
  permissions: UserPermissions;
  status: string;
}

export interface AuthRequest extends Request {
  authUser?: AuthenticatedUser;
}

export function parseDepartmentIds(raw: string): number[] {
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.map(Number).filter((n) => !isNaN(n)) : [];
  } catch {
    return [];
  }
}

export function parseStoredPermissions(raw: string | null | undefined): unknown {
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

export const requireAuth = async (
  req: AuthRequest,
  res: Response,
  next: NextFunction
) => {
  const authHeader = req.headers.authorization;
  if (!authHeader || !authHeader.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'অননুমোদিত অ্যাক্সেস: লগইন টোকেন পাওয়া যায়নি।' });
  }

  const token = authHeader.split('Bearer ')[1];

  try {
    let dbUser: typeof users.$inferSelect | undefined;

    if (token.startsWith('hrf.')) {
      const payload = verifySessionToken(token);
      if (!payload) {
        return res.status(401).json({ error: 'সেশন মেয়াদোত্তীর্ণ হয়েছে। অনুগ্রহ করে পুনরায় লগইন করুন।' });
      }
      const found = await db.select().from(users).where(eq(users.id, payload.userId));
      dbUser = found[0];
    } else {
      // Verify Firebase ID token
      const decoded = await adminAuth.verifyIdToken(token);
      const email = (decoded.email || '').toLowerCase();
      const uid = decoded.uid;

      // Check if user exists by uid or email
      const existingByUid = await db.select().from(users).where(eq(users.uid, uid));
      if (existingByUid.length > 0) {
        dbUser = existingByUid[0];
      } else if (email) {
        const existingByEmail = await db.select().from(users).where(eq(users.email, email));
        if (existingByEmail.length > 0) {
          // Link Firebase UID to existing user record
          const updated = await db
            .update(users)
            .set({ uid })
            .where(eq(users.id, existingByEmail[0].id))
            .returning();
          dbUser = updated[0];
        }
      }

      if (!dbUser) {
        return res.status(401).json({ error: 'অনুমোদিত অ্যাকাউন্ট পাওয়া যায়নি।' });
      }
    }

    if (!dbUser) {
      return res.status(401).json({ error: 'ব্যবহারকারী খুঁজে পাওয়া যায়নি।' });
    }

    const cleanEmail = String(dbUser.email || '').trim().toLowerCase();
    const isSuperEmail = cleanEmail === SUPER_ADMIN_EMAIL;
    const effectiveRole: UserRole = isSuperEmail
      ? 'SUPER_ADMIN'
      : dbUser.role === 'ADMIN'
      ? 'ADMIN'
      : 'MANAGER';

    if (dbUser.status !== 'ACTIVE' && !isSuperEmail) {
      return res.status(403).json({ error: 'আপনার অ্যাকাউন্টটি বর্তমানে নিষ্ক্রিয় করা হয়েছে।' });
    }

    req.authUser = {
      id: dbUser.id,
      uid: dbUser.uid,
      name: dbUser.name,
      email: cleanEmail,
      role: effectiveRole,
      assignedDepartmentIds: parseDepartmentIds(dbUser.assignedDepartmentIds),
      permissions: resolveUserPermissions({
        email: cleanEmail,
        role: effectiveRole,
        rawPermissions: parseStoredPermissions(dbUser.permissions),
      }),
      status: isSuperEmail ? 'ACTIVE' : dbUser.status,
    };

    next();
  } catch (error) {
    console.error('Auth verification error:', error);
    return res.status(401).json({ error: 'অননুমোদিত অ্যাক্সেস: অবৈধ টোকেন।' });
  }
};

export const requireRoles = (allowedRoles: UserRole[]) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'অননুমোদিত অ্যাক্সেস।' });
    }
    if (!allowedRoles.includes(req.authUser.role)) {
      return res.status(403).json({
        error: 'এই মডিউল বা তথ্যে আপনার প্রবেশের অনুমতি নেই।',
      });
    }
    next();
  };
};

export const requirePermission = <K extends PermissionModuleKey>(
  moduleKey: K,
  actionKey: PermissionActionMap[K]
) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'অননুমোদিত অ্যাক্সেস।' });
    }
    if (!hasPermission(req.authUser, moduleKey, actionKey)) {
      return res.status(403).json({
        error: 'আপনার এই মডিউল বা অ্যাকশন ব্যবহার করার অনুমতি নেই।',
      });
    }
    next();
  };
};

export const requireAnyPermission = <K extends PermissionModuleKey>(
  checks: ReadonlyArray<[K, PermissionActionMap[K]]>
) => {
  return (req: AuthRequest, res: Response, next: NextFunction) => {
    if (!req.authUser) {
      return res.status(401).json({ error: 'অননুমোদিত অ্যাক্সেস।' });
    }
    if (!hasAnyPermission(req.authUser, checks)) {
      return res.status(403).json({
        error: 'আপনার এই মডিউল বা তথ্য দেখার অনুমতি নেই।',
      });
    }
    next();
  };
};

export function canAccessDepartment(user: AuthenticatedUser, departmentId: number): boolean {
  if (user.role === 'SUPER_ADMIN' || user.role === 'ADMIN') return true;
  if (user.assignedDepartmentIds.length === 0) return false;
  return user.assignedDepartmentIds.includes(Number(departmentId));
}
