import type { RequestHandler } from 'express';
import type { AuthenticatedLocals } from '../../middleware/auth.middleware.js';
import { apiResponse } from '../../utils/api-response.js';
import { changeContact } from './store-contact.service.js';
import type { ContactInput, ContactEdit } from './store-contact.validation.js';

export const postContact: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const rows = await changeContact(user, res.locals.params.id, {
    action: 'add', data: res.locals.body as ContactInput,
  });
  res.status(201).json(apiResponse('Contact added', rows));
};

export const patchContact: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id, contactId } = res.locals.params;
  const rows = await changeContact(user, id, {
    action: 'edit', contactId, data: res.locals.body as ContactEdit,
  });
  res.json(apiResponse('Contact updated', rows));
};

export const deleteContact: RequestHandler = async (_req, res) => {
  const { user } = res.locals as AuthenticatedLocals;
  const { id, contactId } = res.locals.params;
  const rows = await changeContact(user, id, { action: 'remove', contactId });
  res.json(apiResponse('Contact removed', rows));
};
