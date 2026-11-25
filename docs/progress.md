# Tiến độ thực tế
Ngày khởi tạo kế hoạch: 15/11/2026. Chỉ bộ tài liệu thiết kế đã được tạo.
Chưa bootstrap ứng dụng, chưa triển khai cloud, chưa có test ứng dụng pass.

| Ticket | Trạng thái | Owner | PR/commit | Bằng chứng/blocker |
| QS-01 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-02 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-03 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-04 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-05 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-06 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-07 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-08 | IN_PROGRESS | P4 | feat/p4-qs08-delivery | Phần thuần xong: state machine + Zod schema + đóng handover khi kết thúc đơn + chặn reassign cùng driver. Service/SQL xong: applyDeliveryAction (khóa order→assignment, ownership 404, 409, version, event, đóng handover) + listActiveDrivers, có integration test MySQL thật (T05/T06/T07/T08) và kiểm tra response theo OpenAPI; xem docs/evidence/P4.md. BLOCKED phần transaction/idempotency/route: chờ QS-02 (auth, idempotency, transaction helper) và QS-05 của P3; chưa chốt tên event_type với P3/P1 |
| QS-09 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-10 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-11 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-12 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-13 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-14 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-15 | TODO | Theo backlog | — | Chưa bắt đầu |

Trạng thái hợp lệ: TODO / IN_PROGRESS / BLOCKED / IN_REVIEW / DONE.
Không đánh dấu DONE chỉ dựa vào lời AI; ghi PR và kết quả test đã thực sự chạy.
