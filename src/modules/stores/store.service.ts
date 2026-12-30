import { acceptance } from '../policies/policy.service.js';
import { contactSelection, lockStore } from '../store-contacts/store-contact.service.js';
import { prisma } from '../../config/database.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../utils/app-error.js';
import type { StoreListQuery } from './store.validation.js';
import type { PublicUser } from '../users/user.types.js';
import type { CreateStoreCategoryInput, CreateStoreInput, ReviewStoreInput, UpdateStoreCategoryInput, UpdateStoreInput } from './store.validation.js';
import { assertOwnerOrAdmin } from '../../utils/authorization.js';

// Public reads intentionally omit the owner relation and its private fields.
export const publicStoreSelect = {
  id: true, name: true, slug: true, description: true, logoUrl: true,
  contacts: contactSelection,
  bannerUrl: true, status: true, createdAt: true, updatedAt: true,
  categories: { select: { id: true, name: true, slug: true }, orderBy: { name: 'asc' as const } },
} satisfies Prisma.StoreSelect;

export async function listStores({ page, limit, keyword, category }: StoreListQuery) {
  // MySQL uses the column collation for case sensitivity (see migration/README).
  // Escape LIKE wildcards so a keyword is treated as literal text.
  const escapedKeyword = keyword?.replace(/[\\%_]/g, '\\$&');
  const where: Prisma.StoreWhereInput = {
    status: 'ACTIVE', ...(escapedKeyword ? { name: { contains: escapedKeyword } } : {}),
    ...(category ? { categories: { some: { slug: category } } } : {}),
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

function slugBase(name: string) {
  return name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
    .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 160).replace(/-+$/g, '') || 'store';
}

const isUniqueConflict = (error: unknown) =>
  typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';

async function checkCategories(categoryIds: string[]) {
  const found = await prisma.storeCategory.count({ where: { id: { in: categoryIds } } });
  if (found !== categoryIds.length) throw new AppError(400, 'INVALID_STORE_CATEGORIES', 'One or more store categories do not exist');
}

export async function createStore(actor: PublicUser, data: CreateStoreInput) {
  if (actor.role !== 'MERCHANT' && actor.role !== 'ADMIN') {
    throw new AppError(403, 'FORBIDDEN', 'Only merchants can create stores');
  }
  await checkCategories(data.categoryIds);
  const base = slugBase(data.name);
  for (let suffix = 0; suffix < 100; suffix += 1) {
    const slug = suffix === 0 ? base : `${base.slice(0, 180)}-${suffix + 1}`;
    try {
      return await prisma.store.create({
        data: {
          name: data.name, slug, description: data.description, logoUrl: data.logoUrl, bannerUrl: data.bannerUrl,
          contacts: { create: data.contacts },
          policyAcceptances: { create: { userId: actor.id, ...acceptance('MERCHANT', data.policy) } },
          ownerId: actor.id, status: 'PENDING_REVIEW', categories: { connect: data.categoryIds.map((id) => ({ id })) },
        },
        select: privateStoreSelect,
      });
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
    }
  }
  throw new AppError(409, 'STORE_SLUG_UNAVAILABLE', 'Could not generate a unique store slug');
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
  if (data.categoryIds) await checkCategories(data.categoryIds);
  const { categoryIds, ...fields } = data;
  return prisma.store.update({
    where: { id }, data: {
      ...fields, ...(categoryIds ? { categories: { set: categoryIds.map((categoryId) => ({ id: categoryId })) } } : {}),
      ...(actor.role === 'MERCHANT' ? { status: 'PENDING_REVIEW' as const } : {}),
    }, select: privateStoreSelect,
  });
}

export async function listStoreCategories() {
  return prisma.storeCategory.findMany({ orderBy: [{ name: 'asc' }, { id: 'asc' }], select: { id: true, name: true, slug: true } });
}

export async function createStoreCategory(actor: PublicUser, data: CreateStoreCategoryInput) {
  if (actor.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', 'Only admins can manage store categories');
  try {
    return await prisma.storeCategory.create({ data, select: { id: true, name: true, slug: true } });
  } catch (error) {
    if (isUniqueConflict(error)) throw new AppError(409, 'STORE_CATEGORY_EXISTS', 'Category name or slug is already in use');
    throw error;
  }
}

export async function updateStoreCategory(actor: PublicUser, id: string, data: UpdateStoreCategoryInput) {
  if (actor.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', 'Only admins can manage store categories');
  try {
    return await prisma.storeCategory.update({ where: { id }, data, select: { id: true, name: true, slug: true } });
  } catch (error) {
    if (isUniqueConflict(error)) throw new AppError(409, 'STORE_CATEGORY_EXISTS', 'Category name or slug is already in use');
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      throw new AppError(404, 'STORE_CATEGORY_NOT_FOUND', 'Store category not found');
    }
    throw error;
  }
}

export async function deleteStoreCategory(actor: PublicUser, id: string) {
  if (actor.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', 'Only admins can manage store categories');
  try {
    await prisma.storeCategory.delete({ where: { id } });
  } catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') {
      throw new AppError(404, 'STORE_CATEGORY_NOT_FOUND', 'Store category not found');
    }
    throw error;
  }
}

export async function reviewStore(actor: PublicUser, id: string, data: ReviewStoreInput) {
  if (actor.role !== 'ADMIN') {
    throw new AppError(403, 'FORBIDDEN', 'Only admins can review stores');
  }
  return prisma.$transaction(async tx => {
    await lockStore(tx, id);
    if (data.status === 'ACTIVE' && await tx.storeContact.count({ where: { storeId: id, isPrimary: true } }) !== 1)
      throw new AppError(409, 'PRIMARY_CONTACT_REQUIRED', 'A store needs exactly one primary contact before approval');
    return tx.store.update({ where: { id }, data: { status: data.status }, select: privateStoreSelect });
  });
}
