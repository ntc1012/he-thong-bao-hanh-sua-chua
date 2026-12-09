# Hệ thống tiếp nhận bảo hành và sửa chữa thiết bị

Ứng dụng quản lý quy trình tiếp nhận → chẩn đoán → báo giá → sửa chữa → trả máy, dành cho quản lý, lễ tân, kỹ thuật viên và khách hàng. Xây dựng bằng React, Node.js, MySQL và Docker Compose.

## Tính năng hiện có

- Quản lý hồ sơ khách hàng, thiết bị theo serial và lịch sử sửa chữa; tiếp nhận lại từ hồ sơ cũ.
- Tạo phiếu, kiểm tra bảo hành, phân công hoặc đổi kỹ thuật viên kèm lý do và lịch sử.
- Kỹ thuật viên ghi chẩn đoán, thời gian dự kiến, tiến độ và soạn báo giá nháp với tồn kho hiển thị khi chọn linh kiện.
- Lễ tân/quản lý phát hành báo giá gồm linh kiện, công, phí, giảm giá, thuế và hạn phản hồi. Lưu nhiều phiên bản, giữ nguyên bản đã duyệt và hỗ trợ báo giá bổ sung.
- Khách hàng xem phiếu của mình, duyệt hoặc từ chối báo giá. Tra cứu trạng thái công khai bằng mã phiếu.
- Trừ kho khi khách duyệt; hủy phiếu đủ điều kiện kèm lý do và hoàn kho đúng một lần. Yêu cầu báo giá, phân công và hủy được tự tiếp tục sau mất kết nối.
- Quản lý kho theo SKU: nhập/xuất, kiểm kê có lý do, giá bán/giá vốn, ngừng bán, nhà cung cấp, cảnh báo tồn thấp và lịch sử biến động.
- Hoàn tất sửa chữa, xác nhận trả máy và xem lịch sử, thông báo trong hệ thống.

## Cài và chạy

Cần Windows PowerShell và Docker Desktop đang chạy. Không cần cài Node.js. Nếu repo còn riêng tư, chủ repo cần cấp quyền GitHub cho người tải.

Clone repo bằng Git:

```powershell
git clone https://github.com/ntc1012/he-thong-bao-hanh-sua-chua.git
cd he-thong-bao-hanh-sua-chua
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

Hoặc tải ZIP, giải nén rồi chạy lệnh `setup.ps1` ở trên trong thư mục chứa file đó.

Lệnh tự tạo `.env` với mật khẩu ngẫu nhiên, dựng dịch vụ và nạp dữ liệu mẫu tự tạo vào DB trống. Chạy lại giữ nguyên cấu hình và dữ liệu đang dùng.

Mở **http://localhost:5173**. Tra cứu bằng mã phiếu tại http://localhost:5173/#/track.

## Tài khoản đăng nhập

| Vai trò | Tên đăng nhập | Mật khẩu |
| --- | --- | --- |
| Quản lý | `admin` | `ADMIN_PASSWORD` trong `.env` |
| Lễ tân | `reception` | `RECEPTION_PASSWORD` trong `.env` |
| Kỹ thuật viên / khách mẫu | Xem `.local-data/accounts.json` | Trong cùng file |

Quản lý có thể tạo tài khoản, đổi vai trò, khóa/mở, đặt lại mật khẩu, thu hồi phiên và liên kết hồ sơ khách. Tài khoản được tạo hoặc reset bởi quản lý phải đổi mật khẩu trước khi làm việc; mọi người có thể tự đổi tại **Tài khoản của tôi**. Khách tự đăng ký cũng cần được liên kết trước khi xem phiếu. `.env` và `.local-data/accounts.json` lưu mật khẩu khởi tạo; sau khi đổi, dùng mật khẩu mới. Mật khẩu và dữ liệu riêng trên mỗi máy không được đưa lên GitHub.

## Cập nhật và dừng

Chạy trong thư mục dự án đã clone:

```powershell
git pull origin main
docker compose up --build -d --wait
```

Dừng dịch vụ, giữ dữ liệu trong volume:

```powershell
docker compose down
```

## Giới hạn hiện tại

Bản hiện tại phục vụ dùng thử trên máy local; P0 chưa hoàn tất toàn bộ. Thông báo mới hiển thị trong hệ thống và ghi log, chưa gửi email/SMS/Zalo thật. Chưa có thanh toán trực tuyến hoặc duyệt giá bằng link/OTP.
