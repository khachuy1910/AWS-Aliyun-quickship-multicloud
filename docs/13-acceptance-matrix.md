# 13 — Ma trận nối việc của sáu người

| Journey | Frontend | Backend | Cloud/file | Kiểm tra cuối |
|---|---|---|---|---|
| Login và tạo đơn | P1 | P3 auth/order | P6 AWS | P1 + P3 + P6 |
| Sinh/tải PDF | P1 | P3 job/worker | P5 Aliyun/OSS | P3 + P5 + P6 |
| Phân công/lấy/giao | P2 | P4 + P3 helpers | P6 AWS | P2 + P4 + P6 |
| Ảnh bằng chứng | P2 upload, P1 xem | P5 media, P4 deliver | P5 OSS | P1 + P2 + P4 + P5 |
| Public tracking | P1 | P3 projection | P6 web hosting | P1 + P3 |
| Sự cố/bàn giao | P2 | P4 | P6 deploy | P2 + P4 + P6 |

## Checkpoint tích hợp, không chỉ check từng module
CP1: API local tạo đơn bằng request thật, SQL có order/event/job. Owner P3.
CP2: Một browser từ máy ngoài mở cloud URL, tạo đơn, tải PDF do Aliyun tạo. Owner P6/P5.
CP3: Sender + dispatcher + driver dùng ba phiên, giao xong và sender xem được proof từ OSS. Owner P1/P2/P4.
CP4: Tạm chặn document-service, tạo đơn vẫn thành công; restore, job hoàn tất không trùng. Owner P3/P5/P6.
CP5: Bàn giao bằng hai tài xế, tài xế cũ bị từ chối cập nhật. Owner P2/P4.
CP6: Restart DB, restore backup ở DB test, chạy lại smoke. Owner P6.

## Cách bàn giao một module
Ghi commit SHA, endpoint/example, fixture/seed, cấu hình mới (không giá trị secret), test đã chạy,
người nhận đã thử, phần chưa làm. Không chỉ nhắn “backend xong”. Nếu chưa có consumer thật, trạng thái IN_REVIEW.
