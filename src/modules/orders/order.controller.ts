import type { RequestHandler } from 'express';
import type { AuthenticatedLocals } from '../../middleware/auth.middleware.js';
import { apiResponse } from '../../utils/api-response.js';
import { getCheckout, getOrder, getOrderQr, listOrders, submitCheckout, updateOrder } from './order.service.js';
import type { CheckoutInput, OrderQuery, PaymentChange, StatusChange } from './order.validation.js';

type OrderLocals = AuthenticatedLocals & { params: { id: string } };

export const postCheckout: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const result = await submitCheckout(user, res.locals.body as CheckoutInput);
  res.status(result.created ? 201 : 200).json(apiResponse(result.created ? 'Checkout submitted' : 'Checkout retrieved', result.data));
};

export const getCheckoutById: RequestHandler = async (_req, res) => {
  const { user, params } = res.locals as OrderLocals;
  res.json(apiResponse('Checkout retrieved', await getCheckout(user, params.id)));
};

export const getOrders: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const result = await listOrders(user, res.locals.query as OrderQuery);
  res.json(apiResponse('Orders retrieved', result.data, result.meta));
};

export const getOrderById: RequestHandler = async (_req, res) => {
  const { user, params } = res.locals as OrderLocals;
  res.json(apiResponse('Order retrieved', await getOrder(user, params.id)));
};

export const getQrImage: RequestHandler = async (_req, res) => {
  const { user, params } = res.locals as OrderLocals;
  const png = await getOrderQr(user, params.id);
  res.type('png').send(png);
};

export const patchOrder: RequestHandler = async (_req, res) => {
  const { user, params } = res.locals as OrderLocals;
  const order = await updateOrder(user, params.id, res.locals.body as StatusChange | PaymentChange);
  res.json(apiResponse('Order updated', order));
};
