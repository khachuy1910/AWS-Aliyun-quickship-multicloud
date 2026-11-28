# Ops Inventory — AWS (QuickShip)

> Tuyệt đối không ghi mật khẩu, JWT secret, OSS Access Key hoặc token vào file này.

## 1. Dự toán & Thông tin hạ tầng (chưa khởi tạo tài nguyên)
- **Trạng thái AWS EC2:** Chưa tạo (chờ nhóm duyệt chi phí và chờ QS-04/QS-05)
- **Region dự kiến:** ap-southeast-1 (Singapore — đồng bộ với Aliyun của P5)
- **Instance dự kiến:** 1 EC2 Ubuntu 24.04 LTS (`t3.small` hoặc `t3.micro` + 2 GiB Swap), EBS `gp3` 25 GiB, 1 Elastic IP
- **Security Group dự kiến:** Inbound chỉ `80/443` (`0.0.0.0/0`), SSH `22` (khóa theo IP quản trị); không mở `3306`, `3000`, Docker socket
- **Public URL (HTTPS):** Chưa gán

## 2. Lịch sử triển khai
| Thời gian (UTC) | Commit SHA (`IMAGE_TAG`) | Người thực hiện | Kết quả smoke test | Ghi chú |
|---|---|---|---|---|
| — | — | P6 | Chưa triển khai | Đã chuẩn bị cấu hình `infra/aws/` và kiểm tra khô local |

## 3. Lịch sử kiểm chứng Backup & Restore
| Thời gian (UTC) | Thời gian backup | Thời gian restore | Số bảng khớp | Trạng thái |
|---|---|---|---|---|
| — | — | — | — | Chưa chạy |
