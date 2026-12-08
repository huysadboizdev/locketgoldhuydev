import type { SeasonDesign, SeasonId } from './types';

export const SEASON_DESIGNS: Record<SeasonId, SeasonDesign> = {
  national_day: { name: 'Quốc Khánh', eyebrow: 'RẠNG RỠ VIỆT NAM · 02.09', headline: 'Lưu khoảnh khắc,\nthêm tự hào.', message: 'Gửi nhau những khoảnh khắc rực rỡ. Cùng Locket Gold lưu lại niềm vui trong từng kết nối.', greeting: 'Mừng Quốc Khánh 2/9 · Rạng rỡ những khoảnh khắc Việt Nam', motif: 'Ngôi sao & sắc cờ' },
  mid_autumn: { name: 'Trung Thu', eyebrow: 'MÙA TRĂNG ĐOÀN VIÊN', headline: 'Trăng tròn hơn\nkhi mình có nhau.', message: 'Một chiếc ảnh nhỏ, một lời nhắn thương. Giữ những khoảnh khắc đoàn viên thật gần cùng Locket Gold.', greeting: 'Trung Thu đoàn viên · Gửi nhau một mùa trăng ấm áp', motif: 'Trăng · thỏ ngọc · đèn lồng' },
  vietnam_women: { name: 'Ngày Phụ nữ Việt Nam', eyebrow: 'DÀNH ĐIỀU ĐẸP NHẤT · 20.10', headline: 'Một chút yêu thương,\ncả ngày rạng rỡ.', message: 'Trân trọng những người phụ nữ quanh mình bằng những khoảnh khắc quan tâm mỗi ngày.', greeting: 'Chúc mừng 20/10 · Gửi yêu thương đến những người phụ nữ Việt Nam', motif: 'Hoa sen & thiệp yêu thương' },
  women_day: { name: 'Quốc tế Phụ nữ', eyebrow: 'TỎA SÁNG THEO CÁCH CỦA BẠN · 08.03', headline: 'Bạn là phiên bản\nrực rỡ nhất.', message: 'Tự tin kể câu chuyện của mình bằng những khoảnh khắc đáng nhớ, theo phong cách riêng cùng Locket Gold.', greeting: 'Chúc mừng 8/3 · Tỏa sáng theo cách của bạn', motif: 'Hoa xuân & sắc tím' },
  christmas: { name: 'Giáng Sinh', eyebrow: 'MỘT MÙA KẾT NỐI ẤM ÁP', headline: 'Gói chút yêu thương,\ngửi mùa Giáng Sinh.', message: 'Những khoảnh khắc nhỏ làm mùa lễ thêm ấm. Kết nối với người bạn thương theo cách của riêng mình cùng Locket Gold.', greeting: 'Giáng Sinh an lành · Gửi nhau những khoảnh khắc ấm áp', motif: 'Dây đèn · tuyết · quà nhỏ' },
  halloween: { name: 'Halloween', eyebrow: 'ĐÊM HỘI NHỮNG ĐIỀU DỄ THƯƠNG', headline: 'Một chút tinh nghịch,\nthật nhiều niềm vui.', message: 'Biến những khoảnh khắc thường ngày thành câu chuyện thú vị. Cùng Locket Gold lưu lại một mùa Halloween đáng nhớ.', greeting: 'Happy Halloween · Tinh nghịch một chút, đáng yêu thật nhiều', motif: 'Bí ngô & những người bạn nhỏ' },
  tet: { name: 'Tết Nguyên Đán', eyebrow: 'KHAI XUÂN · KẾT NỐI YÊU THƯƠNG', headline: 'Năm mới thêm gần,\nkhoảnh khắc thêm vui.', message: 'Gửi một lời chúc, lưu một nụ cười. Mang những kết nối thân thương cùng bạn bước sang năm mới.', greeting: 'Chúc mừng năm mới · Bình an, rạng rỡ và luôn bên nhau', motif: 'Hoa mai · hoa đào · sắc xuân' },
};

export function isSeasonId(value: unknown): value is SeasonId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(SEASON_DESIGNS, value);
}
