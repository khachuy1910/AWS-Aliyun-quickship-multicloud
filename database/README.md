# QuickShip Database Management (P3)

Tài liệu hướng dẫn quản lý Cơ sở dữ liệu cho dự án QuickShip do vai trò **P3 (Database, Auth, Orders)** chịu trách nhiệm chính.

## 1. Cấu trúc thư mục
```text
database/
├── migrations/
│   └── 0001_baseline.sql   # Baseline DDL chuẩn khớp 100% với contracts/schema.sql
├── seeds/
│   └── 0001_seed_dev.sql   # Dữ liệu seed dev (1 Admin, 1 Dispatcher, 2 Senders, 3 Drivers, 12 đơn)
├── migrate.mjs             # Migration Runner có kiểm tra SHA-256 checksum chống sửa file cũ
├── seed.mjs                # Seed Runner idempotent dùng bcrypt cost 12
└── README.md               # Tài liệu này
```

## 2. Quy tắc Migration (docs/04-data.md)
1. Bảng quản lý `schema_migrations`:
   - `version`: Số thứ tự phiên bản (ví dụ: `0001`).
   - `name`: Tên file migration đầy đủ.
   - `checksum`: Mã hash SHA-256 của nội dung file SQL.
   - `applied_at`: Thời điểm áp dụng (UTC DATETIME(3)).
2. **Không sửa file migration đã áp dụng:**
   - Nếu phát hiện file migration cũ bị sửa đổi nội dung, `migrate.mjs` sẽ ném ngoại lệ bảo mật và dừng ngay lập tức.
   - Mọi thay đổi cấu trúc DB sau baseline bắt buộc phải thêm file migration mới tiến tới (ví dụ: `0002_*.sql`), đồng thời cập nhật `contracts/schema.sql` tương ứng.

## 3. Cách chạy Migration và Seed

### Qua Node.js (khi workspace đã bootstrap):
```bash
# Thiết lập biến môi trường DB
export DB_HOST=localhost
export DB_PORT=3306
export DB_USER=quickship
export DB_PASSWORD=quickship_secret
export DB_NAME=quickship
export DEMO_PASSWORD=QuickShip@2026

# Chạy migration
node database/migrate.mjs

# Chạy seed
node database/seed.mjs
```

### Qua Docker / MySQL CLI trực tiếp:
```bash
# Nạp migration baseline
mysql -h localhost -P 3306 -u root -p quickship < database/migrations/0001_baseline.sql

# Nạp seed dev
mysql -h localhost -P 3306 -u root -p quickship < database/seeds/0001_seed_dev.sql
```
