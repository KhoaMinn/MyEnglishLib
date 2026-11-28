# AGENTS.md — MyEnglishLib

Web học từ vựng Cambridge A1/A2 (tiếng Việt). HTML/CSS/JS thuần (ES modules, không build step), Firebase Hosting + Firestore.

## UI: đọc style guide trước

**Trước khi thiết kế, thêm hoặc sửa bất kỳ giao diện nào** — trang mới, component, CSS, markup trong template JS, màu, theme — đọc toàn bộ [`docs/ui-style-guide.md`](docs/ui-style-guide.md) và làm theo nó. Công việc UI chỉ xong khi qua hết checklist §8 của file đó.

- Lỗi UI hay gặp nhất là **viền lồng viền**: giữ giao diện phẳng, mỗi khối chỉ một tầng khung (quy tắc "một lớp viền", §4.4 của style guide).
- Style guide mô tả code đang chạy và thắng [`style.md`](style.md) khi hai bên khác nhau (`style.md` là bản phân tích gốc Mochi IELTS, chỉ một theme xanh).
- Phát hiện quy ước mới hoặc thay đổi token/component dùng chung → cập nhật luôn `docs/ui-style-guide.md` trong cùng thay đổi.

## Cấu trúc

- Mỗi trang là một file `.html` ở gốc, nạp script trang từ `js/pages/`.
- `js/core/` (auth, firebase, storage, sync), `js/engines/` (logic bài tập), `js/components/` (navbar, theme, modal, custom-select), `js/utils/`.
- `css/style.css` (token, theme, header, nút) · `css/components.css` (component dùng chung) · CSS riêng theo trang.
- Head + header dùng chung nằm ở `partials/`; sửa ở đó rồi chạy `npm run shell` (không sửa tay vùng `<!-- shell:… -->` trong trang). Không dùng `?v=` cho script/CSS/import.
- `npm test` chạy toàn bộ test Node (`tests/`); `npm run check:data` kiểm tra file từ vựng.
