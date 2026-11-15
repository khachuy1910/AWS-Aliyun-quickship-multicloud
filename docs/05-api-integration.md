# 05 — API và tích hợp

OpenAPI ở contracts/openapi.json là nguồn route/body/schema chính thức. Implement bằng Express + Zod,
không chỉ dựa vào TypeScript để validate input runtime. Unknown input fields bị từ chối.
Public base path /api/v1; document-service /internal/v1. ID và ngày theo domain.

## Response
Success đơn: {data: ...}; danh sách {data: [...], meta:{page,pageSize,total}}.
Lỗi: {error:{code,message,details?,requestId}}; không stack trace/SQL/secret.
400 VALIDATION_ERROR, 401 UNAUTHENTICATED, 403 FORBIDDEN, 404 NOT_FOUND,
409 STATE_CONFLICT/IDEMPOTENCY_CONFLICT, 413 FILE_TOO_LARGE, 415 UNSUPPORTED_MEDIA,
429 RATE_LIMITED, 503 DEPENDENCY_UNAVAILABLE, 500 INTERNAL_ERROR.
Đối tượng ngoài quyền sở hữu trả 404 để không tiết lộ tồn tại; sai role của endpoint trả 403.
Frontend xử lý theo code; không parse nội dung message. Mọi response có X-Request-Id.

## Idempotency
Tất cả POST nghiệp vụ order/assignment/incident/handover/job cần Idempotency-Key UUID;
login, quote, upload, tạo user không bắt buộc. FE giữ cùng key khi retry cùng thao tác, không tái dùng cho thao tác khác.
Server scope=(actorId,method,path,key), lưu request hash canonical JSON và response 2xx trong cùng transaction
với mutation. Unique scope hash; transaction concurrent cùng key phải chờ và trả cùng response.
Cùng key khác payload →409. Chỉ cache mutation thành công, lỗi validation/auth không cache.
TTL replay 24h; sau TTL vẫn cần state constraints ngăn duplicate. Cleanup chỉ dữ liệu hết hạn.
Upload retry có thể tạo orphan file, cleanup theo docs kiến trúc; không khiến hoàn tất đơn hai lần.
POST document internal dùng jobId + payloadHash, không bảng idempotency AWS.

## Frontend
Một API client shared, base URL relative /api/v1 ở cloud; Vite proxy local.
401 → quay lại login; 409 → refresh đơn và thông báo trạng thái đã thay đổi; 503 → retry có kiểm soát.
Poll timeline/dashboard 10 giây khi tab visible, dừng khi unmount, abort request cũ.
Không optimistic update trạng thái giao hàng trước response thành công.
Mock fixtures cùng schema; có banner mock/dev, không bật mock trên cloud demo.

## Bảo mật và mạng
CORS local chỉ origin dev được cấu hình; cloud cùng origin Nginx.
Login giới hạn 10 lần/phút/IP; tracking 30 lần/phút/IP (in-memory phù hợp một API instance M0).
Internal service token riêng JWT user, header Authorization Bearer, HTTPS, allowlist IP AWS nếu có thể.
JWT_SECRET và INTERNAL_SERVICE_TOKEN khác nhau. File/private link cấp sau kiểm tra ownership.
Signed download URL TTL 300s; không đặt vào timeline public hoặc logs. Service token không gửi tới frontend.

## Thay đổi hợp đồng
PR contracts phải có ví dụ request/response, ảnh hưởng client, migration nếu cần, reviewer producer + consumer.
Merge contract trước implementation phụ thuộc. Đổi breaking field phải cập nhật mọi consumer cùng integration plan.
Không dùng “frontend/backend tự thích nghi sau” làm tiêu chí hoàn thành.

## Hash và mã hóa response nhạy cảm
Canonical JSON cho request/payload hash: object keys sắp xếp đệ quy, giữ thứ tự array, JSON UTF-8
không khoảng trắng, không undefined/NaN; SHA-256 dạng hex lowercase. Dùng một utility chung có fixture.
Hash payload document chỉ tính snapshot. Aliyun tự tính lại và từ chối mismatch.
Riêng CreateHandover response có mã một lần: idempotency response_body lưu wrapper ciphertext/iv/authTag
AES-256-GCM, khóa IDEMPOTENCY_ENCRYPTION_KEY (32 bytes base64, khác JWT/service token).
Response replay giải mã sau khi xác minh đúng actor; không log mã. Bảng handovers chỉ giữ bcrypt hash.
Các response không nhạy cảm lưu JSON thường. Không lưu mật khẩu login/create-user vào idempotency.
