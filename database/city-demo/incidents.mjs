import { createHash } from 'node:crypto';
import { pool } from '../../apps/api/dist/database/pool.js';
import { createIncident } from '../../apps/api/dist/modules/incidents/incidents.service.js';
import { createHandover, confirmHandover, cancelHandover, HANDOVER_TTL_MS } from '../../apps/api/dist/modules/handovers/handovers.service.js';

// The three candidates per scenario are disjoint. Prefer the first untouched city-demo shipment.
const scenarios = [
  { candidates: [5, 17, 29], outcome: 'open',
    reason: 'Khóa thùng sau bị bung ngay sau khi lấy hàng. Tài xế đã dừng xe, giữ kiện tại điểm lấy và chờ điều phối hỗ trợ.' },
  { candidates: [2, 14, 26], outcome: 'confirmed',
    reason: 'Xe bị cán đinh giữa tuyến. Tài xế đã đưa kiện vào mái hiên gần điểm vá xe và báo vị trí để đồng nghiệp đến nhận.' },
  { candidates: [9, 21, 33], outcome: 'cancelled',
    reason: 'Lối vào điểm giao bị chặn để sửa đường. Tài xế đề nghị người rành tuyến hỗ trợ tìm lối vào.',
    cancellation: 'Tài xế nhận báo đang kẹt ở điểm lấy hàng. Điều phối hủy lượt bàn giao này để bố trí người gần hơn.' },
  { candidates: [38, 50, 41], outcome: 'reissued',
    reason: 'Xe tắt máy ở điểm dừng. Tài xế giữ nguyên niêm phong, chờ người đến nhận hàng để tiếp tục chuyến.' },
  { candidates: [53, 45, 57], outcome: 'open',
    reason: 'Đáy thùng carton bị mềm sau cơn mưa. Tài xế đã đưa kiện vào chỗ khô và đang chờ hướng dẫn gia cố trước khi đi tiếp.' }
];

function cityId(label) {
  // Must match fixtureId in city-demo/seed.mjs. Used only to scope this import to synthetic records.
  const h = createHash('sha256').update('quickship-city-v1/' + label).digest('hex');
  return [h.slice(0, 8), h.slice(8, 12), '4' + h.slice(13, 16), 'a' + h.slice(17, 20), h.slice(20, 32)].join('-');
}

async function recipient(db, sourceId, preferences) {
  for (const email of preferences) {
    const [[user]] = await db.execute("SELECT id, role FROM users WHERE email=? AND id<>? AND role='DRIVER' AND is_active=1", [email, sourceId]);
    if (user) return user;
  }
  throw new Error('Không tìm thấy tài xế mẫu đang hoạt động để nhận bàn giao.');
}

async function seedScenario(db, scenario, dispatcher) {
  const { candidates, reason, outcome } = scenario;
  const ids = candidates.map(i => cityId('order-' + i));
  const [history] = await db.query('SELECT order_id, reason FROM incidents WHERE order_id IN (?)', [ids]);
  if (history.some(inc => inc.reason === reason)) return 'Đã có';
  for (const i of candidates) {
    const id = cityId('order-' + i);
    const shopNumber = (i * 5 + Math.floor(i / 12)) % 12 + 1;
    const [[order]] = await db.execute('SELECT sender_id, status, version, current_driver_id, updated_at FROM orders WHERE id=? FOR UPDATE', [id]);
    if (!order || order.sender_id !== cityId('shop-' + shopNumber)) continue;
    const [incidents] = await db.execute('SELECT id FROM incidents WHERE order_id=? FOR UPDATE', [id]);
    // Respect edits made during a workshop and existing incidents, including resolved ones.
    const expected = { 2: ['IN_TRANSIT', 4], 5: ['PICKED_UP', 3], 9: ['IN_TRANSIT', 6] }[i % 12];
    if (incidents.length || order.status !== expected[0] || order.version !== expected[1]) continue;
    const [[source]] = await db.execute("SELECT id,role FROM users WHERE id=? AND role='DRIVER' AND is_active=1 FOR SHARE", [order.current_driver_id]);
    if (!source) continue;

    const start = order.updated_at.getTime();
    const clock = minutes => ({ now: () => new Date(start + minutes * 60000) });
    const reissueAt = 9 + Math.ceil(HANDOVER_TTL_MS / 60000) + 1;
    const lastMinute = { open: 5, confirmed: 14, cancelled: 14, reissued: reissueAt + 4 }[outcome];
    if (clock(lastMinute).now().getTime() > Date.now()) continue;
    const incident = await createIncident(db, source, id, { reason }, clock(5));
    if (outcome !== 'open') {
      const preferences = outcome === 'confirmed'
        ? ['driver1-ui@quickship.test', 'driver-2@saigon.example', 'driver-4@saigon.example']
        : ['driver2-ui@quickship.test', 'driver-5@saigon.example', 'driver-8@saigon.example'];
      const target = await recipient(db, source.id, preferences);
      const request = mins => createHandover(db, dispatcher, { incidentId: incident.id, toDriverId: target.id }, clock(mins));
      let issued = await request(9);
      if (outcome === 'cancelled') {
        await cancelHandover(db, dispatcher, issued.handover.id, { reason: scenario.cancellation }, clock(14));
      } else {
        if (outcome === 'reissued') issued = await request(reissueAt);
        await confirmHandover(db, target, issued.handover.id, { code: issued.confirmationCode }, clock(lastMinute));
      }
    }
    return 'Đã thêm';
  }
  return 'Bỏ qua';
}

const db = await pool.getConnection();
try {
  const [[{ acquired }]] = await db.query("SELECT GET_LOCK('quickship.city-incidents.v1',10) AS acquired");
  if (Number(acquired) !== 1) throw new Error('Một lượt nạp sự cố khác đang chạy. Hãy thử lại sau.');
  await db.beginTransaction();
  const [[dispatcher]] = await db.execute("SELECT id,role FROM users WHERE id=? AND email='dispatch@saigon.example' AND role='DISPATCHER' AND is_active=1", [cityId('dispatch')]);
  if (!dispatcher) throw new Error('Chưa có điều phối viên hoạt động của bộ đơn TP.HCM. Hãy kiểm tra kết quả nạp bộ đơn trước.');
  const results = [];
  for (const scenario of scenarios) results.push(await seedScenario(db, scenario, dispatcher));
  const ids = scenarios.flatMap(s => s.candidates.map(i => cityId('order-' + i)));
  const reasons = scenarios.map(s => s.reason);
  const [rows] = await db.query(`SELECT o.tracking_code AS trackingCode, i.status AS incident,
      h.status AS handover, src.display_name AS reportedBy, dst.display_name AS handedTo
    FROM incidents i JOIN orders o ON o.id=i.order_id JOIN users src ON src.id=i.reported_by
    LEFT JOIN handovers h ON h.incident_id=i.id LEFT JOIN users dst ON dst.id=h.to_driver_id
    WHERE i.order_id IN (?) AND i.reason IN (?) ORDER BY i.created_at, h.created_at`, [ids, reasons]);
  await db.commit();
  for (const label of ['Đã thêm','Đã có','Bỏ qua']) console.log(label + ': ' + results.filter(v => v === label).length + ' tình huống.');
  console.table(rows);
  if (results.includes('Bỏ qua')) console.log('Một số đơn mẫu chưa có hoặc không còn phù hợp. Các đơn này được giữ nguyên.');
} catch (err) {
  await db.rollback();
  console.error(err.message);
  process.exitCode = 1;
} finally {
  db.destroy();
  await pool.end();
}

