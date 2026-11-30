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
- **Icon trần, không nền.** Không đặt icon trong vòng tròn/ô nền màu. Icon đứng một mình, màu chủ đạo (`--primary-blue`) hoặc màu trạng thái, cỡ 40–44px khi là điểm nhấn của màn (kết quả, sảnh). Icon "hai người" (`ICONS.users`) cho tính năng chơi chung; cúp chỉ dùng cho phần thưởng.
- **Chữ phải ngắn.** Mỗi ghi chú một ý, đọc hết trong một nhịp (khoảng 12 từ). Không giải thích điều giao diện đã tự cho thấy, không lặp cùng thông tin ở nhiều chỗ (ví dụ thứ hạng đã có ở hàng "của bạn" thì không thêm câu tóm tắt hạng; "không tính xếp hạng" chỉ nói một lần, ở nơi người dùng quyết định). Không lời khen dài, không câu mở đầu. Khối chỉ có một câu hướng dẫn thì cân nhắc bỏ hẳn.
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
| `--action-blue` | Chữ của nút phụ (`.btn-3d-secondary`), nền nút Checkpoint (chữ trắng ≥ 3:1) |
| `--primary-text` / `--secondary-text` | **Màu chủ đạo dùng làm chữ** trên nền trắng/tint (≥ 4.5:1 trên nền trắng). Mọi `color:` mang màu chủ đạo dùng hai token này, không dùng `--primary-blue`/`--secondary-blue` (hai màu đó để làm nền, viền, bóng). Mặc định bằng `--primary-blue`/`--secondary-blue`; theme có màu chủ đạo quá sáng để làm chữ (ocean, greenish, peach, purplish và 4 theme pastel) tự đặt bản đậm hơn |
| `--on-primary` | Chữ/icon đặt trên nền `--primary-blue` (nút chính, chip/segmented đang chọn). Mặc định trắng, theme pastel là nâu đậm |
| `--bg-light-blue` | Nền nhạt khi hover chip |
| `--primary-rgb` / `--primary-shadow-rgb` | Dùng trong `rgba(var(--primary-rgb), 0.08)` cho bóng mờ, overlay, focus ring |
| `--theme-subtle-bg` / `--theme-hover-bg` | Nền khối phụ (setup field, nút option) / nền khi hover |
| `--theme-chip-bg`, `--theme-pill-active`, `--theme-progress-track` | Nền chip, badge, track thanh tiến độ |
| `--theme-subtle-border` / `--theme-card-border` / `--theme-hover-border` | Viền nhạt → viền card → viền hover |
| `--theme-interactive-shadow` | Bóng 3D nhạt của nút option / chip chưa chọn |
| `--shadow-card` / `--shadow-card-hover` | Bóng mềm của card thường / khi hover |
| `--text-primary` `#0f1114` · `--text-body` `#2d3748` · `--text-muted` `#64748b` | Chữ tiêu đề · chữ thân · chữ phụ (muted vẫn ≥ 4.5:1 trên nền trắng và tint nhạt) |
| `--white`, `--accent-yellow` (+`-shadow`), `--accent-green` (+`-shadow`), `--accent-orange` | Màu cố định, không đổi theo theme |

Toàn bộ định nghĩa: [`css/style.css`](../css/style.css) phần `:root` và `THEME COLOR PALETTES`.

### 2.2 Danh sách theme

Khai báo trong [`js/components/theme.js`](../js/components/theme.js) (`THEMES`) và mỗi theme có một khối `[data-theme="id"]` trong `style.css` định nghĩa **đủ bộ token ở bảng trên**.

`dusty-rose` (mặc định, cũng là giá trị `:root`) · `ocean` · `chamomile` · `greenish` · `mint` (Xám Đen) · `purplish` · `peach` · `coral-pink` · `cream-sand` · `apricot-orange`.

### 2.3 Theme pastel — bẫy tương phản

4 theme `chamomile`, `coral-pink`, `cream-sand`, `apricot-orange` có màu chủ đạo **rất sáng** → chữ trắng trên `--primary-blue` và chữ `--primary-blue` trên nền trắng đều không đọc được (≈ 1.3–2:1). Cách xử lý là **ở tầng token**, không override từng component:

- Chữ màu chủ đạo: `color: var(--primary-text)` / `var(--secondary-text)`; chữ trên nền màu chủ đạo: `color: var(--on-primary)`. Khối token của mỗi theme pastel đặt ba token này (nâu/đỏ đậm cùng tông, ≥ 4.5:1 trên nền tint `--theme-pill-active`).
- Phần override còn lại (`PASTEL LIGHT THEMES` cuối `style.css` và `components.css`, khối header ngay sau token mỗi theme) chỉ dành cho header và những file CSS chưa chuyển sang token (fill-blank, scramble, match-game, word-rain).

**Component mới không cần override pastel** nếu dùng đúng token trên; tự kiểm tra bằng cách đổi sang theme `cream-sand` (sáng nhất) và `chamomile`. Đo tương phản cả 10 theme: chữ thường ≥ 4.5:1, chữ đậm/lớn của nút và nhãn ≥ 3:1.

### 2.4 Màu ngữ nghĩa (cố định, không theo theme)

Dùng bộ màu này cho trạng thái — giống bộ đang dùng ở notification modal:

| Trạng thái | Chữ / icon | Nền | Viền |
|---|---|---|---|
| Thành công / đúng | `#16a34a` | `#dcfce7` | `#bbf7d0` |
| Lỗi / sai | `#dc2626` | `#fee2e2` | `#fecaca` |
| Cảnh báo | `#d97706` | `#fef3c7` | `#fde68a` |
| Thông tin | `#0284c7` | `#e0f2fe` | `#bae6fd` |

- Từ "đã thuộc" (learned) dùng tông xanh lá: xem `.vocab-card.learned` trong `components.css`.
- Badge cấp độ: A1 `#e8f5e9`/`#2e7d32`, A2 `#e3f2fd`/`#1565c0`(`.badge-level.a1/.a2` ở Từ điển/thẻ, `.stage-tag.a1/.a2` ở Lộ trình): giống nhau ở mọi theme.
- Đáp án đúng/sai trong bài tập trắc nghiệm: theo `.quiz-option-btn.correct/.incorrect` (nền + viền theo bảng trên; chữ và bóng đáy dùng bản đậm cùng tông `#15803d` / `#b91c1c` vì chữ đậm 16px cần ≥ 4.5:1 trên nền nhạt: `#16a34a` trên `#dcfce7` chỉ 3:1). Chấm chuỗi đúng `.dot-indicator.dot-active` (Sổ từ sai) cũng xanh `#16a34a`.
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
| `--radius-md` | 12px | Nút trong segmented control, toast |
| `--radius-pill` | 16px | **Mặc định**: nút (mọi nút 3D, kể cả hai nút của modal: chính và phụ cùng bo), card, input, chip, tab, header (2 góc dưới) |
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
- Ngoại lệ: ô gõ trong màn chơi (`.wr-input`) không viền, không vòng sáng; focus chỉ đổi bóng 3D ở đáy sang `--primary-blue`. Gõ sai: chữ sai bị bỏ (ô chỉ giữ phần còn khớp một thẻ) và đáy chớp đỏ 0.35s, không rung ngang. Không có Enter: gõ đủ là phá thẻ.

### 4.4 Một lớp viền — giao diện phẳng (QUY TẮC CỨNG)

Lỗi hay gặp nhất khi AI sinh giao diện: **viền lồng viền** (card có viền → bên trong lại là khung có viền → bên trong nữa là ô có viền). Site này dùng **phân tầng phẳng**:

**Quy tắc:** đi từ phần tử trong cùng ngược lên `body`, **chỉ được một tầng là "khung"** — tức là có `border` bao quanh hoặc bóng card (`--shadow-card`, `box-shadow` mờ). Container đã là khung thì mọi khối bên trong là khối **phẳng**.

Tách nhóm bên trong khung bằng, theo thứ tự ưu tiên:

1. **Khoảng trắng + tiêu đề nhỏ** (gap 20–24px giữa các nhóm, tiêu đề 15–17px weight 700).
2. **Nền tint không viền, chỉ cho vật nhỏ**: nhãn/tag/badge (`--radius-full`) và hàng xen kẽ trong danh sách. Không dùng nền tint để bọc một nhóm điều khiển, ghi chú hay banner.
3. **Một đường kẻ ngang** giữa hai nhóm: `border-top: 2px dashed var(--theme-subtle-border)`. Mẫu chuẩn: `.setup-footer`.

| Khối bên trong khung | Làm thế này |
|---|---|
| Ô thống kê (điểm, combo, thời gian) | Chỉ số + nhãn trên nền trắng, chia cột bằng khoảng trắng. Không ô nền riêng |
| Section con (bảng xếp hạng, danh sách từ…) | Tiêu đề + khoảng trắng, hoặc dashed divider phía trên; không bọc thành card con |
| Hàng trong danh sách | Nền tint xen kẽ hoặc divider mảnh giữa các hàng; không viền từng hàng |
| Ghi chú / hướng dẫn ngắn / dòng kết quả ("Không sai câu nào") | Chỉ chữ, nhấn bằng màu chủ đạo hoặc màu trạng thái (xanh/đỏ). Không nền, không viền |
| Badge, nhãn, tag | Nền tint `--radius-full`, không viền |
| Số liệu hiển thị ("880 từ vựng"), không bấm được | Chỉ chữ đậm màu chủ đạo, không nền, không viền, không bóng |
| Câu ví dụ / đoạn trích trong thẻ | Chỉ chữ. Nhấn bằng màu chủ đạo, không bọc khung, không nền |
| Phím tắt (`<kbd>`) và hướng dẫn phụ | Chỉ chữ muted; tên phím in đậm màu chủ đạo (`var(--primary-blue)`). Không khung, không viền quanh phím |

**Ngoại lệ — được giữ viền bên trong khung**, vì viền ở đây báo hiệu khả năng tương tác hoặc trạng thái:

- Phần tử tương tác: input, `custom-select`, `.chip-btn`, `.quiz-option-btn`, `.btn-3d-secondary`.
- Viền trạng thái tạm thời: đúng/sai, focus, đang chọn, đang kéo thả.

**Không outline để nhấn mạnh (QUY TẮC CỨNG).** Khối không tương tác không dùng `border` hay `outline` để làm nổi. Muốn nhấn mạnh thì đổi chữ hoặc icon sang màu chủ đạo (`--primary-blue`) hoặc in đậm. **Mặc định là không nền.** Nền tint chỉ dành cho nhãn/tag nhỏ và hàng xen kẽ trong danh sách. Nhóm điều khiển (`.setup-field`, `.controls-panel`, `.mistake-setup-field`), banner (`.srs-today-banner`, lời mời chơi, người dẫn đầu), ghi chú, dòng kết quả và số liệu là chữ trần trên nền trắng của khung ngoài; tách nhóm bằng khoảng trắng + tiêu đề nhỏ. Không dùng viền quanh phím bấm, nhãn, đoạn trích hay ô gợi ý.


**Container ngoài cùng chứa nhiều section** (màn kết quả, trang tổng quan): ưu tiên **không viền**, tách khỏi nền trang bằng `--shadow-card` (như `.practice-setup-card`), hoặc để phẳng hẳn trên nền trang và cho mỗi section là một khung riêng **đứng cạnh nhau**, không lồng nhau.

**Tự kiểm tra:** với mỗi khối mới, đếm số tổ tiên (tính cả chính nó) có `border` bao quanh hoặc bóng card. Kết quả > 1 mà khối đó không thuộc danh sách ngoại lệ → sửa theo bảng trên.

Mẫu chuẩn: màn kết quả mini-game `renderGameResult` (§6) và màn kết quả bài luyện `renderResultScreen` — một khung `.rs-card` duy nhất chỉ có bóng mềm; số liệu là một hàng chữ ngay dưới điểm (số đậm + nhãn nhỏ, không ô nền); danh sách từ sai/từ bị lỡ là hàng `.rs-row` nền xen kẽ (không thẻ, không viền), quá 5 hàng thì "Xem Thêm N Từ"; ôn từ sai/ôn lại từ lỡ không hiện khối xếp hạng hay câu "không tính xếp hạng"; không có dòng "người dẫn đầu" hay câu tóm tắt hạng thừa (hàng "của bạn" trong bảng đã đủ); các section (ô riêng của game, danh sách từ) tách nhau bằng dashed divider; hàng "của bạn" trong bảng xếp hạng nổi bật bằng nền `--theme-pill-active`, không bằng viền.

### 4.3 Chuyển động (Hoạt ảnh và Hạt)

Cảm giác chung: nảy mượt kiểu iOS (lò xo) và Hạt khi người học làm đúng. Chỉ dùng CSS, Web Animations API, View Transitions API và canvas có sẵn của trình duyệt, không thêm thư viện. Token và keyframe ở cuối `css/style.css` (mục "HOẠT ẢNH").

- **Đường cong lò xo:** `--spring-fast` (bấm/nhả nút, chip) và `--spring-base` (lật thẻ, toast, phần tử xuất hiện), viết bằng `linear()` sinh từ `springLinear()` trong `js/core/motion/feedback.js`; trình duyệt cũ lùi về `cubic-bezier(0.34, 1.56, 0.64, 1)`.
- **Thời lượng:** nhấn `--motion-press` (0.08s, ease-out, không nảy) · nhả `--motion-release` (0.38s, nảy về) · chip/đáp án đúng `--motion-pop` (0.45s) · xuất hiện `--motion-enter` (0.55s) · Hạt 0.6–0.85s · pháo giấy tối đa khoảng 7 giây. Hover/đổi màu vẫn 0.15–0.2s. Không hoạt ảnh nào chặn thao tác tiếp.
- **Nút 3D:** nhấn thì lún (`translateY`) và bẹt nhẹ (`scale(0.98, 0.96)`) với `transition-duration: var(--motion-press)`; trạng thái thường đặt `transition: transform var(--motion-release) var(--spring-fast), box-shadow …` nên lúc nhả nút bật lên quá rồi về. Nút mới làm theo đúng mẫu này.
- **Keyframe dùng chung:** `motionPop` (tim yêu thích), `motionSquash` (đáp án đúng: nén rồi giãn theo chiều dọc, qua class một lần `.is-just-correct`), `motionFadeUp` (thanh phản hồi Ghép Câu), `motionRise` (khối màn kết quả hiện lần lượt, `.rs-enter`), `motionLand` (điểm đếm xong). Cũ vẫn dùng: `popIn`, `toastSlideIn/Out`, `slotPop`, `pulseDot`, `bobMascot`, `floatMascot`; khung chờ tải dùng `skeletonShimmer` (§6 Skeleton loading).
- **Không chuyển động ngang (QUY TẮC CỨNG):** không trượt/nảy sang trái phải, trừ cái rung khi trả lời sai. Lò xo chỉ cho phóng to/thu nhỏ hoặc dịch dọc, độ vọt nhỏ. Không phóng to theo chiều ngang những khối rộng (thanh, hàng, nút dài): dùng `scale(1, y)`. Không dùng lò xo cho xoay (lật thẻ dùng `cubic-bezier(0.2, 0, 0, 1)`). Phần tử định vị bằng `transform: translate(...)` mà có hoạt ảnh `scale` thì vị trí bị kéo lệch: định vị bằng thuộc tính `translate` (như thẻ Mưa Từ) hoặc đặt `transform-origin` cho đúng. `html { scrollbar-gutter: stable }` giữ trang không nhảy ngang khi thanh cuộn hiện/ẩn.
- **Không tự nảy khi vẽ lại:** chỉ gắn hoạt ảnh vào thứ người dùng vừa bấm (`:active` + transition lò xo, hoặc class thêm bằng JS trong handler click như `.is-popping`). Không đặt `animation` lên class trạng thái (`.active`, `.selected`): đổi tab/vẽ lại thì chip mặc định sẽ tự nảy.
- **Chuyển câu:** engine gọi `withViewTransition(update)` (`js/components/motion.js`); khung câu có `view-transition-name: practice-card` (câu cũ mờ đi 0.12s, câu mới hiện lên và nhích lên 6px trong 0.24s, không lò xo). Mọi thay đổi state ăn theo câu mới (kể cả `notifyStateChange`) đặt trong cùng `update`, vì `update` chạy ở frame sau. Trong lúc chuyển, trình duyệt dồn cú chạm vào `<html>` (`pointer-events: none` trên `::view-transition` không giúp được); `withViewTransition` giữ cú chạm cuối sau khi câu cũ mờ hẳn và bấm lại đúng chỗ khi chuyển xong. Engine vẫn phải tự chặn bấm hai lần theo session (`session.current().answer`), không theo cờ đặt lại trong `update`.
- **Hạt** (`js/components/particles.js`): chỉ khi người học làm đúng hoặc đạt được gì đó: trả lời đúng (`answerBurst(el, streak)`, mạnh dần theo chuỗi đúng: 1–2 chấm tròn, 3–4 thêm sao, 5+ thêm sóng lan, tối đa 24 hạt), bấm "Đã Nhớ" (`starBurst`), thả tim (`heartBurst`), phá ô Mưa Từ (`burstAt`). Nút điều hướng, chip lọc, "Tiếp theo" không có Hạt.
- **Ăn mừng lớn:** `celebrate()` (`js/components/confetti.js`): pháo giấy canvas bắn từ hai góc dưới, chỉ ở mốc thành tích (kết quả từ 80% hoặc qua Checkpoint, kỷ lục mới Mưa Từ/chơi chung). Trả về `stop()` để gỡ pháo giấy sớm: màn rời đi trước khi pháo rơi xong thì gọi (như `destroy()` của màn kết quả bài luyện). `launchConfetti(container)` (giấy rơi trong khung) còn cho các chỗ nhỏ hơn.
- **Rung:** `sfx.buzz()` rung ngắn trên Android (đúng 1 nhịp, sai 2, ăn mừng 3), đi chung công tắc "Âm Hiệu Ứng"; trang chưa được chạm lần nào thì không rung.
- **Công tắc "Chuyển Động Mượt"** (menu tài khoản → Cài Đặt, mặc định bật, `js/core/motion/motion-pref.js`): tắt thì `<html class="motion-off">` (đặt sẵn trước khi vẽ bởi script trong `partials/head.html`), khối CSS cuối `style.css` tắt mọi animation/transition và View Transition; `particles.js`, `confetti.js`, `countUp`, `withViewTransition` tự bỏ qua qua `motionOff()`. Class CSS không chạm được hoạt ảnh chạy bằng JS: hoạt ảnh JS mới (`requestAnimationFrame`, `el.animate`, bộ đếm số) tự kiểm `motionOff()` và nhảy thẳng tới giá trị cuối. Không theo cài đặt "giảm chuyển động" của hệ điều hành. Trạng thái cuối luôn hiện đúng khi tắt. CSS mới muốn tắt theo công tắc thì viết selector `html.motion-off …`, không dùng `@media (prefers-reduced-motion)`.
- Chỉ animate `transform`/`opacity` cho thứ chuyển động liên tục; liệt kê thuộc tính cụ thể trong `transition` (không `all`).

---

## 5. Layout & khung trang

### 5.1 Khung HTML chuẩn

Tạo trang mới bằng cách **copy một trang có sẵn gần nhất** (trang luyện tập → `test.html`; trang danh sách → `dictionary.html`) rồi sửa phần `<main>`. Phần dùng chung (head, header) **không copy tay** — nó nằm trong [`partials/`](../partials) và được chép vào từng trang bằng `npm run shell` ([`scripts/sync-shell.mjs`](../scripts/sync-shell.mjs)). Khung bắt buộc:

1. `<html lang="vi">`, `<title>MyEnglishLib - ...</title>`, `<meta name="description">`.
2. `<!-- shell:head --><!-- /shell:head -->` ngay sau `<meta name="description">`: thẻ `<meta viewport>` (có `viewport-fit=cover`, nên header và bottom nav tự chừa `env(safe-area-inset-*)`; phần tử `fixed`/`sticky` mới ở mép màn hình cũng phải tính tới các inset này), font Quicksand, favicon, script đặt `data-theme` trước khi render (chống nháy màu). Nội dung ở `partials/head.html`.
3. `css/style.css` → `css/components.css` → CSS riêng của trang (nếu có). **Không thêm `?v=`** — hosting trả `Cache-Control: no-cache` (xem `firebase.json`), trình duyệt luôn kiểm tra bản mới.
4. `body > .app-shell > <!-- shell:header active="ten-trang" -->…<!-- /shell:header --> > main.main-container`. `active` là tên file HTML không đuôi; script tự thêm `active` + `aria-current="page"` cho link tương ứng.
5. Trong `main`: `.mochi-section-header > h2` làm tiêu đề trang, sau đó là nội dung.
6. Cuối body: `theme.js` (module) → `auth.js` (module) → script trang (module, trong `js/pages/`).

Chạy `npm run shell` sau khi thêm marker; `npm run shell:check` (và `npm test`) báo lỗi nếu trang nào lệch partial.

### 5.2 Điều hướng

- Tab đang active do marker `active="..."` quyết định — không gõ tay `class="active"`.
- Thêm/sửa một mục nav = sửa [`partials/header.html`](../partials/header.html) rồi `npm run shell`.
- Dropdown/menu mới (header hay trong trang) đăng ký với [`js/components/dropdowns.js`](../js/components/dropdowns.js) (`registerDropdown({ id, isOpen, close, open, root })`, `openDropdown(id)`): mở một menu tự đóng các menu khác, click ngoài và Escape được xử lý chung. Không tự viết listener "đóng menu khác".
- Mobile (≤768px): bottom nav (`nav.header-nav-mobile-bottom`) nằm **sẵn trong HTML** của `partials/header.html`, ngay sau `</header>` (không inject bằng JS, vì như vậy mỗi lần đổi trang nó biến mất rồi mới hiện lại); header thu gọn còn logo + auth, mất bo góc. Mục nav mới phải thêm **hai chỗ trong partial**: link ở `.header-nav` và link kèm icon SVG + nhãn ngắn trong bottom nav (nhãn dài như "Bảng Xếp Hạng" thì bottom nav dùng "Xếp Hạng"), rồi `npm run shell`; tab active do marker `active=` tự đặt cho cả hai. Đổi màu chủ đạo và bật/tắt âm thanh nằm ở **menu tài khoản** (`#auth-user-widget`), có cả khi chưa đăng nhập: khách thấy avatar mặc định + "Khách" (`.is-guest`), đầu menu ghi "Chưa đăng nhập · Tiến độ chỉ lưu trên máy này", dòng cuối là **Đăng Nhập** (Google) thay cho Đăng Xuất (`.auth-menu-action`). Thứ tự menu (gọn, không kẻ giữa các mục trên): tên/trạng thái → **Màu Chủ Đạo** (10 chấm `.theme-dot`, chấm màu 18px vẽ bằng `::before`: chuột thì một hàng 10 ô; màn cảm ứng (`pointer: coarse`) thì 2 hàng × 5 ô, mỗi ô ≥ 44×44 và menu rộng tối thiểu 260px; chấm đang chọn có vòng `--action-blue`; tên màu đang chọn `.auth-theme-current` nằm cạnh tiêu đề) → **Cài Đặt** (4 công tắc: Âm Hiệu Ứng, Giọng Đọc, Chuyển Động Mượt, Thông Báo) → đường kẻ `.auth-menu-divider` → Cài Ứng Dụng → Đăng Nhập/Đăng Xuất. Header không còn nút "Màu Sắc" hay nút Đăng Nhập riêng.

### 5.3 Độ rộng & khoảng cách

- `.main-container` full width, padding `30px clamp(20px, 4vw, 60px) 60px` (mobile `16px 12px 36px`). Header dùng cùng padding ngang `clamp(20px, 4vw, 60px)`.
- Mỗi khối nội dung tự giới hạn độ rộng và `margin: 0 auto`: lưới card `max-width: 1200px`, setup card `680px` (màn thiết lập `test.html`: `920px`, lề trong 36/48px, ảnh dạng luyện cách 20px, hàng tuỳ chọn cách 20px, nhãn cột 112px), quiz `width: 70%`, modal `440px`.
- Lưới card: `grid-template-columns: repeat(auto-fill, minmax(320px, 1fr)); gap: 20px`.
- Khoảng cách hay dùng: 6/8 (trong nhóm nhỏ), 12/16 (giữa phần tử), 20/24 (giữa khối), 32/40 (giữa section).

### 5.4 Breakpoint

- **768px** là breakpoint chính (mobile ≤768, desktop ≥769). Viết `@media (max-width: 768px)`.
- Phụ: 1060px (tablet, header xếp dọc), 480px / 440px / 380px (màn nhỏ).
- Trên mobile: nút chính/xanh lá giãn `width: 100%`, setup card bỏ nền/bóng/padding, lưới 2 cột về 1 cột.

### 5.5 Luồng trang luyện tập (quiz, scramble, fill-blank, test)

Màn **Setup** (`.practice-setup-card`: hàng 4 ảnh màn chơi thật `.setup-types > .setup-type` (ảnh ở `images/practice/`, chụp lại bằng `node scripts/e2e/practice-shots.mjs` khi màn chơi đổi giao diện; đang chọn = vòng màu chủ đạo quanh ảnh) → `.setup-rows > .setup-row` (nhãn ngắn trái + thanh chọn liền khối `.setup-seg` phải; không dòng mô tả, không đường kẻ; số từ nằm trong nút trạng thái; hàng chỉ có một lựa chọn thì ẩn) → một `.btn-3d-primary.setup-btn-start` rộng hết thẻ, điện thoại thì dính ngay trên bottom nav (`position: sticky`); nút trong `.setup-seg` bấm lún 2px). Sổ từ sai vẫn dùng `.chip-selector > .chip-btn` → màn **Làm bài** (trang được cuộn, nhưng người học không phải cuộn tìm hành động kế tiếp: trả lời xong hoặc khay ghép vừa đủ thì engine gọi `revealInView(nút)` (`js/components/motion.js`) để phản hồi + nút Tiếp theo / Kiểm Tra hiện ngay trên bottom nav; sang câu mới gọi `scrollRunToTop()` trong `withViewTransition`) → **Kết quả/hoàn thành** (card căn giữa, có confetti). Trang luyện tập mới đi theo đúng luồng và class này.

**Màn Làm bài (Trắc Nghiệm, Điền Từ, Ghép Câu)** giữ bố cục gốc: `.exercise-top-bar` (nút "Đổi Thiết Lập Bài"; khi làm Checkpoint thêm tag `.exercise-scope-badge` "Checkpoint Chặng N • 20 câu • Đạt 80%", chữ trần trên nền tint, không emoji) ở trên, bên dưới là một khung `.quiz-container` / `.fill-blank-wrapper` / `.scramble-wrapper` rộng `70%` có tiêu đề câu, thanh tiến độ và nút Tiếp theo / Kiểm Tra bên dưới; trang được phép cuộn. Bản rút gọn "không cuộn" đã bị bỏ theo yêu cầu (thẻ ghi nhớ vẫn là màn một màn hình).

Màn kết quả của quiz, fill-blank, scramble và luyện Sổ từ sai dùng chung [`js/components/result-screen.js`](../js/components/result-screen.js) — không tự vẽ màn kết quả riêng. Quy ước: điểm chỉ hiện một lần; danh sách từ sai phẳng (hàng nền tint xen kẽ, quá 5 hàng thì nút "Xem Thêm N Từ" (Ghép Câu: "Câu"), không thanh cuộn lồng), mỗi hàng là từ + nghĩa + lựa chọn sai của người học (`Bạn chọn` gạch ngang); đúng **1 nút chính** + tối đa **2 nút phụ** + điều hướng là **link chữ** `.rs-link`; icon/tiêu đề theo mức điểm (<50% `low`, 50–79% `mid`, ≥80% `high`; checkpoint dùng kết quả đạt/chưa đạt). Danh sách từ là `wordListHtml` + `handleWordListClick`, dùng chung với màn kết quả mini-game (`renderGameResult`). Mọi chữ và nút do `resultLayout()` quyết định (có test ở `tests/result-screen.test.js`) — sửa ở đó, không sửa trong engine. Mẫu thiết kế: `mockups/result-screen.html`. F5 ở màn kết quả hiện lại đúng kết quả đó (`celebrate: false`, không ghi nhận lại); bấm nút trên màn kết quả, bắt đầu bài mới hoặc mở lại trang (không phải F5) thì bản lưu bị thay/xoá: `savedTestStatus` trong `js/core/practice/active-test.js` (test.html) — Sổ từ sai cũng theo quy ước này.

**Mini-game Mưa Từ** (`test.html`, dạng `word-rain`) là ngoại lệ có chủ đích của luồng trên: chơi theo lượt 2 phút (không có tim) nên ẩn ô "Số Lượng Câu Hỏi" (`#setupTestCountField[hidden]`), không lưu/khôi phục bài dở, và màn kết quả có bảng xếp hạng riêng — chỉ lượt chơi "Tất cả 10 chặng" + trạng thái "Tất cả" mới được ghi điểm; lượt không tính thì màn kết quả ẩn hẳn bảng (màn thiết lập đã báo ở `#setupTestRankNote`, không nhắc lại). Màn chơi là **một khung** `.wr-board` (viền + bóng, mọi thứ bên trong phẳng): HUD `.wr-hud` (điểm `.wr-score` cỡ lớn màu chủ đạo, chip `.wr-combo` từ chuỗi 2, dòng chữ `.wr-record` "còn N tới kỷ lục" thay cho thanh kỷ lục; bên phải đồng hồ chữ trần `.wr-timer` + nút tốc độ có hệ số điểm + nút dừng) → thanh giờ mỏng `.wr-timebar` (ôn từ lỡ: phần từ còn lại) → khung mưa `.wr-area` (vạch đáy `.wr-floor` nét đứt sát đáy) → ô gõ `.wr-input-row` ngay dưới vạch đáy. Điện thoại (≤768px): khung mưa cao `var(--wr-area-h, 52vh)`; khi ô gõ đang focus và bàn phím ảo làm `visualViewport` thấp đi, engine đặt `--wr-area-h` (`keyboardAreaHeight` trong `word-rain-rules.js`, tối thiểu 220px) để HUD + khung mưa + ô gõ nằm gọn trong vùng nhìn thấy, gỡ khi blur/tạm dừng/hết lượt; khung đổi cỡ thì thẻ được đặt lại theo làn và giữ tỉ lệ quãng đã rơi (`refitTile`). Ô từ `.wr-tile` không viền, chỉ bóng 3D; viền chỉ hiện theo trạng thái (đang gõ trúng = màu chủ đạo, đồng đội đang gõ = nét đứt). Style ở [`css/word-rain.css`](../css/word-rain.css) (tiền tố `.wr-`, gồm cả override theme pastel của game); điểm lưu ở Firestore `games/{gameId}/scores/{uid}` qua [`js/core/game-scores.js`](../js/core/game-scores.js) — mini-game sau dùng lại module này với `gameId` mới, thêm `gameId` vào `firestore.rules`, và vẽ bảng bằng `mountScoreBoard` (§6), không tự viết bảng riêng.

**Chơi Chung 2 Người** (Mưa Từ → kiểu "Chơi Chung 2 Người"): hai người một đội, chung một màn mưa, điểm và combo cộng chung (tính tất định bằng `teamTally` trong `word-rain-rules.js`, hai máy luôn ra cùng kết quả). Phòng chờ `.wr-lobby` (một khung, danh sách phòng là hàng nền tint, ghi chú `.wr-lobby-note`) → lượt chơi `DuelRainEngine` kế thừa `WordRainEngine` (HUD: hai avatar `.wr-team-avatars` + điểm đội, dòng kỷ lục đội `.wr-record`, dòng góp `.wr-team-split` ngay dưới HUD trong khung) → kết quả `.wr-duel-board`. Quy ước màu: **mình = màu chủ đạo theme, đồng đội = biến `--wr-mate`** (cam `#d97706`; đổi sang xanh ngọc `#0d9488` ở các theme màu chủ đạo cam/vàng/be: apricot-orange, peach, chamomile, cream-sand) — dùng cho thẻ đồng đội phá `.wr-tile.is-taken`, thẻ đồng đội đang gõ `.wr-tile.is-mate-typing` (viền nét đứt + nhãn `.wr-mate-tag` + chữ họ gõ trên gợi ý), điểm `.wr-score-pop.is-mate`, `.wr-split-mate` và lời mời `.wr-duel-invite` (phòng chờ dùng lại khối này cho dải **Vào Lại** `.wr-rejoin` khi mình có lượt đang chơi dở — vào lại được nếu còn ≥ 8 giây, `canRejoinDuel`). Dữ liệu ở Firestore `duels/{roomId}` + `claims/{k}` + `presence/{uid}` qua [`js/core/duel.js`](../js/core/duel.js); danh sách phòng chờ cần index `status ASC + createdAt DESC` (`firestore.indexes.json`); lịch thẻ tất định (`duelTile`, `duelLanes`) ở `word-rain-rules.js`.

**Thẻ Nhớ** (`flashcard.html`) vừa một màn hình, không cuộn để thao tác (e2e `o`): `body.page-flashcard .app-shell` cao `100dvh`, `.flashcard-toolbar` (tiêu đề + chọn chặng một hàng) → hàng tiến độ → thẻ `.card-scene` (`flex: 1`, chữ co theo `dvh` bằng `clamp()`, không cao cố định) → **một hàng nút** `.flashcard-controls` (Quay Lại · Chưa Nhớ · Đã Nhớ · Tiếp Theo; điện thoại: chấm trên, điều hướng dưới) → một dòng phím tắt (ẩn trên `hover: none` / `pointer: coarse` và ≤768px). Gợi ý chỉ dành cho bàn phím nằm trong thẻ hoặc nút ("hoặc nhấn Space", "(1)", "(2)") bọc trong `.flashcard-key-hint`, ẩn trên màn cảm ứng. Hai nút chấm nằm ngoài thẻ và luôn bấm được (không cần lật thẻ trước; phím 1/2 cũng vậy). Trang luyện tập khác muốn vừa màn hình theo mẫu này.

**Sổ từ sai** (`mistakes.html`) có hai hình thức ôn: **Trắc Nghiệm** (màn kết quả chung, kind `mistakes`) và **Mưa Từ** (`new WordRainEngine(box, { mistakeBank: true, onRestart, backLabel })`: luôn chơi kiểu ôn — gõ đúng mỗi từ một lần, không giới hạn giờ — không tăng số bài kiểm tra, không ghi lịch sử làm bài, không ghi điểm bảng xếp hạng). Số lượng chọn 10/20/30/**Tất cả** (`'all'`); chọn từ nào do [`js/core/practice/mistake-targets.js`](../js/core/practice/mistake-targets.js) quyết định (từ sai nhiều nhất trước). Panel chọn là một khung `.dictionary-controls-panel`, bên trong các nhóm `.mistake-setup-field` nền trắng không viền ([`css/mistakes.css`](../css/mistakes.css)).

---

## 6. Danh mục component

Dùng lại class có sẵn trước khi viết CSS mới.

**Mẫu chung trước, hardcode không (QUY TẮC CỨNG).** Trước khi vẽ một khối mà màn khác cũng có (bảng xếp hạng, màn kết quả, danh sách từ sai, modal, menu, công tắc…), tìm mẫu chung trong bảng dưới và trong `js/components/`, rồi dùng nó. Không chép markup/CSS của màn khác sang và đổi tiền tố. Chưa có mẫu chung cho khối đó (hoặc mẫu có sẵn không đủ) thì **dừng lại, hỏi chủ repo** trước khi tạo mẫu chung mới hay mở rộng mẫu cũ; chỉ bắt đầu khi được đồng ý (đổi bố cục thì vẽ mockup để duyệt). Tạo xong thì thêm vào bảng dưới.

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
| Dropdown | `<select class="custom-select">` + [`custom-select.js`](../js/components/custom-select.js) tự thay bằng dropdown tuỳ biến. Menu rộng theo nội dung (ít nhất bằng nút, tối đa màn hình trừ 16px mỗi bên; tràn mép phải thì tự dịch sang trái, kể cả lúc đóng vì menu ẩn vẫn chiếm chỗ và làm trang rộng hơn màn hình), đóng khi cuộn trang hoặc đổi cỡ màn hình | components.css |
| Quản lý menu mở/đóng | `registerDropdown`, `openDropdown`, `closeDropdown`, `closeAllDropdowns` (classic script dùng `window.MyDropdowns`) | [`dropdowns.js`](../js/components/dropdowns.js) |
| Nút icon (loa, yêu thích) | `.icon-btn` (+`.favorite.active` đỏ `#dc2626`, `.btn-speak`/`.favorite` của từ đã thuộc xanh lá `#16a34a`): icon trần chỉ màu `--primary-text` (§1), không nền, không viền; ô 34px, vùng chạm 44px trên màn cảm ứng (`::after`); hover mờ nhẹ, bấm thu nhỏ, `:focus-visible` vòng mờ màu chủ đạo. Dùng ở Trắc Nghiệm, Từ điển, Sổ từ sai, Thẻ Nhớ | components.css |
| Card từ vựng | `.vocab-grid > .vocab-card` (+`.learned`) | components.css |
| Badge | `.badge-level.a1/.a2`, `.badge-pos`, `.hero-badge` | components.css / style.css |
| Nút đáp án | `.quiz-options-grid > .quiz-option-btn` (+`.correct/.incorrect`) | components.css |
| Hộp thoại xác nhận/thông báo | `showNotificationModal({ title, message, type, confirmText, secondaryText })` → `Promise<boolean>` (true khi bấm nút chính). Một khung `.app-notification-card`; icon trần 44px màu trạng thái §2.4 (không nền tròn); nút chính tô màu theo `type`, nút phụ (`secondaryText`) là `.btn-3d-secondary` đứng trước nút chính; nhãn mặc định "Đã Hiểu". Khối nội dung tuỳ chọn: `contentHtml` (HTML đã escape, ví dụ `wordListHtml`) nằm giữa mô tả và nút, bấm trong đó qua `onContentClick(root, target)` (ví dụ `handleWordListClick`); `message` rỗng thì ẩn dòng mô tả; modal dài thì cả thẻ cuộn (không cuộn lồng); modal có `contentHtml` bỏ qua chạm trong 300 ms đầu (chạm đúp lên nút mở). Icon riêng: `iconHtml` + `iconClass` (`is-gift` vàng cam). Mẫu: lời chúc mừng khi Mở Quà A2 Nâng Cao ở Lộ trình (một nút, không hỏi xác nhận) | [`notification-modal.js`](../js/components/notification-modal.js) |
| Toast | `showToast({ message, type, duration })` | notification-modal.js |
| Dòng hướng dẫn ngắn | `<p class="help-note">` — chỉ chữ muted, từ khoá in đậm màu chủ đạo, không nền, không viền; dùng giải thích thuật ngữ/quy tắc (SRS, Checkpoint, "đã học", cách tính xếp hạng) ngay chỗ người dùng cần. Số liệu trong câu (80%, 20 câu, 3 lần…) lấy từ `policy.js`, không gõ cứng. Đặt khoảng cách bằng class riêng của trang, không `style=""` | components.css |
| Thanh tiến độ | `<div class="progress-bar"><div class="progress-bar-fill" style="width: N%"></div></div>`; cao 8px, `.is-md` 10px, `.is-lg` 12px; phần đầy mặc định gradient màu chủ đạo, `.is-success` xanh lá (tổng tiến độ), `.is-mystery` vàng → chủ đạo (chặng bí ẩn). Khoảng cách/flex do class riêng của trang (`.stage-progress`, `.fill-blank-progress`) | components.css |
| Trạng thái trống | `.empty-state` > `.empty-state-icon` (icon trần 44px; `.is-success` / `.is-error`) + `.empty-state-title` + `.empty-state-text` + `.empty-state-actions`; phẳng, không viền, không nền. Dùng cho danh sách chưa có gì, không tìm thấy hoặc không tải được (Sổ từ sai, Từ điển, Bảng Xếp Hạng) | components.css |
| Số liệu đếm của danh sách | `.count-text` (chữ trần đậm, màu `--secondary-blue`; `.is-error` đỏ, số trong `<strong>`): "880 từ vựng" ở Từ điển, "Số từ cần luyện N" ở Sổ từ sai | components.css |
| Dòng tiến độ câu khi làm bài | `.quiz-header` > `.quiz-progress-text` ("Câu x / y") + `.quiz-score-text` ("Điểm: N đúng", chữ trần, không nền); dùng cho Trắc Nghiệm và Điền Từ | components.css |
| Skeleton loading | `.skeleton-shimmer` cho từng mảnh (kích thước do CSS trang đặt), thêm `.on-color` khi nằm trên nền màu chủ đạo (header); danh sách đang tải: `<div class="skeleton-rows"><span class="skeleton-shimmer"></span>…</div>` (hàng 44px). Một hiệu ứng duy nhất `skeletonShimmer` theo màu theme; không viết shimmer/pulse riêng | components.css |
| Pháo giấy ăn mừng | `launchConfetti(container, { count, duration })` — tự bỏ qua khi tắt "Chuyển Động Mượt"; CSS `.confetti-*` | [`confetti.js`](../js/components/confetti.js) + components.css |
| Âm thanh hiệu ứng | `sfx.key()`, `sfx.hit(combo)` (thang ngũ cung liền mạch: nốt đầu của combo sau = nốt cuối combo trước, `comboNotes`), `sfx.result()`, `sfx.miss()`, `sfx.wrong()`, `sfx.tick()`, `sfx.milestone(combo)` (lấp lánh đúng một quãng tám trên nốt cuối của combo — không dùng giai điệu riêng cao hơn, vì tiếng ting kế tiếp sẽ nghe như tụt xuống), `sfx.fanfare()`, `sfx.end()`, `sfx.taken()` (Web Audio, không cần file). Trả lời một câu (Trắc Nghiệm, Ghép Câu, Điền Từ, Sổ từ sai): `sfx.answer(correct, session.streak())` — đúng cao dần theo chuỗi đúng liên tiếp, mỗi 5 câu thêm tiếng mốc; sai "bẹp". Ghép Câu: `sfx.key()` khi đặt/bỏ mảnh từ; Flashcard: `key` khi lật, `hit` khi "Đã thuộc". sfx **tự im** khi tắt "Âm Hiệu Ứng" — không thêm nút loa riêng trong màn chơi | [`sfx.js`](../js/shared/sfx.js) |
| Giọng đọc | `audioPlayer.speak(text)` khi người dùng **bấm nút loa** (luôn đọc); `audioPlayer.speakAuto(text)` cho mọi lần **tự đọc** (khen ở Trắc Nghiệm, tự đọc câu/từ, đọc từ khi phá thẻ Mưa Từ) — im khi tắt "Giọng Đọc" | [`audio.js`](../js/shared/audio.js) |
| Công tắc âm thanh | Mục "Cài Đặt" trong menu tài khoản (`.auth-sound-section`, gồm cả Chuyển Động Mượt): hai dòng `.toggle-row[role=switch]` (Âm Hiệu Ứng, Giọng Đọc) + `.toggle-switch`; trạng thái `soundPrefs` (`js/core/sound-prefs.js`, localStorage `myenglishlib_sound_prefs`, không đồng bộ tài khoản). Bật lại thì nghe thử (`key` / "Hello") | [`sound-settings.js`](../js/components/sound-settings.js), components.css |
| Thông Báo + Cài Ứng Dụng | `.auth-app-section` trong menu tài khoản, liền ngay dưới `.auth-sound-section` (không tiêu đề riêng): công tắc **Thông Báo** là dòng cuối của mục Cài Đặt, sau đường kẻ là dòng hành động **Cài Ứng Dụng** là `.toggle-row` không có `role=switch` và không `.toggle-switch` (ẩn khi đang mở app đã cài; iOS/Firefox mở modal hướng dẫn); công tắc Thông Báo `.toggle-row[role=switch]` (nhãn đổi thành "Thông Báo Bị Chặn" khi trình duyệt chặn). Chỉ xin quyền khi người dùng bấm; không banner mời cài. Gửi thông báo hệ thống bằng `notifySystem({ title, body, url?, tag? })` (tự bỏ qua khi tab đang hiện hoặc chưa bật) | [`app-settings.js`](../js/components/app-settings.js), [`system-notify.js`](../js/components/system-notify.js), style.css |
| Công tắc gạt (dùng chung) | `<button class="toggle-row" role="switch" aria-checked>` chứa `.toggle-row-icon`, `.toggle-row-label`, `.toggle-switch`; phẳng, cả dòng là vùng bấm, trạng thái đọc từ `aria-checked` | components.css |
| Icon | `ICONS.<tên>(size, strokeWidth)` — thêm icon mới vào registry này | [`icons.js`](../js/utils/icons.js) |
| Ghép Cặp | Engine `MatchGameEngine` (`start(words, { ranked, mode })`), CSS `.mg-*` trong `css/match-game.css`: một khung `.mg-card` (viền + bóng, cùng kiểu khung Mưa Từ `.wr-board`), thẻ `.mg-tile.is-en/.is-vi/.is-audio`, trạng thái `.is-selected/.is-ok/.is-bad/.is-down/.is-hint/.is-gone`, chọn thẻ có cú nén-bật `.is-pop` (JS thêm một lần), ghép đúng thì thẻ bung sáng rồi vỡ thành Hạt (`burstFrom`, ngoại lệ Hạt cho từng cặp đúng của game này); quy tắc ở `match-rules.js`; chọn chế độ (Ghép Thẻ / Thẻ Loa / Thẻ Úp) dùng hàng "Chế Độ" chung `.setup-seg` | [`match-game.js`](../js/engines/match-game.js), [`match-rules.js`](../js/core/practice/match-rules.js) |
| Thẻ chặng (Lộ Trình) | `.roadmap-stage-card` (mockup duyệt 2026-11-30): hàng tag `.stage-tags` (cấp độ, huy hiệu, `.stage-next-badge` "Đang Học" cho chặng chưa xong đầu tiên) + trạng thái chữ trần `.stage-status` ("47/80 từ" / `.is-done` "Hoàn Thành") → thanh tiến độ → đúng hai nút: Học Thẻ (`.btn-3d-primary`) và Checkpoint (`.btn-3d-secondary`, đã qua thì dấu tích + điểm). Không tiêu đề, không mô tả, không nút Luyện Tập/Từ Điển. ≤900px ẩn vòng tròn, số chặng thành tag `.stage-num`, hai nút chia đôi một hàng. Món Quà Bí Ẩn `.mystery-stage-card` đứng sau chặng 10: đủ 880 từ thì có nút Mở Quà; bấm là nhận luôn (pháo giấy + modal chúc mừng một nút), hộp biến mất và chặng 11 A2 Nâng Cao hiện đúng mẫu thẻ chặng (mockup duyệt 2026-11-30). Tiêu đề "Bản Đồ N Chặng" đếm chặng đang hiện | [`roadmap-page.js`](../js/pages/roadmap-page.js), roadmap.css |
| Mục tiêu hôm nay | Vòng tiến độ `.daily-goal` (`--goal-ratio` 0..1, xanh lá khi đạt) trong thẻ Tổng Quan, "Đổi Mục Tiêu" mở `.chip-selector` ngay tại chỗ; quy tắc ở `dailyGoalProgress`; ăn mừng (toast + `celebrate()` + kèn, một lần/ngày) do `daily-goal-celebrate.js` nghe `EVENTS.DAILY_GOAL_REACHED` | [`roadmap-page.js`](../js/pages/roadmap-page.js), [`daily-goal.js`](../js/core/progress/daily-goal.js), [`daily-goal-celebrate.js`](../js/components/daily-goal-celebrate.js) |
| Tự Chuyển Câu | `mountAutoAdvanceSwitch(slot)` (công tắc chỉ chữ + công tắc cạnh "Đổi Thiết Lập Bài"/"Quay Lại Danh Sách", ẩn ở Mưa Từ), `autoAdvanceAfterCorrect(nextBtn, kind)` gọi ngay sau câu trả lời đúng (không gọi khi khôi phục); nút Next có `.is-auto-advancing` (thanh đếm ngược); thời gian ở `autoAdvanceDelay` | [`auto-advance.js`](../js/components/auto-advance.js), [`core/practice/auto-advance.js`](../js/core/practice/auto-advance.js) |
| Hạt | `answerBurst(el, streak)`, `starBurst(el)`, `heartBurst(el)`, `burstAt(x, y, opts)`; mức theo chuỗi đúng ở `answerBurst` của core | [`particles.js`](../js/components/particles.js), [`feedback.js`](../js/core/motion/feedback.js) |
| Hoạt ảnh | `withViewTransition(update)` (chuyển câu), `countUp(el, to)` (điểm đếm lên); ăn mừng lớn `celebrate()` ở confetti.js | [`motion.js`](../js/components/motion.js), [`confetti.js`](../js/components/confetti.js) |
| Avatar người dùng | `avatarHtml(name, photoURL, className?)` → ảnh `.avatar` (32px) hoặc vòng chữ cái đầu `.avatar.avatar-fallback`; `.is-lg` 52px; gọi `bindAvatarFallback(root)` sau khi gắn HTML để ảnh lỗi lùi về chữ cái. Cỡ/viền khác thì trang thêm class riêng (Bảng Xếp Hạng: `.avatar-circle`, `.avatar-circle-sm`). Không tự viết `<img>` + chữ cái đầu riêng | [`avatar.js`](../js/components/avatar.js), components.css |
| Dòng kỷ lục | `<div class="record-badge">Kỷ lục của bạn: N</div>`: chữ trần màu chủ đạo, không nền; `.is-new` ("Kỷ lục mới!") cũng chữ trần màu chủ đạo, chỉ thêm hoạt ảnh nảy lên. Dùng cho màn kết quả mọi mini-game (Mưa Từ, Ghép Cặp, Chơi Chung); khoảng cách đặt bằng CSS của trang | components.css |
| Bảng xếp hạng mini-game | `mountScoreBoard(el, { gameId, title: [game, chế độ?], stats, signIn })` → `{ load(best), destroy() }`. Một mẫu cho mọi game có điểm (Mưa Từ, Ghép Cặp, game sau): top 10, huy chương top 3 `.sb-medal-1..3`, avatar `.avatar` (component chung), hàng xen kẽ `.sb-row`, hàng "của bạn" `.is-me` (ngoài top thì tách ở `.sb-self` bằng nét đứt), đang tải `.skeleton-rows`, trống/lỗi `.sb-note` (+ nút Thử Lại), khách thấy chữ + nút phụ Đăng Nhập `.sb-actions` (không nền). Engine chỉ đặt chỗ, lưu điểm của mình rồi gọi `load(best)`; `signIn` do trang truyền vào. Hàng nào hiện do `scoreBoardView` quyết định (test ở `tests/game-score-board.test.js`). Lượt không tính xếp hạng thì không đặt bảng | [`score-board.js`](../js/components/score-board.js), [`game-score-board.js`](../js/core/game-score-board.js), components.css |
| Bảng Xếp Hạng cộng đồng | `leaderboard.html` + `js/pages/leaderboard.js`: bục top 3 (huy chương là icon trần, bục là khối màu phẳng có cạnh đáy cứng, không bóng mờ; số hạng chữ tối cùng tông bục, ≥ 3:1) → hàng `.leaderboard-row` hạng 4–20. Bạn chỉ hiện **một lần**: trong bảng thì hàng của bạn nổi bằng nền `--theme-pill-active` (không viền; trên bục là tên + "(Bạn)"); ngoài top 20 thì thêm hàng `.leaderboard-self` (cùng mẫu hàng, nét đứt phía trên). Tên và trạng thái mỗi thứ một dòng, dài thì cắt "…" (nhãn "(Bạn)" luôn còn); trạng thái là chữ trần ngắn ("11 phút trước"), không pill, do `activityStatus` quyết định (khách: "Chưa đăng nhập"); `isRankVisible` quyết định có hàng riêng | [`leaderboard-rank.js`](../js/core/leaderboard-rank.js), leaderboard.css |
| Màn kết quả bài luyện tập | `renderResultScreen(container, input, handlers, { celebrate })` → `{ destroy() }`; vừa làm xong thì tông `high` (≥ 80% / qua Checkpoint) phát `fanfare` + pháo giấy, còn lại `result`; khôi phục kết quả cũ truyền `celebrate: false`; logic thuần `resultLayout(input)`. Class `.rs-card`, `.rs-icon.low/.mid/.high` (icon trần, màu theo mức điểm, không nền tròn: dấu tích khi đạt, mũi tên làm lại `ICONS.refresh` khi < 50% hoặc trượt Checkpoint), `.rs-status.pass/.fail`, `.rs-list > .rs-row`, `.rs-perfect`, `.rs-actions` (1 `.btn-3d-primary`, `.rs-secondary` ≤2 `.btn-3d-secondary`, `.rs-link`) | [`result-screen.js`](../js/components/result-screen.js), components.css |
| Màn kết quả mini-game | `renderGameResult(container, { label, score, unit, record, stats, missed, primary, secondary })` → `{ card, slot, setRecord(text, isNew), destroy() }`; mẫu chung cho Mưa Từ, Ghép Cặp, Chơi Chung và game sau (mockup duyệt 2026-11-29). Thứ tự cố định: nhãn `.gr-label` → điểm `.gr-score` (52px, đếm lên rồi nảy) → đơn vị `.gr-unit` → `.record-badge` → số liệu `.gr-stats` (một hàng; điện thoại ≤480px thành lưới 2 cột cân đối, không để mục lẻ rơi xuống dòng) → ô riêng `slot` (`.gr-slot`: gắn bảng xếp hạng bằng `mountScoreBoard(slot, …)` hoặc khối riêng như điểm hai người) → danh sách từ bị lỡ (`missedWordItem(w)` → cùng `.rs-list` với màn kết quả bài luyện) → nút (1 chính + tối đa 2 phụ, `.rs-actions`). Dựng HTML ở `gameResultHtml` (test ở `tests/game-result.test.js`). Engine không tự vẽ màn kết quả | [`game-result.js`](../js/components/game-result.js), components.css |

- `type` của modal/toast: `warning` · `error` · `info` · `success`.
- Hộp thoại dùng `showNotificationModal` / `showToast` (giữ đúng style và theme) thay cho `alert()` / `confirm()` của trình duyệt.
- Chuỗi người dùng nhập/dữ liệu ngoài đưa vào `innerHTML` phải qua [`js/utils/sanitize.js`](../js/utils/sanitize.js).

---

## 7. Bẫy cần biết

- **`.mochi-header svg { display: none !important }`**: mọi SVG trong header bị ẩn, trừ danh sách ngoại lệ ngay bên dưới rule đó trong `style.css`. SVG mới trong header phải được thêm vào danh sách ngoại lệ.
- **`.setup-grid svg { display: none !important }`**: icon trong setup field bị ẩn có chủ đích.
- **Class chết** (giữ lại từ bản Mochi gốc, đang `display: none !important`): `.mochi-hero-banner`, `.mochi-footer`, `.pill-bar`, `.brand-icon`, `.brand-title-group span`. Site không có hero và footer.
- **Không dùng `?v=`** trong `<script src>`, `<link href>` hay `import`: cùng một module nạp dưới hai URL sẽ chạy hai lần (từng làm `auth.js` khởi tạo hai lần). Độ mới do header `no-cache` trong `firebase.json` lo.
- **Biến chưa định nghĩa**: `--text-dark`, `--card-bg` đang được dùng nhưng không khai báo ở đâu. Dùng `--text-primary`, `--white` thay thế. Không có `--radius-card`: khung câu của bài luyện dùng `--radius-round`.
- **Vùng chạm ≥ 44px trên màn cảm ứng** (`@media (pointer: coarse)`) cho **mọi** phần tử bấm được, không chỉ header/menu (nút mở menu tài khoản, `.toggle-row`, chấm màu, `.icon-btn`, nút segmented…). Nút nhìn nhỏ hơn thì nới vùng chạm bằng `::after` vô hình, kích thước nhìn thấy giữ nguyên.
- **Chữ gợi ý bàn phím** ("nhấn Space", "(1)", "(2)", phím tắt) chỉ hiện với chuột: bọc trong phần tử ẩn dưới `@media (hover: none), (pointer: coarse)` (mẫu `.flashcard-key-hint`).
- **Phần tử nổi** (chữ thưởng, nhãn, tooltip) gắn vào chính phần tử nó chú thích hoặc nằm bên trong phần tử đó, không đặt bằng toạ độ px cố định tính từ mép khung: bố cục HUD/hàng đổi theo cỡ màn hình nên toạ độ cố định rơi lên chỗ khác ở 390px (từng làm chữ "+5s" của Ghép Cặp đè lên điểm). Ví dụ đúng: thưởng giờ hiện ngay trong ô đồng hồ (`showBonus`).
- **Header dính đầu trang** (`position: sticky; top: 0; z-index: 900` — dưới modal/toast ≥1000, nên phần tử mới cần nổi trên header phải có z-index cao hơn; không đặt `overflow: hidden` lên tổ tiên của header, nếu không sticky mất tác dụng); trên mobile bottom nav là `fixed`, `.app-shell` có `padding-bottom` để tránh bị che và `html` có `scroll-padding-bottom` cùng cỡ (+12px) nên `scrollIntoView` dừng ngay trên nav — phần tử `fixed`/`sticky` mới ở đáy màn hình phải tính đến 64px + `env(safe-area-inset-bottom)` này.

---

## 8. Checklist trước khi coi là xong

- [ ] Mọi màu thương hiệu qua token (§2.1); chữ màu chủ đạo dùng `--primary-text`/`--secondary-text`, chữ trên nền chủ đạo dùng `--on-primary`; màu trạng thái theo bảng §2.4.
- [ ] Đã xem giao diện ở ít nhất 3 theme: `dusty-rose`, `ocean`, `chamomile` (pastel), và thêm override pastel nếu chữ bị chìm.
- [ ] Font size từ thang §3, bo góc bằng token §4.1.
- [ ] **Không outline/viền để nhấn mạnh (§4.4):** nhấn bằng màu chủ đạo hoặc in đậm; `<kbd>`, đoạn trích, banner, ghi chú, số liệu không có viền và không có nền.
- [ ] **Một lớp viền (§4.4):** không khối không-tương-tác nào có hơn một tầng khung (viền hoặc bóng card) tính từ nó lên `body`.
- [ ] **Icon trần, chữ ngắn (§1):** không nền quanh icon; mỗi ghi chú một ý, không lặp thông tin giữa các khối.
- [ ] **Hoạt ảnh (§4.3):** dùng token lò xo/thời lượng, Hạt chỉ cho thành tích, tắt công tắc "Chuyển Động Mượt" vẫn thấy đúng trạng thái cuối.
- [ ] Nút tương tác có bóng 3D + `:active` lún xuống đúng độ sâu.
- [ ] Đã xem ở 375px và ≥1280px; không cuộn ngang; bottom nav không che nội dung.
- [ ] **Màn cảm ứng (§7):** mọi phần tử bấm được có vùng chạm ≥ 44px; không còn chữ gợi ý bàn phím; phần tử nổi không đè lên chữ hay nút nào ở 390px.
- [ ] **Mẫu chung (§6):** khối đã có mẫu chung thì dùng mẫu, không hardcode bản riêng; chưa có mẫu thì đã hỏi chủ repo trước khi làm mẫu mới.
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
| 2 | Ba bộ màu xanh/đỏ "đúng/sai" khác nhau | Cao | Flat-UI (`#2ecc71`/`#e74c3c`) còn ở badge đếm và vài chỗ cũ (đáp án quiz + chấm chuỗi đã theo §2.4), Duolingo (`#58cc02`/`#ea2b2b`) ở scramble, Tailwind (`#16a34a`/`#dc2626`) ở modal & learned. Nên gom thành token `--success-*` / `--error-*` theo bảng §2.4 |
| 3 | Lạm dụng `!important` | Trung bình | 165 lần: style.css 68, components.css 57, roadmap.css 17, fill-blank.css 13, scramble.css 10 |
| 4 | Inline style trong HTML và template JS | Trung bình | 56 thuộc tính `style=""` trong 9 file HTML; ~240 chỗ trong JS (nhiều nhất: `mistakes-page.js` 51, `test-page.js` 27, các engine 20+) |
| 5 | Thang font-size phân mảnh | Trung bình | 30 giá trị khác nhau, gồm nhiều số lẻ (13.5, 14.5, 12.5, 15.5, 11.5, 9.5, 8.5) |
| 6 | Bo góc viết cứng | Thấp | 4, 6, 9, 10, 14, 18, 20, 28px cạnh các token |
| 7 | Biến CSS chưa định nghĩa | Trung bình | `--text-dark` (3 chỗ CSS + JS), `--card-bg` → rơi về giá trị mặc định của trình duyệt. (`--radius-card` ở fill-blank, scramble đã đổi sang `--radius-round`) |
| 8 | Breakpoint không thống nhất | Thấp | 12 media query khác nhau (380, 440, 480, 600, 640, 768, 820, 900, 1060…) |
| 9 | Accessibility | Trung bình | Chỉ dropdown có `:focus-visible`; 7 chỗ `outline: none`; không có `prefers-reduced-motion`; `aria-*` rất ít (0 ở index, leaderboard, mistakes) |
| 10 | ~~`confirm()` của trình duyệt~~ | Đã xử lý | Modal riêng `#testConfirmModal` của `test.html` (kèm `confirm()` dự phòng) đã thay bằng `showNotificationModal` |
| 11 | ~~Lệch phiên bản cache-busting~~ | Đã xử lý | Bỏ toàn bộ `?v=`, thay bằng header `Cache-Control: no-cache` trong `firebase.json` |
| 12 | Fallback màu ocean trong `var()` | Thấp | `leaderboard.css` dùng `var(--primary-blue, #4786e3)` — fallback không bao giờ đúng theme; bỏ fallback |
| 13 | z-index không có thang | Thấp | Giá trị rải rác 1 → 999999; nên có token `--z-dropdown`, `--z-modal`, `--z-toast` |
