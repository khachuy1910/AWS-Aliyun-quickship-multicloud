# Tiến độ thực tế
Ngày khởi tạo kế hoạch: 15/11/2026. Chỉ bộ tài liệu thiết kế đã được tạo.
Chưa bootstrap ứng dụng, chưa triển khai cloud, chưa có test ứng dụng pass.

| Ticket | Trạng thái | Owner | PR/commit | Bằng chứng/blocker |
| QS-01 | DONE | P6 (An) | feat/p6-qs01-bootstrap -> intergration | Đã xanh CI, pass local 5 container và merge vào nhánh intergration |
| QS-02 | IN_PROGRESS | P3 | local | Đã tạo baseline migration, runner checksum, seed dev, envelope/errors, JWT auth/ownership, user management, canonical JSON, idempotency helper. Chờ P6 runtime/Docker để test live DB |
| QS-03 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-04 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-05 | IN_PROGRESS | P3 | local | Đã tạo modules orders (quote, create, list, detail, cancel), public tracking projection, document worker polling & mock fallback |
| QS-06 | IN_PROGRESS | P6 (An) + P5 | feat/p6-qs06-aws-infra | Đã dựng cấu hình infra/aws/ và kiểm tra khô build image local; chưa tạo EC2 (chờ duyệt chi phí + QS-04/QS-05) |
| QS-07 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-08 | IN_PROGRESS | P4 | feat/p4-qs08-delivery | Xong state machine, schema, service/SQL và integration test MySQL (xem docs/evidence/P4.md). Chờ P3 (QS-02/05) cho route, idempotency, transaction; chờ chốt event_type |
| QS-09 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-10 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-11 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-12 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-13 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-14 | TODO | Theo backlog | — | Chưa bắt đầu |
| QS-15 | TODO | Theo backlog | — | Chưa bắt đầu |

Trạng thái hợp lệ: TODO / IN_PROGRESS / BLOCKED / IN_REVIEW / DONE.
Không đánh dấu DONE chỉ dựa vào lời AI; ghi PR và kết quả test đã thực sự chạy.
