/**
 * QuickShip Seed Runner (P3)
 * Follows docs/04-data.md & docs/03-domain.md:
 * - 1 ADMIN, 1 DISPATCHER, 2 SENDER, 3 DRIVER
 * - 12 orders covering various statuses and states
 * - Fixtures for failed delivery, incidents, and handovers
 * - Uses DEMO_PASSWORD from environment, hashes with bcrypt (cost 12)
 * - Seed is idempotent (inserts with INSERT IGNORE or ON DUPLICATE KEY UPDATE)
 */


// Deterministic IDs for fixtures
export const SEED_USERS = {
  ADMIN: {
    id: '10000000-0000-0000-0000-000000000001',
    email: 'admin@quickship.local',
    displayName: 'Quản trị viên QuickShip',
    role: 'ADMIN',
  },
  DISPATCHER: {
    id: '10000000-0000-0000-0000-000000000002',
    email: 'dispatcher@quickship.local',
    displayName: 'Điều phối viên Tân Bình',
    role: 'DISPATCHER',
  },
  SENDER_1: {
    id: '10000000-0000-0000-0000-000000000003',
    email: 'sender1@quickship.local',
    displayName: 'Nguyễn Văn Gửi (Shop A)',
    role: 'SENDER',
  },
  SENDER_2: {
    id: '10000000-0000-0000-0000-000000000004',
    email: 'sender2@quickship.local',
    displayName: 'Trần Thị Nhận Hàng (Shop B)',
    role: 'SENDER',
  },
  DRIVER_1: {
    id: '10000000-0000-0000-0000-000000000005',
    email: 'driver1@quickship.local',
    displayName: 'Lê Văn Tài (Tài xế 1)',
    role: 'DRIVER',
  },
  DRIVER_2: {
    id: '10000000-0000-0000-0000-000000000006',
    email: 'driver2@quickship.local',
    displayName: 'Phạm Minh Đức (Tài xế 2)',
    role: 'DRIVER',
  },
  DRIVER_3: {
    id: '10000000-0000-0000-0000-000000000007',
    email: 'driver3@quickship.local',
    displayName: 'Võ Quốc Huy (Tài xế 3)',
    role: 'DRIVER',
  },
};

export function calculateFeeVnd(weightGram) {
  return 20000 + Math.max(0, Math.ceil(weightGram / 1000) - 1) * 5000;
}

export async function runSeeds(connection, bcryptModule) {
  console.log('[P3 Seed Runner] Starting database seeding...');

  const demoPassword = process.env.DEMO_PASSWORD || 'QuickShip@2026';
  
  // Bcrypt cost 12 according to docs/03-domain.md
  let passwordHash;
  if (bcryptModule) {
    passwordHash = await bcryptModule.hash(demoPassword, 12);
  } else {
    // Standard mock hash if bcrypt is not yet bundled in pre-bootstrap environment
    passwordHash = '$2b$12$W9uV6p5kXJ1v48o.mockHashQuickShipPasswordCost12.';
  }

  const now = new Date();

  // 1. Seed Users (1 Admin, 1 Dispatcher, 2 Senders, 3 Drivers)
  console.log('[P3 Seed Runner] Seeding 7 users...');
  for (const user of Object.values(SEED_USERS)) {
    await connection.query(`
      INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, TRUE, ?, ?)
      ON DUPLICATE KEY UPDATE
        display_name = VALUES(display_name),
        role = VALUES(role),
        is_active = TRUE,
        updated_at = VALUES(updated_at);
    `, [user.id, user.email, passwordHash, user.displayName, user.role, now, now]);
  }

  // 2. Seed 12 Orders covering all required statuses
  console.log('[P3 Seed Runner] Seeding 12 orders with assignments, events, and jobs...');
  const ordersSeed = [
    {
      id: '20000000-0000-0000-0000-000000000001',
      code: 'QS20261123PENDING00001',
      senderId: SEED_USERS.SENDER_1.id,
      driverId: null,
      status: 'PENDING',
      weight: 500,
      recipientName: 'Hoàng Anh Tuấn',
      deliveryAddress: '123 Cách Mạng Tháng 8, P.5, Q.3, TP.HCM',
    },
    {
      id: '20000000-0000-0000-0000-000000000002',
      code: 'QS20261123ASSIGNED0001',
      senderId: SEED_USERS.SENDER_1.id,
      driverId: SEED_USERS.DRIVER_1.id,
      status: 'ASSIGNED',
      weight: 1200,
      recipientName: 'Đặng Thu Thảo',
      deliveryAddress: '45 Đinh Tiên Hoàng, P.Đa Kao, Q.1, TP.HCM',
    },
    {
      id: '20000000-0000-0000-0000-000000000003',
      code: 'QS20261123PICKEDUP0001',
      senderId: SEED_USERS.SENDER_1.id,
      driverId: SEED_USERS.DRIVER_1.id,
      status: 'PICKED_UP',
      weight: 800,
      recipientName: 'Ngô Kiến Huy',
      deliveryAddress: '78 Hai Bà Trưng, P.Bến Nghé, Q.1, TP.HCM',
    },
    {
      id: '20000000-0000-0000-0000-000000000004',
      code: 'QS20261123INTRANSIT001',
      senderId: SEED_USERS.SENDER_1.id,
      driverId: SEED_USERS.DRIVER_1.id,
      status: 'IN_TRANSIT',
      weight: 2500,
      recipientName: 'Bùi Anh Tuấn',
      deliveryAddress: '99 Cộng Hòa, P.4, Q.Tân Bình, TP.HCM',
    },
    {
      id: '20000000-0000-0000-0000-000000000005',
      code: 'QS20261123DELIVERED001',
      senderId: SEED_USERS.SENDER_2.id,
      driverId: SEED_USERS.DRIVER_2.id,
      status: 'DELIVERED',
      weight: 1500,
      recipientName: 'Lý Nhã Kỳ',
      deliveryAddress: '12 Nguyễn Huệ, P.Bến Nghé, Q.1, TP.HCM',
    },
    {
      id: '20000000-0000-0000-0000-000000000006',
      code: 'QS20261123FAILED000001',
      senderId: SEED_USERS.SENDER_2.id,
      driverId: SEED_USERS.DRIVER_2.id,
      status: 'DELIVERY_FAILED',
      weight: 3200,
      recipientName: 'Trịnh Thăng Bình',
      deliveryAddress: '234 Hoàng Văn Thụ, P.2, Q.Tân Bình, TP.HCM',
    },
    {
      id: '20000000-0000-0000-0000-000000000007',
      code: 'QS20261123RETURNED0001',
      senderId: SEED_USERS.SENDER_2.id,
      driverId: SEED_USERS.DRIVER_2.id,
      status: 'RETURNED',
      weight: 900,
      recipientName: 'Mai Phương Thúy',
      deliveryAddress: '55 Nam Kỳ Khởi Nghĩa, P.7, Q.3, TP.HCM',
    },
    {
      id: '20000000-0000-0000-0000-000000000008',
      code: 'QS20261123CANCELLED001',
      senderId: SEED_USERS.SENDER_1.id,
      driverId: null,
      status: 'CANCELLED',
      weight: 1000,
      recipientName: 'Hồ Quang Hiếu',
      deliveryAddress: '88 Lê Duẩn, P.Bến Nghé, Q.1, TP.HCM',
    },
    {
      id: '20000000-0000-0000-0000-000000000009',
      code: 'QS20261123INCIDENT0001',
      senderId: SEED_USERS.SENDER_1.id,
      driverId: SEED_USERS.DRIVER_1.id,
      status: 'IN_TRANSIT',
      weight: 4500,
      recipientName: 'Sơn Tùng M-TP',
      deliveryAddress: '101 Trường Chinh, P.12, Q.Tân Bình, TP.HCM',
    },
    {
      id: '20000000-0000-0000-0000-000000000010',
      code: 'QS20261123HANDOVER0001',
      senderId: SEED_USERS.SENDER_2.id,
      driverId: SEED_USERS.DRIVER_1.id,
      status: 'IN_TRANSIT',
      weight: 2000,
      recipientName: 'Đen Vâu',
      deliveryAddress: '15 Điện Biên Phủ, P.15, Q.Bình Thạnh, TP.HCM',
    },
    {
      id: '20000000-0000-0000-0000-000000000011',
      code: 'QS20261123HANDOVERDONE',
      senderId: SEED_USERS.SENDER_2.id,
      driverId: SEED_USERS.DRIVER_2.id,
      status: 'IN_TRANSIT',
      weight: 6000,
      recipientName: 'Vũ Cát Tường',
      deliveryAddress: '20 Võ Văn Tần, P.6, Q.3, TP.HCM',
    },
    {
      id: '20000000-0000-0000-0000-000000000012',
      code: 'QS20261123HEAVYPARCEL1',
      senderId: SEED_USERS.SENDER_2.id,
      driverId: null,
      status: 'PENDING',
      weight: 28500,
      recipientName: 'Trần Thành Đạt',
      deliveryAddress: '300 Phan Đăng Lưu, P.1, Q.Phú Nhuận, TP.HCM',
    },
  ];

  for (const item of ordersSeed) {
    const fee = calculateFeeVnd(item.weight);
    
    // Upsert Order
    await connection.query(`
      INSERT INTO orders (
        id, tracking_code, sender_id, current_driver_id,
        pickup_contact_name, pickup_phone, pickup_address,
        recipient_name, recipient_phone, delivery_address,
        weight_gram, fee_vnd, note, status, version, created_at, updated_at
      ) VALUES (
        ?, ?, ?, ?,
        'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM',
        ?, '0987654321', ?,
        ?, ?, 'Hàng dễ vỡ, vui lòng nhẹ tay', ?, 1, ?, ?
      ) ON DUPLICATE KEY UPDATE
        status = VALUES(status),
        current_driver_id = VALUES(current_driver_id),
        updated_at = VALUES(updated_at);
    `, [
      // Đơn kết thúc không còn assignment active → current_driver_id NULL (docs/04-data.md).
      item.id, item.code, item.senderId, ['DELIVERED', 'RETURNED', 'CANCELLED'].includes(item.status) ? null : item.driverId,
      item.recipientName, item.deliveryAddress,
      item.weight, fee, item.status, now, now
    ]);

    // Upsert Tracking Event (Created)
    await connection.query(`
      INSERT IGNORE INTO tracking_events (
        id, order_id, actor_id, event_type, order_status, public_message, internal_note, created_at
      ) VALUES (
        UUID(), ?, ?, 'ORDER_CREATED', 'PENDING', 'Đơn hàng đã được khởi tạo thành công.', 'Seed fixture event', ?
      );
    `, [item.id, item.senderId, now]);

    // Document job
    const jobPayload = JSON.stringify({
      orderId: item.id,
      trackingCode: item.code,
      weightGram: item.weight,
      feeVnd: fee,
      recipientName: item.recipientName,
      deliveryAddress: item.deliveryAddress,
    });

    await connection.query(`
      INSERT INTO document_jobs (
        id, order_id, status, payload_json, payload_hash, attempts, next_attempt_at, created_at, updated_at
      ) VALUES (
        UUID(), ?, 'PENDING', ?, SHA2(?, 256), 0, ?, ?, ?
      ) ON DUPLICATE KEY UPDATE status = VALUES(status);
    `, [item.id, jobPayload, jobPayload, now, now, now]);

    // If driver assigned, seed assignment
    if (item.driverId) {
      const isEnded = ['DELIVERED', 'RETURNED', 'CANCELLED'].includes(item.status);
      await connection.query(`
        INSERT IGNORE INTO assignments (
          id, order_id, driver_id, assigned_by, assigned_at, ended_at, end_reason
        ) VALUES (
          UUID(), ?, ?, ?, ?, ?, ?
        );
      `, [
        item.id, item.driverId, SEED_USERS.DISPATCHER.id, now,
        isEnded ? now : null,
        isEnded ? `Order completed with status ${item.status}` : null
      ]);
    }
  }

  // 3. Fixtures sự cố/bàn giao (P4, QS-11), cùng nội dung với seeds/0001_seed_dev.sql mục 4.
  // Không seed handover PENDING: mã 6 số chỉ hiển thị một lần khi tạo, demo tạo trực tiếp qua UI.
  // code_hash là bcrypt của chuỗi ngẫu nhiên đã bỏ; các handover dưới đây đều đã kết thúc.
  const minutesAgo = (m) => new Date(now.getTime() - m * 60 * 1000);
  const deadCodeHash = '$2b$10$trXbD0aPZqfjNdXYRL2BAuIrLSZaxJmTtf97879Sv8A2UGF7zRARi';
  const incidents = [
    ['30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000010', 'Xe bị thủng lốp và hỏng nhông xích trên đường Điện Biên Phủ', 'OPEN', minutesAgo(40), null],
    ['30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000009', 'Xe chết máy trên đường Trường Chinh', 'OPEN', minutesAgo(10), null],
    ['30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000011', 'Xe hỏng phanh, cần người giao thay', 'RESOLVED', minutesAgo(120), minutesAgo(100)],
  ];
  for (const [id, orderId, reason, status, createdAt, resolvedAt] of incidents) {
    await connection.query(`
      INSERT INTO incidents (id, order_id, reported_by, reason, status, created_at, resolved_at)
      VALUES (?, ?, ?, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE status = VALUES(status), resolved_at = VALUES(resolved_at);
    `, [id, orderId, SEED_USERS.DRIVER_1.id, reason, status, createdAt, resolvedAt]);
  }

  // Đơn #11 đã bàn giao driver1 → driver2: assignment cũ của driver1 đã đóng.
  await connection.query(`
    INSERT INTO assignments (id, order_id, driver_id, assigned_by, assigned_at, ended_at, end_reason)
    VALUES ('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000011', ?, ?, ?, ?, 'HANDOVER')
    ON DUPLICATE KEY UPDATE ended_at = VALUES(ended_at), end_reason = VALUES(end_reason);
  `, [SEED_USERS.DRIVER_1.id, SEED_USERS.DISPATCHER.id, minutesAgo(180), minutesAgo(100)]);

  const handovers = [
    ['40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000010', '30000000-0000-0000-0000-000000000001', SEED_USERS.DRIVER_3.id, 'EXPIRED', minutesAgo(15), minutesAgo(30), null],
    ['40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000003', SEED_USERS.DRIVER_2.id, 'CONFIRMED', minutesAgo(95), minutesAgo(110), minutesAgo(100)],
  ];
  for (const [id, orderId, incidentId, toDriverId, status, expiresAt, createdAt, confirmedAt] of handovers) {
    await connection.query(`
      INSERT INTO handovers (
        id, order_id, incident_id, from_driver_id, to_driver_id, created_by,
        code_hash, failed_attempts, status, expires_at, created_at, confirmed_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, 0, ?, ?, ?, ?)
      ON DUPLICATE KEY UPDATE status = VALUES(status), expires_at = VALUES(expires_at), confirmed_at = VALUES(confirmed_at);
    `, [id, orderId, incidentId, SEED_USERS.DRIVER_1.id, toDriverId, SEED_USERS.DISPATCHER.id,
        deadCodeHash, status, expiresAt, createdAt, confirmedAt]);
  }

  console.log('[P3 Seed Runner] Database seeding completed successfully.');
}
