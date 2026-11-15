# 07 — Backlog và lịch tích hợp

Các ngày là mục tiêu, không bằng chứng hoàn thành. Tất cả ticket khởi đầu TODO.
M0 phải ổn trước M1; M2 bỏ nếu thiếu thời gian.

| ID | Owner | Việc | Phụ thuộc | Done khi |
|---|---|---|---|---|
| QS-01 | P6 | Workspaces, local Docker, CI, README | Chốt baseline | 6 người chạy local được |
| QS-02 | P3 | Migration, seed, auth, error/idempotency | QS-01 | DB mới + login + permission tests |
| QS-03 | P1 | Shared UI/router/login + mocks chuẩn | QS-01 | Các role vào đúng route |
| QS-04 | P5 | Document service local/OSS adapter | QS-01 | PDF Việt + QR + replay job |
| QS-05 | P3 | Quote/create/detail/list/cancel/tracking, worker | QS-02, contract QS-04 | Một create tạo một order và job |
| QS-06 | P6+P5 | Deploy vertical slice 2 cloud | QS-04,QS-05 | AWS tạo đơn, Aliyun sinh PDF thật |
| QS-07 | P1 | Sender UI và public tracking | QS-03,QS-05 | Journey J1/J3 qua UI |
| QS-08 | P4 | Assign/reassign và delivery state machine | QS-02,QS-05 | Transition/lock tests |
| QS-09 | P5 | Proof upload/download | QS-02,QS-05 | Private file, ownership/MIME tests |
| QS-10 | P2 | Driver/dispatcher M0 | QS-03,QS-08,QS-09 | J2/J4 thật, không mock |
| QS-11 | P4 | Incident/handover backend M1 | QS-08 | Atomic transfer, code expiry/replay tests |
| QS-12 | P2 | Incident/handover UI M1 | QS-10,QS-11 | J5 với hai driver |
| QS-13 | P6 + tất cả | E2E, restart, restore, outage | QS-06,QS-07,QS-10 | Evidence theo test plan |
| QS-14 | P4+P2 | Suggestion/map M2 | M0/M1 ổn + được nhóm chốt | Contract mới, nhãn mô phỏng |
| QS-15 | Tất cả | Báo cáo/slides/video | QS-13 | Checklist nộp đạt |

## Lịch mục tiêu
- 15–16/11: assign tên, review baseline, QS-01..03; P5 bắt đầu QS-04.
- 17–18/11: QS-04..06; bắt buộc vertical slice cloud sớm, UI có thể còn tối giản.
- 19–21/11: hoàn tất QS-07..10, toàn bộ M0.
- 22–24/11: QS-11..12 nếu M0 ổn. Không mở M2 khi có lỗi blocker.
- 25–26/11: QS-13, đóng scope. Không thêm chức năng mới.
- 27–28/11: QS-15, rehearsal, quay video và kiểm tra report.
- 29/11: kiểm tra quyền link công khai, nộp trước hạn 30/11.

## Nếu chậm
Ngày 21 M0 chưa xong: bỏ M2. Ngày 24 M1 chưa ổn: demo M0, ghi M1 là hướng phát triển;
không giả lập hoàn thành. Giữ tích hợp 2 cloud, bảo mật cơ bản và sản phẩm nộp.

## Không nghẽn chờ nhau
FE dùng fixture contract trước API; P5 dùng fixture snapshot; P6 dựng health endpoint tạm được gắn nhãn.
Fixture không được trở thành bằng chứng tích hợp thật. Merge contract trước khi producer/consumer cùng sửa.
