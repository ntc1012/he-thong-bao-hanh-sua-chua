const messages = {
  PART_ARCHIVED:
    "Linh kiện đã ngừng bán. Hãy chọn linh kiện khác cho báo giá mới.",
  SKU_EXISTS: "Mã SKU đã tồn tại. Hãy dùng mã khác hoặc mở linh kiện đang có.",
  INVALID_SKU: "Mã SKU chỉ gồm chữ, số, dấu chấm, gạch ngang hoặc gạch dưới.",
  STALE_PART: "Linh kiện vừa được cập nhật. Hãy tải lại kho trước khi lưu.",
  STALE_STOCK:
    "Kho vừa có biến động mới. Hãy tải lại kho, kiểm tra số tồn rồi kiểm kê lại.",
  STALE_SUPPLIER:
    "Nhà cung cấp vừa được cập nhật. Hãy tải lại kho trước khi lưu.",
  SUPPLIER_ARCHIVED:
    "Nhà cung cấp đã ngừng hợp tác. Hãy chọn nhà cung cấp khác.",
  SUPPLIER_NOT_FOUND: "Không tìm thấy nhà cung cấp. Hãy tải lại kho.",
  OPERATION_CONFLICT:
    "Yêu cầu này đã được ghi nhận với nội dung khác. Hãy tải lại kho để kiểm tra.",
  OPERATION_ID_REQUIRED:
    "Yêu cầu chưa có mã thao tác hợp lệ. Hãy tải lại trang.",
  STOCK_LIMIT: "Số tồn vượt giới hạn cho phép. Vui lòng kiểm tra số lượng.",
  ACCOUNT_DISABLED: "Tài khoản đã bị khóa. Vui lòng liên hệ quản lý.",
  PASSWORD_CHANGE_REQUIRED: "Bạn cần đổi mật khẩu tạm thời trước khi tiếp tục.",
  CURRENT_PASSWORD_INCORRECT: "Mật khẩu hiện tại chưa đúng. Vui lòng nhập lại.",
  PASSWORD_UNCHANGED: "Mật khẩu mới phải khác mật khẩu hiện tại.",
  LAST_ADMIN_REQUIRED: "Phải giữ ít nhất một tài khoản quản lý đang hoạt động.",
  DRAFT_ALREADY_EXISTS: "Phiếu đã có bản nháp. Hãy mở bản nháp để chỉnh sửa.",
  QUOTE_NOT_DRAFT: "Chỉ có thể sửa bản nháp. Hãy tạo phiên bản mới.",
  STALE_DRAFT:
    "Bản nháp vừa được người khác sửa. Hãy tải lại phiếu trước khi lưu.",
  STALE_QUOTE:
    "Báo giá đang áp dụng đã thay đổi. Hãy tải lại và kiểm tra bản nháp.",
  QUOTE_EXPIRED:
    "Báo giá đã hết hạn. Vui lòng liên hệ lễ tân để phát hành phiên bản mới.",
  INVALID_EXPIRY: "Hạn phản hồi phải nằm trong tương lai, tối đa một năm.",
  INVALID_MONEY:
    "Kiểm tra số tiền: dùng số đồng nguyên và giảm giá không vượt tổng chi phí.",
  TICKET_BUSY: "Phiếu đang được cập nhật. Vui lòng chờ rồi thử lại.",
  CANCEL_REASON_REQUIRED: "Vui lòng nhập lý do hủy phiếu.",
  REASSIGN_REASON_REQUIRED: "Vui lòng nhập lý do đổi kỹ thuật viên.",
  QUOTE_CANCELLED: "Phiếu đang hủy hoặc đã hủy. Báo giá không còn hiệu lực.",
  INVALID_CREDENTIALS: "Tên đăng nhập hoặc mật khẩu chưa đúng.",
  INVALID_TOKEN: "Phiên đăng nhập đã hết hạn. Vui lòng đăng nhập lại.",
  FORBIDDEN: "Bạn chưa được cấp quyền thực hiện thao tác này.",
  INSUFFICIENT_STOCK: "Kho chưa đủ linh kiện. Vui lòng liên hệ lễ tân.",
  INVALID_TRANSITION: "Trạng thái phiếu đã thay đổi. Hãy tải lại phiếu.",
  INVALID_TICKET_STATUS: "Phiếu đang ở trạng thái khác. Hãy tải lại phiếu.",
  ALREADY_EXISTS: "Thông tin này đã tồn tại. Vui lòng kiểm tra lại.",
  QUOTE_ALREADY_EXISTS: "Phiếu đã có báo giá với nội dung khác.",
  QUOTE_ALREADY_DECIDED: "Báo giá này đã có quyết định.",
  NOT_FOUND: "Chưa tìm thấy dữ liệu phù hợp.",
  INVALID_FIELDS: "Một số thông tin chưa hợp lệ. Vui lòng kiểm tra lại.",
  INVALID_CREDENTIAL_FORMAT:
    "Tên đăng nhập gồm 3–80 ký tự chữ, số, dấu gạch. Mật khẩu từ 8–128 ký tự.",
};
export async function api(
  path,
  {
    method = "GET",
    body,
    token = sessionStorage.getItem("repair.token"),
    signal,
  } = {},
) {
  let response;
  try {
    response = await fetch("/api" + path, {
      method,
      signal,
      headers: {
        "content-type": "application/json",
        ...(token ? { authorization: "Bearer " + token } : {}),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch (error) {
    if (error.name === "AbortError") throw error;
    throw new Error("Chưa kết nối được hệ thống. Vui lòng thử lại.");
  }
  const data = response.status === 204 ? null : await response.json();
  if (!response.ok) {
    if (
      response.status === 401 &&
      token &&
      token === sessionStorage.getItem("repair.token")
    )
      window.dispatchEvent(new Event("repair-session-expired"));
    const error = new Error(
      messages[data?.error] ||
        (response.status === 403
          ? "Bạn chưa được cấp quyền xem dữ liệu này."
          : response.status === 404
            ? "Chưa có dữ liệu."
            : response.status === 409
              ? "Dữ liệu đã tồn tại hoặc trạng thái vừa thay đổi."
              : response.status === 400 || response.status === 422
                ? "Vui lòng kiểm tra lại thông tin đã nhập."
                : "Hệ thống đang bận. Vui lòng thử lại."),
    );
    error.status = response.status;
    throw error;
  }
  return data;
}
