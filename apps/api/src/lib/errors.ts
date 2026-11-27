export class AppError extends Error {
  constructor(public status: number, public code: string, message: string, public details?: unknown) {
    super(message);
  }
}
export const badRequest = (m: string, details?: unknown) => new AppError(400, 'BAD_REQUEST', m, details);
export const unauthorized = (m = 'Authentication required', code = 'UNAUTHENTICATED') => new AppError(401, code, m);
export const forbidden = (m = 'You do not have permission to perform this action', code = 'FORBIDDEN') => new AppError(403, code, m);
export const notFound = (what = 'Resource') => new AppError(404, 'NOT_FOUND', `${what} not found`);
export const conflict = (code: string, m: string) => new AppError(409, code, m);
export const unprocessable = (code: string, m: string, details?: unknown) => new AppError(422, code, m, details);

/** Translate PostgreSQL constraint failures into safe client errors. */
export function mapDbError(e: any): AppError | null {
  switch (e?.code) {
    case '23P01':
      return conflict('APPOINTMENT_CONFLICT', 'That time overlaps an existing appointment');
    case '23505':
      return conflict('DUPLICATE', 'A record with these details already exists');
    case '23503':
      return unprocessable('INVALID_REFERENCE', 'A referenced record does not exist or does not match');
    case '23514':
    case '22P02':
    case '22007':
      return unprocessable('CONSTRAINT_VIOLATION', 'The data violates a rule for this record');
    case '57014':
      return new AppError(503, 'DB_TIMEOUT', 'The database took too long to respond');
    default:
      return null;
  }
}
