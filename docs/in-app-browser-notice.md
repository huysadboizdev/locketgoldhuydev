# Hướng dẫn mở website ngoài Zalo và Messenger

Khi nhận diện website đang mở trong trình duyệt tích hợp của Zalo hoặc Messenger, trang hiện ngay popup **Hãy mở bằng Safari hoặc Chrome**. Popup có trước nội dung trang, lời chào tinh linh và thông báo quảng bá; không cần đăng nhập hoặc chờ backend tải cấu hình.

- iPhone/iPad: hướng dẫn mở menu ứng dụng, chọn mở bằng trình duyệt/Safari nếu có, hoặc sao chép link rồi dán vào Safari.
- Android: hướng dẫn tương tự với Chrome.
- Nút **Sao chép liên kết** giữ nguyên địa chỉ đang mở gồm đường dẫn, query và hash. Nếu ứng dụng chặn clipboard, ô liên kết chỉ đọc cho phép nhấn giữ để sao chép thủ công.
- Người dùng có thể đóng bằng **Đã hiểu**, nút đóng hoặc Escape. Popup không lặp khi điều hướng/đổi trạng thái đăng nhập trong cùng lần mở trang. Tải lại hoặc mở trang mới trong ứng dụng sẽ hiện hướng dẫn lại.
- Safari/Chrome bình thường không hiển thị thông báo. Không có công tắc admin hoặc thay đổi database; tính năng đi cùng bản build frontend.

Nhận diện dựa vào các dấu hiệu Zalo/Messenger trong user agent. Một số phiên bản ứng dụng có thể che hoặc đổi user agent nên cần kiểm tra trên thiết bị thật khi phát hành. Website không thể buộc iOS/Android chuyển sang Safari/Chrome; vì vậy hướng dẫn dùng menu ứng dụng hoặc sao chép liên kết. Không tự chuyển ứng dụng, không chuyển cookie/token đăng nhập giữa trình duyệt.

## Xác minh local ngày 10/12/2026

- TDD: 11 test yêu cầu popup thất bại trước triển khai; đủ 16 test tính năng đạt sau triển khai.
- Toàn bộ frontend: 565 test đạt, gồm ModalPortal, popup, login notice, guide, order activity và toast.
- Production build TypeScript/Vite đạt; còn cảnh báo dung lượng chunk chính của frontend.
- Script browser: `scripts/in_app_browser_notice_check.cjs`, dùng user agent iOS/Android và API fixture. Biến `PLAYWRIGHT_MODULE` chọn Playwright đã có, `BROWSER_NOTICE_PREVIEW_URL` chọn Vite preview và `BROWSER_NOTICE_ARTIFACT_ROOT` chọn nơi lưu ảnh/kết quả.
- Kiểm tra browser có assertion tiêu đề luôn nằm trong vùng nhìn thấy ngay khi popup mở, kể cả 320px và màn hình ngang; focus ban đầu đặt ở tiêu đề để không tự cuộn xuống nút sao chép.
- 54 trường hợp Chromium/WebKit đạt: Zalo/Messenger iOS/Android, sáng/tối, 320×568, 390×844, 812×375; clipboard thành công/bị chặn, giữ URL đầy đủ, đóng/reload và browser thông thường. Không có lỗi JavaScript hoặc request nghiệp vụ thật. Script chờ phản hồi feed mới tải xong trước khi reload/đóng context để không hủy request giả lập giữa chừng trên WebKit. Thư mục ảnh và kết quả được in khi script kết thúc.
- Chưa deploy VPS và chưa xác minh trên ứng dụng Zalo/Messenger thật.
