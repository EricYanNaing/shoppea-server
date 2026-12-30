import { Router } from 'express';
import { requireRole } from '../../middleware/role.middleware.js';
import { validate } from '../../middleware/validate.middleware.js';
import { storeIdParamsSchema } from '../stores/store.validation.js';
import { postContact, patchContact, deleteContact } from './store-contact.controller.js';
import { contactParams, contactSchema, editContactSchema } from './store-contact.validation.js';

// Mounted under the authenticated section of storeRouter.
export const storeContactRouter = Router({ mergeParams: true });
storeContactRouter.use(requireRole('MERCHANT', 'ADMIN'));
storeContactRouter.post('/', validate(storeIdParamsSchema, 'params'), validate(contactSchema, 'body'), postContact);
storeContactRouter.patch('/:contactId', validate(contactParams, 'params'), validate(editContactSchema, 'body'), patchContact);
storeContactRouter.delete('/:contactId', validate(contactParams, 'params'), deleteContact);
