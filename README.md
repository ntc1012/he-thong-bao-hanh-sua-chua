# Hệ thống tiếp nhận bảo hành và sửa chữa thiết bị

Mở Docker Desktop, tải repo và chạy PowerShell tại thư mục dự án:

```powershell
powershell -ExecutionPolicy Bypass -File .\setup.ps1
```

Lệnh tự tạo `.env` nếu chưa có, dựng dịch vụ và nạp dữ liệu mẫu vào DB trống. Chạy lại giữ nguyên cấu hình, mật khẩu và dữ liệu đã dùng. Mở http://localhost:5173; mật khẩu admin/reception ở `.env`, tài khoản nhân viên/khách mẫu ở `.local-data/accounts.json`. Không cần cài Node.js trên máy người thử.

## Giao diện sử dụng

Sau khi Docker Compose chạy, mở http://localhost:5173. React gọi API qua cùng địa chỉ, Nginx chuyển tiếp đến Gateway. Bản build chứa font Inter cục bộ, hỗ trợ tiếng Việt. Giao diện thích ứng với điện thoại và máy tính bảng.

Lễ tân và quản lý mở mục **Khách hàng & thiết bị** để tra cứu theo liên hệ hoặc serial. Trong hồ sơ có chỉnh sửa thông tin, đăng ký thiết bị, kiểm tra bảo hành, lịch sử sửa chữa theo máy và tiếp nhận lại với khách, thiết bị đã chọn sẵn. Danh bạ phân trang 15 hồ sơ. Chi tiết phạm vi và các bước nâng cấp tiếp theo nằm trong [kế hoạch nâng cấp nghiệp vụ](docs/nang-cap-nghiep-vu.md).

- Lễ tân đăng nhập bằng `reception`, mật khẩu lấy từ `RECEPTION_PASSWORD` trong `.env`. Dùng màn hình Tiếp nhận thiết bị để lưu khách hàng, đăng ký thiết bị, kiểm tra bảo hành và tạo phiếu. Chi tiết phiếu cho phép phân công, phát hành báo giá, hủy phiếu đủ điều kiện và xác nhận trả máy.
- Quản lý đăng nhập bằng `admin`, mật khẩu lấy từ `ADMIN_PASSWORD`. Trang Quản lý hệ thống cho phép tạo người dùng, liên kết tài khoản khách với hồ sơ, thêm linh kiện và thiết lập chính sách bảo hành.
- Kỹ thuật viên đăng nhập bằng tài khoản do quản lý tạo. Màn hình Phiếu được giao cho phép chẩn đoán, ghi tiến độ và cập nhật công việc theo trạng thái.
- Khách hàng đăng ký tài khoản và nhờ quản lý liên kết hồ sơ. Sau khi đăng nhập, khách xem phiếu, chẩn đoán, lịch sử và duyệt hoặc từ chối báo giá.
- Tra cứu công khai bằng mã phiếu tại http://localhost:5173/#/track. Kết quả công khai hiển thị mã và trạng thái.

Phiên đăng nhập lưu trong `sessionStorage` của từng tab. Tải lại trang khôi phục phiên còn hiệu lực. Khi token hết hạn, giao diện chuyển về đăng nhập. Thông báo giao dịch đang chờ được cập nhật bằng nút Tải lại phiếu.

Để phát triển giao diện, chạy `npm ci` và `npm run dev` trong thư mục `frontend`. Vite chuyển tiếp API đến Gateway tại cổng 8080. `npm run build` tạo bản build. Bộ smoke/E2E ghi dữ liệu chỉ được chạy trong môi trường kiểm thử riêng và yêu cầu đặt rõ `ALLOW_TEST_DATA=1`. Không chạy trên bộ dữ liệu vận hành đang dùng. Trình duyệt kiểm thử cần Chromium qua `npx playwright install chromium`.

Bộ dữ liệu tự tạo sát nghiệp vụ đã thay dữ liệu kiểm thử cũ. Tài khoản kỹ thuật viên có tên `kt.nguyenminh`, `kt.tranquanghuy`, `kt.lehoangnam`; mật khẩu riêng trên máy nằm trong `.local-data/accounts.json`. Xem [dữ liệu vận hành](docs/du-lieu-van-hanh.md) để biết hồ sơ được giữ lại, sao lưu và cách xác minh không tạo thêm dữ liệu kiểm thử.

Đợt P0 đầu tiên bổ sung hủy phiếu đang chờ duyệt/đã duyệt/đang sửa kèm lý do và hoàn kho đúng một lần; phân công lại khi đang xử lý có lý do và lịch sử. Khi dịch vụ phụ thuộc tạm ngừng, yêu cầu được lưu và tự tiếp tục, giao diện hiển thị trạng thái chờ. Báo giá chưa phản hồi quá `QUOTE_RESPONSE_DAYS` ngày (mặc định 7) được kiểm tra và tự hủy; quyết định đã lưu của khách được bảo toàn. Xem [phạm vi, kiểm thử và các đợt P0 tiếp theo](docs/p0-2026-12-09.md).

Mốc tuần 1 dựng đường gọi Gateway → Customer Service → MySQL. API kiểm tra kết nối dùng truy vấn `SELECT 1` trên `customer_db`. Chỉ Gateway mở cổng ra máy chủ.

## Chạy bằng Docker Compose

Từ thư mục chứa README, chạy trong PowerShell với Docker Compose v2.

```powershell
Copy-Item .env.example .env
docker compose up --build -d --wait
Invoke-RestMethod http://localhost:8080/api/customers/health
```

Sao chép tệp môi trường ở lần chạy đầu. Mật khẩu mẫu dùng cho demo cục bộ. Phản hồi mong đợi là HTTP 200 với `{"service":"customer","status":"ready"}`. HTTP 503 cho biết Customer Service hoặc DB chưa sẵn sàng. Xem log bằng `docker compose logs customer-service mysql`. Dừng bằng `docker compose down`. Dữ liệu MySQL nằm trong volume.

## Kiểm thử Gateway

```powershell
node --test gateway/server.test.js
```

Bài kiểm thử dùng HTTP server mô phỏng Customer Service. Lệnh Compose ở trên kiểm tra tích hợp với MySQL thật.

Thiết kế nghiệp vụ và hợp đồng dự kiến cho tuần tiếp theo nằm trong [thiết kế tuần 1](docs/thiet-ke.md).

## Mốc tuần 2

Gateway phục vụ API tại http://localhost:8080/api. Lễ tân đăng nhập bằng POST /auth/login với username là reception và password lấy từ RECEPTION_PASSWORD trong .env. Dùng token trả về trong header Authorization theo dạng Bearer <token>. Auth cấp JWT có hạn một giờ. Đăng ký công khai tạo tài khoản CUSTOMER. Lễ tân được quản lý khách hàng và thiết bị qua /customers và /devices. DELETE lưu trữ hồ sơ để giữ lịch sử.

Sau khi Compose khởi động, chạy `node --env-file=.env smoke.mjs` từ thư mục dự án. Bài thử tạo một tài khoản khách riêng mỗi lần chạy và lưu trữ hai hồ sơ thử sau khi kiểm tra.

## Mốc tuần 3

GET /api/warranty/check?serial=... kiểm tra bảo hành theo hãng và ngày mua, ghi lịch sử kiểm tra. POST /api/warranty/policies nhận brand và months, yêu cầu ADMIN. Ngày hết hạn tính theo tháng, giới hạn về ngày cuối tháng và còn hiệu lực hết ngày đó theo Asia/Bangkok. Thiếu chính sách cho kết quả NO_POLICY và is_warranty=false.

POST /api/tickets nhận customer_id, device_id, issue. Ticket gọi Device, Customer và Warranty qua HTTP trước khi lưu phiếu. Phiếu và lịch sử được lưu cùng giao dịch. GET /api/tickets, /api/tickets/:id, /api/tickets/:id/history yêu cầu lễ tân hoặc quản lý. GET /api/tickets/track/:code công khai chỉ trả mã, trạng thái và thời điểm tiếp nhận.

PATCH /api/tickets/:id/status nhận status và note tùy chọn. Tuần 3 hỗ trợ hủy phiếu trước khi duyệt và giao máy đã hoàn tất hoặc bị từ chối. Các bước chẩn đoán, báo giá và sửa chữa được tích hợp cùng service phụ trách ở tuần 4. Notification còn chờ tuần 4 theo kế hoạch ban đầu.

Chạy kiểm thử bằng node --env-file=.env smoke.mjs. Bài thử giữ lại phiếu đã hủy để kiểm tra lịch sử.

## Quản lý và kỹ thuật viên

Tài khoản quản lý khởi tạo là `admin`, dùng mật khẩu `ADMIN_PASSWORD` trong `.env`. Mật khẩu được đọc khi tạo tài khoản lần đầu. `POST /api/auth/users` cho phép ADMIN tạo người dùng với `username`, `password`, `role`. `GET /api/auth/users` liệt kê người dùng cho ADMIN. Mật khẩu và dữ liệu băm được giữ trong Auth. `GET /api/auth/technicians` cho lễ tân và quản lý chọn kỹ thuật viên.

Lễ tân hoặc quản lý gọi `POST /api/assignments` với `ticket_id`, `technician_id` khi phiếu đang RECEIVED hoặc DIAGNOSING. Kỹ thuật viên xem danh sách được giao bằng `GET /api/technicians/:id/tickets`. Kỹ thuật viên được giao dùng `PATCH /api/tickets/:id/status` chuyển RECEIVED sang DIAGNOSING. `POST /api/diagnoses` nhận `ticket_id`, `content`, `est_days`. `POST /api/progress` nhận `ticket_id`, `note`. `GET /api/technician-tickets/:id` trả chẩn đoán và ghi chú tiến độ. Quyền xem phiếu, ghi chẩn đoán và cập nhật trạng thái được đối chiếu với phân công qua HTTP.

Kỹ thuật viên được giao cũng có thể chuyển APPROVED sang REPAIRING rồi DONE. Lễ tân giao máy bằng cách chuyển DONE sang DELIVERED. Bước tạo báo giá, duyệt giá và thông báo còn chờ tích hợp để nối đầy đủ chuỗi trạng thái.

Chạy `node --env-file=.env smoke.mjs` sau khi Compose sẵn sàng. Bài kiểm thử tạo hai tài khoản kỹ thuật viên, chính sách bảo hành và một phiếu chẩn đoán để kiểm tra phân quyền. Các dữ liệu này được giữ lại trong DB phục vụ kiểm tra thủ công.

## Báo giá, tồn kho và thông báo

ADMIN liên kết tài khoản CUSTOMER với hồ sơ khách bằng POST /api/customer-accounts, nhận user_id và customer_id. Mỗi tài khoản liên kết một hồ sơ. Khách đăng nhập xem các phiếu của mình qua GET /api/tickets và chi tiết theo ID.

ADMIN tạo linh kiện bằng POST /api/parts với name, price, stock. Giá tính theo đồng Việt Nam, dùng số nguyên. GET /api/parts trả danh sách cho nhân viên. Lễ tân hoặc quản lý tạo báo giá bằng POST /api/quotes với ticket_id và items, mỗi dòng gồm part_id, qty. Parts lấy đơn giá từ DB và tính tổng. Bản demo tính linh kiện trong bảo hành là 0 đồng và vẫn yêu cầu khách duyệt. Mỗi phiếu có một báo giá, tối đa 50 loại linh kiện. GET /api/quotes?ticketId=... và GET /api/quotes/:id trả báo giá cho người có quyền xem phiếu.

Khách duyệt hoặc từ chối bằng PATCH /api/quotes/:id/approve hoặc /reject. Khi duyệt, trạng thái báo giá và trừ kho được ghi cùng giao dịch. Thiếu kho trả 409 và hoàn tác toàn bộ. Yêu cầu duyệt lặp trả quyết định đã lưu. Quyết định được lưu trước khi đồng bộ trạng thái Ticket qua HTTP. Nếu Ticket tạm ngừng, gọi lại cùng endpoint để hoàn tất đồng bộ. Gửi lại POST /api/quotes với cùng ticket_id và items cũng có thể hoàn tất bước phát hành bị gián đoạn.

Phiếu đã QUOTED được xử lý qua quyết định báo giá. Lễ tân hủy phiếu ở RECEIVED hoặc DIAGNOSING. Quy tắc này tránh hủy cùng lúc khách duyệt và trừ kho. Kỹ thuật viên được giao bắt đầu sửa từ APPROVED, hoàn tất ở DONE rồi lễ tân xác nhận DELIVERED. Khách từ chối báo giá cũng được trả máy qua REJECTED sang DELIVERED.

Notification dùng kênh log. Ticket ghi sự kiện thông báo cùng giao dịch lịch sử rồi tự gửi lại mỗi 2 giây. Notification chống trùng bằng event_id. GET /api/notifications?ticketId=... chỉ trả thông báo khi người gọi có quyền xem phiếu. SERVICE_KEY trong .env xác thực các lệnh nội bộ giữa service, Gateway chỉ chuyển tiếp các header được cho phép.

Bộ tích hợp dùng một lệnh node --env-file=.env smoke.mjs, bao gồm toàn bộ các mốc và luồng trả máy. Kiểm tra Gateway độc lập bằng node --test gateway/server.test.js. Bộ smoke giữ lại dữ liệu thử và tài khoản thử trong DB.
