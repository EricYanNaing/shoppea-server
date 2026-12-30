import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { getCart, putCart } from './cart.controller.js';
import { cartSchema } from './cart.validation.js';

export const cartRouter = Router();
cartRouter.use(requireAuth, requireRole('CUSTOMER'));
cartRouter.get('/', getCart);
cartRouter.put('/', validate(cartSchema, 'body'), putCart);
