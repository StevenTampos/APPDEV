import { Router } from 'express';
import { asyncRoute, notFoundError, requireAdmin, sendData, validationError } from '../http.js';
import { routeId, validateLuponMember } from '../validation.js';

const MEMBER_FIELDS = 'id, name, schedule, is_active';

function serializeMember(row) {
  return { id: Number(row.id), name: row.name, schedule: row.schedule, is_active: Boolean(row.is_active) };
}

async function findMember(pool, id, tenantId) {
  const [rows] = await pool.execute(`SELECT ${MEMBER_FIELDS} FROM lupon_members WHERE id = ? AND barangay_id = ?`, [id, tenantId]);
  if (!rows[0]) throw notFoundError();
  return serializeMember(rows[0]);
}

// Staff read the list to assign cases; administrators maintain it. Members are archived (is_active = 0), never deleted.
export function luponMembersRouter({ pool }) {
  const router = Router();

  router.get('/', asyncRoute(async (req, res) => {
    const [rows] = await pool.execute(`SELECT ${MEMBER_FIELDS} FROM lupon_members WHERE barangay_id = ? ORDER BY is_active DESC, name, id`, [req.session.user.barangay_id]);
    sendData(res, rows.map(serializeMember));
  }));

  router.post('/', requireAdmin, asyncRoute(async (req, res) => {
    const checked = validateLuponMember(req.body);
    if (!checked.ok) throw validationError(checked.fields);
    const tenantId = req.session.user.barangay_id;
    const [result] = await pool.execute('INSERT INTO lupon_members (barangay_id, name, schedule) VALUES (?, ?, ?)', [tenantId, checked.value.name, checked.value.schedule]);
    sendData(res, await findMember(pool, Number(result.insertId), tenantId), 201);
  }));

  router.patch('/:id', requireAdmin, asyncRoute(async (req, res) => {
    const id = routeId(req.params.id);
    if (!id) throw validationError({ id: 'Must be a positive integer' });
    const checked = validateLuponMember(req.body, { partial: true });
    if (!checked.ok) throw validationError(checked.fields);
    const tenantId = req.session.user.barangay_id;
    const columns = Object.keys(checked.value);
    // Column names come from the validated allowlist, never from request keys.
    await pool.execute(
      `UPDATE lupon_members SET ${columns.map((column) => `${column} = ?`).join(', ')} WHERE id = ? AND barangay_id = ?`,
      [...columns.map((column) => checked.value[column]), id, tenantId]
    );
    sendData(res, await findMember(pool, id, tenantId));
  }));

  return router;
}
