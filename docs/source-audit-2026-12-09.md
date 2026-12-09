# Rà source ngày 09/12/2026

## Kết quả

Xác nhận và sửa 2 nhóm lỗi mức medium trong `backend/locket/user_auth.py`. Không xác nhận thêm lỗi critical/high trong phạm vi đã đọc. Đây không phải kết luận mọi file của repository đều không còn lỗi.

| Vị trí | Lỗi đã tái hiện | Cách sửa | Trạng thái |
| --- | --- | --- | --- |
| `user_auth.py:112`, các route register/login/google | Body JSON dạng mảng/số/chuỗi hoặc credential/password sai kiểu gây AttributeError/TypeError và HTTP 500. | Kiểm tra body là object và các trường credential là chuỗi/null trước normalize, hash hoặc gọi Google; trả JSON 400, không tạo user hay phiên. | Đã sửa và có regression tests |
| `user_auth.py:91` | CSRF trong JSON dạng mảng gây `.get()` lỗi; token Unicode gây `compare_digest` lỗi, kể cả surrogate không hợp lệ khi encode UTF-8. Ảnh hưởng helper dùng chung ở các route thay đổi trạng thái. | Đọc JSON an toàn, chỉ lấy token từ object; từ chối token sai kiểu hoặc không phải ASCII rồi so sánh constant-time. Token không hợp lệ trả 403, không bỏ qua CSRF. | Đã sửa và có regression tests |

Ban đầu regression tests tái hiện 17 lỗi; sau đó bổ sung trường hợp surrogate và xác nhận riêng lỗi này trước khi sửa. Cuối cùng 22 ca input/CSRF mới đều qua. Test khẳng định input sai không tạo tài khoản và không gọi Google.

## Phạm vi review

Dùng `ocr delegate preview/rule` để xác định file/rule, đọc source và thực hiện review trực tiếp trong phiên; OCR không gọi LLM bên ngoài.

Coverage của danh sách source thay đổi có thể review: `total_files=13`, `reviewed_files=13`, `skipped_files=0`, `coverage_rate=100%`.

| File | Trạng thái review |
| --- | --- |
| `backend/locket/user_auth.py` | Reviewed; sửa 2 nhóm lỗi nêu trên |
| `frontend/src/features/purchaseGuide/GuideCompanion.tsx` | Reviewed |
| `frontend/src/index.css` | Reviewed |
| `frontend/src/pages/DashboardPage.tsx` | Reviewed |
| `frontend/src/pages/dashboard/PlanCatalog.tsx` | Reviewed |
| `frontend/src/pages/dashboard/PlanDetailsModal.tsx` | Reviewed |
| `frontend/src/features/proCatalog/AppIcon.tsx` | Reviewed |
| `frontend/src/features/proCatalog/ProBenefits.tsx` | Reviewed |
| `frontend/src/features/proCatalog/ProPlanCard.tsx` | Reviewed |
| `frontend/src/features/proCatalog/benefits.ts` | Reviewed |
| `frontend/src/features/proCatalog/proCatalog.css` | Reviewed |
| `frontend/src/pages/dashboard/planDetails.css` | Reviewed |
| `scripts/pro_catalog_check.cjs` | Reviewed |

Các test/docs bị OCR loại khỏi danh sách source vẫn được đọc khi xác minh. Ngoài diff, đọc chọn lọc Google verifier, token/session, checkout review, SePay settlement, payment dispatch, keyshop routes/service, coupon quote, order history và login notice. Đây là rà theo luồng trọng yếu, không phải census toàn bộ source.

## Xác minh cuối

- Backend: **43/43 module pytest chạy trong tiến trình riêng, 901 tests đạt**, gồm test auth mới. `PYTHONPATH` gồm backend và backend/tests để các fixture chung import được. Không dùng unittest để thu thập các test dạng hàm pytest.
- Frontend: **403 tests đạt**, TypeScript/Vite production build đạt. Vẫn còn cảnh báo kích thước chunk main khoảng 584 kB đã có trước; chưa đổi cách chia bundle trong đợt sửa này.
- `git diff --check` đạt.
- Log backend: `C:/Users/Admin/AppData/Local/Temp/locket-final-audit-5p4ffg1s/results.json`.
- Kết quả frontend: `C:/Users/Admin/AppData/Local/Temp/source-audit-frontend.json`.
- Các kiểm thử dùng database tạm và fixture; không mua/kích hoạt thật, không gửi Telegram thật, không đổi `.env` hoặc dữ liệu sản phẩm/đơn thật.

Bản sửa ở source local, chưa commit/push và chưa triển khai VPS. Backend đang chạy phải được khởi động lại khi áp dụng source mới.
