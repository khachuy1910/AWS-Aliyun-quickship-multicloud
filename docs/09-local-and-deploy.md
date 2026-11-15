# 09 — Local và triển khai

Đây là runbook cần hiện thực, không khẳng định commands runtime đã có. P6 bổ sung lệnh cụ thể sau QS-01.

## Hợp đồng scripts cần tạo tại root
`npm run dev`, `npm run build`, `npm run lint`, `npm run typecheck`, `npm test`,
`npm run db:migrate`, `npm run db:seed`, `npm run test:e2e`, `npm run contracts:generate`.
CI chạy npm ci với lockfile duy nhất. Không fake test command trả 0 khi chưa có test.
Node 22, npm 10, MySQL 8.4; lock image version cụ thể/digest khi triển khai sau khi xác minh.

## Local
1. Clone → copy .env.example sang .env.local, điền giá trị local riêng.
2. P6 Compose tạo mysql:3306 (chỉ bind localhost nếu cần tool SQL), api:3000, documents:4000,
worker, web:5173; DB healthcheck trước migration.
3. Migration → seed → start apps → login → tạo đơn → lấy PDF.
4. FILE_STORAGE=local chỉ local; volume file shared giữa api và document-service cho adapter.
5. MySQL có named volume; `down -v` xóa dữ liệu nên không đặt vào hướng dẫn stop thường xuyên.

## AWS (P6)
1. Xác nhận account/region/credit/budget; liệt kê tài nguyên và giá ước tính trước tạo.
2. EC2 Linux và disk đủ dùng; security group chỉ HTTP/HTTPS, SSH giới hạn IP quản trị.
3. Docker/Compose; Nginx phục vụ frontend và reverse proxy /api/v1; TLS theo domain được nhóm cung cấp.
4. Secrets trên host/secret facility, không trong image/repo; quyền file chỉ account deploy.
5. Image tag theo commit SHA; MySQL private network, persistent volume; migration chạy một lần trước app mới.
6. API healthcheck + worker + log rotation; không expose Docker socket/DB/admin dashboard.
7. Smoke test từ máy ngoài; ghi URL, region, instance và thời gian triển khai trong ops inventory (không secret).

## Aliyun (P5)
1. Xác nhận region/credit/giá; ECS + OSS private bucket.
2. Quyền RAM tối thiểu prefix bucket, không root access key; token HTTP khác OSS credential.
3. Docker document service sau Nginx HTTPS; allowlist caller AWS nếu địa chỉ đầu ra ổn định.
4. Upload PDF qua SDK; AWS API cần quyền OSS proof prefix + read documents, document-service chỉ documents.
5. Kiểm tra lỗi preview/download domain OSS; baseline tải file qua signed URL, ảnh preview có proxy API.
6. Kiểm tra nhận token sai bị 401, payload sai 400, cùng job trả cùng object key.

## Biến môi trường và nơi dùng
| Biến | Dùng ở |
|---|---|
| NODE_ENV, PORT, LOG_LEVEL | API/document-service |
| DB_HOST, DB_PORT, DB_NAME, DB_USER, DB_PASSWORD | API/worker |
| JWT_SECRET | API |
| INTERNAL_SERVICE_TOKEN | worker và document-service |
| DOCUMENT_SERVICE_URL | worker |
| PUBLIC_APP_URL | API snapshot tạo QR, document renderer |
| FILE_STORAGE, LOCAL_STORAGE_DIR | API/document-service |
| OSS_REGION, OSS_ENDPOINT, OSS_BUCKET | server storage adapter |
| OSS_ACCESS_KEY_ID, OSS_ACCESS_KEY_SECRET | server only; credential tối thiểu hoặc role provider |
| DEMO_PASSWORD | seed only |
| VITE_API_BASE_URL | frontend, không secret; default /api/v1 |

## Triển khai lại và rollback
Build/test → backup trước migration nguy cơ → deploy tagged image → migrate → smoke → ghi commit.
Rollback image trước chỉ khi schema tương thích; không tự chạy down migration xóa cột/dữ liệu.
Giữ release trước và backup; nếu migration không tương thích phải có forward-fix/restore plan được duyệt.
Không chạy git pull main rồi restart mù khi nhóm đang quay video.

IDEMPOTENCY_ENCRYPTION_KEY chỉ dùng API để mã hóa response replay có mã bàn giao; giữ khóa ổn định trong TTL replay, không đưa frontend.
