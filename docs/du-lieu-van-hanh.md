# Dữ liệu vận hành tự tạo

Bộ dữ liệu trong `data/operational-sample.json` mô tả tình huống sửa chữa thực tế bằng hồ sơ tự tạo. Các tên, thông tin liên hệ, serial, giá và chính sách là dữ liệu mẫu; không phải danh sách khách thật hay công bố chính sách của nhà sản xuất.

Đã loại bỏ bản ghi do smoke/E2E tạo, gồm khách và thiết bị có tên kiểm thử, tài khoản có hậu tố UUID, phiếu, lịch sử, báo giá, thông báo và linh kiện phụ thuộc. Các bản ghi không nhận diện chắc chắn là kiểm thử được giữ lại. Phiếu #48, khách Nguyễn Cường, thiết bị Asus, tài khoản `tcuong1012`, `admin` và `reception` được giữ nguyên. Phân công của phiếu #48 chuyển từ tài khoản kỹ thuật kiểm thử sang `kt.nguyenminh`.

## Bộ dữ liệu mới

- 3 kỹ thuật viên `kt.nguyenminh`, `kt.tranquanghuy`, `kt.lehoangnam`.
- 6 tài khoản khách hàng đã liên kết đúng hồ sơ; tên đăng nhập nằm trong bộ dữ liệu JSON.
- 6 hồ sơ khách hàng, 8 thiết bị, 8 linh kiện và 8 chính sách bảo hành minh họa của trung tâm.
- 8 phiếu bổ sung với các trạng thái tiếp nhận, chẩn đoán, chờ duyệt, đang sửa, chờ trả, đã trả, từ chối và hủy.

Các phiếu được tạo và chuyển trạng thái qua API bằng đúng vai trò. Báo giá dùng giá snapshot và quyết định của tài khoản khách. Phiếu đã duyệt trừ tồn kho theo giao dịch hiện có. Không ghi trực tiếp trạng thái giả vào DB.

## Tài khoản và sao lưu

Mật khẩu mới tạo ngẫu nhiên và lưu trong `.local-data/accounts.json`. Đây là file riêng trên máy, được loại khỏi Git. Mật khẩu admin và lễ tân không đổi. Tài khoản do người dùng tự tạo không bị đổi mật khẩu hoặc liên kết tự động.

Các bản sao lưu JSON của cả 8 DB nằm trong `.local-data/backup-*.json`, bao gồm dữ liệu trước khi dọn. File `.local-data/cleanup-plan.json` lưu chính xác các ID đã xử lý. Không xóa volume hoặc đánh lại số phiếu. Backup chứa thông tin xác thực đã băm, chỉ lưu nội bộ.

## Công cụ và kiểm tra

- `node --env-file=.env scripts/refresh-data.mjs --inspect` sao lưu và xem dữ liệu hiện tại.
- `node scripts/refresh-data.mjs --plan <backup.json>` xem phạm vi dọn, không thay DB.
- `--apply` chỉ thực hiện một lần, sao lưu khi các dịch vụ ghi đã dừng và khởi động lại sau khi xử lý.
- `node --env-file=.env scripts/refresh-data.mjs --seed` tạo bộ dữ liệu từ các mốc lưu trong `.local-data/operational-data.json`; không xóa mốc này rồi chạy lại trên dữ liệu đang dùng.
- `node scripts/refresh-data.mjs --verify` đối chiếu phiếu giữ lại, quan hệ giữa các dịch vụ, tổng báo giá, tồn kho và trạng thái dự kiến. Kiểm tra tồn kho/trạng thái dự kiến dành cho lúc khởi tạo; sau khi người dùng tiếp tục xử lý phiếu, các giá trị này có thể thay đổi hợp lệ.
- `node --env-file=.env scripts/verify-operational-ui.mjs` kiểm tra đọc qua trình duyệt, không tạo hồ sơ kiểm thử.

Smoke và E2E ghi dữ liệu hiện yêu cầu đặt rõ `ALLOW_TEST_DATA=1` và chỉ nên chạy trong môi trường kiểm thử riêng. Không chạy lại chúng trên bộ dữ liệu vận hành này.
