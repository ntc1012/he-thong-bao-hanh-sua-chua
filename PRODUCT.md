# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Lễ tân tiếp nhận thiết bị, lập phiếu, phân công kỹ thuật viên, phát hành báo giá và trả máy. Kỹ thuật viên xử lý phiếu được giao, ghi chẩn đoán và tiến độ. Quản lý tạo tài khoản, liên kết hồ sơ khách, quản lý linh kiện và chính sách bảo hành. Khách hàng theo dõi phiếu của mình, duyệt hoặc từ chối báo giá. Người có mã phiếu có thể tra cứu trạng thái công khai.

## Product Purpose

Hệ thống tiếp nhận bảo hành và sửa chữa thiết bị phục vụ Đề tài 17 của môn Lập trình hướng dịch vụ. Kết quả cần đạt là hoàn tất luồng tiếp nhận, kiểm tra bảo hành, chẩn đoán, báo giá, khách duyệt, sửa chữa và trả máy qua giao diện.

## Operating Context

Thông tin công việc được quản lý theo phiếu, serial thiết bị, khách hàng, người phụ trách và trạng thái. Có dữ liệu tồn kho, giá linh kiện, chính sách bảo hành và lịch sử chuyển trạng thái. Phân quyền được kiểm tra bằng API. Giao diện đang chạy tại http://localhost:5173 qua Docker Compose.

Lễ tân và quản lý có danh bạ khách hàng tìm theo liên hệ hoặc thiết bị. Hồ sơ tập hợp thiết bị và lịch sử sửa chữa, cho phép cập nhật liên hệ, chỉnh thiết bị, kiểm tra bảo hành và tiếp nhận lại từ dữ liệu đã lưu.

Lễ tân và quản lý được phân công lại phiếu đang xử lý, lưu lý do và lịch sử bàn giao. Hủy phiếu trước bước hoàn tất cần lý do và hoàn lại linh kiện đã trừ đúng một lần. Yêu cầu phân công/hủy được lưu để tiếp tục sau mất kết nối; giao diện tự cập nhật trong thời gian chờ. Báo giá không phản hồi quá hạn mặc định 7 ngày được kiểm tra để tự hủy, đồng thời giữ quyết định khách đã lưu khi đồng bộ bị lỗi.

## Capabilities and Constraints

Quản lý kho theo SKU, nhà cung cấp, giá bán và giá vốn tham chiếu; nhập/xuất/kiểm kê lưu người thao tác, lý do và tồn trước/sau. Tồn thấp có ngưỡng cấu hình. Ngừng bán chặn báo giá mới; báo giá đã phát hành giữ nguyên giá. Giá nhập lưu theo từng biến động, không tự đổi giá vốn danh mục.

React và Vite gọi REST API qua Gateway. Backend gồm các service Node.js với DB MySQL riêng. Token có hạn một giờ và phiên giao diện được lưu trong sessionStorage. Báo giá được duyệt bởi khách sở hữu phiếu, trừ kho trong giao dịch và chống trừ lặp. Notification hiện dùng kênh log với cơ chế gửi lại. Mỗi phiếu lưu nhiều phiên bản báo giá và báo giá bổ sung; bản đã duyệt được giữ nguyên, kỹ thuật viên soạn nháp và lễ tân hoặc quản lý phát hành; linh kiện trong bảo hành được tính 0 đồng.

Giao diện dùng tiếng Việt và hỗ trợ bốn vai trò. Thanh toán trực tuyến, ứng dụng mobile riêng và báo cáo phân tích nâng cao nằm ngoài phạm vi đề tài. Chủ đề được yêu cầu ở lượt hiện tại chưa mô tả thêm, mặc định suy ra từ đề tài là trung tâm bảo hành và sửa chữa thiết bị, đang chờ người dùng bổ sung nếu cần.

## Evidence on Hand

Kế hoạch Đề tài 17 đã được người dùng cung cấp. README.md mô tả API hiện có. frontend/src chứa giao diện React. smoke.mjs kiểm tra tích hợp backend. frontend/tests/workflow.spec.js kiểm tra đăng nhập, phân quyền và luồng nghiệp vụ bốn vai trò. Ảnh kiểm thử nằm trong frontend/test-results.

## Product Principles

- Hiển thị hành động theo vai trò và trạng thái phiếu.
- Dùng dữ liệu API để quyết định số liệu, tồn kho và quyền sở hữu.
- Giữ lịch sử thay đổi, phản hồi lỗi và khả năng thử lại.
- Cho phép khách tra cứu công khai bằng mã phiếu với thông tin giới hạn.
