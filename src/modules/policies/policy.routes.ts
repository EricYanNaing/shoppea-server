import { Router } from 'express';
import { requireAuth } from '../../middleware/auth.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { getPolicies, getMyAcceptances } from './policy.controller.js';
import { historyQuery } from './policy.validation.js';

export const policyRouter = Router();
policyRouter.get('/', getPolicies);
policyRouter.get('/me', requireAuth, validate(historyQuery, 'query'), getMyAcceptances);
