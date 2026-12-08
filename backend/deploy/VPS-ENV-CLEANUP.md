# Dọn biến môi trường khi cập nhật bản mới

Không xóa toàn bộ file env. Theo service mẫu trong repo, VPS đọc **`/etc/locket-gold.env`** qua `EnvironmentFile`. Nếu bạn dùng cách chạy riêng thì sửa đúng file được tiến trình đó nạp (có thể là `backend/.env`); sửa nhầm file sẽ không có tác dụng.

## Xóa khóa API Locket cũ

Xóa dòng `LUNAKEY_API_KEY=...` của nguồn tự động cũ. Nguồn này không dùng cho Pro thủ công hoặc cửa hàng key mới.

Giữ hai cờ tắt rõ ràng:

```dotenv
LUNAKEY_ENABLED=0
LUNAKEY_WORKER_ENABLED=0
```

Không nên xóa hai cờ này vì code tương thích cũ có giá trị mặc định bật khi bỏ biến. Không thay bằng tên biến khác.

Các dòng dưới đây chỉ phục vụ provider cũ và có thể bỏ sau khi đã đối soát hết đơn/job cũ:

```text
LUNAKEY_BASE_URL
LUNAKEY_ALLOWED_HOSTS
LUNAKEY_TIMEOUT_SECONDS
LUNAKEY_REQUEST_NAMESPACE
LUNAKEY_WORKER_THREADS
LUNAKEY_WORKER_POLL_SECONDS
LUNAKEY_LEASE_SECONDS
LUNAKEY_MAX_ATTEMPTS
LUNAKEY_IDEMPOTENCY_WINDOW_SECONDS
LUNAKEY_LOOKUP_AFTER_ACTIVATION
```

Không dùng lệnh xóa hàng loạt mọi biến `LUNAKEY_*`, vì sẽ xóa luôn thông tin của nguồn mới bên dưới.

## Giữ nguyên nguồn Netflix/Locket key mới

```text
LUNAKEY_NETFLIX_API_KEY
LUNAKEY_NETFLIX_API_SECRET
NETFLIX_KEY_ENCRYPTION_KEY
NETFLIX_ENABLED
NETFLIX_WORKER_ENABLED
NETFLIX_WORKER_POLL_SECONDS
NETFLIX_LEASE_SECONDS
NETFLIX_MAX_ATTEMPTS
```

`LUNAKEY_NETFLIX_API_KEY` và secret dùng chung cho Netflix và Locket Gold key. **Không xóa hoặc tạo lại `NETFLIX_KEY_ENCRYPTION_KEY`**: đây là khóa mã hóa key đã giao, cần giữ giá trị cũ và sao lưu cùng dữ liệu. Giữ cờ bật/tắt worker đúng trạng thái vận hành; chỉ bật giao hàng khi đã kiểm tra credential, mã hóa và đơn chờ.

Giữ cấu hình Flask/JWT/refresh token, admin/Google, SQLite/storage, SePay/VietQR, Telegram, Cloudinary và các cấu hình DNS/tải file còn dùng. Không xóa `NEXTDNS_*`, `REVENUECAT_PUBLIC_KEY` hoặc `SPOTIFY_COMPLETION_WORKER_ENABLED` chỉ vì đã ẩn bán module cũ: chúng có thể vẫn phục vụ luồng cũ/đơn lịch sử. Pro 4 in 1 không cần API key riêng.

## File frontend

Frontend chỉ có thông tin công khai như `VITE_GOOGLE_CLIENT_ID` và `VITE_PURCHASE_GUIDE_ENABLED`. Không đưa bất kỳ API key/secret nhà cung cấp nào vào biến `VITE_*` vì sẽ bị đóng gói vào trình duyệt. Thay VITE env cần build frontend lại.

## Khi triển khai

1. Sao lưu env và database/storage trước khi cập nhật. Giữ database, uploads, `.env` ngoài Git; source mới không mang theo cấu hình/coupon/gói Pro đã nhập ở local.
2. Cập nhật source đúng nhánh `huy`, cài dependency theo file trong repo, triển khai backend và build frontend. Xem DEPLOY.md để dùng đúng đường dẫn/service của VPS.
3. Nếu cần dọn catalog cũ, xem trước bằng `python retire_lunakey.py --database <database-thật>` và `python retire_replaced_modules.py --database <database-thật>`. Chỉ dùng `--apply` sau khi đọc báo cáo và backup. Công cụ provider cũ sẽ từ chối khi còn đơn/job chưa đối soát; không bỏ qua điều kiện này hoặc xóa lịch sử.
4. Sau khi backend và frontend cùng bản mới, có thể đặt `PURCHASE_REVIEW_REQUIRED=1` để API bắt buộc bước xem lại đơn cho giao dịch mới. Giữ secret Flask ổn định.
5. Với service mẫu: `sudo systemctl restart locket`, rồi kiểm tra `sudo systemctl status locket --no-pager` và API/website. Không bật worker nguồn cũ.
6. Vào admin VPS kiểm tra danh mục Pro, giao dịch và cấu hình Popup. Chúng nằm trong database VPS, không tự đồng bộ từ database local qua Git.

Repo chỉ chứa `.env.example` không có khóa thật. Không copy nguyên `.env` local đè lên cấu hình VPS.
