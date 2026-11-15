# Hướng dẫn bắt buộc cho AI và thành viên QuickShip

## Mục tiêu và phạm vi
Bạn đang thực hiện một phần của ứng dụng chung, không tự thiết kế lại toàn bộ hệ thống.
Đọc README.md, docs/01-product.md, docs/02-architecture.md, docs/03-domain.md,
docs/04-data.md, contracts/openapi.json và file assignment của vai trò được giao trước khi sửa code.
Chưa biết vai trò/ticket: hỏi người dùng vai trò/ticket, vẫn có thể đọc repo để hiểu bối cảnh.
Không giả định toàn bộ chức năng đã tồn tại. Kiểm tra git status và code hiện có.

## Nguồn sự thật
- Phạm vi: docs/01-product.md. Quy tắc nghiệp vụ: docs/03-domain.md.
- HTTP: contracts/openapi.json. Database giai đoạn thiết kế: contracts/schema.sql.
- Sau migration đầu tiên, thay đổi DB phải thêm migration mới VÀ cập nhật schema chuẩn.
- Nếu tài liệu mâu thuẫn, nêu rõ trong PR và thống nhất với owner; không âm thầm đoán.
- Viết code trong phạm vi assignment; không thay đổi API/schema/stack chung như quyết định cá nhân.
- Tài liệu thiết kế là hướng dẫn dự án; hướng dẫn trực tiếp của người dùng có ưu tiên cao hơn.

## Quy tắc kỹ thuật
- Public API prefix /api/v1; nội bộ /internal/v1; envelope và lỗi theo OpenAPI.
- UUID string cho ID; UTC ISO-8601 cho timestamp; hiển thị Asia/Ho_Chi_Minh ở UI.
- Tiền VND số nguyên, khối lượng gram số nguyên; không float cho tiền.
- Dùng SQL parameter binding; transaction và SELECT ... FOR UPDATE cho chuyển trạng thái/phân công/bàn giao.
- Request retry không được tạo trùng nghiệp vụ; thực hiện idempotency theo docs/05-api-integration.md.
- Kiểm tra role VÀ quyền sở hữu tại backend. FE ẩn nút không phải bảo mật.
- Secret chỉ ở server/runtime, không Git, không frontend, không log. .env.example chỉ có placeholder.
- Không tạo/tăng chi phí cloud, xóa tài nguyên hoặc đẩy production chỉ vì kế hoạch có đề cập.
  Cần yêu cầu triển khai cụ thể từ người dùng và tuân thủ quyền công cụ hiện tại.
- Không push main, force-push hoặc tự merge PR. Không reset code của người khác.
- Không thêm AI chatbot, Kubernetes, thanh toán thật, SMS thật, Redis hay cloud khác vào baseline.

## Workflow mỗi ticket
1. Đọc ticket, dependency, file assignment và hợp đồng liên quan.
2. Nêu các file sẽ sửa; nếu đụng owner khác, phối hợp trước.
3. Làm phần nhỏ chạy được; backend integration pending phải nói rõ, mock gắn nhãn.
4. Chạy lint/typecheck và test phù hợp đã tồn tại. Không báo pass nếu không chạy.
5. PR gồm hành vi thay đổi, API/migration/config liên quan, cách kiểm tra, bằng chứng và giới hạn.
6. Cập nhật dòng ticket trong docs/progress.md; chỉ đánh dấu done khi có bằng chứng và review.

## Khi dùng AI
Không tự spawn sub-agent chỉ vì nhóm có 6 người: 6 vai trò là 6 thành viên độc lập.
Không suy ra quyền thực hiện phần của người khác. Nếu bị dependency chặn, làm mock đúng contract hoặc
ghi blocker; không tạo hợp đồng thay thế. Kết thúc lượt với file đã sửa, kiểm tra đã chạy và phần còn thiếu.
