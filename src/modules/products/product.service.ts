import { productPricing } from './product-pricing.js';
import { Prisma } from '../../generated/prisma/client.js';
import { prisma } from '../../config/database.js';
import { AppError } from '../../utils/app-error.js';
import { assertOwnerOrAdmin } from '../../utils/authorization.js';
import type { PublicUser } from '../users/user.types.js';
import type {
  CreateProductInput, ProductCategoryInput, ProductCategoryUpdateInput, ProductListQuery,
  ProductReviewInput, SaleUpdateInput, StockAdjustmentInput, UpdateProductContentInput, VariantCreateInput, VariantUpdateInput,
} from './product.validation.js';

export const productSelect = {
  id: true, storeId: true, name: true, slug: true, description: true, priceMinor: true, currency: true,
  mainImageUrl: true, galleryImageUrls: true, discountPercent: true, saleStartsAt: true, saleEndsAt: true,
  status: true, createdAt: true, updatedAt: true,
  categories: { select: { id: true, name: true, slug: true }, orderBy: { name: 'asc' as const } },
  variants: {
    where: { isActive: true }, orderBy: [{ createdAt: 'asc' as const }, { id: 'asc' as const }],
    select: {
      id: true, label: true, options: true, sku: true, priceMinor: true, imageUrl: true, isActive: true,
      inventory: { select: { id: true, quantityOnHand: true, reservedQuantity: true } },
    },
  },
} satisfies Prisma.ProductSelect;

const privateProductSelect = { ...productSelect, store: { select: { ownerId: true } } } satisfies Prisma.ProductSelect;
type ProductRecord = Prisma.ProductGetPayload<{ select: typeof productSelect }>;

export function serializeProduct<T extends ProductRecord>(product: T, isPrivate = false) {
  const pricing = productPricing(product, Date.now());
  const variants = product.variants.map((variant) => {
    return {
      ...variant,
      ...pricing.forVariant(variant.priceMinor),
      availableQuantity: Math.max(0, (variant.inventory?.quantityOnHand ?? 0) - (variant.inventory?.reservedQuantity ?? 0)),
      ...(isPrivate ? {} : { inventory: undefined }),
    };
  });
  const { galleryImageUrls, ...rest } = product;
  return { ...rest, galleryImageUrls: galleryImageUrls as string[], isOnSale: pricing.isOnSale, variants };
}

const slugify = (name: string) => name.normalize('NFKD').replace(/[\u0300-\u036f]/g, '').toLowerCase()
  .replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 160).replace(/-+$/g, '') || 'product';

const isUniqueConflict = (error: unknown) => typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2002';

async function ensureCategories(categoryIds: string[]) {
  const count = await prisma.productCategory.count({ where: { id: { in: categoryIds } } });
  if (count !== categoryIds.length) throw new AppError(400, 'INVALID_PRODUCT_CATEGORIES', 'One or more product categories do not exist');
}

async function findManagedProduct(actor: PublicUser, id: string) {
  const product = await prisma.product.findUnique({ where: { id }, select: privateProductSelect });
  if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  assertOwnerOrAdmin(actor, product.store.ownerId, 'product');
  return product;
}

export async function listPublicProducts(query: ProductListQuery) {
  const escapedKeyword = query.keyword?.replace(/[\\%_]/g, '\\$&');
  const where: Prisma.ProductWhereInput = {
    status: 'ACTIVE', store: { status: 'ACTIVE', ...(query.storeId ? { id: query.storeId } : {}) },
    ...(escapedKeyword ? { name: { contains: escapedKeyword } } : {}),
    ...(query.category ? { categories: { some: { slug: query.category } } } : {}),
  };
  const [rows, total] = await prisma.$transaction([
    prisma.product.findMany({ where, select: productSelect, skip: (query.page - 1) * query.limit, take: query.limit, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] }),
    prisma.product.count({ where }),
  ], { isolationLevel: Prisma.TransactionIsolationLevel.RepeatableRead });
  return { data: rows.map((row) => serializeProduct(row)), meta: { page: query.page, limit: query.limit, total, totalPages: Math.ceil(total / query.limit) } };
}

export async function getPublicProduct(storeSlug: string, productSlug: string) {
  const product = await prisma.product.findFirst({ where: { slug: productSlug, status: 'ACTIVE', store: { slug: storeSlug, status: 'ACTIVE' } }, select: productSelect });
  if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  return serializeProduct(product);
}

export async function listManagedProducts(actor: PublicUser) {
  const where: Prisma.ProductWhereInput = actor.role === 'ADMIN' ? {} : { store: { ownerId: actor.id } };
  const rows = await prisma.product.findMany({ where, select: productSelect, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }] });
  return rows.map((row) => serializeProduct(row, true));
}

export async function getManagedProduct(actor: PublicUser, id: string) {
  const product = await findManagedProduct(actor, id);
  return serializeProduct(product, true);
}

export async function createProduct(actor: PublicUser, data: CreateProductInput) {
  if (actor.role !== 'MERCHANT' && actor.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', 'Only merchants can create products');
  const store = await prisma.store.findUnique({ where: { id: data.storeId }, select: { id: true, ownerId: true, status: true } });
  if (!store) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found');
  assertOwnerOrAdmin(actor, store.ownerId, 'store');
  if (store.status === 'SUSPENDED') throw new AppError(409, 'STORE_SUSPENDED', 'Cannot create products in a suspended store');
  await ensureCategories(data.categoryIds);
  const base = slugify(data.name);
  for (let suffix = 0; suffix < 100; suffix += 1) {
    const slug = suffix === 0 ? base : `${base.slice(0, 180)}-${suffix + 1}`;
    try {
      const product = await prisma.$transaction(async (tx) => {
        const created = await tx.product.create({
          data: {
            storeId: store.id, name: data.name, slug, description: data.description, priceMinor: data.priceMinor,
            currency: data.currency, mainImageUrl: data.mainImageUrl,
            galleryImageUrls: data.galleryImageUrls as Prisma.InputJsonValue,
            discountPercent: data.discountPercent, saleStartsAt: data.saleStartsAt ? new Date(data.saleStartsAt) : null,
            saleEndsAt: data.saleEndsAt ? new Date(data.saleEndsAt) : null,
            status: 'PENDING_REVIEW', categories: { connect: data.categoryIds.map((id) => ({ id })) },
          }, select: { id: true },
        });
        for (const variant of data.variants) {
          const createdVariant = await tx.productVariant.create({
            data: {
              productId: created.id, label: variant.label, options: variant.options as Prisma.InputJsonValue,
              sku: variant.sku, priceMinor: variant.priceMinor, imageUrl: variant.imageUrl,
              inventory: { create: { quantityOnHand: variant.quantityOnHand } },
            }, select: { inventory: { select: { id: true } } },
          });
          if (variant.quantityOnHand > 0 && createdVariant.inventory) {
            await tx.stockMovement.create({ data: {
              inventoryId: createdVariant.inventory.id, actorId: actor.id, type: 'OPENING',
              quantityDelta: variant.quantityOnHand, reason: 'Opening stock on product creation',
            } });
          }
        }
        return tx.product.findUniqueOrThrow({ where: { id: created.id }, select: productSelect });
      });
      return serializeProduct(product, true);
    } catch (error) {
      if (!isUniqueConflict(error)) throw error;
    }
  }
  throw new AppError(409, 'PRODUCT_SLUG_UNAVAILABLE', 'Could not generate a unique product slug');
}

export async function updateProductContent(actor: PublicUser, id: string, data: UpdateProductContentInput) {
  const product = await findManagedProduct(actor, id);
  if (product.status === 'ARCHIVED' || product.status === 'SUSPENDED') throw new AppError(409, 'PRODUCT_NOT_EDITABLE', 'This product cannot be edited in its current status');
  if (data.categoryIds) await ensureCategories(data.categoryIds);
  const { categoryIds, ...fields } = data;
  const updated = await prisma.product.update({ where: { id }, data: {
    ...fields,
    ...(categoryIds ? { categories: { set: categoryIds.map((categoryId) => ({ id: categoryId })) } } : {}),
    ...(actor.role === 'MERCHANT' ? { status: 'PENDING_REVIEW' as const } : {}),
  }, select: productSelect });
  return serializeProduct(updated, true);
}

export async function updateProductSale(actor: PublicUser, id: string, data: SaleUpdateInput) {
  const product = await findManagedProduct(actor, id);
  if (product.status === 'ARCHIVED' || product.status === 'SUSPENDED') throw new AppError(409, 'PRODUCT_NOT_EDITABLE', 'This product cannot be edited in its current status');
  const updated = await prisma.product.update({ where: { id }, data: {
    ...(data.discountPercent !== undefined ? { discountPercent: data.discountPercent } : {}),
    ...(data.saleStartsAt !== undefined ? { saleStartsAt: data.saleStartsAt ? new Date(data.saleStartsAt) : null } : {}),
    ...(data.saleEndsAt !== undefined ? { saleEndsAt: data.saleEndsAt ? new Date(data.saleEndsAt) : null } : {}),
  }, select: productSelect });
  return serializeProduct(updated, true);
}

export async function updateProductPrice(actor: PublicUser, id: string, priceMinor: number) {
  const product = await findManagedProduct(actor, id);
  if (product.status === 'ARCHIVED' || product.status === 'SUSPENDED') throw new AppError(409, 'PRODUCT_NOT_EDITABLE', 'This product cannot be edited in its current status');
  const updated = await prisma.product.update({ where: { id }, data: { priceMinor }, select: productSelect });
  return serializeProduct(updated, true);
}

const optionKey = (value: unknown) => JSON.stringify(Object.entries(value as Record<string, string>).sort(([a], [b]) => a.localeCompare(b)));

export async function createProductVariant(actor: PublicUser, id: string, data: VariantCreateInput) {
  const product = await findManagedProduct(actor, id);
  if (product.status === 'ARCHIVED' || product.status === 'SUSPENDED') throw new AppError(409, 'PRODUCT_NOT_EDITABLE', 'This product cannot be edited in its current status');
  if (product.variants.some((variant) => optionKey(variant.options) === optionKey(data.options))) {
    throw new AppError(409, 'PRODUCT_VARIANT_EXISTS', 'This option combination already exists');
  }
  try {
  const created = await prisma.$transaction(async (tx) => {
    const variant = await tx.productVariant.create({ data: {
      productId: id, label: data.label, options: data.options as Prisma.InputJsonValue,
      sku: data.sku, priceMinor: data.priceMinor, imageUrl: data.imageUrl,
      inventory: { create: { quantityOnHand: data.quantityOnHand } },
    }, select: { inventory: { select: { id: true } } } });
    if (data.quantityOnHand > 0 && variant.inventory) await tx.stockMovement.create({ data: {
      inventoryId: variant.inventory.id, actorId: actor.id, type: 'OPENING',
      quantityDelta: data.quantityOnHand, reason: 'Opening stock on variant creation',
    } });
    if (actor.role === 'MERCHANT') await tx.product.update({ where: { id }, data: { status: 'PENDING_REVIEW' } });
    return tx.product.findUniqueOrThrow({ where: { id }, select: productSelect });
  });
  return serializeProduct(created, true);
  } catch (error) {
    if (isUniqueConflict(error)) throw new AppError(409, 'PRODUCT_VARIANT_SKU_EXISTS', 'Variant SKU is already in use in this product');
    throw error;
  }
}

export async function updateProductVariant(actor: PublicUser, id: string, variantId: string, data: VariantUpdateInput) {
  const product = await findManagedProduct(actor, id);
  if (product.status === 'ARCHIVED' || product.status === 'SUSPENDED') throw new AppError(409, 'PRODUCT_NOT_EDITABLE', 'This product cannot be edited in its current status');
  const variant = await prisma.productVariant.findFirst({ where: { id: variantId, productId: id }, select: { id: true } });
  if (!variant) throw new AppError(404, 'PRODUCT_VARIANT_NOT_FOUND', 'Product variant not found');
  if (data.options !== undefined) {
    const siblings = await prisma.productVariant.findMany({ where: { productId: id, id: { not: variantId } }, select: { options: true } });
    if (siblings.some((sibling) => optionKey(sibling.options) === optionKey(data.options))) {
      throw new AppError(409, 'PRODUCT_VARIANT_EXISTS', 'This option combination already exists');
    }
  }
  const structuralChange = data.label !== undefined || data.options !== undefined || data.imageUrl !== undefined || data.isActive !== undefined || data.sku !== undefined;
  try {
  const updated = await prisma.$transaction(async (tx) => {
    await tx.productVariant.update({ where: { id: variantId }, data: {
      ...(data.label !== undefined ? { label: data.label } : {}),
      ...(data.options !== undefined ? { options: data.options as Prisma.InputJsonValue } : {}),
      ...(data.sku !== undefined ? { sku: data.sku } : {}),
      ...(data.priceMinor !== undefined ? { priceMinor: data.priceMinor } : {}),
      ...(data.imageUrl !== undefined ? { imageUrl: data.imageUrl } : {}),
      ...(data.isActive !== undefined ? { isActive: data.isActive } : {}),
    } });
    if (structuralChange && actor.role === 'MERCHANT') await tx.product.update({ where: { id }, data: { status: 'PENDING_REVIEW' } });
    return tx.product.findUniqueOrThrow({ where: { id }, select: productSelect });
  });
  return serializeProduct(updated, true);
  } catch (error) {
    if (isUniqueConflict(error)) throw new AppError(409, 'PRODUCT_VARIANT_SKU_EXISTS', 'Variant SKU is already in use in this product');
    throw error;
  }
}

export async function adjustVariantStock(actor: PublicUser, id: string, variantId: string, data: StockAdjustmentInput) {
  await findManagedProduct(actor, id);
  const inventory = await prisma.inventory.findFirst({ where: { variantId, variant: { productId: id } }, select: { id: true, quantityOnHand: true, reservedQuantity: true } });
  if (!inventory) throw new AppError(404, 'PRODUCT_VARIANT_NOT_FOUND', 'Product variant not found');
  const nextQuantity = inventory.quantityOnHand + data.quantityDelta;
  if (nextQuantity < inventory.reservedQuantity || nextQuantity < 0) throw new AppError(409, 'INSUFFICIENT_STOCK', 'Stock cannot be reduced below reserved quantity');
  const result = await prisma.$transaction(async (tx) => {
    const changed = await tx.inventory.updateMany({
      where: { id: inventory.id, quantityOnHand: inventory.quantityOnHand, reservedQuantity: inventory.reservedQuantity },
      data: { quantityOnHand: { increment: data.quantityDelta } },
    });
    if (changed.count !== 1) throw new AppError(409, 'STOCK_CHANGED', 'Stock changed concurrently; reload and try again');
    await tx.stockMovement.create({ data: {
      inventoryId: inventory.id, actorId: actor.id, type: data.type, quantityDelta: data.quantityDelta, reason: data.reason,
    } });
    return tx.inventory.findUniqueOrThrow({ where: { id: inventory.id } });
  });
  return result;
}

export async function listStockMovements(actor: PublicUser, id: string, variantId: string) {
  await findManagedProduct(actor, id);
  const inventory = await prisma.inventory.findFirst({ where: { variantId, variant: { productId: id } }, select: { id: true } });
  if (!inventory) throw new AppError(404, 'PRODUCT_VARIANT_NOT_FOUND', 'Product variant not found');
  return prisma.stockMovement.findMany({ where: { inventoryId: inventory.id }, orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 100, select: {
    id: true, type: true, quantityDelta: true, reason: true, createdAt: true, actor: { select: { id: true, name: true } },
  } });
}

export async function reviewProduct(actor: PublicUser, id: string, data: ProductReviewInput) {
  if (actor.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', 'Only admins can review products');
  const product = await prisma.product.findUnique({ where: { id }, select: { id: true, status: true } });
  if (!product) throw new AppError(404, 'PRODUCT_NOT_FOUND', 'Product not found');
  if (product.status === 'ARCHIVED') throw new AppError(409, 'PRODUCT_ARCHIVED', 'Archived products cannot be reviewed');
  return prisma.product.update({ where: { id }, data: { status: data.status }, select: productSelect }).then((row) => serializeProduct(row, true));
}

export async function archiveProduct(actor: PublicUser, id: string) {
  await findManagedProduct(actor, id);
  const row = await prisma.product.update({ where: { id }, data: { status: 'ARCHIVED' }, select: productSelect });
  return serializeProduct(row, true);
}

export async function listProductCategories() {
  const rows = await prisma.productCategory.findMany({
    orderBy: [{ name: 'asc' }, { id: 'asc' }],
    select: { id: true, name: true, slug: true, products: {
      where: { status: 'ACTIVE', store: { status: 'ACTIVE' } },
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }], take: 1, select: { mainImageUrl: true },
    } },
  });
  return rows.map(({ products, ...category }) => ({ ...category, cover: products[0]?.mainImageUrl }));

}

export async function createProductCategory(actor: PublicUser, data: ProductCategoryInput) {
  if (actor.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', 'Only admins can manage product categories');
  try { return await prisma.productCategory.create({ data, select: { id: true, name: true, slug: true } }); }
  catch (error) { if (isUniqueConflict(error)) throw new AppError(409, 'PRODUCT_CATEGORY_EXISTS', 'Category name or slug is already in use'); throw error; }
}

export async function updateProductCategory(actor: PublicUser, categoryId: string, data: ProductCategoryUpdateInput) {
  if (actor.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', 'Only admins can manage product categories');
  try { return await prisma.productCategory.update({ where: { id: categoryId }, data, select: { id: true, name: true, slug: true } }); }
  catch (error) {
    if (isUniqueConflict(error)) throw new AppError(409, 'PRODUCT_CATEGORY_EXISTS', 'Category name or slug is already in use');
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') throw new AppError(404, 'PRODUCT_CATEGORY_NOT_FOUND', 'Product category not found');
    throw error;
  }
}

export async function deleteProductCategory(actor: PublicUser, categoryId: string) {
  if (actor.role !== 'ADMIN') throw new AppError(403, 'FORBIDDEN', 'Only admins can manage product categories');
  const category = await prisma.productCategory.findUnique({ where: { id: categoryId }, select: { id: true, _count: { select: { products: true } } } });
  if (!category) throw new AppError(404, 'PRODUCT_CATEGORY_NOT_FOUND', 'Product category not found');
  if (category._count.products > 0) throw new AppError(409, 'PRODUCT_CATEGORY_IN_USE', 'Category is assigned to products; reassign them before deleting it');
  try { await prisma.productCategory.delete({ where: { id: categoryId } }); }
  catch (error) {
    if (typeof error === 'object' && error !== null && 'code' in error && error.code === 'P2025') throw new AppError(404, 'PRODUCT_CATEGORY_NOT_FOUND', 'Product category not found');
    throw error;
  }
}
