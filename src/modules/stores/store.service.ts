import { prisma } from '../../config/database.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../utils/app-error.js';
import type { StoreListQuery } from './store.validation.js';
import type { PublicUser } from '../users/user.types.js';
import type { CreateStoreInput, ReviewStoreInput, UpdateStoreInput } from './store.validation.js';
import { assertOwnerOrAdmin } from '../../utils/authorization.js';

// Public reads intentionally omit the owner relation and its private fields.
export const publicStoreSelect = {
  id: true, name: true, slug: true, description: true, logoUrl: true,
  bannerUrl: true, status: true, createdAt: true, updatedAt: true,
} satisfies Prisma.StoreSelect;

export async function listStores({ page, limit, keyword }: StoreListQuery) {
  // MySQL uses the column collation for case sensitivity (see migration/README).
  // Escape LIKE wildcards so a keyword is treated as literal text.
  const escapedKeyword = keyword?.replace(/[\\%_]/g, '\\$&');
  const where: Prisma.StoreWhereInput = {
    status: 'ACTIVE', ...(escapedKeyword ? { name: { contains: escapedKeyword } } : {}),
  };
  const [data, total] = await prisma.$transaction([
    prisma.store.findMany({
      where, select: publicStoreSelect, skip: (page - 1) * limit, take: limit,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
    }),
    prisma.store.count({ where }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  return { data, meta: { page, limit, total, totalPages: Math.ceil(total / limit) } };
}

export async function findStoreBySlug(slug: string) {
  const store = await prisma.store.findFirst({ where: { slug, status: 'ACTIVE' }, select: publicStoreSelect });
  if (!store) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found');
  return store;
}

const privateStoreSelect = { ...publicStoreSelect, ownerId: true } satisfies Prisma.StoreSelect;

export async function createStore(actor: PublicUser, data: CreateStoreInput) {
  if (actor.role !== 'MERCHANT' && actor.role !== 'ADMIN') {
    throw new AppError(403, 'FORBIDDEN', 'Only merchants can create stores');
  }
  try {
    return await prisma.store.create({
      data: { ...data, ownerId: actor.id, status: 'PENDING_REVIEW' },
      select: privateStoreSelect,
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      throw new AppError(409, 'STORE_SLUG_IN_USE', 'Store slug is already in use');
    }
    throw error;
  }
}

export async function listManagedStores(actor: PublicUser) {
  const where: Prisma.StoreWhereInput = actor.role === 'ADMIN' ? {} : { ownerId: actor.id };
  return prisma.store.findMany({ where, select: privateStoreSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
}

export async function getManagedStore(actor: PublicUser, id: string) {
  const store = await prisma.store.findUnique({ where: { id }, select: privateStoreSelect });
  if (!store) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found');
  assertOwnerOrAdmin(actor, store.ownerId, 'store');
  return store;
}

export async function updateManagedStore(actor: PublicUser, id: string, data: UpdateStoreInput) {
  const store = await getManagedStore(actor, id);
  if (actor.role !== 'ADMIN' && store.status === 'SUSPENDED') {
    throw new AppError(409, 'STORE_SUSPENDED', 'Suspended stores cannot be edited');
  }
  try {
    return await prisma.store.update({
      where: { id }, data: { ...data, ...(actor.role === 'MERCHANT' ? { status: 'PENDING_REVIEW' as const } : {}) },
      select: privateStoreSelect,
    });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002') {
      throw new AppError(409, 'STORE_SLUG_IN_USE', 'Store slug is already in use');
    }
    throw error;
  }
}

export async function reviewStore(actor: PublicUser, id: string, data: ReviewStoreInput) {
  if (actor.role !== 'ADMIN') {
    throw new AppError(403, 'FORBIDDEN', 'Only admins can review stores');
  }
  const store = await prisma.store.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!store) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found');
  return prisma.store.update({ where: { id }, data: { status: data.status }, select: privateStoreSelect });
}
