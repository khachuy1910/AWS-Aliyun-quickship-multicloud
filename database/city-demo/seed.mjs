// Run with the built QuickShip API and its database configuration (see the EC2 command).
import { randomBytes, randomUUID, createHash } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import bcrypt from 'bcrypt';
import { pool } from '../../apps/api/dist/database/pool.js';
import { ordersService } from '../../apps/api/dist/modules/orders/orders.service.js';
import { canonicalJsonStringify } from '../../apps/api/dist/common/canonical-json.js';
import { applyDeliveryAction } from '../../apps/api/dist/modules/delivery/delivery.service.js';
import { readProof, saveProof } from '../../apps/api/dist/modules/proofs/storage.js';

const shops = [
  ['Tiệm giấy Gấp Nếp', 'Trần Hạ Vy', 'Cao Thắng', 'Bộ sổ tay khâu chỉ, giữ khô.', 480],
  ['Gốm Nâu Non', 'Lâm Thanh Trúc', 'Nguyễn Thượng Hiền', 'Bộ tách men rạn, đặt hộp thẳng đứng.', 2400],
  ['Trà Bên Hiên', 'Huỳnh Thanh Tâm', 'Hoa Lan', 'Trà sen và trà ô long, tránh nắng.', 620],
  ['Vải Mộc Miên', 'Đặng Thu Giang', 'Lê Văn Sỹ', 'Vải linen đã cuộn, tránh gấp đôi.', 1850],
  ['Cà phê Mẻ Sáng', 'Phan Đức Bảo', 'Phan Xích Long', 'Cà phê hạt rang mộc đóng van một chiều.', 1050],
  ['Sách Gác Nhỏ', 'Ngô Hải Yến', 'Trần Huy Liệu', 'Sách bìa mềm, đã bọc chống ẩm.', 1150],
  ['Vườn Mầm Xanh', 'Mai Hoàng Khôi', 'Bạch Đằng', 'Chậu cây để bàn, giữ thẳng khi giao.', 3200],
  ['Bếp Hạt Điều', 'Võ Nhã Phương', 'Nguyễn Gia Trí', 'Hạt rang đựng trong hũ, đã dán nắp.', 830],
  ['Xưởng Chỉ Lam', 'Lý Bảo Châu', 'Nguyễn Văn Đậu', 'Túi vải thêu tay, giao tại quầy.', 360],
  ['Đèn Nhà Mây', 'Dương Tấn Lộc', 'Lạc Long Quân', 'Chụp đèn mây, tránh đặt vật nặng lên hộp.', 2750],
  ['Mực In Tháng Tư', 'Bùi Quỳnh Chi', 'Nguyễn Thiện Thuật', 'Thiệp in giấy mỹ thuật, giữ phẳng.', 720],
  ['Thảo Mộc An Nhiên', 'Trịnh Gia Hân', 'Hoàng Hoa Thám', 'Xà phòng thảo mộc đã gói giấy riêng.', 540],
];
const driverNames = ['Trần Minh Khang', 'Nguyễn Tường An', 'Võ Duy Khánh', 'Lâm Mỹ Linh',
  'Phạm Thành Luân', 'Đỗ Nhật Hạ', 'Huỳnh Thiện Nhân', 'Bùi Tuấn Kiệt', 'Lê Khánh Ngân'];
const streets = ['Võ Oanh', 'Bùi Đình Túy', 'Vạn Kiếp', 'Võ Văn Tần', 'Ngô Thời Nhiệm',
  'Nguyễn Cửu Vân', 'Hồ Biểu Chánh', 'Hòa Hưng', 'Trường Sa', 'Trần Bình Trọng', 'Đồng Nai'];
const families = ['Nguyễn', 'Trần', 'Đỗ', 'Lê', 'Phạm', 'Võ', 'Huỳnh', 'Đặng', 'Hoàng'];
const names = ['Ngọc Anh', 'Minh Châu', 'Khánh Duy', 'Gia Hưng', 'Thùy Linh', 'Thiên Phúc', 'Nhã Uyên', 'Bảo Trâm', 'Đức Việt', 'Hải Yến', 'Đình Khoa'];
const endings = ['PENDING', 'DELIVERED', 'IN_TRANSIT', 'ASSIGNED', 'DELIVERED', 'PICKED_UP',
  'DELIVERY_FAILED', 'DELIVERED', 'CANCELLED', 'RETRY', 'RETURNED', 'DELIVERED'];
const total = 60;
const minute = 60000;
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const receipt = await readFile(new URL('./receipt.png', import.meta.url));

// Stable internal IDs support resuming. Public tracking codes use independent random bytes.
function fixtureId(label) {
  const h = hash('quickship-city-v1/' + label);
  return [h.slice(0, 8), h.slice(8, 12), '4' + h.slice(13, 16), 'a' + h.slice(17, 20), h.slice(20, 32)].join('-');
}
const db = await pool.getConnection();
async function transaction(fn) {
  await db.beginTransaction();
  try {
    const result = await fn();
    await db.commit();
    return result;
  } catch (err) {
    await db.rollback();
    throw err;
  }
}
async function profile(key, role, displayName, passwordHash, createdAt) {
  const id = fixtureId(key);
  const email = key + '@saigon.example';
  const [rows] = await db.execute('SELECT id, email, role FROM users WHERE id=? OR email=?', [id, email]);
  if (rows.length) {
    if (rows.length !== 1 || rows[0].id !== id || rows[0].email !== email || rows[0].role !== role)
      throw new Error('Hồ sơ trùng với dữ liệu khác: ' + email);
  } else {
    await db.execute('INSERT INTO users (id,email,password_hash,display_name,role,is_active,created_at,updated_at) VALUES (?,?,?,?,?,1,?,?)',
      [id, email, passwordHash, displayName, role, createdAt, createdAt]);
  }
  return { id, role };
}
async function makeTeam(today) {
  const passwordHash = await bcrypt.hash(randomBytes(32).toString('hex'), 12);
  const joined = new Date(today - 35 * 86400000);
  const person = (key, role, name) => profile(key, role, name, passwordHash, joined);
  const senders = [], drivers = [];
  for (const [i, shop] of shops.entries()) senders.push(await person('shop-' + (i + 1), 'SENDER', shop[0]));
  for (const [i, name] of driverNames.entries()) drivers.push(await person('driver-' + (i + 1), 'DRIVER', name));
  const dispatch = await person('dispatch', 'DISPATCHER', 'Phan Tú Anh');
  const [demoDrivers] = await db.execute("SELECT id, role FROM users WHERE role='DRIVER' AND is_active=1 AND email IN (?,?) ORDER BY email",
    ['driver1-ui@quickship.test', 'driver2-ui@quickship.test']);
  return { senders, drivers: [...drivers, ...demoDrivers], dispatch };
}
function openingTime(today, i, historical) {
  // Work in Vietnam business hours. Shift an unfinished shift into yesterday.
  const day = Math.floor((today + 7 * 60 * minute) / 86400000) * 86400000 - 7 * 60 * minute;
  const age = historical ? 1 + (i * 7 % 13) : i % 2;
  let ms = day - age * 86400000 + (8 * 60 + (i * 53 % 385)) * minute;
  if (ms + 210 * minute > today) ms -= 86400000;
  return ms;
}
async function createOrder(i, ending, team, today) {
  const id = fixtureId('order-' + i);
  const shopIndex = (i * 5 + Math.floor(i / 12)) % shops.length;
  const [shop, contact, street, note, unitWeight] = shops[shopIndex];
  const sender = team.senders[shopIndex];
  const [existing] = await db.execute('SELECT sender_id FROM orders WHERE id=?', [id]);
  if (existing.length) {
    if (existing[0].sender_id !== sender.id) throw new Error('Trùng ID đơn ngoài bộ mẫu.');
    return 'existing';
  }
  const driver = team.drivers[(i * 7 + Math.floor(i / 12)) % team.drivers.length];
  const start = openingTime(today, i, ['DELIVERED','RETURNED','CANCELLED'].includes(ending));
  const at = mins => new Date(start + mins * minute);
  const trackingCode = randomBytes(16).toString('base64url');
  const weightGram = unitWeight * (1 + Math.floor(i / 12) % 3) + 10 * (i % 6);
  const snapshot = {
    orderId: id, trackingCode, weightGram, feeVnd: ordersService.calculateFeeVnd(weightGram),
    createdAt: at(0).toISOString(), trackingUrl: new URL('/track/' + trackingCode, process.env.PUBLIC_APP_URL).href,
    pickupContactName: contact, pickupAddress: shop + ', ' + (14 + shopIndex * 8) + ' ' + street + ', TP.HCM',
    pickupPhone: '000100' + String(shopIndex + 1).padStart(4, '0'),
    recipientName: families[i % families.length] + ' ' + names[i % names.length],
    recipientPhone: '000200' + String(i + 1).padStart(4, '0'),
    deliveryAddress: (10 + i * 3) + ' ' + streets[i % streets.length] + ', TP.HCM', note
  };
  const s = snapshot;
  await db.execute(`INSERT INTO orders (id,tracking_code,sender_id,pickup_contact_name,pickup_phone,pickup_address,
    recipient_name,recipient_phone,delivery_address,weight_gram,fee_vnd,note,status,version,created_at,updated_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,'PENDING',1,?,?)`, [id, trackingCode, sender.id, contact, s.pickupPhone,
    s.pickupAddress, s.recipientName, s.recipientPhone, s.deliveryAddress, weightGram, s.feeVnd, note, at(0), at(0)]);
  await db.execute(`INSERT INTO tracking_events (id,order_id,actor_id,event_type,order_status,public_message,created_at)
    VALUES (?,?,?,'ORDER_CREATED','PENDING','Đơn hàng đã được tạo thành công trên hệ thống.',?)`, [randomUUID(), id, sender.id, at(0)]);
  await db.execute(`INSERT INTO document_jobs (id,order_id,status,payload_json,payload_hash,next_attempt_at,created_at,updated_at)
    VALUES (?,?,'PENDING',?,?,?,?,?)`, [randomUUID(), id, JSON.stringify(s), hash(canonicalJsonStringify(s)), at(0), at(0), at(0)]);

  const act = (actor, action, mins, body) => applyDeliveryAction(db, actor, id, { action, body }, { now: () => at(mins) });
  const lag = i % 13;
  if (ending === 'CANCELLED') {
    await ordersService.cancelOrder(id, sender, 'Cửa hàng gộp hai kiện để giao cùng chuyến.', db);
    await db.execute('UPDATE orders SET updated_at=? WHERE id=?', [at(11), id]);
    await db.execute("UPDATE tracking_events SET created_at=? WHERE order_id=? AND event_type='ORDER_CANCELLED'", [at(11), id]);
  } else if (ending !== 'PENDING') {
    await act(team.dispatch, 'assign', 8 + lag, { driverId: driver.id });
    if (ending !== 'ASSIGNED') await act(driver, 'pickup', 26 + lag);
    if (!['ASSIGNED','PICKED_UP'].includes(ending)) await act(driver, 'start-delivery', 52 + lag);
    if (['DELIVERY_FAILED','RETRY','RETURNED'].includes(ending)) {
      const reasons = ['Quầy nhận hàng đã đóng cửa.', 'Người nhận xin hẹn lại khung giờ chiều.', 'Chưa có người nhận tại điểm hẹn.'];
      await act(driver, 'fail-delivery', 103 + lag, { reason: reasons[Math.floor(i / 12) % reasons.length] });
      if (ending === 'RETRY') await act(team.dispatch, 'retry-delivery', 185, { reason: 'Đã hẹn lại giờ nhận với khách.' });
      if (ending === 'RETURNED') await act(team.dispatch, 'return', 204, { reason: 'Cửa hàng đã nhận lại kiện còn nguyên niêm phong.' });
    }
    if (ending === 'DELIVERED') {
      const proofId = fixtureId('receipt-' + i);
      const key = 'proofs/' + id + '/' + proofId + '.png';
      try { await saveProof(key, receipt, 'image/png'); }
      catch (writeError) {
        // Reuse an identical object if a prior run stopped before the DB commit.
        const existingBytes = await readProof(key).catch(() => null);
        if (!existingBytes?.equals(receipt)) throw writeError;
      }
      await db.execute(`INSERT INTO delivery_proofs (id,order_id,uploaded_by,object_key,mime_type,size_bytes,sha256,created_at)
        VALUES (?,?,?,?,'image/png',?,?,?)`, [proofId, id, driver.id, key, receipt.length, hash(receipt), at(105 + lag)]);
      await act(driver, 'deliver', 106 + lag, { proofId });
    }
  }
  return 'added';
}
try {
  if (!process.env.PUBLIC_APP_URL) throw new Error('Thiếu PUBLIC_APP_URL cho mã QR trên phiếu.');
  const [[{ acquired }]] = await db.execute("SELECT GET_LOCK('quickship.city-demo.v1',10) AS acquired");
  if (Number(acquired) !== 1) throw new Error('Một lượt nạp khác đang chạy.');
  const today = Date.now();
  const team = await transaction(() => makeTeam(today));
  const result = { added: 0, existing: 0 };
  // Complete all journeys without a receipt first, even when object storage is unavailable.
  const plans = Array.from({length: total}, (_, i) => ({ i, ending: endings[i % endings.length] }));
  plans.sort((a,b) => Number(a.ending === 'DELIVERED') - Number(b.ending === 'DELIVERED'));
  for (const { i, ending } of plans) {
    result[await transaction(() => createOrder(i, ending, team, today))]++;
  }
  console.log('Đã thêm %d đơn. Đã có %d đơn trong bộ mẫu.', result.added, result.existing);
  const ids = plans.map(p => fixtureId('order-' + p.i));
  const [counts] = await db.query('SELECT status, COUNT(*) AS total FROM orders WHERE id IN (?) GROUP BY status', [ids]);
  console.table(counts);
  const [examples] = await db.query('SELECT tracking_code AS trackingCode, status FROM orders WHERE id IN (?) ORDER BY created_at DESC LIMIT 3', [ids]);
  console.table(examples);
} catch (err) {
  console.error('Dừng nạp dữ liệu. Các đơn đã hoàn tất được giữ lại. Có thể chạy lại sau khi xử lý lỗi.', err.code || err.message);
  process.exitCode = 1;
} finally {
  db.destroy(); // Closing the session releases the named lock, including on failure.
  await pool.end();
}

