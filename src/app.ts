import { policyRouter } from './modules/policies/policy.routes.js';
import { uploadRouter } from './modules/uploads/upload.routes.js';
import { cartRouter } from './modules/cart/cart.routes.js';
import express from 'express';
import { storeRouter } from './modules/stores/store.routes.js';
import { authRouter } from './modules/auth/auth.routes.js';
import { userRouter } from './modules/users/user.routes.js';
import { orderRouter } from './modules/orders/order.routes.js';
import { productRouter } from './modules/products/product.routes.js';
import { corsMiddleware } from './middleware/cors.middleware.js';
import { errorHandler } from './middleware/error.middleware.js';
import { notFound } from './middleware/not-found.middleware.js';
import { apiResponse } from './utils/api-response.js';

export const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  const start = performance.now();
  res.on('finish', () => {
    // Do not log query strings, bodies or credentials.
    console.info(`${req.method} ${req.path} ${res.statusCode} ${Math.round(performance.now() - start)}ms`);
  });
  next();
});
app.use(corsMiddleware);
app.use(express.json({ limit: '100kb' }));
app.get('/health', (_req, res) => {
  res.status(200).json(apiResponse('Server is running', { status: 'ok' }));
});
app.use('/api/v1/policies', policyRouter);
app.use('/api/v1/stores', storeRouter);
app.use('/api/v1/products', productRouter);
app.use('/api/v1/uploads', uploadRouter);
app.use('/api/v1/cart', cartRouter);
app.use('/api/v1/orders', orderRouter);
app.use('/api/v1/auth', authRouter);
app.use('/api/v1/users', userRouter);
app.use(notFound);
app.use(errorHandler);
