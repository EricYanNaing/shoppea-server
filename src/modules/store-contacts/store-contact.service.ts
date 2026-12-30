import { prisma } from '../../config/database.js';
import { Prisma } from '../../generated/prisma/client.js';
import { AppError } from '../../utils/app-error.js';
import { assertOwnerOrAdmin } from '../../utils/authorization.js';
import type { PublicUser } from '../users/user.types.js';
import { contactSchema, type ContactEdit, type ContactInput } from './store-contact.validation.js';

export const contactSelection = {
  select: { id: true, displayName: true, platform: true, url: true, isPrimary: true },
  orderBy: [{ isPrimary: 'desc' }, { id: 'asc' }],
} satisfies Prisma.Store$contactsArgs;

type Change = { action: 'add'; data: ContactInput }
  | { action: 'edit'; contactId: string; data: ContactEdit }
  | { action: 'remove'; contactId: string };

// Serialize all contact mutations and approval on the same store row, even for a first contact.
export async function lockStore(tx: Prisma.TransactionClient, storeId: string) {
  const rows = await tx.$queryRaw<{ ownerId: string; status: string }[]>(
    Prisma.sql`SELECT ownerId, status FROM Store WHERE id = ${storeId} FOR UPDATE`
  );
  if (!rows[0]) throw new AppError(404, 'STORE_NOT_FOUND', 'Store not found');
  return rows[0];
}

export async function changeContact(actor: PublicUser, storeId: string, change: Change) {
  if (actor.role !== 'MERCHANT' && actor.role !== 'ADMIN')
    throw new AppError(403, 'FORBIDDEN', 'Only merchants and admins can manage contacts');

  return prisma.$transaction(async tx => {
    const store = await lockStore(tx, storeId);
    assertOwnerOrAdmin(actor, store.ownerId, 'store');
    if (actor.role !== 'ADMIN' && store.status === 'SUSPENDED')
      throw new AppError(409, 'STORE_SUSPENDED', 'Suspended stores cannot be edited');

    const list = () => tx.storeContact.findMany({ where: { storeId }, ...contactSelection });
    const rows = await list();
    const current = change.action === 'add' ? undefined : rows.find(row => row.id === change.contactId);
    if (change.action !== 'add' && !current)
      throw new AppError(404, 'CONTACT_NOT_FOUND', 'Store contact not found');

    if (change.action === 'remove') {
      if (current?.isPrimary || rows.length === 1)
        throw new AppError(409, 'PRIMARY_CONTACT_REQUIRED', 'Select another primary contact before removing this one');
      await tx.storeContact.delete({ where: { id: change.contactId, storeId } });
    } else {
      const parsed = contactSchema.safeParse({
        displayName: change.data.displayName === undefined ? current?.displayName : change.data.displayName,
        platform: change.data.platform ?? current?.platform,
        url: change.data.url ?? current?.url,
        isPrimary: rows.length === 0 || (change.data.isPrimary ?? current?.isPrimary ?? false),
      });
      if (!parsed.success) throw new AppError(400, 'INVALID_CONTACT', 'Use a direct link for the selected platform');
      const data = parsed.data;
      if (rows.some(row => row.id !== current?.id && row.url.toLowerCase() === data.url.toLowerCase()))
        throw new AppError(409, 'CONTACT_EXISTS', 'Store already has this contact');
      if (current && data.displayName === current.displayName && data.url === current.url && data.platform === current.platform && data.isPrimary === current.isPrimary)
        return rows;
      if (data.isPrimary && !current?.isPrimary)
        await tx.storeContact.updateMany({ where: { storeId, isPrimary: true }, data: { isPrimary: false } });
      if (current) await tx.storeContact.update({ where: { id: current.id, storeId }, data });
      else await tx.storeContact.create({ data: { storeId, ...data } });
    }
    await tx.store.update({
      where: { id: storeId },
      data: { updatedAt: new Date(), ...(actor.role === 'MERCHANT' ? { status: 'PENDING_REVIEW' as const } : {}) },
    });
    return list();
  });
}
