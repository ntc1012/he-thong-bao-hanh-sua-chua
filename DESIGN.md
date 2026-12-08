---
name: "Trạm sửa chữa"
description: "Giao diện tiếp nhận, bảo hành và sửa chữa thiết bị"
colors:
  primary: "#205ace"
  primary-hover: "#1849aa"
  primary-active: "#123c91"
  navy: "#152b48"
  nav-active: "#2458a8"
  nav-hover: "#203d61"
  nav-text: "#c9d6e8"
  canvas: "#f2f5fa"
  surface: "#fff"
  text: "#203049"
  muted: "#627086"
  line: "#dce3ec"
  input-line: "#ccd7e5"
  focus: "#2863d5"
  selected: "#eef4ff"
  received-text: "#355c94"
  received-bg: "#edf3ff"
  diagnosing-text: "#5360a4"
  diagnosing-bg: "#f0f0fc"
  quoted-text: "#91590d"
  quoted-bg: "#fff3dc"
  approved-text: "#276d50"
  approved-bg: "#e9f7ee"
  repairing-text: "#2257a8"
  repairing-bg: "#eaf2ff"
  done-text: "#21694e"
  done-bg: "#e6f6ef"
  delivered-text: "#586a7d"
  delivered-bg: "#edf2f6"
  rejected-text: "#9a463b"
  rejected-bg: "#fff0ed"
typography:
  display:
    fontFamily: "Inter, Arial, sans-serif"
    fontSize: "46px"
    fontWeight: 600
    lineHeight: 1.2
    letterSpacing: "-0.035em"
  headline:
    fontFamily: "Inter, Arial, sans-serif"
    fontSize: "30px"
    fontWeight: 650
    lineHeight: 1.25
    letterSpacing: "-0.035em"
  title:
    fontFamily: "Inter, Arial, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    letterSpacing: "-0.2px"
  body:
    fontFamily: "Inter, Arial, sans-serif"
    fontSize: "14px"
    fontWeight: 400
    lineHeight: 1.55
  label:
    fontFamily: "Inter, Arial, sans-serif"
    fontSize: "12px"
    fontWeight: 500
rounded:
  status: "6px"
  control: "8px"
  panel: "12px"
spacing:
  icon-gap: "8px"
  field-gap: "7px"
  control-x: "16px"
  form-gap: "18px"
  panel-inset: "25px"
components:
  button-primary:
    backgroundColor: "{colors.primary}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  button-primary-hover:
    backgroundColor: "{colors.primary-hover}"
  button-primary-active:
    backgroundColor: "{colors.primary-active}"
  button-quiet:
    backgroundColor: "{colors.surface}"
    textColor: "#40536d"
    rounded: "{rounded.control}"
    padding: "10px 16px"
  input:
    backgroundColor: "{colors.surface}"
    textColor: "#253951"
    typography: "{typography.body}"
    rounded: "{rounded.control}"
    padding: "10px 12px"
  nav-active:
    backgroundColor: "{colors.nav-active}"
    textColor: "{colors.surface}"
    rounded: "{rounded.control}"
    padding: "11px 13px"
  status-quoted:
    backgroundColor: "{colors.quoted-bg}"
    textColor: "{colors.quoted-text}"
    typography: "{typography.label}"
    rounded: "{rounded.status}"
    padding: "6px 9px"
  panel:
    backgroundColor: "{colors.surface}"
    rounded: "{rounded.panel}"
    padding: "25px"
  metric-selected:
    backgroundColor: "{colors.selected}"
    rounded: "{rounded.control}"
    padding: "17px 18px"
---

# Design System: Trạm sửa chữa

## Overview

**Creative North Star: "Hồ sơ kiểm tra thiết bị"**

Giao diện làm việc của trung tâm bảo hành và sửa chữa: thanh điều hướng navy, bề mặt trắng, hành động xanh và trạng thái chờ duyệt màu hổ phách. Thông tin thiết bị, serial, khách hàng và trạng thái được phân cấp để đọc nhanh trong hàng đợi công việc.

Tên định hướng và cách mô tả ở đây là phán đoán triển khai từ đề tài và mã đang chạy. Nguồn thực thi là `frontend/src/style.css`, sau đó `frontend/src/theme.css`; stylesheet sau ghi đè stylesheet trước. Mức xác minh của tài liệu là đối chiếu mã nguồn.

**Key Characteristics:**

- Điều hướng navy tách khỏi vùng dữ liệu sáng.
- Bề mặt phân chia bằng đường viền, ít chiều sâu.
- Inter và chữ số thẳng hàng cho dữ liệu nghiệp vụ.
- Trạng thái kết hợp nhãn tiếng Việt, biểu tượng Lucide và màu.

## Colors

### Primary

Xanh dịch vụ (`primary`) dành cho hành động chính, nhận diện và bước tiến trình hiện tại. Các token hover và active thể hiện phản hồi khi tương tác. Navy (`navy`) giữ vai trò nền điều hướng và phần giới thiệu đăng nhập; mục điều hướng đang chọn dùng `nav-active`.

### Secondary

Hổ phách (`quoted-*`) đánh dấu chờ duyệt báo giá. Xanh lá (`approved-*`, `done-*`) thể hiện đã duyệt hoặc chờ trả máy. Tím dịu (`diagnosing-*`) phân biệt chẩn đoán, xanh (`received-*`, `repairing-*`) phân biệt tiếp nhận và đang sửa. Xám (`delivered-*`) dành cho đã trả máy; đỏ đất (`rejected-*`) dành cho từ chối hoặc hủy.

### Neutral

Nền lạnh (`canvas`) đỡ các bề mặt trắng (`surface`). Chữ chính (`text`), chữ bổ trợ (`muted`), đường phân cách (`line`) và viền trường (`input-line`) tạo thứ bậc. Nền xanh nhạt (`selected`) biểu thị lựa chọn đang hoạt động.

**The Status Label Rule.** Luôn giữ nhãn trạng thái và biểu tượng cùng màu; màu không thay thế ý nghĩa văn bản.

## Typography

Inter, Arial, sans-serif dùng xuyên suốt. Body giữ nhịp đọc (14px, 1.55); dữ liệu bảng và nút thường dùng chữ (13px). Tiêu đề trang theo `headline`, tiêu đề panel theo `title`; `display` dành cho phần giới thiệu đăng nhập, không dùng làm tiêu đề bảng.

Chữ số dùng `tabular-nums`; serial kế thừa Inter với khoảng chữ (0.025em). Không có font mono riêng. Mã khai báo tiêu đề (650), nhưng chỉ tải các tệp Inter (400/500/600/700), nên đây không phải cam kết đã có font weight 650 riêng. Trên điện thoại, tiêu đề trang giảm (26px), trường nhập tăng (16px).

## Layout

Thanh điều hướng desktop rộng (245px), topbar cao (70px). Nội dung có trần rộng (1600px), padding mặc định (33px 36px 48px). Panel dùng inset theo token, biểu mẫu có khoảng dọc theo `form-gap`.

Các ngưỡng thực thi là (1150px), (900px), (640px). Sidebar giảm lần lượt (215px), (195px), rồi chuyển lên đầu trang ở ngưỡng cuối với điều hướng hai cột. Tóm tắt trạng thái chuyển từ bốn sang hai cột ở (900px). Điện thoại dùng padding nội dung (25px 16px 35px), panel (20px 16px).

Bảng phiếu chuyển thành bản ghi xếp lớp ở (640px), giữ thông tin thiết bị, trạng thái, nhãn khách/ngày và liên kết mở phiếu toàn chiều rộng. Các bảng quản trị vẫn dùng vùng cuộn khi cần. Tiến trình sửa chữa chuyển từ hàng ngang sang lưới bốn cột trên điện thoại. Đăng nhập dùng hai vùng (48%/52%) trên desktop và một cột trên điện thoại.

## Elevation & Depth

Panel và thẻ dùng bề mặt trắng cùng viền mảnh (1px); chiều sâu đến từ tương phản nền. Focus trường nhập dùng outline (2px) cách viền (1px), các nút/liên kết dùng outline (3px) cách (3px). Theme tắt bóng focus và bóng mốc timeline có trong nền cũ.

## Shapes

Bo nhẹ theo công năng: trạng thái theo `status`, điều khiển theo `control`, panel theo `panel`. Marker tiến trình tròn (29px). Ngoại lệ có chủ đích: tab container (10px), biểu tượng thương hiệu (11px), thẻ tra cứu công khai (14px).

## Components

- **Buttons:** nút chính xanh, nút phụ trắng có viền; cao tối thiểu (44px), chữ (13px/600), khoảng icon theo token. Hover đổi nền/viền, không dịch chuyển. Chuyển màu (0.18s). Disabled giảm opacity (0.55). Nút đăng nhập cao tối thiểu (47px).
- **Inputs / Fields:** nhãn liên kết bằng id, khoảng nhãn theo `field-gap`; trường cao tối thiểu (46px), nền trắng, viền mảnh, focus xanh rõ. Textarea có thể kéo cao. Thông báo lỗi/success có nền và viền riêng, đi cùng văn bản phản hồi.
- **Navigation:** nền navy, icon cùng nhãn, mục hiện tại dùng nền xanh và viền sáng; hover dùng navy sáng hơn. Thứ tự điều hướng phụ thuộc vai trò.
- **Status:** chip bo nhẹ, icon (14px), nhãn (12px/500); điện thoại giảm nhãn (11px) và padding (5px 7px). Mỗi trạng thái giữ cặp màu riêng ở frontmatter.
- **Panel:** nền trắng, viền `line`, tiêu đề (16px/600), vùng tiêu đề cách nội dung (22px). Dùng cho thông tin, biểu mẫu và bảng.
- **Status summary:** số lớn (28px/600), nhãn (13px), mô tả (11px). Các ô là nút lọc hàng đợi; lựa chọn được đánh dấu bằng nền và viền xanh nhạt.
- **Repair journey:** mốc đã xảy ra lấy từ lịch sử; hiện tại có `aria-current="step"`, mốc hoàn tất có dấu kiểm. Chỉ các mốc đã ghi trong lịch sử được đánh dấu hoàn tất. Trường hợp từ chối/hủy theo nhánh dữ liệu thực tế.
- **Icons:** Lucide dạng nét, thường (14–22px), có nhãn văn bản đi cùng. Icon trang trí được ẩn khỏi công nghệ hỗ trợ.

