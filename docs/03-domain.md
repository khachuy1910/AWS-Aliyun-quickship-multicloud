# 03 — Quy tắc nghiệp vụ chuẩn

## Quy ước
ID UUID v4 (CHAR(36)); thời gian UTC ISO-8601, DB UTC DATETIME(3); UI Asia/Ho_Chi_Minh.
API camelCase, SQL snake_case. Tiền integer VND, weightGram integer. Mã tra cứu 128-bit random
encode base64url (22 ký tự), unique DB; không dùng id tăng dần hoặc số điện thoại để tra cứu.
Đơn bất biến về địa chỉ/giá sau tạo trong M0; sửa bằng hủy rồi tạo mới khi còn được phép.

## Giá demo
Giới hạn weightGram 1..30000. Công thức chỉ cho bài tập, không báo giá thương mại:
feeVnd = 20000 + max(0, ceil(weightGram / 1000) - 1) * 5000.
quote và create dùng cùng module server; frontend không phải nguồn tính giá đáng tin cậy.

## State machine (chỉ các transition dưới đây hợp lệ)
| Từ | Tới | Actor | Điều kiện |
|---|---|---|---|
| PENDING | ASSIGNED | dispatcher/admin | Có driver active; tạo assignment |
| PENDING, ASSIGNED | CANCELLED | sender sở hữu hoặc dispatcher/admin | Chưa lấy hàng, đóng assignment nếu có |
| ASSIGNED | PICKED_UP | driver được giao | pickup ban đầu; lưu event |
| PICKED_UP | IN_TRANSIT | driver được giao | start-delivery |
| IN_TRANSIT | DELIVERED | driver được giao | Có proof hợp lệ cùng order, đóng assignment |
| IN_TRANSIT | DELIVERY_FAILED | driver được giao | Có reason; assignment vẫn active |
| DELIVERY_FAILED | IN_TRANSIT | dispatcher/admin | retry-delivery; hàng vẫn trong tay driver, ghi event |
| DELIVERY_FAILED | RETURNED | dispatcher/admin | Xác nhận hàng đã trả thực tế, reason; đóng assignment |
Mô tả journey giao lại dùng IN_TRANSIT theo bảng này; không yêu cầu lấy hàng lần hai.
DELIVERED/CANCELLED/RETURNED là terminal. Không DELETE order, không chỉnh lịch sử.

## Phân công và concurrency
assign chỉ cho PENDING; muốn đổi driver trước lấy hàng dùng reassign khi ASSIGNED (dispatcher/admin).
Đơn đã lấy hàng không dùng reassign, phải handover. Transaction khóa row order rồi assignment.
Mỗi order tối đa một assignment active. Kiểm tra role/ownership trong transaction trước khi sửa.
Mọi mutation tăng version order, ghi event; request cùng state đã vượt qua trả 409 trừ idempotent replay.

## Sự cố / bàn giao (M1)
Chỉ driver đang giữ đơn PICKED_UP/IN_TRANSIT được mở incident; tối đa một incident OPEN mỗi order.
Dispatcher tạo handover chọn driver active khác; chỉ một handover PENDING mỗi order.
API trả mã 6 chữ số một lần cho dispatcher để chuyển riêng cho người giao hàng; bảng handovers chỉ lưu hash. Riêng response replay chứa mã trong bảng idempotency phải mã hóa như tài liệu API.
Người giao cung cấp mã tại điểm bàn giao; tài xế nhận đăng nhập xác nhận mã (hai bên hiện diện trong demo).
Mã hết hạn sau 15 phút, tối đa 5 lần sai. Mã sai làm tăng attempts phải được commit ngay cả khi trả lỗi.
Confirm transaction: lock order/handover → kiểm tra expiry/status/toDriver → hash → đóng assignment cũ,
tạo assignment mới → cập nhật currentDriverId → incident RESOLVED → event HANDOVER_COMPLETED.
Giữ trạng thái đơn; không tự chuyển thành DELIVERED. Replay đúng idempotency không bàn giao lần hai.
Sau expired/locked/cancelled, dispatcher có thể tạo yêu cầu mới; query luôn xử lý expiry trước unique active check.

## Quyền và dữ liệu công khai
SENDER chỉ xem đơn của mình; DRIVER chỉ đơn được giao (lịch sử nhiệm vụ bản rút gọn tùy chọn);
DISPATCHER/ADMIN xem vận hành. GET tracking chỉ code, status và timeline đã chuẩn hóa,
không actorId, internal note, PII, proof URL hay địa chỉ chi tiết.
Admin tạo tài khoản role đã định nghĩa; mật khẩu hash bcrypt cost 12, không response/log password/hash.
Token JWT HS256 TTL 8 giờ, kiểm tra user active mỗi request; logout FE xóa token. Không refresh token M0.
Không lưu token vào URL; FE lưu phiên trong sessionStorage của từng tab, dùng thời điểm hết hạn cố định khi tải lại trang. Đăng xuất xóa phiên của tab.

## Upload
JPEG/PNG/WebP, tối đa 5 MiB, kiểm tra magic bytes và re-encode nếu library hỗ trợ.
Driver chỉ upload cho order IN_TRANSIT của mình. Giao thành công yêu cầu proofId thuộc đúng order,
được lưu thành công; không dùng URL do client tùy ý cung cấp. Proof private.

## Race khi có bàn giao đang chờ
Nếu order hoàn tất/hoàn hàng trong lúc handover PENDING, transaction kết thúc order phải hủy handover
và resolve incident cùng lúc. Confirm handover khóa cùng order trước nên chỉ một luồng thắng;
luồng còn lại kiểm tra state/assignment mới và trả 409. Các transition cùng thứ tự lock: order → handover/assignment.
Endpoint PATCH user active không cho admin vô hiệu chính mình hoặc admin active cuối cùng.
User bị disabled với token cũ trả 403 ACCOUNT_DISABLED; JWT hết hạn trả 401 UNAUTHENTICATED.
