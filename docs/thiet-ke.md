# Thiết kế tuần 1

Mục tiêu là theo dõi một thiết bị từ tiếp nhận, kiểm tra bảo hành, chẩn đoán, duyệt báo giá, sửa chữa đến trả máy. Phạm vi gồm khách hàng, lễ tân, kỹ thuật viên và quản lý. Thanh toán trực tuyến, ứng dụng di động và báo cáo nâng cao nằm ngoài phạm vi.

## Kiến trúc đích

React gọi Gateway qua HTTP. Gateway xác thực JWT rồi chuyển request đến service phụ trách. Mỗi service nghiệp vụ quản lý một DB và trao đổi dữ liệu qua HTTP. Gateway không cần DB. Đường kiểm tra kết nối ở tuần 1 dùng API riêng, chỉ trả trạng thái.

| Service | Cổng | API nghiệp vụ dự kiến |
|---|---:|---|
| Gateway | 8080 | Tiền tố công khai /api |
| Auth | 3001 | POST /auth/login, POST /auth/register, GET /auth/me |
| Customer | 3002 | GET, POST /customers và GET, PUT, DELETE /customers/:id |
| Device | 3003 | GET, POST /devices, GET /devices/:id và /devices/serial/:serial |
| Warranty | 3004 | GET /warranty/check?serial=..., GET, POST /warranty/policies |
| Ticket | 3005 | GET, POST /tickets, GET /tickets/:id, PATCH /tickets/:id/status, GET /tickets/:id/history và /tickets/track/:code |
| Technician | 3006 | POST /assignments, /diagnoses, /progress và GET /technicians/:id/tickets |
| Parts | 3007 | GET, POST /parts, POST /quotes, PATCH /quotes/:id/approve hoặc /reject |
| Notification | 3008 | POST /notifications, GET /notifications?ticketId=... |

## Quan hệ dữ liệu chính

Sơ đồ mô tả quan hệ logic. ID giữa hai service được đối chiếu qua API.

```mermaid
erDiagram
    USER o|--o| CUSTOMER : identifies
    CUSTOMER ||--o{ DEVICE : owns
    DEVICE ||--o{ WARRANTY_CHECK : receives
    DEVICE ||--o{ TICKET : concerns
    CUSTOMER ||--o{ TICKET : opens
    TICKET ||--|{ TICKET_HISTORY : records
    TICKET ||--o{ ASSIGNMENT : has
    USER ||--o{ ASSIGNMENT : performs
    TICKET ||--o{ DIAGNOSIS : receives
    TICKET ||--o{ PROGRESS_LOG : records
    TICKET ||--o{ QUOTE : has
    QUOTE ||--o{ QUOTE_ITEM : contains
    PART ||--o{ QUOTE_ITEM : prices
    TICKET ||--o{ NOTIFICATION : triggers
```

## Hợp đồng tạo phiếu dự kiến

Lễ tân gửi `POST /api/tickets` với JWT và `{"customer_id":12,"device_id":8,"issue":"Máy không lên nguồn"}`. Ticket lấy thiết bị qua Device, kiểm tra chủ sở hữu, dùng serial để hỏi Warranty rồi lưu phiếu và dòng lịch sử đầu tiên trong cùng giao dịch. HTTP 201 trả `{"id":31,"code":"BH-7KY5Q9","status":"RECEIVED","is_warranty":true}`.

Thiết bị không tồn tại trả 404. Sai chủ thiết bị trả 422. Device hoặc Warranty tạm ngừng trả 503 trước khi tạo phiếu. Hết bảo hành vẫn cho tiếp nhận và báo giá tính phí. Sau khi lưu phiếu, lỗi gửi thông báo cần được ghi lại để gửi lại, tránh báo tạo phiếu thất bại. Tuần 3 dùng Notification ghi log để kiểm tra luồng.

## Quy tắc đề xuất cho bản demo

- Customer lưu user_id duy nhất khi liên kết tài khoản. Khách đăng nhập chỉ xem và duyệt báo giá thuộc phiếu của mình. Tra cứu công khai bằng mã ngẫu nhiên chỉ hiện trạng thái và thời điểm cập nhật.
- Ticket quản lý trạng thái phiếu. Kỹ thuật viên được giao chuyển RECEIVED sang DIAGNOSING. Khi phát hành báo giá, chuyển sang QUOTED. Khách duyệt hoặc từ chối để chuyển sang APPROVED hoặc REJECTED. Kỹ thuật viên chuyển APPROVED sang REPAIRING rồi DONE. Lễ tân xác nhận DELIVERED. Lễ tân có thể hủy trước khi duyệt. Lưu người thực hiện và thời điểm cho từng lần chuyển.
- Parts quản lý báo giá và số lượng tồn. Bản demo giữ bước duyệt cho cả báo giá 0 đồng. Khi duyệt, kiểm tra và trừ kho cùng giao dịch với cập nhật báo giá. Thiếu kho trả 409. Lặp lại yêu cầu đã duyệt chỉ đồng bộ trạng thái Ticket còn thiếu.
- Mốc kế tiếp là đăng nhập qua Gateway, tạo khách và đăng ký thiết bị cho khách đó.
