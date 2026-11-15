# 04 — Database và migration

Nguồn DDL: `contracts/schema.sql` (MySQL 8.4). P3 đưa nguyên baseline vào migration đầu khi bootstrap.
Không dùng ORM auto-sync schema. Dùng mysql2/promise, SQL parameterized, migration version có checksum.
P3 xây runner migration với bảng schema_migrations; migration chạy một lần, fail thì không mark applied.
DDL MySQL có implicit commit: kiểm tra từng migration ở DB trống, không giả định rollback toàn file DDL.
Mọi sửa sau baseline: thêm migration tiến tới, cập nhật DDL chuẩn và OpenAPI nếu ảnh hưởng response.

## Quan hệ và ownership
users → orders.sender_id; users(DRIVER) → assignments; orders → events/proofs/jobs/incidents/handovers.
Role driver không thể biểu đạt bằng FK đơn giản: kiểm tra trong service layer.
orders.current_driver_id là cache assignment active, cập nhật cùng transaction, không sửa riêng lẻ.
Unique active_order_id dùng generated column để chặn hai assignment active ở DB.
events append-only; không log số điện thoại hoặc địa chỉ vào event message.
Snapshot đơn chứa PII ở document_jobs.payload_json; chỉ worker/role vận hành được đọc, không public API.

## Query và index
List sender lọc sender_id; driver lọc current_driver_id; dispatcher lọc status.
Pagination page>=1, pageSize 1..100, sort created_at DESC,id DESC; M0 không full-text search.
Tra cứu bằng tracking_code unique. Timeline order_id + created_at + id để thứ tự ổn định.
Đơn terminal vẫn giữ phục vụ báo cáo. Không xóa user có dữ liệu; dùng is_active=false.

## Dữ liệu mẫu
Tạo 1 admin, 1 dispatcher, 2 sender, 3 driver, ít nhất 12 đơn phủ các trạng thái.
Chỉ dữ liệu giả; mật khẩu seed lấy DEMO_PASSWORD khi chạy, không cố định trong repo.
Seed idempotent theo email và mã seed; không reset database có dữ liệu ngoài seed.
Có riêng fixture cho handover/failed delivery. Reset demo phải có lệnh explicit, chỉ môi trường demo.

## Bất biến phải test
Unique tracking code; một active assignment; proof/order khớp; version tăng;
assignment/current_driver nhất quán; không bỏ qua state transition; tiền không âm.
Không tạo SQL migration riêng trên từng nhánh rồi trùng số: đăng ký số migration trong PR với P3.


## Assignment API/schema
API trả camelCase từ snake_case qua mapper, không SELECT * trả thẳng. note NULL map thành field bỏ qua.
Order.currentDriverId luôn có mặt, nullable. Tạo order có status PENDING, currentDriverId null, version 1.
Tracking public chỉ các field PublicEvent trong OpenAPI; internal_note luôn bị loại khỏi response.
Proof DTO không có objectKey/sha256; download endpoint kiểm tra order owner rồi mới cấp link.
DocumentJob DTO không có snapshot/token/lease/objectKey; download endpoint riêng khi READY.
driver_profiles chỉ thêm trong M2 nếu cần vị trí/sức chứa: baseline dùng users role DRIVER.
