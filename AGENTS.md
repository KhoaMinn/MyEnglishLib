# AGENTS.md — MyEnglishLib

Web học từ vựng Cambridge A1/A2 (tiếng Việt). HTML/CSS/JS thuần (ES modules, không build step), Firebase Hosting + Firestore.

## UI: đọc style guide trước

**Trước khi thiết kế, thêm hoặc sửa bất kỳ giao diện nào** — trang mới, component, CSS, markup trong template JS, màu, theme — đọc toàn bộ [`docs/ui-style-guide.md`](docs/ui-style-guide.md) và làm theo nó. Công việc UI chỉ xong khi qua hết checklist §8 của file đó.

- Lỗi UI hay gặp nhất là **viền lồng viền**: giữ giao diện phẳng, mỗi khối chỉ một tầng khung (quy tắc "một lớp viền", §4.4 của style guide).
- Style guide mô tả code đang chạy và thắng [`docs/mochi-style-goc.md`](docs/mochi-style-goc.md) khi hai bên khác nhau (đó là bản phân tích gốc Mochi IELTS, chỉ một theme xanh).
- Phát hiện quy ước mới hoặc thay đổi token/component dùng chung → cập nhật luôn `docs/ui-style-guide.md` trong cùng thay đổi.

## Cấu trúc

- Mỗi trang là một file `.html` ở gốc, nạp script trang từ `js/pages/`.
- `js/core/` (auth, firebase, storage, sync), `js/engines/` (logic bài tập), `js/components/` (navbar, theme, modal, custom-select), `js/utils/`.
- `css/style.css` (token, theme, header, nút) · `css/components.css` (component dùng chung) · CSS riêng theo trang.
- Head + header dùng chung nằm ở `partials/`; sửa ở đó rồi chạy `npm run shell` (không sửa tay vùng `<!-- shell:… -->` trong trang). Không dùng `?v=` cho script/CSS/import.
- Dữ liệu: `vocabulary_cambridge_a1_a2.json` (nguồn thật, app đọc file này) · `js/data/roadmap-data.js` (chặng). Bản đọc cho người: `docs/vocabulary-a1-a2.md`.
- Tài liệu khác trong `docs/` (kế hoạch cải thiện, bản Mochi gốc).

## Lệnh

- `npm start` — chạy thử ở http://127.0.0.1:5173 (mở `file://` trực tiếp không chạy vì ES modules).
- `npm test` — toàn bộ test Node (`tests/`) · `npm run check:data` — kiểm tra file từ vựng · `npm run shell` / `shell:check` — đồng bộ / kiểm tra partials.
- `npm run deploy` — deploy Hosting + Firestore rules (cần Firebase CLI đăng nhập).
- Link cũ `quiz.html`, `fill-blank.html`, `scramble.html` được chuyển hướng sang `test.html?type=…` bằng `redirects` trong `firebase.json`.
