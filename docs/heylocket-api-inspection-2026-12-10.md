# Bản đồ API HeyLocket — 10/12/2026

Ghi chú trạng thái: công cụ tùy chỉnh tự động đã được gỡ theo yêu cầu. Tài liệu này chỉ lưu khảo sát nguồn; tính năng hiện tại là chọn khung và gửi admin xử lý thủ công, xem [hướng dẫn khung Locket](locket-frame-requests.md).

Đã đọc HTML và JavaScript công khai của `https://heylocket.xyz/`, trang `/tuy-chinh?tab=frames`, `/filter-ai` và các bundle mở hộp thoại mua Gold/cài lại DNS. Tìm thấy **20 Next.js Server Actions** khác nhau, cùng các HTTP endpoint bên dưới. Đây là bản ghi quan sát để chuẩn bị tích hợp, chưa phải hợp đồng API được nhà cung cấp cam kết.

Đã gửi đầu vào rỗng tới bốn action kiểm tra và API tra cứu để xác minh giao thức. Chưa xác minh thành công với một tài khoản Gold; chưa tạo đơn, thanh toán, cài hồ sơ hoặc thay đổi tài khoản thật. Không dùng cookie, token hoặc tài khoản từ dự án.

## HTTP endpoint

Base URL: `https://heylocket.xyz`.

| Phương thức | Đường dẫn | Dữ liệu frontend gửi / mục đích | Mức xác minh |
| --- | --- | --- | --- |
| POST | `/api/locket/lookup` | JSON `{ "username": "..." }`; frontend sử dụng các trường `success`, `username`, `uid`, `name`, `avatar` | Đầu vào rỗng trả HTTP 422 và JSON lỗi hợp lệ |
| POST | `/api/public/capanim-upload` | `multipart/form-data`: `username`, `file`; upload nền caption GIF/video | Chỉ đọc lời gọi trong bundle |
| POST | `/api/public/assistant` | JSON `{ "message": "...", "history": [{ "role": "user", "content": "..." }] }`; frontend gửi tối đa 8 tin gần nhất | Chỉ đọc lời gọi trong bundle |
| GET | `/api/orders/{orderCode}/status` | Theo dõi đơn của HeyLocket; frontend đọc `is_paid`, `status`, `order.deviceToken`, `order.installPath` | Chỉ đọc lời gọi trong bundle; chưa có mã đơn để kiểm tra |
| GET | `/api/profile/enroll/{deviceToken}` | Link cài đặt do backend trả sau bước mua/cài lại DNS; cũng có thể dùng `installPath`/`enrollPath` do server cung cấp | Chỉ đọc điều hướng trong bundle; chưa tải hoặc cài |
| GET | `/api/guide-video` | Video hướng dẫn cài DNS | Chỉ đọc nguồn video trong bundle |

Phản hồi thực tế của lookup với `{"username":""}`:

```json
{
  "success": false,
  "exists": false,
  "error": "Vui lòng nhập Username hoặc Link cá nhân Locket hợp lệ"
}
```

Phản hồi này không có `Access-Control-Allow-Origin`. Chưa kiểm tra preflight hoặc toàn bộ chính sách CORS; chưa thể khẳng định gọi trực tiếp từ một domain frontend khác sẽ hoạt động.

## Next.js Server Actions

Các tên dưới đây là tên hàm được frontend công khai tham chiếu, **không phải** đường dẫn `/api/<tên hàm>`. Frontend POST tới URL trang hiện tại, truyền ID trong header `Next-Action`, và mã hóa danh sách đối số bằng giao thức React Server Components.

Đã xác minh POST tới `https://heylocket.xyz/tuy-chinh` cho bốn action kiểm tra ở bảng. Header dùng trong kiểm tra:

```http
Accept: text/x-component
Content-Type: text/plain;charset=UTF-8
Next-Action: <ID trong bảng>
Origin: https://heylocket.xyz
Referer: https://heylocket.xyz/tuy-chinh
```

Với đối số chuỗi đơn giản, body kiểm tra là danh sách chứa một chuỗi rỗng:

```json
[""]
```

Server trả HTTP 200, `Content-Type: text/x-component`, kèm `success: false` và thông báo kiểm tra đầu vào. HTTP 200 ở đây **không đồng nghĩa** chức năng đã thành công.

### Widget

| Action | ID `Next-Action` | Đối số theo frontend | Xác minh |
| --- | --- | --- | --- |
| `checkPublicFrameEligibilityAction` | `406fbc7aa17055a8710a6d21b0919e05aaba9313a6` | `(username)` | Đã gọi với chuỗi rỗng |
| `applyPublicFrameAction` | `60372bba2c9f1107d92c4c19c81abb1d8f54f5ac48` | `(username, frameObject)` | Chỉ đọc bundle |
| `resetPublicFrameAction` | `401f2ef028f7cb33a21bb04d6efc0a8de0273c1ce9` | `(username)` | Chỉ đọc bundle |
| `uploadPublicFrameAction` | `600ae81c6bc3f8ed0101a5693307863248fc97e722` | `(username, FormData)`; form có `file` | Chỉ đọc bundle |

`frameObject` là đối tượng từ catalog của trang, không chỉ riêng ID khung. Frontend dùng kết quả kiểm tra để lấy `currentFrame`, `hasCustomOverride`, sau đó mới gọi áp dụng.

### Caption

| Action | ID `Next-Action` | Đối số theo frontend | Xác minh |
| --- | --- | --- | --- |
| `checkPublicCaptionEligibilityAction` | `40165a8dbe0ec2214090452d7fe6cc0810b65229fe` | `(usernameOrLink)` | Đã gọi với chuỗi rỗng |
| `savePublicCaptionAction` | `602fcd1bb20aeb44216669cdd05ac11d4598c3d3ad` | `(username, captionsArray)` | Chỉ đọc bundle |
| `resetPublicCaptionAction` | `4090744c02a028d37d887beaab526dd1f66d0ffdfa` | `(username)` | Chỉ đọc bundle |

Frontend đọc `locketUsername`, `avatarUrl`, `packageName`, `hasCustomCaptions`, `currentCaptions` từ kết quả kiểm tra. Các đối tượng caption có những trường như `id`, `name`, `text`, `colors`, `textColor`/`text_color`, `icon_type`, `sf_symbol`, `section`, `background_image`; schema và giới hạn phía backend chưa được xác minh.

### Photobooth

| Action | ID `Next-Action` | Đối số theo frontend | Xác minh |
| --- | --- | --- | --- |
| `checkPublicPhotoboothEligibilityAction` | `40179a214a1e0f4de127c47cfaa367ffd77b6b5045` | `(usernameOrLink)` | Đã gọi với chuỗi rỗng |
| `uploadPublicPhotoboothFrameAction` | `4094a1691a658a6436d0f84742687a6c773c86a334` | `(FormData)`; gồm `username`, `name`, `folder`, `layoutPreset`, `file` | Chỉ đọc bundle |
| `renamePublicPhotoboothFrameAction` | `708723d2c3466d815c95a33349179b963279f88ba5` | `(username, frameId, newName)` | Chỉ đọc bundle |
| `deletePublicPhotoboothFrameAction` | `60c416d200acd0a749bd9fa3cb525eb2e112fba695` | `(username, frameId)` | Chỉ đọc bundle |
| `renamePublicPhotoboothFolderAction` | `70e494effe50c52b58059271e859501b8b184e9df3` | `(username, oldName, newName)` | Chỉ đọc bundle |
| `savePublicPhotoboothAction` | `60f7b916b8c0fd387fbe0124e1c3b3624ff5c52b39` | `(username, framesArray)` | Chỉ đọc bundle |
| `resetPublicPhotoboothAction` | `4096cc4f44feb07af7f9ab1c2d2b46481d336637b2` | `(username)` | Chỉ đọc bundle |

Frontend đọc `locketUsername`, `avatarUrl`, `packageName`, `hasCustomPhotobooth`, `customFrames`, `folders`, `systemPresets`. Giao diện quan sát được hiển thị tổng 262 khung mẫu; chưa trích xuất hoặc nhập bộ photobooth này vào dự án.

### Giao diện Locket

| Action | ID `Next-Action` | Đối số theo frontend | Xác minh |
| --- | --- | --- | --- |
| `checkPublicLocketUiAction` | `40976eb91f1ad8d73da7ade13420bcff92a5b1905b` | `(username)` | Đã gọi với chuỗi rỗng |
| `savePublicLocketUiAction` | `70c46426ddd994391498225c9b933ee4b06f500105` | `(username, preset, flags)` | Chỉ đọc bundle |
| `resetPublicLocketUiAction` | `40c55bd7fda0d20b4a3eb42e2e7d946f9725eadb5a` | `(username)` | Chỉ đọc bundle |

### Mua Gold / DNS

| Action | ID `Next-Action` | Đối số theo frontend | Xác minh |
| --- | --- | --- | --- |
| `createStoreOrderAction` | `4059afd5b2a6bd4e3690b403b71f2ae3c5f8e22ee0` | `({ packageId, locketUsername, locketUid?, memberSinceDate })` | Chỉ đọc bundle; chưa tạo đơn |
| `getDnsReinstallAction` | `40f6d52e523ed8515bdd0beef21e28e961478e3a2c` | `(usernameOrLink)` | Chỉ đọc bundle |
| `applyMemberSinceAction` | `60505bdf707c160261036128b66c15db20ab63fc82` | `(username, dateChoice)` | Chỉ đọc bundle |

`memberSinceDate`/`dateChoice` có thể là `"today"`, `"classic"` hoặc chuỗi ngày do khách chọn. `packageId` lấy từ danh sách gói của HeyLocket; không dùng ID gói trong database của dự án này thay thế trực tiếp.

Luồng quan sát được: nhập tài khoản → tạo đơn tại HeyLocket → theo dõi trạng thái đơn → nhận `installPath`/`deviceToken` → mở hồ sơ cài đặt. Đây là luồng của dịch vụ HeyLocket, chưa phải bằng chứng có API cấp Gold độc lập hoặc có thể chuyển thanh toán của website mình sang kích hoạt bên đó tự động.

## Ví dụ gọi kiểm tra từ Python

Ví dụ dưới đây tái hiện đúng phép kiểm tra đầu vào rỗng đã thực hiện; không thay đổi tài khoản:

```python
import json
import requests

origin = "https://heylocket.xyz"
response = requests.post(
    origin + "/tuy-chinh",
    headers={
        "Accept": "text/x-component",
        "Content-Type": "text/plain;charset=UTF-8",
        "Next-Action": "406fbc7aa17055a8710a6d21b0919e05aaba9313a6",
        "Origin": origin,
        "Referer": origin + "/tuy-chinh",
    },
    data=json.dumps([""]),
    timeout=20,
)
response.raise_for_status()
print(response.text)
```

Phản hồi thực tế:

```text
0:{"a":"$@1","f":"","q":"","i":false,"b":"gjnPSF4O2oxwNzYES8oev"}
1:{"success":false,"error":"Nhập username Locket hợp lệ"}
```

Đây là stream React Flight, không phải JSON toàn bộ body. Chỉ số record `1` trong ví dụ không phải hợp đồng cố định. Upload `FormData` có thêm quy tắc mã hóa tham chiếu của React; chưa xác minh request upload và không thể suy ra rằng gửi JSON thông thường sẽ tương đương.

## Đối chiếu với source hiện tại

- `backend/locket/frames/catalog.py` đã có bộ đọc catalog từ dữ liệu hydration Next.js. Chạy bộ đọc này trên HTML vừa tải cho đúng **53 khung widget**, thuộc bốn nhóm: `Cyber / Game`, `Dễ Thương`, `Lễ Hội`, `Sang Trọng`. Phép kiểm tra này chỉ đọc dữ liệu, không nhập database hoặc tải ảnh mới.
- `scripts/import_locket_frames.py` đã có chế độ xem trước và chế độ nhập riêng. Ví dụ nguồn ảnh công khai: `https://heylocket.xyz/uploads/frames/frame_killua_zoldyck.png`.
- `backend/locket/frames/routes.py` phục vụ `/api/frames` và nhận `/api/frame-requests`; `frontend/src/features/locketFrames/api.ts` đang gọi các route nội bộ này. Luồng hiện tại lưu yêu cầu cho admin xử lý, chưa gọi `applyPublicFrameAction` của HeyLocket.
- `docs/superpowers/plans/2026-12-10-locket-frame-requests.md` ghi rõ thiết kế xử lý khung thủ công. Cần chốt chức năng muốn bổ sung trước khi chuyển luồng này sang gọi dịch vụ bên ngoài.
- Dự án đã có `/api/locket/lookup` riêng. Nếu tích hợp lookup của HeyLocket, cần một adapter trong backend với đường dẫn nội bộ rõ ràng để tránh nhầm hai hợp đồng.

Nếu triển khai tiếp, frontend nên gọi Flask của mình; adapter Flask sẽ gọi nguồn ngoài, chuyển phản hồi thành JSON nội bộ và xử lý timeout/lỗi nghiệp vụ. Không dùng thẳng `frontend/src/api/client.ts` với URL bên ngoài vì client hiện tự gắn access token và CSRF token của website mình.

## Giới hạn cần tính khi tích hợp

- ID action và tên bundle gắn với bản triển khai, có thể thay đổi khi HeyLocket cập nhật. Những ID ở đây là snapshot ngày khảo sát; không phải API key.
- Chưa xác minh các điều kiện Gold, gói dịch vụ, hồ sơ DNS hoặc quan hệ tài khoản mà backend yêu cầu để một thao tác áp dụng thành công. Các phép kiểm tra đầu vào rỗng chỉ chứng minh đường gọi đang tồn tại và phản hồi.
- JavaScript trình duyệt chỉ cho thấy giao diện gọi backend. Không thấy mã backend cấp quyền, khóa nhà cung cấp hoặc thông tin đủ để chạy toàn bộ dịch vụ độc lập.
- `/filter-ai` tại thời điểm khảo sát chuyển hướng bằng Next.js tới `/#pricing`; chưa tìm thấy endpoint tạo ảnh AI trực tiếp trong phạm vi các trang và bundle đã đọc.
- Mọi thay đổi trong lần khảo sát này chỉ là tài liệu; chưa nối các API ngoài vào luồng mua hàng hoặc xử lý khung.

## Nguồn bằng chứng công khai

- [Trang chủ](https://heylocket.xyz/)
- [Trang khung widget](https://heylocket.xyz/tuy-chinh?tab=frames)
- [Bundle widget và giao diện](https://heylocket.xyz/_next/static/chunks/3ndksq3f272sj.js)
- [Bundle caption và photobooth](https://heylocket.xyz/_next/static/chunks/3p5i2xil5ex_v.js)
- [Bundle mua Gold](https://heylocket.xyz/_next/static/chunks/0fsf_3s-9u-sq.js)
- [Bundle cài lại DNS](https://heylocket.xyz/_next/static/chunks/19matcag46wuh.js)
- [Bundle trợ lý công khai](https://heylocket.xyz/_next/static/chunks/0p39bxx5mex83.js)

Bản HTML, bundle và phản hồi kiểm tra được giữ ngoài source tại `C:\Users\Admin\AppData\Local\Temp\opencode\heylocket-api-inspection` để đối chiếu. Build ID quan sát được: `gjnPSF4O2oxwNzYES8oev`.
