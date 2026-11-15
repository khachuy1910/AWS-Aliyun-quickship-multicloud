# ADR-0001 — Baseline để sáu người phối hợp
Ngày: 15/11/2026. Trạng thái: thiết kế đề xuất để nhóm bắt đầu; chưa triển khai.

Chọn monorepo TypeScript, React + Express, MySQL tự quản trên AWS, dịch vụ PDF trên Aliyun ECS và OSS.
Một DB chính giảm khó khăn đồng bộ đa cloud. PDF job async khiến lỗi Aliyun không làm mất đơn.
AWS job worker cùng image API, MySQL queue đủ cho demo; không thêm Redis/RabbitMQ.
Node thống nhất giảm context switch dù nhóm có thể biết Java/Python.
Local adapter giúp không cần mọi thành viên có cloud credentials. Cloud demo luôn OSS thật.
M0 manual dispatch, M1 handover; M2 bản đồ/gợi ý chỉ sau nghiệm thu.

Tradeoff: AWS single EC2 là điểm lỗi; tự quản MySQL cần backup; liên cloud có latency/egress;
service token đơn giản cần rotate; polling phù hợp tải nhỏ, không tuyên bố production-scale.
Thay đổi quyết định phải có ADR mới và cập nhật contract + owners liên quan.
