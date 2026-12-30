import { contactsSchema } from '../src/modules/store-contacts/store-contact.validation.js';

export const sampleContacts = contactsSchema.parse([
  { platform: 'FACEBOOK', url: 'https://www.facebook.com/profile.php?id=61561107354788', isPrimary: true },
  { platform: 'FACEBOOK', url: 'https://www.facebook.com/profile.php?id=61582751379834' },
]);
