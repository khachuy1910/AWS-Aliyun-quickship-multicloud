# QuickShip — AWS + Aliyun

Ứng dụng giao hàng nhanh, tra cứu vận đơn và xử lý bàn giao khi tài xế gặp sự cố.

**Trạng thái repository:** bộ thiết kế và kế hoạch triển khai; CHƯA có ứng dụng chạy được,
chưa tạo tài nguyên cloud, chưa chạy kiểm thử ứng dụng. Không coi checklist là bằng chứng đã hoàn thành.
Thiết kế ban đầu ngày 15/11/2026, dành cho 6 người phối hợp với AI.

## Bắt đầu
1. Cả nhóm đọc [AGENTS.md](AGENTS.md), [phạm vi](docs/01-product.md) và [kiến trúc](docs/02-architecture.md).
2. Gán tên thật vào [bảng thành viên](docs/06-team.md); một người có thể là nhóm trưởng đồng thời giữ vai trò P1–P6.
3. Mỗi người mở file nhiệm vụ của mình trong `docs/assignments/`, dùng prompt ở `docs/08-ai-workflow.md`.
4. Đọc [API OpenAPI](contracts/openapi.json), [quy tắc nghiệp vụ](docs/03-domain.md), [database](docs/04-data.md).
5. Làm theo dependency trong [backlog](docs/07-backlog.md), không chờ tới cuối kỳ mới triển khai.

## Bản đồ tài liệu
| Tài liệu | Mục đích |
|---|---|
| docs/01-product.md | Phạm vi bắt buộc, nâng cao, user journey |
| docs/02-architecture.md | Thành phần, cloud, luồng mạng, xử lý lỗi |
| docs/03-domain.md | Trạng thái, quyền, công thức giá, bất biến |
| docs/04-data.md; contracts/schema.sql | Mô hình dữ liệu chuẩn |
| contracts/openapi.json | Request/response và route chuẩn, OpenAPI 3.0.3 |
| docs/05-api-integration.md | Retry, idempotency, bảo mật, tích hợp frontend |
| docs/06-team.md; docs/assignments/ | Phân công, quyền sở hữu, tiêu chí bàn giao |
| docs/07-backlog.md | Thứ tự làm việc, dependency, mốc ngày |
| docs/08-ai-workflow.md | Prompt, Git, review, đổi hợp đồng |
| docs/09-local-and-deploy.md | Local, AWS, Aliyun, môi trường và cấu hình |
| docs/10-test-plan.md | Kịch bản nghiệm thu và bằng chứng |
| docs/11-demo-and-deliverables.md | Báo cáo, slides, video, kiểm tra nộp |
| docs/12-cost-and-operations.md | Tài khoản chung, chi phí, sao lưu, vận hành |
| docs/13-acceptance-matrix.md | Điểm nối giữa các thành viên và checkpoint tích hợp |
| docs/decisions/0001-baseline.md | Các quyết định kiến trúc đã chốt |
| docs/progress.md | Tiến độ thực tế, khởi đầu đều chưa làm |

## Công nghệ đã chọn
Node.js 22 LTS, npm workspaces, TypeScript, React + Vite, Express 5, Zod,
MySQL 8.4 + mysql2, Docker Compose, Nginx. Một repository, một lockfile.
P6 kiểm tra tính tương thích và pin phiên bản package tại PR bootstrap; không tự đổi stack ở các nhánh.

## Cấu trúc đích cần xây dựng
```text
apps/web/                  P1 + P2, một frontend có route theo vai trò
apps/api/                  P3 + P4; module media P5, runtime P6
apps/document-service/     P5
packages/contracts/        generated types từ contracts/openapi.json, không sửa tay
database/migrations/       P3 quản lý; migration đầu lấy từ contracts/schema.sql
database/seeds/            dữ liệu demo, không dữ liệu cá nhân thật
infra/local/               P6
infra/aws/                 P6
infra/aliyun/              P5 phối hợp P6
tests/e2e/                 P6, chủ chức năng cùng sửa lỗi
```
Các thư mục runtime trên là cấu trúc dự kiến, chưa có code. Sau bootstrap, P6 phải cập nhật README
bằng các lệnh đã thực sự chạy được. Không ghi “npm run dev hoạt động” trước khi kiểm chứng.

## Kiểm tra bộ thiết kế
Chạy `node scripts/validate-design.mjs` để kiểm tra cấu trúc tham chiếu API và link tài liệu. Đây không phải test ứng dụng hoặc kiểm thử SQL/cloud.


## Lệnh chạy đã kiểm chứng (sau QS-01)

1. **Cài đặt dependencies & sinh types từ OpenAPI:**
   ```bash
   npm ci
   npm run contracts:generate
   ```
2. **Chạy kiểm tra tĩnh, build và unit tests:**
   ```bash
   npm run validate:design
   npm run contracts:check
   npm run lint
   npm run typecheck
   npm run build
   npm test
   ```
3. **Chạy môi trường Docker local (5 services):**
   ```bash
   cp .env.example .env.local
   # Điền các giá trị placeholder trong .env.local (Windows có thể đổi WEB_PORT=15173 nếu cổng 5173 bị Hyper-V giữ)
   docker compose --env-file .env.local -f infra/local/docker-compose.yml up -d --build
   docker compose --env-file .env.local -f infra/local/docker-compose.yml ps
   ```
4. **Dừng môi trường hằng ngày (KHÔNG dùng `down -v` để tránh xóa dữ liệu volume):**
   ```bash
   docker compose --env-file .env.local -f infra/local/docker-compose.yml down
   ```
