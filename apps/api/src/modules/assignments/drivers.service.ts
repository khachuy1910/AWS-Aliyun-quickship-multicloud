/**
 * QS-08 (P4) — Danh sách tài xế active cho dispatcher/admin: GET /api/v1/drivers.
 *
 * Contract: query page (>=1, mặc định 1), pageSize (1..100, mặc định 20); response `{ data: User[], meta }`.
 * Kiểm tra role DISPATCHER/ADMIN do middleware auth của P3 đảm nhận khi gắn route.
 * Không trả password_hash; sort created_at DESC, id DESC theo docs/04-data.md.
 */
import { z } from "zod";
import type { Pool, PoolConnection, RowDataPacket } from "mysql2/promise";

export const DriversQuerySchema = z.strictObject({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20)
});
export type DriversQuery = z.infer<typeof DriversQuerySchema>;

export interface UserDto {
  id: string;
  email: string;
  displayName: string;
  role: "DRIVER";
  isActive: boolean;
}

export interface DriverPage {
  data: UserDto[];
  meta: { page: number; pageSize: number; total: number };
}

export async function listActiveDrivers(db: Pool | PoolConnection, query: DriversQuery): Promise<DriverPage> {
  const { page, pageSize } = query;
  const [rows] = await db.query<RowDataPacket[]>(
    "SELECT id, email, display_name FROM users WHERE role = 'DRIVER' AND is_active = TRUE " +
      "ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?",
    [pageSize, (page - 1) * pageSize]
  );
  const [countRows] = await db.query<RowDataPacket[]>(
    "SELECT COUNT(*) AS total FROM users WHERE role = 'DRIVER' AND is_active = TRUE"
  );
  return {
    data: rows.map((r) => ({
      id: r.id as string,
      email: r.email as string,
      displayName: r.display_name as string,
      role: "DRIVER",
      isActive: true
    })),
    meta: { page, pageSize, total: Number(countRows[0].total) }
  };
}
