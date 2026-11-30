# 0004. Head và header dùng chung qua `partials/` và `sync-shell`, kết quả được commit

Status: Accepted

## Context
Mỗi trang là một file `.html` ở gốc và cần cùng `<head>` và header (nav, widget đăng nhập). Chép tay thì lệch nhau. Dựng header bằng JS lúc chạy thì header xuất hiện muộn, gây nháy (FOUC), và các đoạn script đặt theme và trạng thái đăng nhập trước lần vẽ đầu phải nằm sẵn trong HTML.

## Decision
Nguồn duy nhất nằm ở `partials/head.html` và `partials/header.html`. `scripts/sync-shell.mjs` (`npm run shell`) chép chúng vào vùng `<!-- shell:… -->` của từng trang; `npm run shell:check` kiểm tra không lệch. HTML sinh ra được commit nguyên văn, không phải runtime renderer.

## Consequences
- Trang tĩnh, thấy header và theme đúng ngay lần vẽ đầu; không phụ thuộc JS để hiện khung trang.
- Sửa head/header chỉ ở `partials/`, rồi chạy `npm run shell`; sửa tay vùng shell sẽ bị ghi đè và bị `shell:check` bắt.
- Trang mới phải có cặp marker shell (thuộc tính `active="page"` đánh dấu tab đang chọn).
- Diff của một thay đổi header chạm mọi trang HTML; đó là chủ ý.
