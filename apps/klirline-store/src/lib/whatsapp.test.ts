import { expect, test } from 'vitest';
import {
  formatSupportWhatsAppDisplay,
  getSupportWhatsApp,
  supportWhatsAppUrl,
  waMeUrl,
} from './whatsapp';

test('le support par défaut est le numéro WhatsApp +1 514 416-8735', () => {
  expect(getSupportWhatsApp()).toBe('15144168735');
  expect(formatSupportWhatsAppDisplay()).toBe('+1 514 416-8735');
});

test('supportWhatsAppUrl pointe vers wa.me du numéro de support', () => {
  const url = supportWhatsAppUrl('fr');
  expect(url.startsWith('https://wa.me/15144168735?text=')).toBe(true);
  expect(decodeURIComponent(url)).toContain('Bonjour Klirline');
  const ht = supportWhatsAppUrl('ht');
  expect(ht.startsWith('https://wa.me/15144168735?text=')).toBe(true);
});

test('waMeUrl normalise les chiffres', () => {
  expect(waMeUrl('+1 (514) 416-8735', 'hello')).toBe(
    'https://wa.me/15144168735?text=hello',
  );
});
