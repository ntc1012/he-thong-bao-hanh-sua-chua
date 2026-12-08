# Nâng cấp chiều sâu nghiệp vụ

Hệ thống đã chạy được luồng bốn vai trò nhưng còn thiên về demo. Đợt này hoàn thiện hồ sơ vận hành để lễ tân sử dụng lại dữ liệu qua nhiều lần sửa chữa, giữ React, REST Gateway và các service hiện có.

## Phạm vi đợt hồ sơ khách hàng

- Danh bạ có tìm theo tên, điện thoại, email, địa chỉ, tên thiết bị, hãng hoặc serial; phân trang 15 hồ sơ.
- Hồ sơ hiển thị thông tin liên hệ, thiết bị, số lần tiếp nhận, phiếu chưa đóng và lịch sử sửa chữa theo thiết bị.
- Tạo và chỉnh sửa khách hàng; đăng ký và chỉnh sửa thiết bị qua API đã có. Thiết bị giữ nguyên chủ hồ sơ khi sửa.
- Kiểm tra bảo hành tại thiết bị; tiếp nhận lại điền sẵn khách và máy. API vẫn xác thực quan hệ sở hữu.
- Chỉ lễ tân và quản lý truy cập danh bạ. Không thay đổi quyền xem của khách hàng và kỹ thuật viên.

Tiêu chí kiểm tra là thông tin lưu được sau khi tải lại, lỗi trùng serial giữ nguyên biểu mẫu để sửa, lịch sử không lẫn khách khác, tiếp nhận lại đúng thiết bị và sử dụng được ở chiều rộng 390px.

## Các phần cần triển khai tiếp

Các mục dưới đây là đề xuất, chưa phải chức năng đã có.

1. Kho linh kiện có nhập bổ sung, lịch sử biến động, chỉnh đơn giá và cảnh báo hết hàng dựa trên tồn thật.
2. Báo giá gồm công sửa và linh kiện, phiên bản sửa đổi và quyết định duyệt từng phiên bản; giữ giao dịch kho và chống trừ lặp.
3. Tiếp nhận có phụ kiện bàn giao, ngoại quan, ảnh và ngày hẹn; trả máy có biên bản và kết quả kiểm tra.
4. Điều phối có hàng chờ chưa phân công, hạn xử lý và khối lượng theo kỹ thuật viên từ dữ liệu thật.

Chưa đưa thanh toán trực tuyến, ứng dụng mobile riêng hoặc phân tích nâng cao vào phạm vi đề tài. Dữ liệu danh bạ hiện được tải qua các API danh sách rồi lọc ở trình duyệt; khi vận hành với dữ liệu lớn cần truy vấn và phân trang từ server.
