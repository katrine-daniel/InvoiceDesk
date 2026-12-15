import { compare, hash } from 'bcryptjs';
import { randomUUID } from 'node:crypto';

export const PASSWORD_HASHER = Symbol('PASSWORD_HASHER');

/** bcrypt password hashing. The cost factor comes from the auth config. */
export class PasswordHasher {
  /** A real hash of a random string, compared against when no user matches, so timing does not leak which emails exist. */
  private dummyHash: Promise<string> | undefined;

  constructor(private readonly rounds: number) {}

  hash(password: string): Promise<string> {
    return hash(password, this.rounds);
  }

  /** Checks a password; with no stored hash it still spends the same time and returns false. */
  async verify(password: string, storedHash: string | null): Promise<boolean> {
    if (storedHash) return compare(password, storedHash);
    this.dummyHash ??= hash(randomUUID(), this.rounds);
    await compare(password, await this.dummyHash);
    return false;
  }
}
