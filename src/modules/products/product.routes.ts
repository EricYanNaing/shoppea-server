import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import {
  categoryIdParamsSchema, createProductCategorySchema, createProductSchema, productIdParamsSchema,
  productListSchema, productSlugParamsSchema, productVariantParamsSchema, productReviewSchema,
  productPriceSchema, saleUpdateSchema, stockAdjustmentSchema, updateProductCategorySchema, updateProductContentSchema,
  variantInputSchema, variantUpdateSchema,
} from './product.validation.js';
import {
  deleteProductCategoryById, getManagedProductById, getMyProducts, getProduct, getProductCategories,
  getProducts, getStockMovements, patchProductCategory, patchProductContent, patchProductPrice, patchProductReview,
  patchProductSale, patchVariant, postArchiveProduct, postProduct, postProductCategory, postProductVariant, postStockAdjustment,
} from './product.controller.js';

export const productRouter = Router();

productRouter.get('/', validate(productListSchema, 'query'), getProducts);
productRouter.get('/categories', getProductCategories);
productRouter.get('/store/:storeSlug/:productSlug', validate(productSlugParamsSchema, 'params'), getProduct);

productRouter.use(requireAuth);
productRouter.get('/me', requireRole('MERCHANT', 'ADMIN'), getMyProducts);
productRouter.post('/', requireRole('MERCHANT', 'ADMIN'), validate(createProductSchema, 'body'), postProduct);
productRouter.post('/categories', requireRole('ADMIN'), validate(createProductCategorySchema, 'body'), postProductCategory);
productRouter.patch('/categories/:categoryId', requireRole('ADMIN'), validate(categoryIdParamsSchema, 'params'), validate(updateProductCategorySchema, 'body'), patchProductCategory);
productRouter.delete('/categories/:categoryId', requireRole('ADMIN'), validate(categoryIdParamsSchema, 'params'), deleteProductCategoryById);
productRouter.get('/:id/manage', requireRole('MERCHANT', 'ADMIN'), validate(productIdParamsSchema, 'params'), getManagedProductById);
productRouter.patch('/:id/manage', requireRole('MERCHANT', 'ADMIN'), validate(productIdParamsSchema, 'params'), validate(updateProductContentSchema, 'body'), patchProductContent);
productRouter.patch('/:id/price', requireRole('MERCHANT', 'ADMIN'), validate(productIdParamsSchema, 'params'), validate(productPriceSchema, 'body'), patchProductPrice);
productRouter.patch('/:id/sale', requireRole('MERCHANT', 'ADMIN'), validate(productIdParamsSchema, 'params'), validate(saleUpdateSchema, 'body'), patchProductSale);
productRouter.patch('/:id/review', requireRole('ADMIN'), validate(productIdParamsSchema, 'params'), validate(productReviewSchema, 'body'), patchProductReview);
productRouter.post('/:id/archive', requireRole('MERCHANT', 'ADMIN'), validate(productIdParamsSchema, 'params'), postArchiveProduct);
productRouter.post('/:id/variants', requireRole('MERCHANT', 'ADMIN'), validate(productIdParamsSchema, 'params'), validate(variantInputSchema, 'body'), postProductVariant);
productRouter.patch('/:id/variants/:variantId', requireRole('MERCHANT', 'ADMIN'), validate(productVariantParamsSchema, 'params'), validate(variantUpdateSchema, 'body'), patchVariant);
productRouter.post('/:id/variants/:variantId/stock-adjustments', requireRole('MERCHANT', 'ADMIN'), validate(productVariantParamsSchema, 'params'), validate(stockAdjustmentSchema, 'body'), postStockAdjustment);
productRouter.get('/:id/variants/:variantId/stock-movements', requireRole('MERCHANT', 'ADMIN'), validate(productVariantParamsSchema, 'params'), getStockMovements);
