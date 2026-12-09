import { Router } from 'express';
import { asyncRoute, conflictError, notFoundError, sendData, validationError } from '../http.js';
import { hashPassword } from '../passwords.js';
import { routeId, validateAdminUpdate, validateNewAdmin, validatePasswordReset } from '../validation.js';
import { deleteUserSessions } from './accounts.js';

// Superadmins manage barangay administrators only. Nothing is deleted: archiving sets is_active = 0.
const ADMIN_SELECT = `SELECT u.id, u.username, u.display_name, u.is_active, u.created_at, b.id AS barangay_id, b.name AS barangay_name, c.name AS city_name
  FROM users u JOIN barangays b ON b.id = u.barangay_id JOIN cities c ON c.id = b.city_id WHERE u.role = 'admin'`;

function serializeAdmin(row) {
  return {
    id: Number(row.id), username: row.username, display_name: row.display_name, is_active: Boolean(row.is_active),
    created_at: new Date(`${String(row.created_at).replace(' ', 'T')}Z`).toISOString(),
    barangay: { id: Number(row.barangay_id), name: row.barangay_name, city_name: row.city_name }
  };
}

async function findAdmin(pool, id) {
  const [rows] = await pool.execute(`${ADMIN_SELECT} AND u.id = ?`, [id]);
  if (!rows[0]) throw notFoundError();
  return serializeAdmin(rows[0]);
}

export function superadminRouter({ pool }) {
  const router = Router();

  router.get('/barangays', asyncRoute(async (_req, res) => {
    const [rows] = await pool.execute(
      `SELECT b.id, b.name, b.slug, c.name AS city_name,
        (SELECT COUNT(*) FROM users u WHERE u.barangay_id = b.id AND u.role = 'admin' AND u.is_active = 1) AS active_admins
       FROM barangays b JOIN cities c ON c.id = b.city_id ORDER BY c.name, b.name`
    );
    sendData(res, rows.map((row) => ({ id: Number(row.id), name: row.name, slug: row.slug, city_name: row.city_name, active_admins: Number(row.active_admins) })));
  }));

  router.get('/admins', asyncRoute(async (_req, res) => {
    const [rows] = await pool.execute(`${ADMIN_SELECT} ORDER BY c.name, b.name, u.username`);
    sendData(res, rows.map(serializeAdmin));
  }));

  router.post('/admins', asyncRoute(async (req, res) => {
    const checked = validateNewAdmin(req.body);
    if (!checked.ok) throw validationError(checked.fields);
    const { barangay_id: barangayId, username, display_name: displayName, password } = checked.value;
    const [[barangay]] = await pool.execute('SELECT id FROM barangays WHERE id = ?', [barangayId]);
    if (!barangay) throw validationError({ barangay_id: 'Choose a barangay' });
    const passwordHash = await hashPassword(password);
    try {
      const [result] = await pool.execute(
        "INSERT INTO users (barangay_id, username, password_hash, display_name, role, is_active) VALUES (?, ?, ?, ?, 'admin', 1)",
        [barangayId, username, passwordHash, displayName]
      );
      sendData(res, await findAdmin(pool, Number(result.insertId)), 201);
    } catch (error) {
      if (error.code === 'ER_DUP_ENTRY') throw conflictError('That username is already taken.');
      throw error;
    }
  }));

  router.patch('/admins/:id', asyncRoute(async (req, res) => {
    const id = routeId(req.params.id);
    if (!id) throw validationError({ id: 'Must be a positive integer' });
    const checked = validateAdminUpdate(req.body);
    if (!checked.ok) throw validationError(checked.fields);
    await findAdmin(pool, id);
    const changes = checked.value;
    const columns = Object.keys(changes);
    // Column names come from the validated allowlist, never from request keys.
    await pool.execute(
      `UPDATE users SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE id = ? AND role = 'admin'`,
      [...columns.map((column) => (column === 'is_active' ? (changes[column] ? 1 : 0) : changes[column])), id]
    );
    if (changes.is_active === false) await deleteUserSessions(pool, id, req.sessionID);
    sendData(res, await findAdmin(pool, id));
  }));

  router.post('/admins/:id/password', asyncRoute(async (req, res) => {
    const id = routeId(req.params.id);
    if (!id) throw validationError({ id: 'Must be a positive integer' });
    const checked = validatePasswordReset(req.body);
    if (!checked.ok) throw validationError(checked.fields);
    await findAdmin(pool, id);
    await pool.execute("UPDATE users SET password_hash = ? WHERE id = ? AND role = 'admin'", [await hashPassword(checked.value.password), id]);
    await deleteUserSessions(pool, id, req.sessionID);
    sendData(res, { password_reset: true });
  }));

  return router;
}
