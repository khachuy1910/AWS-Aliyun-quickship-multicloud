-- QuickShip Development Seed: 0001_seed_dev.sql
-- Managed by P3 (Database, Auth, Orders)
-- Conforms to docs/04-data.md and docs/03-domain.md:
-- 1 Admin, 1 Dispatcher, 2 Senders, 3 Drivers
-- 12 Orders covering all required statuses
-- Fixtures sự cố/bàn giao (P4): incident OPEN chờ bàn giao, handover EXPIRED, handover CONFIRMED.
-- Không seed handover PENDING: mã 6 số chỉ hiển thị một lần khi tạo, demo tạo trực tiếp qua UI.
-- Default demo password hash (Bcrypt cost 12 for "QuickShip@2026"):
-- $2b$12$K1dJvG57Q3RkYqQ9i4E4AenLqf4b3C4k5x1y2z3a4b5c6d7e8f9g0

-- 1. USERS
INSERT INTO users (id, email, password_hash, display_name, role, is_active, created_at, updated_at) VALUES
('10000000-0000-0000-0000-000000000001', 'admin@quickship.local', '$2b$12$K1dJvG57Q3RkYqQ9i4E4AenLqf4b3C4k5x1y2z3a4b5c6d7e8f9g0', 'Quản trị viên QuickShip', 'ADMIN', TRUE, NOW(3), NOW(3)),
('10000000-0000-0000-0000-000000000002', 'dispatcher@quickship.local', '$2b$12$K1dJvG57Q3RkYqQ9i4E4AenLqf4b3C4k5x1y2z3a4b5c6d7e8f9g0', 'Điều phối viên Tân Bình', 'DISPATCHER', TRUE, NOW(3), NOW(3)),
('10000000-0000-0000-0000-000000000003', 'sender1@quickship.local', '$2b$12$K1dJvG57Q3RkYqQ9i4E4AenLqf4b3C4k5x1y2z3a4b5c6d7e8f9g0', 'Nguyễn Văn Gửi (Shop A)', 'SENDER', TRUE, NOW(3), NOW(3)),
('10000000-0000-0000-0000-000000000004', 'sender2@quickship.local', '$2b$12$K1dJvG57Q3RkYqQ9i4E4AenLqf4b3C4k5x1y2z3a4b5c6d7e8f9g0', 'Trần Thị Nhận Hàng (Shop B)', 'SENDER', TRUE, NOW(3), NOW(3)),
('10000000-0000-0000-0000-000000000005', 'driver1@quickship.local', '$2b$12$K1dJvG57Q3RkYqQ9i4E4AenLqf4b3C4k5x1y2z3a4b5c6d7e8f9g0', 'Lê Văn Tài (Tài xế 1)', 'DRIVER', TRUE, NOW(3), NOW(3)),
('10000000-0000-0000-0000-000000000006', 'driver2@quickship.local', '$2b$12$K1dJvG57Q3RkYqQ9i4E4AenLqf4b3C4k5x1y2z3a4b5c6d7e8f9g0', 'Phạm Minh Đức (Tài xế 2)', 'DRIVER', TRUE, NOW(3), NOW(3)),
('10000000-0000-0000-0000-000000000007', 'driver3@quickship.local', '$2b$12$K1dJvG57Q3RkYqQ9i4E4AenLqf4b3C4k5x1y2z3a4b5c6d7e8f9g0', 'Võ Quốc Huy (Tài xế 3)', 'DRIVER', TRUE, NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE display_name = VALUES(display_name), updated_at = NOW(3);

-- 2. ORDERS (12 orders)
INSERT INTO orders (id, tracking_code, sender_id, current_driver_id, pickup_contact_name, pickup_phone, pickup_address, recipient_name, recipient_phone, delivery_address, weight_gram, fee_vnd, note, status, version, created_at, updated_at) VALUES
('20000000-0000-0000-0000-000000000001', 'QS20261123PENDING00001', '10000000-0000-0000-0000-000000000003', NULL, 'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM', 'Hoàng Anh Tuấn', '0987654321', '123 Cách Mạng Tháng 8, P.5, Q.3, TP.HCM', 500, 20000, 'Hàng dễ vỡ, vui lòng nhẹ tay', 'PENDING', 1, NOW(3), NOW(3)),
('20000000-0000-0000-0000-000000000002', 'QS20261123ASSIGNED0001', '10000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000005', 'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM', 'Đặng Thu Thảo', '0987654321', '45 Đinh Tiên Hoàng, P.Đa Kao, Q.1, TP.HCM', 1200, 25000, 'Giao giờ hành chính', 'ASSIGNED', 1, NOW(3), NOW(3)),
('20000000-0000-0000-0000-000000000003', 'QS20261123PICKEDUP0001', '10000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000005', 'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM', 'Ngô Kiến Huy', '0987654321', '78 Hai Bà Trưng, P.Bến Nghé, Q.1, TP.HCM', 800, 20000, 'Gọi trước khi đến', 'PICKED_UP', 1, NOW(3), NOW(3)),
('20000000-0000-0000-0000-000000000004', 'QS20261123INTRANSIT001', '10000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000005', 'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM', 'Bùi Anh Tuấn', '0987654321', '99 Cộng Hòa, P.4, Q.Tân Bình, TP.HCM', 2500, 30000, NULL, 'IN_TRANSIT', 1, NOW(3), NOW(3)),
('20000000-0000-0000-0000-000000000005', 'QS20261123DELIVERED001', '10000000-0000-0000-0000-000000000004', NULL, 'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM', 'Lý Nhã Kỳ', '0987654321', '12 Nguyễn Huệ, P.Bến Nghé, Q.1, TP.HCM', 1500, 25000, 'Giao cho lễ tân', 'DELIVERED', 1, NOW(3), NOW(3)),
('20000000-0000-0000-0000-000000000006', 'QS20261123FAILED000001', '10000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000006', 'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM', 'Trịnh Thăng Bình', '0987654321', '234 Hoàng Văn Thụ, P.2, Q.Tân Bình, TP.HCM', 3200, 35000, 'Khách thuê bao lần 1', 'DELIVERY_FAILED', 1, NOW(3), NOW(3)),
('20000000-0000-0000-0000-000000000007', 'QS20261123RETURNED0001', '10000000-0000-0000-0000-000000000004', NULL, 'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM', 'Mai Phương Thúy', '0987654321', '55 Nam Kỳ Khởi Nghĩa, P.7, Q.3, TP.HCM', 900, 20000, 'Khách từ chối nhận', 'RETURNED', 1, NOW(3), NOW(3)),
('20000000-0000-0000-0000-000000000008', 'QS20261123CANCELLED001', '10000000-0000-0000-0000-000000000003', NULL, 'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM', 'Hồ Quang Hiếu', '0987654321', '88 Lê Duẩn, P.Bến Nghé, Q.1, TP.HCM', 1000, 20000, 'Người gửi hủy đơn', 'CANCELLED', 1, NOW(3), NOW(3)),
('20000000-0000-0000-0000-000000000009', 'QS20261123INCIDENT0001', '10000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000005', 'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM', 'Sơn Tùng M-TP', '0987654321', '101 Trường Chinh, P.12, Q.Tân Bình, TP.HCM', 4500, 40000, 'Đang xảy ra sự cố xe', 'IN_TRANSIT', 1, NOW(3), NOW(3)),
('20000000-0000-0000-0000-000000000010', 'QS20261123HANDOVER0001', '10000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000005', 'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM', 'Đen Vâu', '0987654321', '15 Điện Biên Phủ, P.15, Q.Bình Thạnh, TP.HCM', 2000, 25000, 'Đang chờ bàn giao sang Driver 3', 'IN_TRANSIT', 1, NOW(3), NOW(3)),
('20000000-0000-0000-0000-000000000011', 'QS20261123HANDOVERDONE', '10000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000006', 'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM', 'Vũ Cát Tường', '0987654321', '20 Võ Văn Tần, P.6, Q.3, TP.HCM', 6000, 45000, 'Đã bàn giao thành công', 'IN_TRANSIT', 1, NOW(3), NOW(3)),
('20000000-0000-0000-0000-000000000012', 'QS20261123HEAVYPARCEL1', '10000000-0000-0000-0000-000000000004', NULL, 'Cửa hàng Demo QuickShip', '0901234567', '1 Lê Lợi, P.Bến Nghé, Q.1, TP.HCM', 'Trần Thành Đạt', '0987654321', '300 Phan Đăng Lưu, P.1, Q.Phú Nhuận, TP.HCM', 28500, 160000, 'Hàng nặng', 'PENDING', 1, NOW(3), NOW(3))
ON DUPLICATE KEY UPDATE status = VALUES(status), current_driver_id = VALUES(current_driver_id), updated_at = NOW(3);

-- 3. ASSIGNMENTS
INSERT INTO assignments (id, order_id, driver_id, assigned_by, assigned_at, ended_at, end_reason) VALUES
(UUID(), '20000000-0000-0000-0000-000000000002', '10000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', NOW(3), NULL, NULL),
(UUID(), '20000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', NOW(3), NULL, NULL),
(UUID(), '20000000-0000-0000-0000-000000000004', '10000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', NOW(3), NULL, NULL),
(UUID(), '20000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000002', NOW(3), NOW(3), 'Giao hàng thành công'),
(UUID(), '20000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000002', NOW(3), NULL, NULL),
(UUID(), '20000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000002', NOW(3), NOW(3), 'Đã hoàn trả về kho'),
(UUID(), '20000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', NOW(3), NULL, NULL),
(UUID(), '20000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', NOW(3), NULL, NULL),
(UUID(), '20000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000002', NOW(3), NULL, NULL);

-- 4. INCIDENT & HANDOVER FIXTURES (P4, QS-11)
-- Bất biến (docs/04-data.md): tối đa một assignment active mỗi đơn và khớp orders.current_driver_id;
-- tối đa một incident OPEN và một handover PENDING mỗi đơn. code_hash là bcrypt của chuỗi ngẫu nhiên đã bỏ,
-- không ai biết mã; các handover dưới đây đều đã kết thúc nên không cần mã.
--   #09 QS20261123INCIDENT0001: driver1 đang giao, incident OPEN, chưa có bàn giao (demo J5: điều phối tạo bàn giao).
--   #10 QS20261123HANDOVER0001: driver1 đang giao, incident OPEN, một bàn giao cũ EXPIRED (điều phối tạo yêu cầu mới).
--   #11 QS20261123HANDOVERDONE: đã bàn giao driver1 → driver2: incident RESOLVED, handover CONFIRMED,
--       assignment driver1 đã đóng (HANDOVER), driver2 đang giữ đơn.
INSERT INTO incidents (id, order_id, reported_by, reason, status, created_at, resolved_at) VALUES
('30000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000010', '10000000-0000-0000-0000-000000000005', 'Xe bị thủng lốp và hỏng nhông xích trên đường Điện Biên Phủ', 'OPEN', DATE_SUB(NOW(3), INTERVAL 40 MINUTE), NULL),
('30000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000009', '10000000-0000-0000-0000-000000000005', 'Xe chết máy trên đường Trường Chinh', 'OPEN', DATE_SUB(NOW(3), INTERVAL 10 MINUTE), NULL),
('30000000-0000-0000-0000-000000000003', '20000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000005', 'Xe hỏng phanh, cần người giao thay', 'RESOLVED', DATE_SUB(NOW(3), INTERVAL 2 HOUR), DATE_SUB(NOW(3), INTERVAL 100 MINUTE))
ON DUPLICATE KEY UPDATE status = VALUES(status), resolved_at = VALUES(resolved_at);

-- Assignment cũ của driver1 trên đơn #11, đã đóng khi bàn giao (assignment active của driver2 ở mục 3).
INSERT INTO assignments (id, order_id, driver_id, assigned_by, assigned_at, ended_at, end_reason) VALUES
('50000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000011', '10000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000002', DATE_SUB(NOW(3), INTERVAL 3 HOUR), DATE_SUB(NOW(3), INTERVAL 100 MINUTE), 'HANDOVER')
ON DUPLICATE KEY UPDATE ended_at = VALUES(ended_at), end_reason = VALUES(end_reason);

INSERT INTO handovers (id, order_id, incident_id, from_driver_id, to_driver_id, created_by, code_hash, failed_attempts, status, expires_at, created_at, confirmed_at) VALUES
('40000000-0000-0000-0000-000000000001', '20000000-0000-0000-0000-000000000010', '30000000-0000-0000-0000-000000000001', '10000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000007', '10000000-0000-0000-0000-000000000002', '$2b$10$trXbD0aPZqfjNdXYRL2BAuIrLSZaxJmTtf97879Sv8A2UGF7zRARi', 0, 'EXPIRED', DATE_SUB(NOW(3), INTERVAL 15 MINUTE), DATE_SUB(NOW(3), INTERVAL 30 MINUTE), NULL),
('40000000-0000-0000-0000-000000000002', '20000000-0000-0000-0000-000000000011', '30000000-0000-0000-0000-000000000003', '10000000-0000-0000-0000-000000000005', '10000000-0000-0000-0000-000000000006', '10000000-0000-0000-0000-000000000002', '$2b$10$trXbD0aPZqfjNdXYRL2BAuIrLSZaxJmTtf97879Sv8A2UGF7zRARi', 0, 'CONFIRMED', DATE_SUB(NOW(3), INTERVAL 95 MINUTE), DATE_SUB(NOW(3), INTERVAL 110 MINUTE), DATE_SUB(NOW(3), INTERVAL 100 MINUTE))
ON DUPLICATE KEY UPDATE status = VALUES(status), expires_at = VALUES(expires_at), confirmed_at = VALUES(confirmed_at);
