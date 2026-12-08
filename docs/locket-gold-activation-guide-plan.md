# Kế hoạch hướng dẫn Locket Gold thường qua dichvuchat

Ngày 08/12/2026. Đã triển khai trên source/local; xem hướng dẫn trong `locket-gold-activation-guide.md`. Phần dưới lưu thiết kế đã thống nhất.

## Bối cảnh đã kiểm tra

- Locket Gold thường là luồng mua/giao mã qua keyshop, sau đó khách kích hoạt tại https://dichvuchat.com/?tab=locket.
- `frontend/src/components/KeyDeliveryActions.tsx` đã chỉ cho thao tác khi `order.status === completed` và có key; URL dựng từ mã của chính đơn đang xem, có `tab=locket&code=...`.
- Đã xem trang công khai ở desktop/mobile. Trang có ba bước Nhập key → Tài khoản → Xong. Ô tài khoản trong DOM ghi hỗ trợ @username, link locket.cam hoặc link mời. Không giả định mọi định dạng Pro hỗ trợ cũng được nhà cung cấp hỗ trợ.
- Đã kiểm tra deep link với chuỗi demo không phải mã khách: ô key được điền sẵn. Chặn mọi POST khi kiểm tra; không kiểm tra/redeem mã thật, không kích hoạt tài khoản. Không có credential được sử dụng.
- Thông tin công khai tại trang đích ghi thời gian xử lý khoảng 30–60 giây; thời hạn mới bắt đầu từ ngày kích hoạt và không cộng dồn Gold đang còn; iPhone cần làm phần DNS/chứng nhận để Gold hiện trong app.
- Tinh linh hiện dùng nội dung keyshop chung cho Netflix/Locket và mới hướng dẫn tổng quát. Cần nhánh nội dung riêng cho Locket để khách hiểu bước sau khi nhận mã.

## Hướng đề xuất

Chọn hướng dẫn từng bước có ảnh trên website Huy Dev, kết hợp một nút mở trang kích hoạt đã điền key. Đây là hướng phù hợp yêu cầu ít thao tác và thống nhất với phần hướng dẫn Pro vừa làm.

Phương án nhỏ hơn là chỉ thêm đoạn nhắc và liên kết FAQ; khối lượng ít hơn nhưng khách vẫn khó nhận ra các ô/nút ở trang ngoài. Phương án điều khiển trực tiếp trang ngoài cần tích hợp hoặc quyền kiểm soát từ phía dichvuchat, chưa nằm trong phạm vi này.

## Luồng khách hàng

1. **Chọn gói và thanh toán.** Giữ danh mục/giá đồng bộ, bản kiểm tra trước mua, Coin và VietQR. Có một dòng giải thích Gold thường được kích hoạt sau khi khách nhận mã. Không bắt nhập tài khoản Locket trước khi mua.
2. **Chờ giao mã.** QR đang chờ, đơn đang xử lý hoặc lỗi hiển thị trạng thái phù hợp. Không hiện nút kích hoạt khả dụng khi chưa có mã thuộc chính đơn đó.
3. **Nhận mã và tiếp tục kích hoạt.** Trong chi tiết đơn hiển thị thẻ “Mã đã sẵn sàng · Tiếp tục kích hoạt Locket Gold”. Nút chính duy nhất “Kích hoạt Locket Gold”; nút phụ “Xem hướng dẫn”. Sao chép mã và liên kết mở thủ công nằm ở phần dự phòng để tránh hai nút mở trang gần giống nhau.
4. **Hướng dẫn trước khi chuyển trang.** Thẻ tóm tắt ngắn luôn đọc được: trang mở đúng mục Locket, mã được điền sẵn, khách nhập tài khoản của mình và kiểm tra trước xác nhận. Khách biết cách làm có thể bấm nút chính ngay. Khách cần trợ giúp mở ảnh hướng dẫn.
5. **Mở dichvuchat ở tab mới.** Chỉ mở do khách chủ động bấm. Sử dụng key thuộc đơn hiện tại, không dùng biến key dùng chung hay URL nhà cung cấp tùy ý. Không tự mở do polling, tải lại hoặc khi chuyển tab dịch vụ.
6. **Làm theo trang kích hoạt.** Kiểm tra tài khoản trước khi xác nhận; theo dõi tiến trình tại dichvuchat và giữ trang trong khi xử lý. Thông tin thời gian là ước lượng từ trang đích, không phải đồng hồ đếm ngược bảo đảm thành công.
7. **Làm phần hướng dẫn thiết bị sau khi trang báo thành công.** iPhone tiếp tục phần DNS/chứng nhận được chỉ dẫn tại trang kích hoạt. Chỉ gắn nút DNS của Huy Dev vào quy trình này sau khi đối chiếu đúng cấu hình nhà cung cấp; không tự coi mọi profile DNS là tương đương.

## Nội dung ảnh và tinh linh

- Ảnh 1: trang dichvuchat, làm sáng mục Locket Gold, ô key và nút Tiếp tục. Dùng mã mẫu giả hoặc che mã; tài nguyên minh họa không chứa mã đơn thật.
- Ảnh 2: hồ sơ Locket, khoanh dòng tài khoản dưới tên và nút Sao chép liên kết. Giải thích phần sau `locket.cam/` là username; người dùng nhập thông tin của chính mình. Tách phần hình minh họa khỏi `ProRecipientForm` thành thành phần dùng chung để tránh sao chép logic Pro vào Gold.
- Ảnh 3: vùng tài khoản/xác nhận trên trang đích. Chỉ sử dụng ảnh kiểm chứng hoặc hình minh họa ghi rõ; phần sau xác minh key chưa được mở bằng mã thật trong lượt lập kế hoạch.
- Ảnh 4: hướng dẫn DNS cho iPhone theo đúng cấu hình đã đối chiếu, chỉ hiển thị khi liên quan.
- Tinh linh chọn gói tự do → làm sáng phương thức thanh toán/bản kiểm tra → chờ giao mã → làm sáng nút Kích hoạt và Xem hướng dẫn. Nếu mở hộp ảnh, tinh linh tạm ẩn và trở lại khi đóng để không che ảnh trên màn hình nhỏ.
- Hướng dẫn nằm trên web Huy Dev; dichvuchat ở tab riêng. Highlight trực tiếp ô/nút bên trong website bên ngoài cần phía đó tích hợp. Phiên bản này dùng ảnh có chú thích để chỉ đúng vị trí.
- Nút “Đã xem hướng dẫn” nếu cần chỉ ghi nhận tiến độ hướng dẫn tại thiết bị/đơn, không thay đổi trạng thái thanh toán hay tuyên bố Gold đã được kích hoạt.

## Trạng thái, lỗi và thông tin cần rõ

- Đã giao mã: chỉ xác nhận mã được bàn giao. Giữ nhãn đúng nghĩa, không suy diễn thành tài khoản đã lên Gold từ trạng thái completed hoặc từ việc mở tab.
- Link không mở: hiển thị liên kết trực tiếp có thể bấm từ thao tác người dùng, cùng mã chọn/sao chép thủ công. Không kết luận chắc chắn popup bị chặn chỉ từ giá trị trả về của window.open khi dùng noopener/noreferrer.
- Mã không tự điền: khách có nút Sao chép mã để dán vào ô trên trang đích.
- Clipboard không hoạt động: mã còn chọn được để sao chép thủ công, lỗi hiển thị tại chỗ.
- Mã bị từ chối hoặc trang kích hoạt báo lỗi: chỉ khách kiểm tra đúng đơn/mã và liên hệ hỗ trợ kèm mã đơn. Không tự mua thêm, không tự gửi lại kích hoạt và không hứa hoàn tiền/kích hoạt thành công.
- Hiển thị ngắn lưu ý của trang đích về cách tính hạn trước khi khách kích hoạt, để khách cân nhắc thời điểm nếu tài khoản còn Gold. Không đặt chặn Gold/lookup trong bước mua của Huy Dev.
- DNS chưa xong trên iPhone: hướng dẫn khách hoàn tất phần thiết bị tại trang đích. Không tự cho rằng đã thất bại hay yêu cầu mua lại.

## Phạm vi mã dự kiến khi triển khai

- `frontend/src/components/KeyDeliveryActions.tsx`: cụm hành động rõ một nút chính, dự phòng và điểm vào hướng dẫn; chỉ nhánh Locket.
- Thành phần riêng `features/locketActivationGuide/`: danh sách bước, hộp ảnh, lưu tiến độ hướng dẫn theo order ID và mẫu lời nhắc.
- `features/proRecipient/ProRecipientForm.tsx`: tách ảnh/hướng dẫn hồ sơ dùng chung, giữ form và điều kiện Pro hiện tại.
- `frontend/src/features/purchaseGuide/steps.ts`: nội dung keyshop riêng theo product Locket, không thay nội dung Netflix ngoài phần dùng chung cần thiết.
- `NetflixStore.tsx` và nhánh chi tiết đơn key của `OrdersView.tsx`: cùng sử dụng một thành phần hướng dẫn để hành vi sau mua và mở lại từ lịch sử thống nhất.
- API giao key, nhà cung cấp, giá, thanh toán và trạng thái đơn không cần thay cho giai đoạn hướng dẫn này.

## Thứ tự và nghiệm thu

1. Chốt lời hướng dẫn theo ba bước thực tế của dichvuchat, tách phần DNS phụ thuộc thiết bị và thông tin chưa kiểm chứng.
2. Làm thẻ sau giao mã, cụm nút và hộp ảnh dùng chung. Chụp ảnh công khai hoặc dựng minh họa rõ ràng, không dùng key khách.
3. Ghép tinh linh và mở lại hướng dẫn từ chi tiết đơn/lịch sử. Xác nhận mở hộp ảnh không làm mất trạng thái đơn hoặc che ảnh.
4. Kiểm tra pending/processing/completed/failed/cancelled/refunded, mã thuộc đúng đơn, đổi đơn liên tục, reload/poll không tự mở website, mở tab lỗi và clipboard lỗi.
5. Kiểm tra 320/390/768/1536px, màn hình ngang thấp, sáng/tối, bàn phím/Escape; QR vẫn thao tác được, nút mùa lễ đồng bộ, Pro và Netflix tiếp tục hoạt động đúng.

Tiêu chí chính: khách nhận mã xong thấy ngay cách tiếp tục; một lần bấm mở đúng trang và điền mã; ảnh giải thích đúng nơi lấy tài khoản; trạng thái không gây hiểu nhầm đã kích hoạt. Bản triển khai và hướng dẫn hiện tại ở `locket-gold-activation-guide.md`.
