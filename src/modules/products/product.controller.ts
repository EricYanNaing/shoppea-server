import type { RequestHandler } from 'express';
import type { AuthenticatedLocals } from '../../middleware/auth.middleware.js';
import { apiResponse } from '../../utils/api-response.js';
import {
  archiveProduct, adjustVariantStock, createProduct, createProductCategory, createProductVariant, deleteProductCategory,
  getManagedProduct, getPublicProduct, listManagedProducts, listProductCategories, listPublicProducts,
  listStockMovements, reviewProduct, updateProductCategory, updateProductContent, updateProductPrice, updateProductSale, updateProductVariant,
} from './product.service.js';
import type {
  CreateProductInput, ProductCategoryInput, ProductCategoryUpdateInput, ProductListQuery, ProductPriceInput,
  ProductReviewInput, SaleUpdateInput, StockAdjustmentInput, UpdateProductContentInput, VariantCreateInput, VariantUpdateInput,
} from './product.validation.js';

export const getProducts: RequestHandler = async (_req, res) => {
  const result = await listPublicProducts(res.locals.query as ProductListQuery);
  res.status(200).json(apiResponse('Products retrieved successfully', result.data, result.meta));
};

export const getProduct: RequestHandler = async (_req, res) => {
  const { storeSlug, productSlug } = res.locals.params as { storeSlug: string; productSlug: string };
  res.status(200).json(apiResponse('Product retrieved successfully', await getPublicProduct(storeSlug, productSlug)));
};

export const getProductCategories: RequestHandler = async (_req, res) => {
  res.status(200).json(apiResponse('Product categories retrieved successfully', await listProductCategories()));
};

export const getMyProducts: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  res.status(200).json(apiResponse('Products retrieved successfully', await listManagedProducts(user)));
};

export const getManagedProductById: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as { id: string };
  res.status(200).json(apiResponse('Product retrieved successfully', await getManagedProduct(user, id)));
};

export const postProduct: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const product = await createProduct(user, res.locals.body as CreateProductInput);
  res.status(201).json(apiResponse('Product submitted for review', product));
};

export const patchProductContent: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as { id: string };
  res.status(200).json(apiResponse('Product updated and submitted for review', await updateProductContent(user, id, res.locals.body as UpdateProductContentInput)));
};

export const patchProductSale: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as { id: string };
  res.status(200).json(apiResponse('Product sale updated successfully', await updateProductSale(user, id, res.locals.body as SaleUpdateInput)));
};

export const patchProductPrice: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as { id: string };
  const { priceMinor } = res.locals.body as ProductPriceInput;
  res.status(200).json(apiResponse('Product price updated successfully', await updateProductPrice(user, id, priceMinor)));
};

export const postProductVariant: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as { id: string };
  res.status(201).json(apiResponse('Product variant added and submitted for review', await createProductVariant(user, id, res.locals.body as VariantCreateInput)));
};

export const patchVariant: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id, variantId } = res.locals.params as { id: string; variantId: string };
  res.status(200).json(apiResponse('Product variant updated successfully', await updateProductVariant(user, id, variantId, res.locals.body as VariantUpdateInput)));
};

export const postStockAdjustment: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id, variantId } = res.locals.params as { id: string; variantId: string };
  res.status(200).json(apiResponse('Stock adjusted successfully', await adjustVariantStock(user, id, variantId, res.locals.body as StockAdjustmentInput)));
};

export const getStockMovements: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id, variantId } = res.locals.params as { id: string; variantId: string };
  res.status(200).json(apiResponse('Stock movements retrieved successfully', await listStockMovements(user, id, variantId)));
};

export const patchProductReview: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as { id: string };
  res.status(200).json(apiResponse('Product status updated successfully', await reviewProduct(user, id, res.locals.body as ProductReviewInput)));
};

export const postArchiveProduct: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as { id: string };
  res.status(200).json(apiResponse('Product archived successfully', await archiveProduct(user, id)));
};

export const postProductCategory: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  res.status(201).json(apiResponse('Product category created successfully', await createProductCategory(user, res.locals.body as ProductCategoryInput)));
};

export const patchProductCategory: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { categoryId } = res.locals.params as { categoryId: string };
  res.status(200).json(apiResponse('Product category updated successfully', await updateProductCategory(user, categoryId, res.locals.body as ProductCategoryUpdateInput)));
};

export const deleteProductCategoryById: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { categoryId } = res.locals.params as { categoryId: string };
  await deleteProductCategory(user, categoryId);
  res.status(200).json(apiResponse('Product category deleted successfully', null));
};
