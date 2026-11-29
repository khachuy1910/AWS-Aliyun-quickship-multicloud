# Tiến độ thực tế
Ngày khởi tạo kế hoạch: 15/11/2026. Chỉ bộ tài liệu thiết kế đã được tạo.
Chưa bootstrap ứng dụng, chưa triển khai cloud, chưa có test ứng dụng pass.

| Ticket | Trạng thái | Owner | PR/commit | Bằng chứng/blocker |
| QS-01 | DONE | P6 (An) | feat/p6-qs01-bootstrap -> intergration | Đã xanh CI, pass local 5 container và merge vào nhánh intergration |
| QS-02 | IN_PROGRESS | P3 | local | Đã tạo baseline migration, runner checksum, seed dev, envelope/errors, JWT auth/ownership, user management, canonical JSON, idempotency helper. Chờ P6 runtime/Docker để test live DB |
| QS-03 | IN_REVIEW | P1 (NKH) | P1-NKH | Login và điều hướng theo vai trò. Đã kiểm tra đăng ký SENDER bằng mã email qua SMTP cục bộ, tự đăng nhập và mở lại đơn sau đăng nhập. Phiên đăng nhập 8 giờ lưu theo từng tab và giữ hạn cũ khi tải lại trang. |
| QS-04 | IN_PROGRESS | P5 + P6 | intergration | Dịch vụ phiếu có API nội bộ cấp link OSS V4 trong 5 phút theo cặp orderId/jobId; kiểm thử HTTP xác minh token, đúng đơn và thời hạn. Nghiệm thu trên ECS/điện thoại theo bản triển khai. |
| QS-05 | IN_PROGRESS | P3 | local | Đã tạo modules orders (quote, create, list, detail, cancel), public tracking projection, document worker polling, chỉ báo READY sau khi dịch vụ tạo phiếu thành công. HTTP 400 kết thúc lượt tạo. Tạo lại sau khi đổi địa chỉ QR cấp mã tác vụ mới, giữ nguyên dữ liệu đơn |
| QS-06 | IN_PROGRESS | P6 (An) + P5 | feat/p6-qs06-aws-infra | Đã dựng cấu hình infra/aws/ và kiểm tra khô build image local; chưa tạo EC2 (chờ duyệt chi phí + QS-04/QS-05) |
| QS-07 | IN_REVIEW | P1 (NKH) | P1-NKH | Đã thử bằng Edge và MySQL 8.4 cục bộ từ đăng ký đến tạo đơn, tìm tên có dấu, chia sẻ và tra cứu khi đăng xuất tại 390 px. Ba bài Playwright người gửi qua ở 360 px với fixture. Chờ review và nghiệm thu cloud. Nền hải đăng và sóng biển đã kiểm tra trên Edge ở 360 và 1280 px. Đã kiểm tra logo về trang chủ, tra cứu và trở lại workspace với cả bốn vai trò trên Edge. Đã kiểm tra trên Edge ở 1300 và 360 px: điều phối và tra cứu hiển thị tranh toàn màn hình, tắt spotlight riêng cho hai nhóm URL này. |
| QS-08 | IN_REVIEW | P4 | feat/p4-qs08-qs11 | State machine, service/SQL, route HTTP 8 action + GET /drivers, idempotency trong transaction, log nghiệp vụ; test HTTP + service trên MySQL thật (xem docs/evidence/P4.md). Chờ review P3 (app.ts, common/, timeline/tracking, seed) và P2 thử UI thật; chờ chốt event_type |
| QS-09 | IN_REVIEW | P5 | intergration | API tải ảnh JPEG/PNG/WebP, xem và tải riêng tư. Đã kiểm tra luồng tải ảnh, giao đơn và quyền xem bằng MySQL 8.4 và lưu trữ local. Chờ nghiệm thu OSS trên cloud. |
| QS-10 | IN_REVIEW | P2 | feat/p2-qs10-qs12-ops | UI tài xế/điều phối M0 đã nối chuẩn OpenAPI và pass Playwright 360px (mock); xem docs/evidence/P2.md, chờ tích hợp thật QS-02/05/08/09 và review P1+P4 Nền cảng và sóng biển đã kiểm tra trên Edge ở 360 và 1280 px. |
| QS-11 | IN_REVIEW | P4 | feat/p4-qs08-qs11 | Incident + handover tạo/xác nhận/hủy/list, mã 6 số bcrypt, response idempotency mã hóa AES-256-GCM, sai mã commit + khóa sau 5 lần; T13–T15 PASS qua HTTP trên MySQL thật (xem docs/evidence/P4.md). Demo trên seed cần fix/p3-migrate-seed (P3); chờ P2 thử UI thật |
| QS-12 | IN_REVIEW | P2 | feat/p2-qs10-qs12-ops | UI sự cố/bàn giao 2 tài xế M1 đã nối chuẩn OpenAPI và pass Playwright (mock); xem docs/evidence/P2.md, chờ backend QS-11 (P4) và review |
| QS-13 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-14 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-15 | TODO | Theo backlog | — | Chưa bắt đầu |

Trạng thái hợp lệ: TODO / IN_PROGRESS / BLOCKED / IN_REVIEW / DONE.
Không đánh dấu DONE chỉ dựa vào lời AI; ghi PR và kết quả test đã thực sự chạy.
