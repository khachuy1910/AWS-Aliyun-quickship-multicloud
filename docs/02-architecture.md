# 02 — Kiến trúc đã chốt

```mermaid
flowchart LR
  B[Browser React] -->|HTTPS| N[AWS EC2 / Nginx]
  N --> API[Node API]
  API --> DB[(MySQL / persistent volume)]
  W[AWS document job worker] --> DB
  W -->|HTTPS + service bearer token| DOC[Aliyun ECS / document-service]
  DOC --> OSS[Aliyun OSS private bucket]
  API -->|SDK server-side| OSS
```

## Triển khai
- AWS: một EC2; Nginx, API, worker cùng image API nhưng command khác, MySQL container.
- Aliyun: một ECS; Nginx HTTPS và document-service. OSS cùng region Aliyun nếu khả dụng.
- Chọn region quốc tế gần nhau (ví dụ Singapore nếu tài khoản/credit hỗ trợ), xác nhận chi phí trước khi tạo.
- Không mở MySQL ra Internet; chỉ API/worker trong Docker network truy cập. Hai cloud trao đổi HTTP, không SQL.
- EC2/ECS không đồng nghĩa cùng sản phẩm: ECS ở tài liệu này là Elastic Compute Service của Alibaba.
- Database một điểm lỗi; phù hợp demo, không tuyên bố kiến trúc production HA.

## Luồng document job
1. API transaction ghi orders + tracking_events + document_jobs(PENDING). Commit trước khi trả 201.
2. Worker poll 2 giây, claim job bằng transaction và lease 60 giây; không giữ transaction trong lúc HTTP.
3. POST Aliyun /internal/v1/documents với jobId, orderId và snapshot dữ liệu bất biến.
4. Aliyun tạo PDF, object key documents/{orderId}/{jobId}.pdf, trả objectKey và sha256.
5. AWS lưu READY. Chỉ AWS thay đổi trạng thái job; Aliyun không kết nối DB AWS.
6. Timeout HTTP 20 giây; retry tối đa 3 lần, backoff 5/15/45 giây (có jitter). Hết lần → FAILED.
7. Lease hết hạn có thể nhận lại. Cùng jobId phải tái sử dụng cùng snapshot và object key.
8. Retry thủ công trên job FAILED reset attempt, giữ jobId/payload; không tạo hàng loạt phiếu.
Aliyun trả lại file tồn tại nếu jobId đã xử lý; kiểm tra hash payload qua metadata để từ chối mismatch.
Crash sau upload nhưng trước trả HTTP vẫn an toàn khi retry. Từ chối bucket/key ngoài prefix đã quy định.

## Ảnh bằng chứng
Driver → multipart API AWS → kiểm tra quyền/MIME thực/size → SDK OSS → DB lưu file reference.
Không upload secret từ browser. Không lưu signed URL vĩnh viễn, chỉ object key.
Upload không thành công không tạo proof. DB lỗi sau upload: log object key để cleanup orphan định kỳ.
API cấp link tải có hạn cho người có quyền; với preview ảnh dùng proxy streaming cùng origin được kiểm soát,
không mặc định mọi OSS URL đều render inline (chính sách domain có thể ép download).

## Local
Compose local chạy API, worker, MySQL, document-service, web; adapter FILE_STORAGE=local dành dev.
File local là volume dùng chung có namespace, chỉ serve qua API có auth; không public thư mục upload.
Cloud bắt buộc FILE_STORAGE=oss; smoke test phải chứng minh OSS, không dùng adapter giả khi demo.

## Quan sát
requestId xuyên AWS→Aliyun; log JSON gồm requestId, jobId, orderId, durationMs, outcome.
Không log token, mật khẩu, địa chỉ hoặc nội dung PDF. /health/live kiểm tra process;
/health/ready kiểm tra DB cho API, cấu hình lưu trữ cho document service; không lộ config.

## Failure behavior
Aliyun down: tạo/đọc/phân công đơn vẫn dùng được; PDF pending/failed. OSS down: upload proof lỗi rõ ràng,
không thể hoàn tất giao khi thiếu proof. AWS down: app ngừng; không quảng cáo tự chuyển sang Aliyun.

## Chống worker cũ ghi đè
Mỗi lần claim sinh lease_token UUID. Worker chỉ cập nhật job nếu token còn đúng và status PROCESSING;
worker cũ hết lease không được ghi READY/FAILED lên lease mới. Backoff giải phóng lease và đưa PENDING;
không ngủ trong transaction. Snapshot được tạo và lưu cùng transaction tạo order, không đọc lại thông tin
đã thay đổi mỗi lần retry. Nội dung QR lấy từ PUBLIC_APP_URL server, không tin URL tùy ý từ browser.
