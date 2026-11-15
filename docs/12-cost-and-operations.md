# 12 — Tài khoản, chi phí và vận hành

Một tài khoản billing AWS, một tài khoản billing Aliyun có thể phục vụ nhóm. Chủ tài khoản chịu hóa đơn;
các thành viên tự thống nhất chia tiền. P5/P6 dùng danh tính được cấp quyền riêng, không dùng chung root password.
Frontend/tester chỉ cần repo và URL ứng dụng; không nhất thiết có quyền cloud.

## Trước khi tạo tài nguyên
- Ghi region, loại máy, disk, IPv4, lưu lượng outbound, OSS storage/requests và thời gian dự kiến chạy.
- Kiểm tra credit, hạn credit, khoản đủ điều kiện, Free/Paid plan trên tài khoản thật; không giả định miễn phí.
- Chốt trần chi nhóm chấp nhận và người kiểm tra billing hàng ngày. Cảnh báo ngân sách không phải hard spending cap.
- Không provision từ kế hoạch này nếu chưa có yêu cầu triển khai và quyền phù hợp.

## Inventory cần điền khi triển khai
| Provider | Resource | Region | Owner | Mục đích | Giá/ước tính | Ngày dọn |
|---|---|---|---|---|---|---|
| AWS | EC2 + volume + IP | Chưa chọn | P6 | Web/API/DB/worker | Chưa xác minh | Sau chấm, thống nhất nhóm |
| Aliyun | ECS + disk + IP | Chưa chọn | P5 | Tạo PDF | Chưa xác minh | Sau chấm, thống nhất nhóm |
| Aliyun | OSS bucket | Chưa chọn | P5 | PDF/proof | Chưa xác minh | Sau chấm, thống nhất nhóm |

## Vận hành
Mỗi ngày: healthcheck, job backlog, disk usage, backup gần nhất, chi phí/credit.
Backup MySQL ra file mã hóa hoặc nơi hạn chế quyền; kiểm tra restore, giữ một bản ngoài disk DB chính.
Đặt retention cho backup/log/orphan file sau khi nhóm thống nhất; không xóa file liên quan đơn demo còn dùng.
Ngừng/quay lại instance: kiểm tra IP thay đổi và allowlist; cập nhật DNS/config nếu cần.
Stop không đảm bảo hết phí disk/IP; xóa tài nguyên cũng cần kiểm tra phần còn sót.
Không xóa môi trường trước thời điểm giảng viên chấm nếu nhóm cần link hoạt động; hỏi nhóm lịch giữ phù hợp.

## Tài liệu tham khảo (tra cứu 15/11/2026)
- AWS EC2: https://aws.amazon.com/ec2/getting-started/
- EC2 phí và stop: https://aws.amazon.com/ec2/faqs/
- Free/Paid plans: https://docs.aws.amazon.com/us_en/awsaccountbilling/latest/aboutv2/free-tier-plans.html
- IAM: https://docs.aws.amazon.com/IAM/latest/UserGuide/best-practices.html
- Aliyun ECS: https://www.alibabacloud.com/help/en/ecs/user-guide/create-an-instance-by-using-the-wizard
- OSS private files: https://www.alibabacloud.com/help/en/oss/user-guide/console-quick-start
- OSS domains: https://www.alibabacloud.com/help/en/oss/user-guide/access-and-network-overview
Thông tin giá, credit, console và region có thể thay đổi; xác minh lại trước khi mua.
