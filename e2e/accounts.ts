/*
 * The seeded accounts and where their saved sessions live.
 *
 * Kept apart from the specs so a spec never has to know a password, and so
 * global-setup and the fixtures agree on one set of paths.
 */

export const SEED_ADMIN = "admin@example.com";
export const SEED_MEMBER = "alice@example.com";
export const SEED_PARTNER = "ben@example.com";
export const SEED_PASSWORD = "password123";

/* alice@example.com's id in the seed, for a spec that must find her by more
   than her name: another spec may rename her. */
export const SEED_MEMBER_ID = "00000000-0000-4000-8000-000000000002";

export const ADMIN_STATE = "e2e/.auth/admin.json";
export const MEMBER_STATE = "e2e/.auth/member.json";
export const PARTNER_STATE = "e2e/.auth/partner.json";

/* Block 123, Ang Mo Kio Ave 3, from the seed. */
export const SEED_BLOCK = "00000000-0000-4000-8001-000000000001";

/* #05-123 in Blk 123, on the follow-up list since the June visit. */
export const SEED_LISTED_HOUSEHOLD = "00000000-0000-4000-8003-000000000001";

/* Block 125, Ang Mo Kio Ave 3, from the seed. */
export const SEED_BLOCK_125 = "00000000-0000-4000-8001-000000000002";
