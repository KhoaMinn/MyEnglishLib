# AGENTS.md — MyEnglishLib

Web học từ vựng Cambridge A1/A2 (tiếng Việt). HTML/CSS/JS thuần (ES modules, không build step), Firebase Hosting + Firestore.

## UI: đọc style guide trước

**Trước khi thiết kế, thêm hoặc sửa bất kỳ giao diện nào** — trang mới, component, CSS, markup trong template JS, màu, theme — đọc toàn bộ [`docs/ui-style-guide.md`](docs/ui-style-guide.md) và làm theo nó. Công việc UI chỉ xong khi qua hết checklist §8 của file đó.

- Lỗi UI hay gặp nhất là **viền lồng viền**: giữ giao diện phẳng, mỗi khối chỉ một tầng khung (quy tắc "một lớp viền", §4.4 của style guide).
- **Không dùng viền/outline để nhấn mạnh** khối không tương tác (phím tắt, đoạn trích, badge): muốn nổi thì đổi chữ/icon sang màu chủ đạo hoặc in đậm; mặc định không nền: nhóm điều khiển, banner, ghi chú, dòng kết quả, số liệu là chữ trần; nền tint chỉ cho nhãn/tag nhỏ và hàng xen kẽ (§4.4).
- **Icon trần (không nền tròn/ô nền) và chữ ngắn** (một ý mỗi ghi chú, không lặp thông tin): xem §1 của style guide.
- **Hoạt ảnh và Hạt** theo §4.3 của style guide (token lò xo, Hạt chỉ cho thành tích, tắt được bằng công tắc "Chuyển Động Mượt": CSS dùng `html.motion-off`, JS dùng `motionOff()`).
- **Không tự hardcode khối giao diện mà màn khác cũng có. Tìm mẫu chung trước, chưa có mẫu thì hỏi chủ repo trước khi làm.** Bảng xếp hạng, màn kết quả, danh sách từ sai, modal, menu, công tắc… đều phải dùng mẫu chung trong `js/components/` (danh mục ở §6 của style guide). Không chép markup/CSS của màn khác rồi đổi tiền tố. Không có mẫu phù hợp thì dừng lại hỏi ý kiến trước khi tạo mẫu chung mới hoặc mở rộng mẫu cũ, và chỉ bắt đầu khi được đồng ý.
- **Đổi bố cục một màn hoặc component có sẵn → vẽ mockup (artifact HTML riêng tư) cho chủ repo duyệt trước khi sửa code.** Sửa nhỏ theo yêu cầu rõ ràng thì làm thẳng.
- Style guide mô tả code đang chạy và thắng [`docs/mochi-style-goc.md`](docs/mochi-style-goc.md) khi hai bên khác nhau (đó là bản phân tích gốc Mochi IELTS, chỉ một theme xanh).
- Phát hiện quy ước mới hoặc thay đổi token/component dùng chung → cập nhật luôn `docs/ui-style-guide.md` trong cùng thay đổi.

## Cấu trúc

- Mỗi trang là một file `.html` ở gốc, nạp script trang từ `js/pages/`.
- `js/core/` (auth, firebase, storage, sync), `js/engines/` (logic bài tập), `js/components/` (theme, modal, custom-select), `js/utils/`.
- `css/style.css` (token, theme, header, nút) · `css/components.css` (component dùng chung) · CSS riêng theo trang.
- Head + header dùng chung nằm ở `partials/`; sửa ở đó rồi chạy `npm run shell` (không sửa tay vùng `<!-- shell:… -->` trong trang). Không dùng `?v=` cho script/CSS/import.
- Dữ liệu: `vocabulary_cambridge_a1_a2.json` (nguồn thật, app đọc file này) · `js/data/roadmap-data.js` (chặng). Bản đọc cho người: `docs/vocabulary-a1-a2.md`.
- Tài liệu khác trong `docs/` (kế hoạch cải thiện, bản Mochi gốc).

## Lệnh

- `npm start` — chạy thử ở http://127.0.0.1:5173 (mở `file://` trực tiếp không chạy vì ES modules).
- `npm test` — toàn bộ test Node (`tests/`) · `npm run check:data` — kiểm tra file từ vựng · `npm run shell` / `shell:check` — đồng bộ / kiểm tra partials.
- `npm run deploy` — deploy Hosting + Firestore rules (cần Firebase CLI đăng nhập).
- Link cũ `quiz.html`, `fill-blank.html`, `scramble.html` được chuyển hướng sang `test.html?type=…` bằng `redirects` trong `firebase.json`.

## Quy tắc làm việc

Đặt tên theo [`GLOSSARY.md`](GLOSSARY.md). Quyết định kiến trúc đã chốt nằm ở [`docs/adr/`](docs/adr/README.md): đọc ADR liên quan trước khi đảo ngược.

- **Logic mới = module thuần trong `js/core/**` kèm test Node ở `tests/`.** Module phải import được trong Node thuần (không `window`, `localStorage`, import CDN), vì test chạy không có trình duyệt.
- **Engine và page chỉ vẽ và gọi module.** Engine bài luyện không import `storage`/`auth`: nhận `recorder` (mặc định `storageRecorder`) để test thay được. `flashcard.js` và `word-rain.js` còn import `storage` (nợ cũ): không thêm chỗ mới.
- **Dùng lại, không viết lại.** Lọc theo chặng → `js/core/practice/stages.js`; lọc theo trạng thái từ → `filterByStatus` trong `js/core/progress/word-progress.js`; dựng câu hỏi → `js/core/session/*-questions.js`; màn kết quả → `js/components/result-screen.js` (bài luyện) / `js/components/game-result.js` (mini-game); bảng xếp hạng mini-game → `mountScoreBoard` trong `js/components/score-board.js`; menu popup → `js/components/dropdowns.js`; modal/toast → `js/components/notification-modal.js`.
- **Từ vựng: không đổi `id`, `word`, thứ tự, số lượng** trong `vocabulary_cambridge_a1_a2.json`: tiến độ đã lưu và `wordRange` của chặng dựa vào id. Chạy `npm run check:data` sau mỗi lần sửa. Đổi số từ (hiện 880) thì sửa cùng lúc cap `learnedCount` trong `firestore.rules` và `LEADERBOARD_LIMITS` trong `js/core/leaderboard-rank.js`.
- **`firestore.rules` và code giữ khớp nhau** (`SNAPSHOT_KEYS` trong `js/core/sync/merge.js`, `buildLeaderboardPayload`); `tests/firestore-rules.test.js` canh giữ. Đổi rules thì deploy cùng bản Hosting, vì client cũ và rules mới lệch nhau sẽ bị từ chối ghi.
- **Nhiều session cùng sửa repo.** Đọc lại file ngay trước khi sửa; sửa đúng chỗ cần sửa, không format lại file không phải của mình; commit chỉ file của mình bằng `git add <đường dẫn>`, không `git add -A`.
- **Không tự làm việc ngoài repo:** không merge, deploy, force-push, xoá file untracked nếu chưa được yêu cầu. Chỉ báo xong khi `npm test` và `npm run shell:check` đều qua.
- **Chạy thử UI:** `npm start` (không dùng `file://`); kiểm tra bằng trình duyệt headless qua skill `verify-in-browser`. Deploy qua skill `deploy`. Thêm dạng bài luyện mới qua skill `add-practice-mode`.
- **Chữ trên UI** là tiếng Việt, nhãn nút Hoa Đầu Mỗi Chữ ([`docs/ui-style-guide.md`](docs/ui-style-guide.md) §1).
