import type { RequestHandler } from 'express';
import { apiResponse } from '../../utils/api-response.js';
import { readCart, replaceCart } from './cart.service.js';

export const getCart: RequestHandler = async (_req, res) => {
  res.json(apiResponse('Cart retrieved', await readCart(res.locals.user.id)));
};
export const putCart: RequestHandler = async (_req, res) => {
  res.json(apiResponse('Cart updated', await replaceCart(res.locals.user.id, res.locals.body)));
};
