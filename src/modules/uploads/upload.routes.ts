import { Router, raw } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { requireRole } from '../../middleware/role.middleware.js';
import { postProductImage } from './upload.controller.js';

export const uploadRouter = Router();
uploadRouter.post('/product-images', requireAuth, requireRole('MERCHANT', 'ADMIN'),
  raw({ type: ['image/jpeg', 'image/png', 'image/webp'], limit: '5mb' }), postProductImage);
