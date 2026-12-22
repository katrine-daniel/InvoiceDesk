import { z } from 'zod';

/**
 * Accounts, sign-in and the business profile: the request shapes the API accepts (validated with zod,
 * so the web app can run the same checks before sending) and the response shapes it returns.
 */

/** What a user may do, from most to least access. */
export const USER_ROLES = ['owner', 'accountant', 'viewer'] as const;
export type UserRole = (typeof USER_ROLES)[number];

/** bcrypt only reads the first 72 bytes of a password, so longer ones are refused rather than cut short. */
export const PASSWORD_MAX_BYTES = 72;
export const PASSWORD_MIN_LENGTH = 8;

/** GSTIN layout: state code, PAN (5 letters, 4 digits, 1 letter), entity number, "Z", check character. */
const GSTIN_PATTERN = /^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/;

/** GST state codes: 01–38 for states and union territories, 97 for "other territory". */
export function isGstStateCode(code: string): boolean {
  if (!/^\d{2}$/.test(code)) return false;
  const n = Number(code);
  return (n >= 1 && n <= 38) || n === 97;
}

export const emailSchema = z.string().trim().toLowerCase().max(254).email('Enter a valid email address');

export const passwordSchema = z
  .string()
  .min(PASSWORD_MIN_LENGTH, `Use at least ${PASSWORD_MIN_LENGTH} characters`)
  .refine((p) => new TextEncoder().encode(p).length <= PASSWORD_MAX_BYTES, {
    message: `Use at most ${PASSWORD_MAX_BYTES} bytes (about ${PASSWORD_MAX_BYTES} letters)`,
  })
  .refine((p) => /[A-Za-z]/.test(p) && /\d/.test(p), { message: 'Use at least one letter and one digit' });

const personName = z.string().trim().min(1, 'Enter a name').max(100);
const businessName = z.string().trim().min(1, 'Enter the business name').max(120);
export const stateCodeSchema = z
  .string()
  .trim()
  .refine(isGstStateCode, { message: 'Enter a two-digit GST state code' });
export const gstinSchema = z.string().trim().toUpperCase().regex(GSTIN_PATTERN, 'Enter a 15-character GSTIN');

/** What goes in front of a business's invoice numbers ("INV" gives INV-0001). */
export const invoicePrefixSchema = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z0-9][A-Z0-9/-]{0,9}$/, 'Use 1–10 letters, digits, "-" or "/"');

/** A GSTIN starts with the state code it is registered in. */
export function gstinMatchesState(value: { gstin?: string | null; stateCode?: string }): boolean {
  if (!value.gstin || !value.stateCode || !isGstStateCode(value.stateCode)) return true;
  return value.gstin.startsWith(value.stateCode);
}
const gstinStateMessage = { message: 'The GSTIN must start with the state code', path: ['gstin'] };

/** POST /auth/register: creates a business and its owner. */
export const registerSchema = z
  .object({
    businessName,
    stateCode: stateCodeSchema,
    gstin: gstinSchema.optional(),
    name: personName,
    email: emailSchema,
    password: passwordSchema,
  })
  .strict()
  .refine(gstinMatchesState, gstinStateMessage);
export type RegisterInput = z.infer<typeof registerSchema>;

/** POST /auth/login. The password is not checked against the rules, only against the stored hash. */
export const loginSchema = z
  .object({
    email: emailSchema,
    password: z.string().min(1, 'Enter your password').max(1024),
  })
  .strict();
export type LoginInput = z.infer<typeof loginSchema>;

/** POST /auth/refresh and POST /auth/logout. */
export const refreshTokenSchema = z.object({ refreshToken: z.string().min(20).max(200) }).strict();
export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;

/** PATCH /business: change any of the fields; `gstin: null` removes the GSTIN. */
export const updateBusinessSchema = z
  .object({
    name: businessName.optional(),
    stateCode: stateCodeSchema.optional(),
    gstin: gstinSchema.nullable().optional(),
    invoicePrefix: invoicePrefixSchema.optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Send at least one field to change' })
  .refine(gstinMatchesState, gstinStateMessage);
export type UpdateBusinessInput = z.infer<typeof updateBusinessSchema>;

/** POST /users: the owner adds someone to the business with a first password. */
export const createUserSchema = z
  .object({
    name: personName,
    email: emailSchema,
    password: passwordSchema,
    role: z.enum(USER_ROLES),
  })
  .strict();
export type CreateUserInput = z.infer<typeof createUserSchema>;

/** The signed-in user, as the API returns it. Never includes the password hash. */
export interface AuthUser {
  id: string;
  businessId: string;
  email: string;
  name: string;
  role: UserRole;
}

export interface BusinessProfile {
  id: string;
  name: string;
  gstin: string | null;
  stateCode: string;
  /** Put in front of every new invoice number, e.g. "INV" gives INV-0001. */
  invoicePrefix: string;
}

export interface AuthTokens {
  /** Short-lived JWT, sent as `Authorization: Bearer <token>`. */
  accessToken: string;
  /** Seconds until the access token expires. */
  expiresIn: number;
  /** Long-lived opaque token, exchanged once for a new pair at POST /auth/refresh. */
  refreshToken: string;
  refreshExpiresIn: number;
  tokenType: 'Bearer';
}

export interface AuthSession {
  user: AuthUser;
  business: BusinessProfile;
  tokens: AuthTokens;
}

/** Whether `role` is one of `allowed`. */
export function hasRole(role: UserRole, allowed: readonly UserRole[]): boolean {
  return allowed.includes(role);
}

/** The first message for each invalid field, keyed by field name (form-friendly). */
export function fieldErrors(error: z.ZodError): Record<string, string> {
  const out: Record<string, string> = {};
  for (const issue of error.issues) {
    const key = issue.path.length > 0 ? issue.path.join('.') : '_';
    out[key] ??= issue.message;
  }
  return out;
}
