# 08 — Làm việc cùng AI và GitHub

## Ngày đầu
Clone repo riêng trên máy từng người; không chia sẻ cùng thư mục OneDrive đang chỉnh sửa.
Mỗi người một tài khoản GitHub, được mời vào repo. Một repo chung, main bảo vệ nếu gói hỗ trợ.
Không cần mỗi người có AWS/Aliyun billing account; P5/P6 có danh tính cloud riêng được cấp quyền.

## Mỗi ticket
1. Pull main khi working tree sạch; không reset thay đổi chưa commit.
2. Tạo nhánh `feat/p1-qs07-sender` (hoặc `codex/p1-qs07-sender` nếu công cụ yêu cầu prefix).
3. Gửi prompt có role + ticket + scope cho AI. Đọc kế hoạch file AI sẽ sửa.
4. AI thực hiện từng phần và chạy checks. Thành viên tự thử đường đi chính.
5. Commit rõ nội dung, mở PR; reviewer owner/consumer kiểm tra.
6. Sau merge, P6/P5 deploy môi trường chung; frontend/backend owner smoke lại phần mình.
7. Cập nhật progress bằng PR với bằng chứng, không giữ tiến độ chỉ trong chat AI cá nhân.

## Prompt thực hiện ticket
“Tôi là [P?], thực hiện [QS-??]. Đọc AGENTS.md, assignment, OpenAPI, domain và data docs.
Kiểm tra code hiện có, tóm tắt dependency và file cần sửa. Implement đúng contract.
Nếu contract thiếu/mâu thuẫn, đề xuất PR hợp đồng thay vì tự thêm field khác.
Không tạo tài nguyên trả phí/push main/ghi secret. Khi xong, chạy checks thực tế,
ghi rõ test chưa chạy, phần mock, hướng dẫn reviewer và dependency còn thiếu.”

## Prompt review
“Review PR này theo contracts/openapi.json, domain rules và assignment. Kiểm tra role/ownership,
transaction, retry/idempotency, migration, lỗi mạng và consumer bị ảnh hưởng.
Nêu lỗi có ví dụ tái hiện; không rewrite ngoài scope. Phân biệt lỗi blocker và cải thiện tùy chọn.”

## Prompt bàn giao khi đổi AI/chat
“Đọc docs/progress.md và git diff/status. Ticket hiện tại là [...]. Các PR liên quan [...].
Tiếp tục phần chưa xong, không giả định lời báo hoàn thành trước là bằng chứng. Không ghi đè code ngoài ticket.”

## Thay đổi thiết kế
Tạo docs/decisions/0002-*.md: vấn đề, phương án chọn, contract/data/UI bị ảnh hưởng,
migration và rollout. Owner producer + consumer review; quyết định mới phải cập nhật nguồn sự thật.
Không tranh luận thiết kế trong 6 chat AI riêng rồi merge sáu cách khác nhau.

## PR tối thiểu
Mục tiêu/ticket; hành vi trước-sau; files shared; request-response mẫu; migration/env;
checks thực tế; screenshot/log che secret; giới hạn; reviewer. Xem PR template.
