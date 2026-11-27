import type { Role } from '@medicore/shared-types';

export interface AuthUser {
  id: string;
  email: string;
  roles: Role[];
  role: Role; // primary role used for audit and UI
  staffId?: string;
  patientId?: string;
  sessionId: string;
}

declare global {
  namespace Express {
    interface Request {
      id: string;
      user?: AuthUser;
    }
  }
}
