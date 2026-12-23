import type { PublicUser } from '../modules/users/user.types.js';
import { AppError } from './app-error.js';

export function isAdmin(user: PublicUser): boolean {
  return user.role === 'ADMIN';
}

/**
 * Service-layer guard ensuring a caller either owns the target resource
 * or holds the ADMIN role.
 */
export function assertOwnerOrAdmin(
  user: PublicUser,
  ownerId: string,
  resourceName = 'resource',
): void {
  if (isAdmin(user) || user.id === ownerId) {
    return;
  }

  throw new AppError(403, 'FORBIDDEN', `You do not have permission to access this ${resourceName}`);
}
