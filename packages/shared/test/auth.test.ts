import { describe, expect, it } from 'vitest';
import {
  createUserSchema,
  fieldErrors,
  hasRole,
  isGstStateCode,
  loginSchema,
  registerSchema,
  updateBusinessSchema,
} from '../src';

const valid = {
  businessName: '  Asha Tailors (demo) ',
  stateCode: '27',
  gstin: '27aaaaa0000a1z5',
  name: 'Asha',
  email: '  Asha@Example.COM ',
  password: 'stitch-2026',
};

describe('registration rules', () => {
  it('accepts a valid sign-up and normalises email, names and GSTIN', () => {
    const parsed = registerSchema.parse(valid);
    expect(parsed).toEqual({
      businessName: 'Asha Tailors (demo)',
      stateCode: '27',
      gstin: '27AAAAA0000A1Z5',
      name: 'Asha',
      email: 'asha@example.com',
      password: 'stitch-2026',
    });
  });

  it('makes the GSTIN optional', () => {
    expect(registerSchema.safeParse({ ...valid, gstin: undefined }).success).toBe(true);
  });

  it('explains each invalid field', () => {
    const result = registerSchema.safeParse({ ...valid, email: 'not-an-email', password: 'short', stateCode: '99' });
    expect(result.success).toBe(false);
    if (result.success) return;
    expect(Object.keys(fieldErrors(result.error)).sort()).toEqual(['email', 'password', 'stateCode']);
  });

  it('needs letters and digits in a password, and no more than 72 bytes', () => {
    expect(registerSchema.safeParse({ ...valid, password: 'onlyletters' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...valid, password: '12345678' }).success).toBe(false);
    expect(registerSchema.safeParse({ ...valid, password: 'a1'.repeat(36) }).success).toBe(true);
    expect(registerSchema.safeParse({ ...valid, password: 'a1'.repeat(36) + 'x' }).success).toBe(false);
    // Each "₹" is 3 bytes in UTF-8: 24 of them plus "a1" is 74 bytes.
    expect(registerSchema.safeParse({ ...valid, password: 'a1' + '₹'.repeat(24) }).success).toBe(false);
  });

  it('requires the GSTIN to belong to the business state', () => {
    const result = registerSchema.safeParse({ ...valid, stateCode: '06' });
    expect(result.success).toBe(false);
    if (!result.success) expect(fieldErrors(result.error)).toHaveProperty('gstin');
  });

  it('refuses unknown fields such as a role', () => {
    expect(registerSchema.safeParse({ ...valid, role: 'owner' }).success).toBe(false);
  });
});

describe('other account rules', () => {
  it('checks GST state codes', () => {
    expect(['01', '06', '38', '97'].every(isGstStateCode)).toBe(true);
    expect(['00', '39', '6', 'AB', '100'].some(isGstStateCode)).toBe(false);
  });

  it('does not apply password rules at login', () => {
    expect(loginSchema.parse({ email: 'A@B.example', password: 'x' })).toEqual({ email: 'a@b.example', password: 'x' });
    expect(loginSchema.safeParse({ email: 'a@b.example', password: '' }).success).toBe(false);
  });

  it('updates part of a business profile, and can remove the GSTIN', () => {
    expect(updateBusinessSchema.parse({ gstin: null })).toEqual({ gstin: null });
    expect(updateBusinessSchema.safeParse({}).success).toBe(false);
    expect(updateBusinessSchema.safeParse({ stateCode: '27', gstin: '06AAAAA0000A1Z5' }).success).toBe(false);
  });

  it('only accepts known roles for new users', () => {
    const user = { name: 'Ravi', email: 'ravi@example.com', password: 'ledger-2026' };
    expect(createUserSchema.safeParse({ ...user, role: 'accountant' }).success).toBe(true);
    expect(createUserSchema.safeParse({ ...user, role: 'admin' }).success).toBe(false);
  });

  it('checks roles', () => {
    expect(hasRole('owner', ['owner'])).toBe(true);
    expect(hasRole('viewer', ['owner', 'accountant'])).toBe(false);
  });
});
