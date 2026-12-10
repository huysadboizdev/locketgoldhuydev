# Deploy

Hướng dẫn chạy & deploy Locket Gold Username. Có 3 mode:

- **Local dev** — chạy nhanh trên máy bạn
- **Local production** — test gunicorn trước khi deploy
- **VPS** — Ubuntu/Debian + gunicorn + systemd + nginx (Cloudflare proxy ở edge)

> File hỗ trợ trong `deploy/`: `locket.service` (systemd), `nginx-cloudflare.conf` (Cloudflare-fronted), `nginx.conf` (Let's Encrypt direct, không Cloudflare), `DEPLOY.md` (chi tiết VPS có hardening).

---

## Yêu cầu

- Python 3.10+
- SQLite 3.35+ (đã có sẵn trên Ubuntu 22.04+ / macOS / hầu hết distro hiện đại)
- VPS: Ubuntu 22.04+ hoặc Debian 12+, ≥ 512MB RAM, domain trỏ A-record về IP

## Biến môi trường

Tạo `.env` từ `.env.example`. Tất cả là string; trường để trống = không bật.

| Var                                          | Mô tả                                   | Ghi chú                                           |
| -------------------------------------------- | ----------------------------------------- | -------------------------------------------------- |
| `ADMIN_USERNAME`                           | Username đăng nhập `/admin`          | Bắt buộc                                         |
| `ADMIN_PASSWORD`                           | Password đăng nhập `/admin`          | Bắt buộc                                         |
| `FLASK_SECRET_KEY`                         | Khoá session cookie                      | Set để admin không bị logout sau restart       |
| `BEHIND_HTTPS`                             | `1` khi có nginx + TLS phía trước   | Bật cookie `Secure` + tin `X-Forwarded-Proto` |
| `EMAIL`, `PASSWORD`                      | Seed account đầu tiên khi DB rỗng     | Sau đó quản lý qua `/admin`                  |
| `gist_token_url`                           | Fallback URL JSON cho RevenueCat payloads | Khi `tokens` table rỗng                         |
| `TELEGRAM_BOT_TOKEN`, `TELEGRAM_CHAT_ID` | Notification khi restore success          | Optional                                           |
| `LOCKET_DB`                                | Đường dẫn SQLite                      | Default `locket.db`                              |

App **boot được với 0 account**: `/api/restore` trả 503, admin login OK để bạn add account đầu tiên qua UI.

---

## 1. Local dev

```bash
pip install -r requirements.txt
cp .env.example .env
# Mở .env, set ADMIN_USERNAME + ADMIN_PASSWORD tối thiểu

python wsgi.py
```

Server: `http://localhost:5001`

- `/` — trang user
- `/admin/login` — đăng nhập
- `/admin/` — dashboard

## 2. Local production (test gunicorn)

Trước khi deploy VPS, chạy thử với cấu hình production để bắt sớm vấn đề:

```bash
gunicorn -c gunicorn.conf.py wsgi:app
```

Output ra stdout, port 5001 same. `Ctrl+C` để dừng.

Lưu ý: gunicorn config khoá `workers=1, preload_app=False`. Đừng tăng workers — QueueManager spawn N daemon thread per worker process, nhiều process = N×workers thread cùng poll DB, lãng phí.

Free port nếu kẹt:

```bash
lsof -ti:5001 | xargs kill -9
```

---

## 3. Deploy VPS (Ubuntu / Debian)

### 3.1 Cài gói

```bash
sudo apt update
sudo apt install -y python3 python3-venv python3-pip git nginx
```

> Bỏ qua `certbot` nếu dùng Cloudflare proxy — Cloudflare tự terminate TLS ở edge, origin chỉ chạy HTTP.

### 3.2 Tạo user `locket` và thư mục hệ thống

```bash
sudo adduser --system --group --shell /bin/bash --home /opt/locket-gold locket
sudo mkdir -p /var/lib/locket-gold /var/www/locket-gold
sudo chown -R locket:locket /var/lib/locket-gold
sudo chmod 700 /var/lib/locket-gold
```

### 3.3 Clone/Copy Backend + venv

```bash
sudo mkdir -p /opt/locket-gold/backend
# Copy mã nguồn backend vào /opt/locket-gold/backend
sudo chown -R locket:locket /opt/locket-gold

sudo -u locket -i
cd /opt/locket-gold/backend
python3 -m venv .venv
.venv/bin/pip install --upgrade pip
.venv/bin/pip install -r requirements.txt
exit
```

### 3.4 Tạo file cấu hình môi trường `/etc/locket-gold.env`

```bash
sudo nano /etc/locket-gold.env
```

Nội dung chuẩn:

```env
ADMIN_USERNAME=admin
ADMIN_PASSWORD=<random_password_16_ky_tu>
FLASK_SECRET_KEY=<openssl rand -hex 32>
BEHIND_HTTPS=1
LOCKET_DB=/var/lib/locket-gold/locket.db

# JWT & Refresh Token Knobs
JWT_SECRET=<openssl rand -hex 32>
REFRESH_TOKEN_PEPPER=<openssl rand -hex 32>
JWT_ISSUER=locket-gold
JWT_AUDIENCE=locket-gold-web
ACCESS_TOKEN_TTL_SECONDS=600
REFRESH_TOKEN_TTL_SECONDS=2592000
REFRESH_COOKIE_NAME=locket_refresh

# VietQR + SePay (both wallet top-up and direct plan purchase)
VIETQR_BANK_ID=TPB
VIETQR_ACCOUNT_NO=<bank_alias_or_account_used_to_generate_qr>
VIETQR_ACCOUNT_NAME=<bank_account_holder_name>
VIETQR_TEMPLATE=compact2
SEPAY_WEBHOOK_ACCOUNT_NUMBERS=<real_numeric_account_returned_by_sepay>
PAYMENT_TRANSFER_PREFIX=LOCKETGOLDHUYDEV
PAYMENT_TRANSFER_DIGITS=3
PAYMENT_TTL_SECONDS=600
PAYMENT_CODE_REUSE_DELAY_SECONDS=86400
PAYMENT_WEBHOOK_ENABLED=1
SEPAY_WEBHOOK_SECRET=<same_hmac_secret_configured_in_sepay>
SEPAY_WEBHOOK_TIMESTAMP_TOLERANCE_SECONDS=300

# Optional
EMAIL=
PASSWORD=
gist_token_url=
TELEGRAM_BOT_TOKEN=
TELEGRAM_CHAT_ID=
TELEGRAM_NOTIFICATIONS_ENABLED=1
TELEGRAM_NOTIFY_NEW_ORDERS=1
TELEGRAM_NOTIFY_ACTIVATION_SUCCESS=1
TELEGRAM_ADMIN_ORDERS_URL=https://locketgoldhuy.io.vn/admin?tab=orders
```

The SePay webhook URL must be
`https://locketgoldhuy.io.vn/api/payment/webhook`. `VIETQR_ACCOUNT_NO` may be
a bank alias used for QR generation, while `SEPAY_WEBHOOK_ACCOUNT_NUMBERS`
must contain the exact numeric `accountNumber` SePay sends back. Separate
multiple accepted values with commas.

Khoá file bảo mật:

```bash
sudo chown root:locket /etc/locket-gold.env
sudo chmod 640 /etc/locket-gold.env
```

### 3.5 systemd service

```bash
sudo cp /opt/locket-gold/backend/deploy/locket.service /etc/systemd/system/locket.service
sudo systemctl daemon-reload
sudo systemctl enable --now locket
sudo systemctl status locket
```

Mong đợi `Active: active (running)`. Logs:

```bash
sudo journalctl -u locket -f
```

Đầu ra mẫu:

```
db: initialized at /var/lib/locket-gold/locket.db
AccountRotator: 0 accounts configured. App will start but ...
Queue manager initialized with 0 worker(s)
[INFO] Listening at: http://127.0.0.1:5001
```

Test loopback:

```bash
curl -I http://127.0.0.1:5001/api/site-settings
```

### 3.6 Nginx (Cloudflare-fronted hoặc Let's Encrypt)

```bash
sudo cp /opt/locket-gold/backend/deploy/nginx.conf /etc/nginx/sites-available/locket-gold
sudo sed -i 's/YOUR_DOMAIN/locketgold.me/g' /etc/nginx/sites-available/locket-gold
sudo ln -sf /etc/nginx/sites-available/locket-gold /etc/nginx/sites-enabled/locket-gold
sudo rm -f /etc/nginx/sites-enabled/default
sudo nginx -t && sudo systemctl reload nginx
```

### 3.7 Cấu hình Cloudflare

Trong dashboard Cloudflare cho domain:

1. **DNS** → A record `locket` (hoặc `@`) trỏ về IP VPS, **proxy status = orange cloud (Proxied)**.
2. **SSL/TLS → Overview** → chọn mode:
   - **Flexible** — đơn giản nhất, CF↔origin là HTTP. OK cho nội bộ, không khuyến nghị production vì traffic CF↔VPS là plaintext.
   - **Full** (recommended) — CF↔origin qua HTTPS, accept self-signed cert. Cần thêm 1 server block 443 với Origin Certificate (xem dưới).
   - **Full (strict)** — như Full nhưng cert phải valid. Dùng Origin Certificate của Cloudflare (free, valid 15 năm).
3. **SSL/TLS → Edge Certificates** → bật **Always Use HTTPS** để CF tự redirect HTTP user → HTTPS.

App hoạt động ngay với Flexible. Để chuyển sang Full(strict):

```bash
# Lấy Origin Certificate từ Cloudflare → SSL/TLS → Origin Server → Create
sudo mkdir -p /etc/ssl/cloudflare
sudo nano /etc/ssl/cloudflare/origin.pem    # paste cert
sudo nano /etc/ssl/cloudflare/origin.key    # paste key
sudo chmod 600 /etc/ssl/cloudflare/origin.key
```

Thêm block 443 vào `/etc/nginx/sites-available/locket`:
```nginx
server {
    listen 443 ssl http2;
    server_name locketgold.me;
    ssl_certificate     /etc/ssl/cloudflare/origin.pem;
    ssl_certificate_key /etc/ssl/cloudflare/origin.key;
    # paste lại nguyên `location /` block từ phần HTTP
}
```

Reload nginx + đổi Cloudflare SSL/TLS sang **Full (strict)**.

> Sau khi xác nhận CF hoạt động, uncomment `if ($http_cf_connecting_ip = "")` trong nginx config để chặn truy cập trực tiếp IP VPS — buộc traffic phải qua Cloudflare.

### 3.8 Firewall

```bash
sudo ufw allow OpenSSH
sudo ufw allow 'Nginx Full'
sudo ufw enable
```

Port 5001 KHÔNG mở ra ngoài — gunicorn listen 127.0.0.1.

### 3.9 Login + cấu hình lần đầu

Mở `https://locketgold.me/admin/login`. Đăng nhập bằng `ADMIN_USERNAME` / `ADMIN_PASSWORD`.

Trong dashboard:

- **Tài khoản** — Add Locket account (Test login trước khi save)
- **Tokens** — Paste payload RevenueCat (override gist)
- **Site settings** — Theme/layout, popup banner, maintenance mode (chặn user, bypass admin)
- **Queue** — Realtime view jobs đang chạy
- **History** — 30 entries gần nhất

---

## Vận hành

| Việc            | Lệnh                                                                                                                                                        |
| ---------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Logs live        | `sudo journalctl -u locket -f`                                                                                                                             |
| Restart app      | `sudo systemctl restart locket`                                                                                                                            |
| Reload nginx     | `sudo systemctl reload nginx`                                                                                                                              |
| Pull update      | `sudo -u locket -i` → `cd LocketGoldUsername && git pull && .venv/bin/pip install -r requirements.txt` → `exit` → `sudo systemctl restart locket` |
| Backup DB        | `sudo -u locket sqlite3 /home/locket/LocketGoldUsername/locket.db ".backup /home/locket/backups/locket-$(date +%F).db"`                                    |
| Bật maintenance | Admin → Site settings → toggle Maintenance                                                                                                                 |

### Cron backup

`sudo crontab -e`:

```cron
0 3 * * * sudo -u locket sqlite3 /home/locket/LocketGoldUsername/locket.db ".backup /home/locket/backups/locket-$(date +\%F).db"
```

`.backup` của SQLite dùng online backup API — an toàn dù app đang ghi.

---

## Troubleshooting

Khung Locket có sẵn 53 PNG trong source; backend tự nạp danh mục khi bảng đang rỗng sau deploy/restart. Xem [hướng dẫn triển khai khung](../docs/locket-frame-requests.md#cập-nhật-bộ-mặc-định-trên-máy-chủ). Ảnh nhập thêm ngoài bộ mặc định dùng `LOCKET_FRAMES_ROOT` trên ổ bền vững; sao lưu thư mục này cùng SQLite.

| Triệu chứng                                           | Nguyên nhân thường gặp                                                                                               |
| ------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------- |
| `journalctl` báo `ADMIN_PASSWORD not set` ở login | `.env` thiếu var hoặc `EnvironmentFile=` trong service trỏ sai path                                                |
| Login redirect loop                                     | `BEHIND_HTTPS=1` nhưng truy cập qua HTTP, hoặc nginx không pass `X-Forwarded-Proto`                               |
| 502 Bad Gateway                                         | gunicorn chết hoặc chưa khởi động —`sudo systemctl status locket`                                                |
| Restore luôn 503                                       | Chưa có account hoặc tất cả slot bị remove                                                                          |
| `restorePurchase` fail                                | `tokens` table rỗng + `gist_token_url` không reachable. Add payload qua admin.                                      |
| Worker không xử lý job                               | Account creds sai → 401 liên tục → log `refresh failed` lặp lại. Test login lại trong admin.                     |
| Đổi domain                                            | Sửa `server_name` trong nginx config + reload nginx + cập nhật DNS Cloudflare. App không cần restart. |

---

## Cảnh báo bảo mật

- `locket.db` chứa **password Locket plaintext** + payload RevenueCat. Quyền file phải 600, owner `locket:locket`. Backup cũng phải chmod 600.
- Đừng commit `.env` hay `locket.db` (đã có trong `.gitignore`).
- `ADMIN_PASSWORD` nên ≥ 16 ký tự random — admin panel có quyền add/remove account, edit maintenance, đổi tokens.
- Cân nhắc thêm IP allowlist cho `/admin*` trong nginx (uncomment block trong `deploy/nginx.conf`) nếu chỉ admin từ IP cố định cần truy cập.
