# 0001. Không build step: ES modules chạy nguyên bản

Status: Accepted

## Context
Site là HTML/CSS/JS tĩnh trên Firebase Hosting, một người duy trì. Bundler, transpiler hay framework thêm bước build, cấu hình và phụ thuộc phải bảo trì mà không mang lại gì cho quy mô này.

## Decision
Trình duyệt tải thẳng file `.js` dạng ES module (`"type": "module"` trong `package.json`); `public` của Hosting là gốc repo (`firebase.json`). `package.json` chỉ có script chạy thử, test, kiểm tra dữ liệu và deploy, không có `build`. Chạy thử bằng `npm start` (`scripts/serve.mjs`), vì `file://` không nạp được ES modules.

## Consequences
- Sửa file rồi tải lại trang là thấy ngay; deploy là sao chép file.
- Không có tree-shaking hay minify: giữ module nhỏ và không kéo thư viện lớn vào.
- Module trong `js/core/**` phải import được trong Node thuần để test (xem 0005); code cần DOM/CDN nằm ngoài lớp đó.
- Muốn dùng TypeScript, JSX hay npm package ở client thì phải mở lại quyết định này, vì mọi trang đang giả định không có bước build.
