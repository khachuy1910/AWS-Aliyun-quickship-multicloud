# 06 — Phân công và quyền sửa

Điền tên thật và GitHub handle; P1–P6 là vai trò, không phải tên nhánh hoặc bot.

| Vai trò | Thành viên/handle | Trách nhiệm chính | Reviewer chính |
|---|---|---|---|
| P1 | Chưa gán | UI sender/tracking + UI foundation | P2 + P3 |
| P2 | Chưa gán | UI driver/dispatcher | P1 + P4 |
| P3 | Chưa gán | Auth, orders, DB, API contract | P4 + P6 |
| P4 | Chưa gán | Delivery, assignment, incident/handover | P3 + P2 |
| P5 | Chưa gán | Document-service, OSS, Aliyun | P6 + P3 |
| P6 | Chưa gán | Bootstrap, AWS, deployment, E2E | P5 + chủ feature |

## Files shared cần phối hợp
package.json/lockfile/tsconfig/CI/Compose: P6 chủ trì. FE router/theme/client: P1 chủ trì.
SQL migrations/OpenAPI/shared types: P3 chủ trì. API application entry: P3, routes module P4 đăng ký qua PR.
OSS adapter: P5 sở hữu; API upload controller P5, P4 dùng proofId.
Đừng cùng sửa shared file trong nhiều PR lớn. PR nhỏ, ping owner trước, review sau.

## Trách nhiệm chung
Mỗi người viết test cho invariant phần mình, viết phần báo cáo, chuẩn bị demo và đọc kiến trúc hai cloud.
P6 điều phối E2E, không gánh tất cả test hay viết lại mọi lỗi. P5/P6 không gánh toàn bộ báo cáo.
Nhóm trưởng tổ chức sync 15 phút/ngày: đã merge, đang chặn, hợp đồng thay đổi, ai cần hỗ trợ.
Mỗi người tự chịu trách nhiệm kiểm tra đầu ra AI; không merge chỉ vì AI nói đã hoàn thành.

## Định nghĩa Done
Code đúng contract + chạy local + kiểm tra quyền/lỗi phù hợp + review + integration cloud nếu có
+ cập nhật tài liệu + link bằng chứng. Feature mới chỉ chạy mock = chưa done.
