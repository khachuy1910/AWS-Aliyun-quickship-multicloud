# 10 — Kiểm thử và bằng chứng

P6 tổ chức, chủ feature viết/sửa test. Ưu tiên tests có khả năng phát hiện lỗi nghiệp vụ.
Unit: fee/bounds/state transition. Integration: MySQL thật trong test container riêng, không cloud DB demo.
E2E: Playwright theo role; gọi seed fixtures cho dữ liệu giả. Contract validate responses ở integration.

| ID | Case | Expected | Owner |
|---|---|---|---|
| T01 | Quote 1g/1000g/1001g/30000g và ngoài giới hạn | 20000/20000/25000/165000; ngoài →400 | P3 |
| T02 | Hai create đồng thời cùng idempotency key | Một order/job, response giống | P3 |
| T03 | Key cũ, payload khác | 409, không tạo order | P3 |
| T04 | Sender A đọc/hủy order sender B | 404, không đổi DB | P3 |
| T05 | Driver chưa được giao cập nhật order | 404; wrong role →403 | P4 |
| T06 | Hai dispatcher phân công cùng order | Một active assignment, request còn lại 409 | P4 |
| T07 | Pickup rồi nhảy trực tiếp delivered | 409 | P4 |
| T08 | Deliver proof thuộc order khác | 409 STATE_CONFLICT, không delivered | P4/P5 |
| T09 | Upload quá 5MiB hoặc MIME giả | 413/415, không proof row | P5 |
| T10 | Public tracking | Không PII/actor/internal note/file link | P3/P1 |
| T11 | Aliyun down trong create | Create201, job retry/failed; order còn nguyên | P3/P5 |
| T12 | Upload PDF xong nhưng timeout trước response | Retry cùng job chỉ một object key | P5 |
| T13 | Handover expired/sai role/5 lần sai | Không chuyển quyền; lockout hoạt động | P4 |
| T14 | Handover success + replay | Một lần transfer; driver cũ mất quyền | P4/P2 |
| T15 | Deliver và handover confirm đồng thời | Một kết quả hợp lệ, không state/assignment lệch | P4 |
| T16 | Restart app/MySQL container | Order và file metadata còn | P6 |
| T17 | Backup rồi restore vào DB test | Đọc lại đơn/events/file references đúng | P6 |
| T18 | PDF tiếng Việt + QR | Không lỗi dấu/cắt chữ, QR trỏ đúng public route | P5 |
| T19 | Sender/driver UI 360px, loading/error | Không che nút chính, submit duplicate an toàn | P1/P2 |
| T20 | JWT hết hạn/user disabled | 401/403 nhất quán, không thao tác được | P3 |

T11/T12 chỉ inject lỗi có chủ đích trong môi trường kiểm thử/demo được phép; khôi phục ngay sau test.
T08 trả 409 STATE_CONFLICT; body sai cấu trúc mới trả 400 VALIDATION_ERROR.

## Evidence
Lưu kết quả ở docs/evidence/ (tạo khi có bằng chứng): ngày, commit, môi trường, case, expected, actual,
status PASS/FAIL/BLOCKED, lệnh và log đã che secret. Screenshot chỉ khi hữu ích.
Không commit ảnh PII, token hoặc export console chứa secret. Không tự tick test chưa chạy.
Điều kiện release: M0 cases pass, không P0/P1 bug; M1 chỉ demo nếu tests liên quan pass.
