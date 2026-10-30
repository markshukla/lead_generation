import { describe, expect, it } from 'vitest';
import {
  PHONE_VALIDATION_MESSAGE,
  blockInvalidPhoneSave,
  isValidPhoneIfPresent,
  normalizePhoneOptional,
} from '@/shared/validation/phone';

describe('normalizePhoneOptional', () => {
  it('treats blank values as optional', () => {
    expect(normalizePhoneOptional(null)).toBeNull();
    expect(normalizePhoneOptional('')).toBeNull();
    expect(normalizePhoneOptional('   ')).toBeNull();
  });

  it('accepts national and international formats used across the app', () => {
    expect(normalizePhoneOptional('+911234567890')).toBe('+911234567890');
    expect(normalizePhoneOptional('9876543210')).toBe('+919876543210');
    expect(normalizePhoneOptional('+1-202-555-0100')).toBe('+12025550100');
    expect(normalizePhoneOptional('+44 7700 900123')).toBe('+447700900123');
  });

  it('rejects garbage and too-short values', () => {
    for (const value of ['abc123', '123', '++++++', 'phone', '+91', '+1 555']) {
      expect(() => normalizePhoneOptional(value)).toThrow(PHONE_VALIDATION_MESSAGE);
      expect(isValidPhoneIfPresent(value)).toBe(false);
    }
  });
});

describe('isValidPhoneIfPresent', () => {
  it('allows empty optional phone', () => {
    expect(isValidPhoneIfPresent('')).toBe(true);
    expect(isValidPhoneIfPresent('   ')).toBe(true);
  });
});

describe('blockInvalidPhoneSave', () => {
  it('notifies and blocks invalid numbers', () => {
    const messages: string[] = [];
    expect(blockInvalidPhoneSave('+91', (message) => messages.push(message))).toBe(true);
    expect(messages).toEqual([PHONE_VALIDATION_MESSAGE]);
  });

  it('allows valid and blank values', () => {
    const messages: string[] = [];
    expect(blockInvalidPhoneSave('9876543210', (message) => messages.push(message))).toBe(false);
    expect(blockInvalidPhoneSave('', (message) => messages.push(message))).toBe(false);
    expect(messages).toEqual([]);
  });
});
