# Shadowing – app luyện phát âm cá nhân

Web app tĩnh (không cần server, không cần Mac). Gồm: index.html, style.css, app.js, sw.js, manifest.webmanifest và các icon.

## 1. Đưa lên một chỗ host có HTTPS
Safari chỉ cho dùng micro trên trang HTTPS, nên cần đưa cả thư mục này lên một host tĩnh miễn phí, ví dụ
Netlify, Cloudflare Pages hoặc GitHub Pages. Không cần cấu hình gì thêm, chỉ cần upload nguyên thư mục.

## 2. Cài lên iPhone
1. Mở link bằng **Safari**, bấm "Ghi âm" và chọn **Cho phép** micro.
2. Bấm nút Chia sẻ → **Thêm vào Màn hình chính**.
3. Từ lần sau mở bằng icon trên màn hình chính, app chạy được cả khi không có mạng.

## 3. Dùng
- **Dán văn bản**: mỗi dòng một câu, giọng máy của iPhone đọc mẫu.
- **File audio**: chọn mp3/m4a/wav. Có file phụ đề .srt/.vtt thì cắt câu theo phụ đề, không có thì tự cắt theo khoảng lặng.
- Mỗi câu: Nghe mẫu → Ghi âm → Nghe so sánh. Nút Shadowing vừa phát mẫu vừa ghi âm (nên đeo tai nghe).

## 4. Cập nhật app
Sau khi sửa file nào, đổi số trong `const VERSION = 'shadowing-v1'` ở sw.js (v2, v3…) rồi upload lại, để điện thoại tải bản mới.

## 5. Giới hạn hiện tại
- Bản ghi giọng của bạn chỉ giữ trong lúc đang luyện, thoát bài là mất.
- Chưa chấm điểm phát âm.
