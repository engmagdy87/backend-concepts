import { Entity, PrimaryGeneratedColumn, Column, CreateDateColumn } from "typeorm";

/**
 * One refresh token, i.e. one logged-in "device" of a user.
 *
 * The token itself is never stored: only its SHA-256 hash (`tokenHash`).
 * The client keeps the real token; when it comes back, we hash it again and
 * look the hash up. So a leaked copy of this table can't be used to log in.
 *
 * A token is usable while `revokedAt` is null and `expiresAt` is in the future.
 * Refresh (rotation) and logout set `revokedAt`; rows are not deleted, so a
 * revoked token that shows up again can be recognised (reuse = stolen copy).
 */
@Entity({ name: "refresh_tokens" })
class RefreshToken {
  @PrimaryGeneratedColumn()
  id!: number;

  @Column({ type: "int", unsigned: true })
  userId!: number;

  /** SHA-256 of the token, as 64 hex characters. UNIQUE in the table. */
  @Column({ type: "char", length: 64 })
  tokenHash!: string;

  @Column({ type: "datetime" })
  expiresAt!: Date;

  /** When it was revoked (refresh or logout). null = still usable. */
  @Column({ type: "datetime", nullable: true })
  revokedAt!: Date | null;

  @CreateDateColumn()
  createdAt!: Date;
}

export default RefreshToken;
