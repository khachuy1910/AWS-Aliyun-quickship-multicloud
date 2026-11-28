# 01 — Sản phẩm và phạm vi

## Mục tiêu
Người gửi tạo đơn, điều phối viên phân công, tài xế lấy/giao hàng, người nhận tra cứu.
Cloud không thay thế code: nhóm viết ứng dụng; AWS chạy nghiệp vụ chính; Aliyun chạy dịch vụ
tạo phiếu và lưu file OSS. Đề tài chỉ mô phỏng vận hành, không tích hợp hãng vận chuyển thật.

## Vai trò
SENDER: quản lý đơn của mình. DRIVER: chỉ cập nhật đơn được phân công đang hiệu lực.
DISPATCHER: quản lý phân công, ngoại lệ và bàn giao. ADMIN: tạo/vô hiệu tài khoản và có quyền điều phối.
Người nhận không cần tài khoản, chỉ xem bản tra cứu công khai đã lược thông tin.
Người gửi tự đăng ký bằng mã xác minh email. Admin cấp tài khoản vận hành. Mỗi tài khoản có một vai trò.

## Must-have (M0)
- Login, kiểm soát role/ownership; dữ liệu mẫu cho tất cả vai trò.
- Tạo đơn + báo giá, hủy trước khi lấy hàng, danh sách/chi tiết đơn.
- Phân công thủ công; lấy hàng → bắt đầu giao → giao thành công hoặc thất bại.
- Giao lại hoặc hoàn hàng sau giao thất bại; lịch sử đầy đủ.
- Tra cứu bằng mã ngẫu nhiên/QR, tự refresh 10 giây; không lộ PII.
- Ảnh giao hàng riêng tư; upload có kiểm tra loại/kích thước.
- Tạo phiếu PDF chứa QR qua dịch vụ chạy thật trên Aliyun; retry khi lỗi.
- Một deployment hoạt động trên cả hai cloud; dữ liệu bền vững sau restart.

## Điểm nhấn (M1, sau M0)
- Báo sự cố hỏng xe, điều phối tạo bàn giao, tài xế nhận xác nhận bằng mã một lần.
- Lưu lịch sử người chịu trách nhiệm, không đổi driver âm thầm.

## Optional (M2)
- Gợi ý tài xế: khoảng cách đường chim bay + số đơn đang giữ, giải thích điểm số.
- Bản đồ mô phỏng vị trí. Không gọi đây là GPS thật hoặc ETA giao thông thật.
- Dashboard tổng hợp số đơn theo trạng thái; không tối ưu toàn bộ tuyến.

## Ngoài phạm vi
Thanh toán/COD thật, SMS thật, mobile native, AI model riêng, Kubernetes, blockchain,
đa database primary, active-active multi-cloud, chuyển cloud tự động, bản đồ tối ưu giao thông.

## User journeys
J1 sender tạo đơn → PDF pending → PDF ready → tải về; lưu đơn không phụ thuộc PDF thành công.
J2 dispatcher phân công → driver lấy hàng → đang giao → upload ảnh → giao thành công → sender xem ảnh.
J3 recipient quét QR → timeline tối giản; không xem số điện thoại/địa chỉ chi tiết/ảnh riêng tư.
J4 giao thất bại → dispatcher cho giao lại (IN_TRANSIT, tài xế vẫn giữ hàng) hoặc đánh dấu đã hoàn thực tế.
J5 sau lấy hàng, driver báo hỏng xe → dispatcher chọn người nhận → bàn giao xác nhận → driver mới tiếp tục.

## Quyết định UI
Một web responsive, tiếng Việt, desktop cho điều phối; tối thiểu 360 px cho tài xế/người gửi.
Mọi màn hình có loading, empty, error và retry. Các nút mutation khóa khi chờ nhưng backend vẫn chống gửi trùng.
Trạng thái và mã lỗi dùng map chung; không tự đặt tên khác giữa hai nhóm frontend.
