# Phát âm – luyện phát âm tiếng Anh (giọng Mỹ) theo từng âm

Web app tĩnh, chạy trên GitHub Pages. Dùng Safari trên iPhone (cần HTTPS cho micro).

- `index.html`, `style.css`, `js/` – ứng dụng (JavaScript thuần dạng module, không cần build).
- `data/sounds.json` – lưới âm; `data/content.json` – nội dung từng âm (cặp từ, từ, câu).
  Thêm nội dung rồi chạy `node data/validate.mjs` để kiểm tra.
  Từ bắt buộc trong mỗi câu và `data/homophones.json` do `data/build-focus.mjs` tạo ra (cách chạy ghi ở đầu file).
- `data/talk.json`, `js/talk.js`, `js/ai.js` – Quick Talk: 100 câu hỏi, luồng trả lời, nhận xét qua Gemini (miễn phí) hoặc OpenAI.
  Khoá API do người dùng nhập trong app, chỉ lưu trong localStorage. KHÔNG bao giờ đưa khoá vào repo.
- `js/score.js` – chấm điểm từ kết quả nhận dạng giọng nói (hàm thuần, dễ thay bằng engine khác).
- `speechtest.html` – trang thử nhận dạng giọng nói. `classic/` – bản shadowing đầu tiên.

Tiến độ lưu trong localStorage của trình duyệt. Mục "Nhật ký kỹ thuật" ở cuối trang chủ để sao chép log khi cần báo lỗi.

## Đăng nhập và đồng bộ

Đăng nhập Google (Firebase, project `shadowing-7ec92`, gói Spark) là tuỳ chọn. Tiến độ nằm trong tài liệu Firestore `users/{uid}`, quy tắc ở `firestore.rules`. `js/merge.js` gộp dữ liệu các máy, `js/sync.js` điều phối, `js/cloud.js` gọi Firebase. Khoá AI không được đồng bộ. `js/vendor/firebase.js` là bản firebase 13.5.1 đóng gói bằng esbuild.

## Dialogues

50 hội thoại nằm trong `data/dialogues.txt` (dễ sửa bằng tay). Sửa xong chạy `node data/build-dialogues.mjs` để kiểm tra và tạo `data/dialogues.json`. `js/dialogue.js` chạy hội thoại, `scoreLine` trong `js/score.js` chấm từng lượt.
