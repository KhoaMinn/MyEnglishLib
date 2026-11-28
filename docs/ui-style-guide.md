# MyEnglishLib — UI Style Guide

Quy chuẩn giao diện **đang chạy thật** trong code (audit ngày 2026-11-28 từ `css/*.css`, 9 trang HTML và `js/components/`). Đọc trước khi thêm trang, component hoặc sửa giao diện.

**Thứ tự ưu tiên khi có mâu thuẫn:** code hiện tại trong `css/` > tài liệu này > [`mochi-style-goc.md`](mochi-style-goc.md).
`mochi-style-goc.md` là bản phân tích gốc của Mochi IELTS (nguồn cảm hứng, chỉ một màu xanh `#4786E3`). Site đã phát triển thành hệ **đa theme**, mặc định là **Rose Đỏ** — mọi mã HEX xanh trong file đó chỉ đúng với theme `ocean`.

---

## 1. Bản sắc

- **Playful, gamified, tactile**: nút "viên thuốc" có bóng cứng ở đáy, bấm lún xuống 4px (kiểu Duolingo/Mochi).
- **Bo tròn mềm** ở mọi thứ: nút, card, input, header (bo 2 góc dưới).
- **Font duy nhất: Quicksand** (400/500/600/700), import ở `<head>` mỗi trang và trong `style.css`.
- **Icon là SVG nét** (stroke 2–2.5, `stroke-linecap="round"`, `fill="none"`, `stroke="currentColor"`) lấy từ [`js/utils/icons.js`](../js/utils/icons.js). Giao diện dùng icon SVG, không dùng emoji. Ký tự `➔` dùng được trong nhãn chiều dịch.
- **Ngôn ngữ giao diện: tiếng Việt.** Nhãn nút / tiêu đề viết **Hoa Đầu Mỗi Chữ** (`Đăng Nhập`, `Bảng Xếp Hạng`, `Bắt Đầu Học`). Tab nav tự chuyển UPPERCASE bằng CSS.

---

## 2. Theme & màu sắc

### 2.1 Quy tắc gốc

Màu thương hiệu **luôn lấy qua CSS variable**, vì người dùng đổi theme lúc chạy (`<html data-theme="...">`, lưu ở `localStorage['myenglishlib_theme']`). Một mã HEX thương hiệu viết cứng sẽ chỉ đúng ở 1/10 theme.

Tên biến giữ chữ `blue` vì lịch sử (từ bản Mochi gốc) — **`--primary-blue` nghĩa là "màu chủ đạo của theme hiện tại"**, không phải màu xanh.

| Token | Vai trò |
|---|---|
| `--primary-blue` | Màu chủ đạo: nền header, nút chính, chip/tab active, viền focus, chữ nhấn |
| `--primary-shadow-blue` | Bóng 3D đáy của nút chính, viền đáy chip active |
| `--secondary-blue` | Tiêu đề phụ, label của setup field, icon search, bóng nút phụ |
| `--action-blue` | Chữ của nút phụ (`.btn-3d-secondary`) |
| `--bg-light-blue` | Nền nhạt khi hover chip |
| `--primary-rgb` / `--primary-shadow-rgb` | Dùng trong `rgba(var(--primary-rgb), 0.08)` cho bóng mờ, overlay, focus ring |
| `--theme-subtle-bg` / `--theme-hover-bg` | Nền khối phụ (setup field, nút option) / nền khi hover |
| `--theme-chip-bg`, `--theme-pill-active`, `--theme-progress-track` | Nền chip, badge, track thanh tiến độ |
| `--theme-subtle-border` / `--theme-card-border` / `--theme-hover-border` | Viền nhạt → viền card → viền hover |
| `--theme-interactive-shadow` | Bóng 3D nhạt của nút option / chip chưa chọn |
| `--shadow-card` / `--shadow-card-hover` | Bóng mềm của card thường / khi hover |
| `--text-primary` `#0f1114` · `--text-body` `#2d3748` · `--text-muted` `#718096` | Chữ tiêu đề · chữ thân · chữ phụ |
| `--white`, `--accent-yellow` (+`-shadow`), `--accent-green` (+`-shadow`), `--accent-orange` | Màu cố định, không đổi theo theme |

Toàn bộ định nghĩa: [`css/style.css`](../css/style.css) phần `:root` và `THEME COLOR PALETTES`.

### 2.2 Danh sách theme

Khai báo trong [`js/components/theme.js`](../js/components/theme.js) (`THEMES`) và mỗi theme có một khối `[data-theme="id"]` trong `style.css` định nghĩa **đủ bộ token ở bảng trên**.

`dusty-rose` (mặc định, cũng là giá trị `:root`) · `ocean` · `chamomile` · `greenish` · `mint` (Xám Đen) · `purplish` · `peach` · `coral-pink` · `cream-sand` · `apricot-orange`.

### 2.3 Theme pastel — bẫy tương phản

4 theme `chamomile`, `coral-pink`, `cream-sand`, `apricot-orange` có màu chủ đạo **rất sáng** → chữ trắng trên `--primary-blue` không đọc được. Các theme này có khối override chữ tối riêng:

- `style.css`: ngay sau khối token của từng theme pastel (ví dụ `.btn-3d-primary` + `.chip-btn.active` dùng chung chữ tối), và phần `PASTEL LIGHT THEMES — Text contrast fix` cuối file.
- `components.css`: phần `PASTEL LIGHT THEMES — Components text contrast fix` cuối file.

**Khi tạo component mới có nền `--primary-blue` + chữ trắng (hoặc chữ màu `--primary-blue` trên nền trắng), thêm override cho cả 4 theme pastel vào đúng phần trên**, rồi tự kiểm tra bằng cách đổi sang theme `chamomile`.

### 2.4 Màu ngữ nghĩa (cố định, không theo theme)

Dùng bộ màu này cho trạng thái — giống bộ đang dùng ở notification modal:

| Trạng thái | Chữ / icon | Nền | Viền |
|---|---|---|---|
| Thành công / đúng | `#16a34a` | `#dcfce7` | `#bbf7d0` |
| Lỗi / sai | `#dc2626` | `#fee2e2` | `#fecaca` |
| Cảnh báo | `#d97706` | `#fef3c7` | `#fde68a` |
| Thông tin | `#0284c7` | `#e0f2fe` | `#bae6fd` |

- Từ "đã thuộc" (learned) dùng tông xanh lá: xem `.vocab-card.learned` trong `components.css`.
- Badge cấp độ: A1 `#e8f5e9`/`#2e7d32`, A2 `#e3f2fd`/`#1565c0` (`.badge-level.a1/.a2`).
- Đáp án đúng/sai trong bài tập trắc nghiệm: theo `.quiz-option-btn.correct/.incorrect`.
- Badge đếm số (ví dụ số từ sai trên nav): nền `#e74c3c`, chữ trắng, bo `--radius-full`.

---

## 3. Typography

| Vai trò | Size | Weight | Ví dụ class |
|---|---|---|---|
| Từ vựng lớn (quiz/flashcard) | 32–36px | 700 | `.quiz-target-word` |
| Tiêu đề section (H2 của trang) | 24px (mobile 17–18px) | 700 | `.mochi-section-header h2` |
| Logo header | 22px (mobile 19 → 17px) | 700, `letter-spacing: -0.5px` | `.header-brand h1` |
| Tiêu đề card / modal | 20–22px | 700 | `.app-notification-title` |
| Nút chính | 17px | 700 | `.btn-3d-primary` |
| Body | 16px, `line-height: 1.5` | 500 | `body` |
| Nút phụ, label, option | 15px | 700 | `.btn-3d-secondary`, `.setup-field-label` |
| Nav tab, chip, segmented | 14px | 700 | `.nav-tab-btn`, `.chip-btn`, `.status-btn` |
| Mô tả phụ, meta | 13px | 500–600 | `.setup-field-desc` |
| Badge | 11px, UPPERCASE | 700 | `.badge-level` |

- **700 là weight mặc định cho mọi thứ tương tác** (nút, tab, chip, label). 600 cho chữ phụ trong badge/meta, 500 cho body. 800 chỉ dùng cho số trong badge nhỏ.
- Chọn size từ thang trên; thang chuẩn dùng số nguyên (11/13/14/15/16/17/20/22/24/32/36).
- Label kiểu "nhãn câu hỏi" dùng `text-transform: uppercase; letter-spacing: 0.5px; color: var(--text-muted)` (`.quiz-prompt-label`).

---

## 4. Hình khối: bo góc, bóng, chuyển động

### 4.1 Bo góc — dùng token

| Token | Giá trị | Dùng cho |
|---|---|---|
| `--radius-sm` | 8px | Phần tử nhỏ bên trong (thumb, tag nhỏ) |
| `--radius-md` | 12px | Nút trong segmented control, toast, nút modal |
| `--radius-pill` | 16px | **Mặc định**: nút, card, input, chip, tab, header (2 góc dưới) |
| `--radius-round` | 24px | Container lớn: `.quiz-container`, `.practice-setup-card`, modal card |
| `--radius-full` | 9999px | Badge, hero badge, pill nhãn |
| `50%` | — | Avatar, icon button tròn, icon wrap |

### 4.2 Hiệu ứng 3D tactile (đặc trưng nhận diện)

```css
.my-button {
  border-radius: var(--radius-pill);
  box-shadow: 0 4px 0 0 var(--primary-shadow-blue);   /* hoặc var(--shadow-3d-blue) */
  transition: transform 0.1s ease, box-shadow 0.1s ease, opacity 0.2s ease;
}
.my-button:hover  { opacity: 0.92; }
.my-button:active { transform: translateY(4px); box-shadow: none; }
```

- Độ sâu bóng: **4px** cho nút/tab · **3px** cho nút đáp án và chip (`border-bottom: 3.5px`) · **2px** cho nút trong segmented control.
- `:active` luôn `translateY(<độ sâu>)` + `box-shadow: none`.
- Hover nút: giảm opacity nhẹ (0.92–0.95) hoặc đổi viền sang `--primary-blue`; giữ nguyên màu nền.
- Card đứng trực tiếp trên nền trang (không phải nút) dùng bóng mềm `--shadow-card`, hover nâng lên `translateY(-4px)` + `--shadow-card-hover` + viền `--theme-hover-border`. Card nằm bên trong container khác thì theo §4.4.
- Focus input: `border-color: var(--primary-blue); box-shadow: 0 0 0 4px rgba(var(--primary-rgb), 0.16)`.

### 4.4 Một lớp viền — giao diện phẳng (QUY TẮC CỨNG)

Lỗi hay gặp nhất khi AI sinh giao diện: **viền lồng viền** (card có viền → bên trong lại là khung có viền → bên trong nữa là ô có viền). Site này dùng **phân tầng phẳng**:

**Quy tắc:** đi từ phần tử trong cùng ngược lên `body`, **chỉ được một tầng là "khung"** — tức là có `border` bao quanh hoặc bóng card (`--shadow-card`, `box-shadow` mờ). Container đã là khung thì mọi khối bên trong là khối **phẳng**.

Tách nhóm bên trong khung bằng, theo thứ tự ưu tiên:

1. **Khoảng trắng + tiêu đề nhỏ** (gap 20–24px giữa các nhóm, tiêu đề 15–17px weight 700).
2. **Nền tint không viền**: `background: var(--theme-subtle-bg)` (hoặc nền nhạt của màu trạng thái §2.4), `border-radius: var(--radius-pill)`. Mẫu chuẩn: `.setup-field` bên trong `.practice-setup-card`.
3. **Một đường kẻ ngang** giữa hai nhóm: `border-top: 2px dashed var(--theme-subtle-border)`. Mẫu chuẩn: `.setup-footer`.

| Khối bên trong khung | Làm thế này |
|---|---|
| Ô thống kê (điểm, combo, thời gian) | Nền `--theme-subtle-bg`, không viền; hoặc chỉ số + nhãn trên nền trắng, chia cột bằng khoảng trắng |
| Section con (bảng xếp hạng, danh sách từ…) | Tiêu đề + khoảng trắng, hoặc dashed divider phía trên; không bọc thành card con |
| Hàng trong danh sách | Nền tint xen kẽ hoặc divider mảnh giữa các hàng; không viền từng hàng |
| Callout / thông báo / banner gợi ý | Nền nhạt của màu trạng thái hoặc `--theme-chip-bg`, không viền |
| Badge, nhãn, tag | Nền tint `--radius-full`, không viền |
| Chip hiển thị dữ liệu (không bấm được) | Nền tint, không viền, không bóng 3D |

**Ngoại lệ — được giữ viền bên trong khung**, vì viền ở đây báo hiệu khả năng tương tác hoặc trạng thái:

- Phần tử tương tác: input, `custom-select`, `.chip-btn`, `.quiz-option-btn`, `.btn-3d-secondary`.
- Viền trạng thái tạm thời: đúng/sai, focus, đang chọn, đang kéo thả.

**Container ngoài cùng chứa nhiều section** (màn kết quả, trang tổng quan): ưu tiên **không viền**, tách khỏi nền trang bằng `--shadow-card` (như `.practice-setup-card`), hoặc để phẳng hẳn trên nền trang và cho mỗi section là một khung riêng **đứng cạnh nhau**, không lồng nhau.

**Tự kiểm tra:** với mỗi khối mới, đếm số tổ tiên (tính cả chính nó) có `border` bao quanh hoặc bóng card. Kết quả > 1 mà khối đó không thuộc danh sách ngoại lệ → sửa theo bảng trên.

Mẫu chuẩn: màn kết quả Mưa Từ (`.wr-result-card` trong `css/word-rain.css`) — một khung duy nhất chỉ có bóng mềm; ô thống kê, banner người dẫn đầu, callout đăng nhập và chip từ bị lỡ là nền tint không viền; hai section "Bảng Xếp Hạng" và "Từ bị lỡ" tách nhau bằng dashed divider; hàng "của bạn" trong bảng xếp hạng nổi bật bằng nền `--theme-pill-active`, không bằng viền.

### 4.3 Chuyển động

- Bấm nút: 0.1s · hover/đổi màu: 0.15–0.2s · thanh tiến độ: 0.3–0.4s.
- Overlay/dropdown/toast xuất hiện: `cubic-bezier(0.16, 1, 0.3, 1)`; modal card bật vào: keyframe `popIn` (`cubic-bezier(0.175, 0.885, 0.32, 1.275)`).
- Liệt kê thuộc tính cụ thể trong `transition` (`transform`, `box-shadow`, `opacity`, `border-color`, `background-color`).
- Keyframe có sẵn, dùng lại thay vì tạo mới: `popIn`, `toastSlideIn/Out`, `slotPop`, `pulseDot`, `lbShimmer` (skeleton), `bobMascot`, `floatMascot`, `authSkeletonPulse`.

---

## 5. Layout & khung trang

### 5.1 Khung HTML chuẩn

Tạo trang mới bằng cách **copy một trang có sẵn gần nhất** (trang luyện tập → `test.html`; trang danh sách → `dictionary.html`) rồi sửa phần `<main>`. Phần dùng chung (head, header) **không copy tay** — nó nằm trong [`partials/`](../partials) và được chép vào từng trang bằng `npm run shell` ([`scripts/sync-shell.mjs`](../scripts/sync-shell.mjs)). Khung bắt buộc:

1. `<html lang="vi">`, `<title>MyEnglishLib - ...</title>`, `<meta name="description">`.
2. `<!-- shell:head --><!-- /shell:head -->` ngay sau `<meta viewport>`: font Quicksand, favicon, script đặt `data-theme` trước khi render (chống nháy màu). Nội dung ở `partials/head.html`.
3. `css/style.css` → `css/components.css` → CSS riêng của trang (nếu có). **Không thêm `?v=`** — hosting trả `Cache-Control: no-cache` (xem `firebase.json`), trình duyệt luôn kiểm tra bản mới.
4. `body > .app-shell > <!-- shell:header active="ten-trang" -->…<!-- /shell:header --> > main.main-container`. `active` là tên file HTML không đuôi; script tự thêm `active` + `aria-current="page"` cho link tương ứng.
5. Trong `main`: `.mochi-section-header > h2` làm tiêu đề trang, sau đó là nội dung.
6. Cuối body: `theme.js` (module) → `navbar.js` (defer) → `auth.js` (module) → script trang (module, trong `js/pages/`).

Chạy `npm run shell` sau khi thêm marker; `npm run shell:check` (và `npm test`) báo lỗi nếu trang nào lệch partial.

### 5.2 Điều hướng

- Tab đang active do marker `active="..."` quyết định — không gõ tay `class="active"`.
- Thêm/sửa một mục nav = sửa [`partials/header.html`](../partials/header.html) rồi `npm run shell`.
- Dropdown/menu mới (header hay trong trang) đăng ký với [`js/components/dropdowns.js`](../js/components/dropdowns.js) (`registerDropdown({ id, isOpen, close, open, root })`, `openDropdown(id)`): mở một menu tự đóng các menu khác, click ngoài và Escape được xử lý chung. Không tự viết listener "đóng menu khác".
- Mobile (≤768px): `navbar.js` tự clone `.header-nav` thành bottom nav (`.header-nav-mobile-bottom`); header thu gọn còn logo + auth, mất bo góc. Mục nav mới cần thêm icon vào map `BOTTOM_NAV_ICONS` (key là tên file HTML) trong `navbar.js`, nếu không bottom nav sẽ hiện mục đó không có icon.

### 5.3 Độ rộng & khoảng cách

- `.main-container` full width, padding `30px clamp(20px, 4vw, 60px) 60px` (mobile `16px 12px 36px`). Header dùng cùng padding ngang `clamp(20px, 4vw, 60px)`.
- Mỗi khối nội dung tự giới hạn độ rộng và `margin: 0 auto`: lưới card `max-width: 1200px`, setup card `680px`, quiz `width: 70%`, modal `440px`.
- Lưới card: `grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 20px`.
- Khoảng cách hay dùng: 6/8 (trong nhóm nhỏ), 12/16 (giữa phần tử), 20/24 (giữa khối), 32/40 (giữa section).

### 5.4 Breakpoint

- **768px** là breakpoint chính (mobile ≤768, desktop ≥769). Viết `@media (max-width: 768px)`.
- Phụ: 1060px (tablet, header xếp dọc), 480px / 440px / 380px (màn nhỏ).
- Trên mobile: nút chính/xanh lá giãn `width: 100%`, setup card bỏ nền/bóng/padding, lưới 2 cột về 1 cột.

### 5.5 Luồng trang luyện tập (quiz, scramble, fill-blank, test)

Màn **Setup** (`.practice-setup-card > .setup-grid > .setup-field` chứa `.setup-field-label`, `.setup-field-desc`, `.chip-selector > .chip-btn`, `custom-select`, slider số câu; `.setup-footer` chứa nút bắt đầu) → màn **Làm bài** (`.exercise-top-bar` + `.quiz-container`, cùng `width: 70%`) → **Kết quả/hoàn thành** (card căn giữa, có confetti). Trang luyện tập mới đi theo đúng luồng và class này.

Màn kết quả của quiz, fill-blank, scramble và luyện Sổ từ sai dùng chung [`js/components/result-screen.js`](../js/components/result-screen.js) — không tự vẽ màn kết quả riêng. Quy ước: điểm chỉ hiện một lần; danh sách từ sai phẳng (hàng nền tint xen kẽ, quá 5 hàng thì nút "Xem thêm", không thanh cuộn lồng), mỗi hàng là từ + nghĩa + lựa chọn sai của người học (`Bạn chọn` gạch ngang); đúng **1 nút chính** + tối đa **2 nút phụ** + điều hướng là **link chữ** `.rs-link`; icon/tiêu đề theo mức điểm (<50% `low`, 50–79% `mid`, ≥80% `high`; checkpoint dùng kết quả đạt/chưa đạt). Mọi chữ và nút do `resultLayout()` quyết định (có test ở `tests/result-screen.test.js`) — sửa ở đó, không sửa trong engine. Mẫu thiết kế: `mockups/result-screen.html`.

**Mini-game Mưa Từ** (`test.html`, dạng `word-rain`) là ngoại lệ có chủ đích của luồng trên: chơi theo lượt 2 phút (không có tim) nên ẩn ô "Số Lượng Câu Hỏi" (`#setupTestCountField[hidden]`), không lưu/khôi phục bài dở, và màn kết quả có bảng xếp hạng riêng — chỉ lượt chơi "Tất cả 10 chặng" + trạng thái "Tất cả" mới được ghi điểm (callout `.wr-rank-unranked` báo khi không tính). Style ở [`css/word-rain.css`](../css/word-rain.css) (tiền tố `.wr-`, gồm cả override theme pastel của game); điểm lưu ở Firestore `games/{gameId}/scores/{uid}` qua [`js/core/game-scores.js`](../js/core/game-scores.js) — mini-game sau dùng lại module này với `gameId` mới và thêm `gameId` vào `firestore.rules`.

**Sổ từ sai** (`mistakes.html`) có hai hình thức ôn: **Trắc Nghiệm** (màn kết quả chung, kind `mistakes`) và **Mưa Từ** (`new WordRainEngine(box, { mistakeBank: true, onRestart, backLabel })`: luôn chơi kiểu ôn — gõ đúng mỗi từ một lần, không giới hạn giờ — không tăng số bài kiểm tra, không ghi lịch sử làm bài, không ghi điểm bảng xếp hạng). Số lượng chọn 10/20/30/**Tất cả** (`'all'`); chọn từ nào do [`js/core/practice/mistake-targets.js`](../js/core/practice/mistake-targets.js) quyết định (từ sai nhiều nhất trước). Panel chọn là một khung `.dictionary-controls-panel`, bên trong các nhóm `.mistake-setup-field` nền trắng không viền ([`css/mistakes.css`](../css/mistakes.css)).

---

## 6. Danh mục component

Dùng lại class có sẵn trước khi viết CSS mới.

| Component | Class / API | File |
|---|---|---|
| Nút chính 3D | `.btn-3d-primary` | style.css |
| Nút phụ 3D (nền trắng, viền) | `.btn-3d-secondary` | style.css |
| Nút vàng / xanh lá 3D | `.btn-3d-yellow`, `.btn-3d-green` | style.css |
| Nút Kiểm tra/Tiếp tục kiểu Duolingo | `.btn-duo-check` (chỉ trong scramble) | scramble.css |
| Tab nav | `.nav-tab-btn` (+`.active`) | style.css |
| Chip lựa chọn (setup) | `.chip-selector > .chip-btn` (+`.active`) | components.css |
| Segmented control | `.status-selector-group > .status-btn` (+`.active`) | components.css |
| Ô tìm kiếm | `.search-input-wrapper` (+`.search-icon`, `.search-clear-btn`) | components.css |
| Dropdown | `<select class="custom-select">` + [`custom-select.js`](../js/components/custom-select.js) tự thay bằng dropdown tuỳ biến | components.css |
| Quản lý menu mở/đóng | `registerDropdown`, `openDropdown`, `closeDropdown`, `closeAllDropdowns` (classic script dùng `window.MyDropdowns`) | [`dropdowns.js`](../js/components/dropdowns.js) |
| Nút icon tròn | `.icon-btn` (+`.favorite.active`) | components.css |
| Card từ vựng | `.vocab-grid > .vocab-card` (+`.learned`) | components.css |
| Badge | `.badge-level.a1/.a2`, `.badge-pos`, `.hero-badge` | components.css / style.css |
| Nút đáp án | `.quiz-options-grid > .quiz-option-btn` (+`.correct/.incorrect`) | components.css |
| Hộp thoại xác nhận/thông báo | `showNotificationModal({ title, message, type, confirmText, secondaryText })` → `Promise<boolean>` | [`notification-modal.js`](../js/components/notification-modal.js) |
| Toast | `showToast({ message, type, duration })` | notification-modal.js |
| Skeleton loading | `.skeleton-shimmer` | leaderboard.css |
| Pháo giấy ăn mừng | `launchConfetti(container, { count, duration })` — tự bỏ qua khi bật giảm chuyển động; CSS `.confetti-*` | [`confetti.js`](../js/components/confetti.js) + components.css |
| Âm thanh hiệu ứng | `sfx.key()`, `sfx.hit(combo)`, `sfx.result()`, `sfx.miss()`, `sfx.wrong()`, `sfx.tick()`, `sfx.milestone()`, `sfx.fanfare()`, `sfx.end()` (Web Audio, không cần file); luôn đi kèm nút tắt âm thanh | [`sfx.js`](../js/shared/sfx.js) |
| Icon | `ICONS.<tên>(size, strokeWidth)` — thêm icon mới vào registry này | [`icons.js`](../js/utils/icons.js) |
| Màn kết quả bài luyện tập | `renderResultScreen(container, input, handlers)` → `{ destroy() }`; logic thuần `resultLayout(input)`. Class `.rs-card`, `.rs-icon.low/.mid/.high`, `.rs-status.pass/.fail`, `.rs-list > .rs-row`, `.rs-perfect`, `.rs-actions` (1 `.btn-3d-primary`, `.rs-secondary` ≤2 `.btn-3d-secondary`, `.rs-link`) | [`result-screen.js`](../js/components/result-screen.js), components.css |

- `type` của modal/toast: `warning` · `error` · `info` · `success`.
- Hộp thoại dùng `showNotificationModal` / `showToast` (giữ đúng style và theme) thay cho `alert()` / `confirm()` của trình duyệt.
- Chuỗi người dùng nhập/dữ liệu ngoài đưa vào `innerHTML` phải qua [`js/utils/sanitize.js`](../js/utils/sanitize.js).

---

## 7. Bẫy cần biết

- **`.mochi-header svg { display: none !important }`**: mọi SVG trong header bị ẩn, trừ danh sách ngoại lệ ngay bên dưới rule đó trong `style.css`. SVG mới trong header phải được thêm vào danh sách ngoại lệ.
- **`.setup-grid svg { display: none !important }`**: icon trong setup field bị ẩn có chủ đích.
- **Class chết** (giữ lại từ bản Mochi gốc, đang `display: none !important`): `.mochi-hero-banner`, `.mochi-footer`, `.pill-bar`, `.brand-icon`, `.brand-title-group span`. Site không có hero và footer.
- **Không dùng `?v=`** trong `<script src>`, `<link href>` hay `import`: cùng một module nạp dưới hai URL sẽ chạy hai lần (từng làm `auth.js` khởi tạo hai lần). Độ mới do header `no-cache` trong `firebase.json` lo.
- **Biến chưa định nghĩa**: `--text-dark`, `--card-bg`, `--radius-card` đang được dùng nhưng không khai báo ở đâu. Dùng `--text-primary`, `--white`, `--radius-pill` thay thế.
- **Header không cố định** (`position: static`); trên mobile bottom nav là `fixed`, `.app-shell` có `padding-bottom` để tránh bị che — phần tử `fixed` mới ở đáy màn hình phải tính đến 64px này.

---

## 8. Checklist trước khi coi là xong

- [ ] Mọi màu thương hiệu qua token (§2.1); màu trạng thái theo bảng §2.4.
- [ ] Đã xem giao diện ở ít nhất 3 theme: `dusty-rose`, `ocean`, `chamomile` (pastel), và thêm override pastel nếu chữ bị chìm.
- [ ] Font size từ thang §3, bo góc bằng token §4.1.
- [ ] **Một lớp viền (§4.4):** không khối không-tương-tác nào có hơn một tầng khung (viền hoặc bóng card) tính từ nó lên `body`.
- [ ] Nút tương tác có bóng 3D + `:active` lún xuống đúng độ sâu.
- [ ] Đã xem ở 375px và ≥1280px; không cuộn ngang; bottom nav không che nội dung.
- [ ] Dùng lại class ở §6 trước khi viết CSS mới; CSS mới đặt vào file đúng phạm vi (dùng chung → `components.css`, riêng một trang → file CSS của trang).
- [ ] Style viết trong file CSS (không dùng thuộc tính `style=""` trong HTML/template JS cho phần trình bày).
- [ ] Icon lấy từ `icons.js`; chữ tiếng Việt, Hoa Đầu Mỗi Chữ cho nhãn nút.
- [ ] Sửa head/header thì sửa trong `partials/` và chạy `npm run shell`; `npm test` xanh (gồm kiểm tra các trang khớp partial).

---

## 9. Kết quả audit — nợ kỹ thuật hiện có

Số liệu đo ngày 2026-11-28. Đây là hiện trạng cần dọn dần, **không phải mẫu để làm theo**.

| # | Vấn đề | Mức | Chi tiết |
|---|---|---|---|
| 1 | Màu HEX viết cứng ngoài token | Cao | ~560 literal: style.css 322 (phần lớn là khai báo theme — hợp lệ), components.css 109, leaderboard.css 64, scramble.css 41, fill-blank.css 28 |
| 2 | Ba bộ màu xanh/đỏ "đúng/sai" khác nhau | Cao | Flat-UI (`#2ecc71`/`#e74c3c`) ở quiz, Duolingo (`#58cc02`/`#ea2b2b`) ở scramble, Tailwind (`#16a34a`/`#dc2626`) ở modal & learned. Nên gom thành token `--success-*` / `--error-*` theo bảng §2.4 |
| 3 | Lạm dụng `!important` | Trung bình | 165 lần: style.css 68, components.css 57, roadmap.css 17, fill-blank.css 13, scramble.css 10 |
| 4 | Inline style trong HTML và template JS | Trung bình | 56 thuộc tính `style=""` trong 9 file HTML; ~240 chỗ trong JS (nhiều nhất: `mistakes-page.js` 51, `test-page.js` 27, các engine 20+) |
| 5 | Thang font-size phân mảnh | Trung bình | 30 giá trị khác nhau, gồm nhiều số lẻ (13.5, 14.5, 12.5, 15.5, 11.5, 9.5, 8.5) |
| 6 | Bo góc viết cứng | Thấp | 4, 6, 9, 10, 14, 18, 20, 28px cạnh các token |
| 7 | Biến CSS chưa định nghĩa | Trung bình | `--text-dark` (3 chỗ CSS + JS), `--card-bg`, `--radius-card` (fill-blank, scramble) → rơi về giá trị mặc định của trình duyệt |
| 8 | Breakpoint không thống nhất | Thấp | 12 media query khác nhau (380, 440, 480, 600, 640, 768, 820, 900, 1060…) |
| 9 | Accessibility | Trung bình | Chỉ dropdown có `:focus-visible`; 7 chỗ `outline: none`; không có `prefers-reduced-motion`; `aria-*` rất ít (0 ở index, leaderboard, mistakes) |
| 10 | `confirm()` của trình duyệt | Thấp | `js/pages/test-page.js:372` — nên đổi sang `showNotificationModal` |
| 11 | ~~Lệch phiên bản cache-busting~~ | Đã xử lý | Bỏ toàn bộ `?v=`, thay bằng header `Cache-Control: no-cache` trong `firebase.json` |
| 12 | Fallback màu ocean trong `var()` | Thấp | `leaderboard.css` dùng `var(--primary-blue, #4786e3)` — fallback không bao giờ đúng theme; bỏ fallback |
| 13 | z-index không có thang | Thấp | Giá trị rải rác 1 → 999999; nên có token `--z-dropdown`, `--z-modal`, `--z-toast` |
