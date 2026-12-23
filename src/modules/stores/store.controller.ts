import type { RequestHandler } from 'express';
import { apiResponse } from '../../utils/api-response.js';
import { createStore, findStoreBySlug, getManagedStore, listManagedStores, listStores, reviewStore, updateManagedStore } from './store.service.js';
import type { CreateStoreInput, ReviewStoreInput, StoreIdParams, StoreListQuery, StoreSlugParams, UpdateStoreInput } from './store.validation.js';
import type { AuthenticatedLocals } from '../../middleware/auth.middleware.js';

export const getStores: RequestHandler = async (_req, res) => {
  const result = await listStores(res.locals.query as StoreListQuery);
  res.status(200).json(apiResponse('Stores retrieved successfully', result.data, result.meta));
};

export const getStore: RequestHandler = async (_req, res) => {
  const { slug } = res.locals.params as StoreSlugParams;
  const store = await findStoreBySlug(slug);
  res.status(200).json(apiResponse('Store retrieved successfully', store));
};

export const getManagedStores: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  res.status(200).json(apiResponse('Stores retrieved successfully', await listManagedStores(user)));
};

export const postStore: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const store = await createStore(user, res.locals.body as CreateStoreInput);
  res.status(201).json(apiResponse('Store submitted for review', store));
};

export const getManagedStoreById: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as StoreIdParams;
  res.status(200).json(apiResponse('Store retrieved successfully', await getManagedStore(user, id)));
};

export const patchManagedStore: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as StoreIdParams;
  const store = await updateManagedStore(user, id, res.locals.body as UpdateStoreInput);
  res.status(200).json(apiResponse('Store updated successfully', store));
};

export const patchStoreReview: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id } = res.locals.params as StoreIdParams;
  const store = await reviewStore(user, id, res.locals.body as ReviewStoreInput);
  res.status(200).json(apiResponse('Store status updated successfully', store));
};
