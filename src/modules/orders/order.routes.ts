import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { checkoutParams, checkoutSchema, orderParams, orderQuery, paymentSchema, statusSchema } from './order.validation.js';
import { getCheckoutById, getOrderById, getOrders, getQrImage, patchOrder, postCheckout } from './order.controller.js';

export const orderRouter = Router();
orderRouter.use(requireAuth, (_req, res, next) => {
  res.set('Cache-Control', 'private, no-store');
  next();
});
orderRouter.post('/checkout', requireRole('CUSTOMER'), validate(checkoutSchema, 'body'), postCheckout);
orderRouter.get('/checkout/:id', requireRole('CUSTOMER'), validate(checkoutParams, 'params'), getCheckoutById);
orderRouter.get('/', validate(orderQuery, 'query'), getOrders);
orderRouter.get('/:id', validate(orderParams, 'params'), getOrderById);
orderRouter.get('/:id/qr', validate(orderParams, 'params'), getQrImage);
orderRouter.patch('/:id/status', validate(orderParams, 'params'), validate(statusSchema, 'body'), patchOrder);
orderRouter.patch('/:id/payment', requireRole('MERCHANT', 'ADMIN'), validate(orderParams, 'params'), validate(paymentSchema, 'body'), patchOrder);
