import type { RequestHandler } from 'express';
import { apiResponse } from '../../utils/api-response.js';
import { history, manifest } from './policy.service.js';

export const getPolicies: RequestHandler = (_req, res) => {
  res.json(apiResponse('Current marketplace policies', manifest));
};
export const getMyAcceptances: RequestHandler = async (_req, res) => {
  const result = await history(res.locals.user.id, res.locals.query.page);
  res.set('Cache-Control', 'private, no-store').json(apiResponse('Your policy history', result.data, result.meta));
};
