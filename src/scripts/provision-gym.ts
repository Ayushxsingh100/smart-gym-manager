/**
 * Operator CLI for Q-01 approved provisioning & password reset:
 * - Creates a new gym workspace + owner user (password_hash = NULL) + single-use setup token
 * - Or issues a single-use operator_reset token for an existing owner email
 *
 * Usage:
 *   npx tsx src/scripts/provision-gym.ts create-gym --gym "Iron Hub" --owner "Rahul" --email "owner@ironhub.in"
 *   npx tsx src/scripts/provision-gym.ts reset-password --email "owner@ironhub.in"
 *
 * SECURITY: Only the SHA-256 hash of the token is stored in PostgreSQL.
 * The raw single-use token is printed once to stdout for out-of-band delivery.
 */
import { loadEnvFile } from '../lib/env';
import { closeAllPools, getPool } from '../lib/db';
import { generateOpaqueToken, generateUuid, hashToken } from '../modules/auth/tokens';

loadEnvFile();

function getArg(flag: string): string | undefined {
  const idx = process.argv.indexOf(flag);
  if (idx === -1) return undefined;
  return process.argv[idx + 1];
}

async function createGym() {
  const gymName = getArg('--gym');
  const ownerName = getArg('--owner');
  const email = getArg('--email')?.trim().toLowerCase();

  if (!gymName || !ownerName || !email) {
    throw new Error('Usage: create-gym --gym <name> --owner <fullName> --email <email>');
  }

  const gymId = generateUuid();
  const userId = generateUuid();
  const tokenId = generateUuid();
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 24 * 3_600_000); // 24 hours

  const client = await getPool('provision').connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_gym_id', $1, true)", [gymId]);

    await client.query(
      `INSERT INTO gyms (id, name, timezone, currency_code, operating_mode)
       VALUES ($1, $2, 'Asia/Kolkata', 'INR', 'standalone')`,
      [gymId, gymName]
    );
    await client.query(
      `INSERT INTO users (id, gym_id, email, full_name, password_hash, role, is_active)
       VALUES ($1, $2, $3, $4, NULL, 'owner', TRUE)`,
      [userId, gymId, email, ownerName]
    );
    await client.query(
      `INSERT INTO password_action_tokens (id, gym_id, user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, 'initial_setup', $4, $5)`,
      [tokenId, gymId, userId, tokenHash, expiresAt.toISOString()]
    );
    await client.query(
      `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, NULL, 'operator', 'gym_provisioned', 'gym', $2, $3::jsonb)`,
      [generateUuid(), gymId, JSON.stringify({ owner_email: email })]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const baseUrl = process.env.APP_BASE_URL ?? 'http://localhost:3000';
  console.log('Gym provisioned successfully.');
  console.log(`Gym ID: ${gymId}`);
  console.log(`Owner Setup URL (single-use, expires ${expiresAt.toISOString()}):`);
  console.log(`${baseUrl}/setup-password?token=${rawToken}`);
}

async function resetPassword() {
  const email = getArg('--email')?.trim().toLowerCase();
  const gymId = getArg('--gym-id');
  if (!email || !gymId) {
    throw new Error('Usage: reset-password --gym-id <uuid> --email <email>');
  }

  const tokenId = generateUuid();
  const rawToken = generateOpaqueToken();
  const tokenHash = hashToken(rawToken);
  const expiresAt = new Date(Date.now() + 3_600_000); // 1 hour

  const client = await getPool('provision').connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT set_config('app.current_gym_id', $1, true)", [gymId]);

    const userRes = await client.query(
      'SELECT id FROM users WHERE gym_id = $1 AND lower(email) = lower($2) LIMIT 1',
      [gymId, email]
    );
    const userRow = userRes.rows[0];
    if (!userRow) {
      throw new Error('Owner user not found in specified gym');
    }

    await client.query(
      `INSERT INTO password_action_tokens (id, gym_id, user_id, purpose, token_hash, expires_at)
       VALUES ($1, $2, $3, 'operator_reset', $4, $5)`,
      [tokenId, gymId, userRow.id, tokenHash, expiresAt.toISOString()]
    );
    await client.query(
      `INSERT INTO audit_logs (id, gym_id, actor_user_id, actor_type, action, entity_type, entity_id, metadata)
       VALUES ($1, $2, NULL, 'operator', 'password_reset_issued', 'user', $3, '{}'::jsonb)`,
      [generateUuid(), gymId, userRow.id]
    );
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }

  const baseUrl = process.env.APP_BASE_URL ?? 'http://localhost:3000';
  console.log(`Password reset URL (single-use, expires ${expiresAt.toISOString()}):`);
  console.log(`${baseUrl}/reset-password?token=${rawToken}`);
}

async function main() {
  const command = process.argv[2];
  try {
    if (command === 'create-gym') {
      await createGym();
    } else if (command === 'reset-password') {
      await resetPassword();
    } else {
      throw new Error('Unknown command. Use: create-gym | reset-password');
    }
  } finally {
    await closeAllPools();
  }
}

main().catch((err) => {
  console.error(err instanceof Error ? err.message : err);
  process.exit(1);
});
