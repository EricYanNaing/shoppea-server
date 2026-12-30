import type { RequestHandler } from 'express';
import { apiResponse } from '../../utils/api-response.js';
import { uploadProductImage } from './upload.service.js';

export const postProductImage: RequestHandler = async (req, res) => {
  const image = await uploadProductImage(res.locals.user.id, req.headers['content-type'], req.body);
  res.status(201).json(apiResponse('Image uploaded', image));
};
