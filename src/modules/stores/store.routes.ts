import { storeContactRouter } from '../store-contacts/store-contact.routes.js';
import { Router } from 'express';
import { validate } from '../../middleware/validate.middleware.js';
import { getStore, getStores } from './store.controller.js';
import { createStoreCategorySchema, createStoreSchema, reviewStoreSchema, storeIdParamsSchema, storeListSchema, storeSlugSchema, updateStoreCategorySchema, updateStoreSchema } from './store.validation.js';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { deleteStoreCategoryById, getManagedStoreById, getManagedStores, getStoreCategories, patchManagedStore, patchStoreCategory, patchStoreReview, postStore, postStoreCategory } from './store.controller.js';

export const storeRouter = Router();
storeRouter.get('/', validate(storeListSchema, 'query'), getStores);
storeRouter.get('/categories', getStoreCategories);
// Register /me before the public :slug route so it is not treated as a slug.
storeRouter.get('/me', requireAuth, requireRole('MERCHANT', 'ADMIN'), getManagedStores);
storeRouter.get('/:slug', validate(storeSlugSchema, 'params'), getStore);

// Private routes always authenticate before applying role and ownership checks.
storeRouter.use(requireAuth);
storeRouter.use('/:id/contacts', storeContactRouter);
storeRouter.post('/', requireRole('MERCHANT', 'ADMIN'), validate(createStoreSchema, 'body'), postStore);
storeRouter.post('/categories', requireRole('ADMIN'), validate(createStoreCategorySchema, 'body'), postStoreCategory);
storeRouter.patch('/categories/:id', requireRole('ADMIN'), validate(storeIdParamsSchema, 'params'), validate(updateStoreCategorySchema, 'body'), patchStoreCategory);
storeRouter.delete('/categories/:id', requireRole('ADMIN'), validate(storeIdParamsSchema, 'params'), deleteStoreCategoryById);
storeRouter.get('/:id/manage', requireRole('MERCHANT', 'ADMIN'), validate(storeIdParamsSchema, 'params'), getManagedStoreById);
storeRouter.patch('/:id/manage', requireRole('MERCHANT', 'ADMIN'), validate(storeIdParamsSchema, 'params'), validate(updateStoreSchema, 'body'), patchManagedStore);
storeRouter.patch('/:id/review', requireRole('ADMIN'), validate(storeIdParamsSchema, 'params'), validate(reviewStoreSchema, 'body'), patchStoreReview);
