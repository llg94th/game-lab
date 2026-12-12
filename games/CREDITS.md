# Nguồn asset các bản chơi thử

Mọi hình, hiệu ứng, nhạc và tiếng trong `01-sand-funnel`, `02-one-line-defense`, `03-firefly-shepherd`, `05-prism-burst`, `06-mirror-twins` (Mirrorlings), `07-melting-floor`, `10-orbit-courier` (Gravity Parcel), `11-tiny-tide` (Moonpull), `13-rope-bridge-rush`, `09-magnet-stack` (Flipstack), `04-domino-town`, `18-swarm-lighthouse`, `20-rewild` (Rillbloom), `21-tiny-colony` (Loamhold), `22-hollow-bell` (Gloamtoll) và `brand/` đều **tự tạo bằng code** trong repo này (mỗi game mới có thêm `CREDITS.md` riêng):

- Hình: Canvas 2D vẽ trực tiếp (`game.js` từng game, `brand/brand.html`).
- Âm thanh và nhạc: tổng hợp tất định trong `_lib/sfx.js` (oscillator, nhiễu, envelope), không dùng mẫu âm thanh ngoài. Nhạc nền mọi Reel là nhạc tự tổng hợp (kiểu `arcade`, `chill`, `ambient`), không dùng nhạc thư viện Facebook hay nhạc có bản quyền.
- Font: font hệ thống Windows (Arial Black / Impact, Segoe UI Emoji) chỉ dùng để render chữ vào video và ảnh.
- Thư viện: `playwright-core` (Apache-2.0) chỉ để quay; FFmpeg trong `tools/`.

Không có asset bên thứ ba.
