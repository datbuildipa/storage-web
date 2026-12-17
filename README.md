# GitHub Storage Manager

Hệ thống quản lý lưu trữ đám mây cá nhân chuyên nghiệp kết hợp trải nghiệm **Google Drive** với hạ tầng lưu trữ **GitHub Releases** và triển khai tĩnh hoàn toàn trên **GitHub Pages** — không cần VPS, không backend riêng, không database bên ngoài và không dùng proxy bên thứ ba không đáng tin cậy.

---

## 1. Kiến trúc 3 Repository Độc lập

Hệ thống tách biệt hoàn toàn mã nguồn giao diện web và kho dữ liệu người dùng:

1. **`storage-web`** *(Public hoặc Private có GitHub Pages)*: Chỉ chứa mã nguồn website React + TypeScript + Vite và workflow GitHub Actions triển khai GitHub Pages. **Tuyệt đối không lưu file người dùng tại đây** (hệ thống có cơ chế tự động nhận diện và khóa bảo vệ repository này).
2. **`storage-private`** *(Bắt buộc là **Private Repository**)*: Lưu trữ toàn bộ file cá nhân/riêng tư dưới dạng GitHub Release Assets cùng tệp chỉ mục riêng `.github-storage/metadata.v1.json`. Không tạo liên kết công khai, không rò rỉ bất kỳ thông tin nào sang kho Public.
3. **`storage-public`** *(Bắt buộc là **Public Repository**)*: Lưu trữ các file chia sẻ công khai dưới dạng GitHub Release Assets cùng tệp chỉ mục `.github-storage/metadata.v1.json` riêng của kho Public. Cung cấp đường dẫn tải trực tiếp (`browser_download_url`) để người nhận tải ngay không cần đăng nhập GitHub.

> **Lưu ý mở rộng:** Tên các Repository không bị cố định (hardcode). Bạn có thể đặt tên bất kỳ và thêm nhiều Repository lưu trữ Private hoặc Public khác nhau trong trang **Kho lưu trữ (Repos)** hoặc **Cài đặt (Settings)**.

---

## 2. Yêu cầu hệ thống & Cài đặt dự án

- **Node.js**: `>= 20.x` (khuyến nghị `22 LTS` hoặc mới hơn)
- **npm**: `>= 10.x`

```bash
# 1. Cài đặt toàn bộ thư viện
npm install

# 2. Chạy môi trường phát triển tại localhost
npm run dev
```

Mở trình duyệt tại địa chỉ hiển thị trên terminal (mặc định `http://localhost:5173`).

---

## 3. Tạo Repository lưu trữ trên GitHub

Đăng nhập vào tài khoản GitHub của bạn và tạo các Repository sau:

1. Tạo Repository **Private** (ví dụ `storage-private`):
   - Chọn chế độ **Private**.
   - Khuyến nghị tích chọn **Add a README file** (nếu để trống 0 commit, hệ thống cũng tự động khởi tạo commit đầu tiên khi tạo Release).
2. Tạo Repository **Public** (ví dụ `storage-public`):
   - Chọn chế độ **Public**.
   - Tích chọn **Add a README file**.

---

## 4. Tạo GitHub Fine-grained Personal Access Token (Quyền tối thiểu)

Để đảm bảo an toàn tối đa theo nguyên tắc đặc quyền tối thiểu (*Least Privilege*):

1. Truy cập **GitHub Settings** -> **Developer settings** -> **Personal access tokens** -> **Fine-grained tokens** -> **Generate new token**.
2. Đặt tên Token (ví dụ: `GitHub-Storage-Manager`) và chọn thời hạn hiệu lực phù hợp.
3. Tại mục **Repository access**:
   - Chọn **Only select repositories**.
   - Chỉ chọn đúng các Repository lưu trữ của bạn (ví dụ: `storage-private` và `storage-public`). **Không cần** cấp quyền trên `storage-web` hay các dự án mã nguồn khác.
4. Tại mục **Permissions** -> **Repository permissions**:
   - **Contents**: chọn **Read and write** *(bắt buộc để tạo GitHub Releases, tải lên/xóa Release Assets và đồng bộ tệp `.github-storage/metadata.v1.json`)*.
   - **Metadata**: **Read-only** *(tự động bật mặc định bởi GitHub)*.
   - Tất cả các quyền khác giữ nguyên **No access**.
5. Nhấn **Generate token** và sao chép mã `github_pat_...` để đăng nhập vào ứng dụng.

---

## 5. Kiểm tra chất lượng, Build Production & Preview

```bash
# Kiểm tra kiểu dữ liệu TypeScript nghiêm ngặt
npm run typecheck

# Kiểm tra quy chuẩn mã nguồn ESLint
npm run lint

# Chạy bộ kiểm thử tự động (Vitest)
npm test

# Đóng gói bản Production vào thư mục dist/
npm run build

# Chạy thử bản Production tại localhost
npm run preview
```

---

## 6. Triển khai tự động lên GitHub Pages

Dự án đã cấu hình sẵn workflow CI/CD tại `.github/workflows/deploy.yml` cùng cơ chế định tuyến SPA không lỗi 404 (`public/404.html` + `index.html` + `public/.nojekyll`):

1. Đẩy mã nguồn lên nhánh `main` của Repository `storage-web`.
2. Trên GitHub của `storage-web`, mở **Settings** -> **Pages**.
3. Tại mục **Build and deployment** -> **Source**, chọn **GitHub Actions**.
4. Mỗi khi có commit mới trên `main` (hoặc kích hoạt thủ công trong tab **Actions** -> **CI & Deploy GitHub Pages** -> **Run workflow**), GitHub Actions sẽ tự động:
   - Cài đặt dependencies (`npm ci`)
   - Kiểm tra TypeScript (`npm run typecheck`)
   - Kiểm tra ESLint (`npm run lint`)
   - Chạy unit & integration tests (`npm test`)
   - Tự động tính `VITE_BASE_PATH` khớp với tên Repository (hoặc `/` nếu dùng Custom Domain) và build production
   - Triển khai trực tiếp lên GitHub Pages.

### Sử dụng Tên miền riêng (Custom Domain)
- Trong Repository `storage-web`, vào **Settings** -> **Secrets and variables** -> **Actions** -> tab **Variables**, tạo biến `CUSTOM_DOMAIN` (ví dụ `files.tenmiencuaban.com`), hoặc tạo file `public/CNAME` chứa tên miền.
- Workflow sẽ tự động đặt `VITE_BASE_PATH=/` và sinh tệp `dist/CNAME`.

---

## 7. Hướng dẫn cấu hình & Sử dụng các chức năng

1. **Kết nối & Chọn kho lưu trữ**:
   - Dán Fine-grained Token vào màn hình kết nối.
   - Chọn Repository mặc định cho **Private** và **Public**, đồng thời xác nhận tên Repository mã nguồn web để khóa bảo vệ.
2. **Tải file & Thư mục (Upload Manager)**:
   - Quyền mặc định khi tải lên luôn là **Private** để tránh vô tình công khai tài liệu nhạy cảm.
   - Hỗ trợ chọn 1 file, nhiều file, kéo thả trực tiếp vào thư mục đang mở hoặc chọn nguyên thư mục con (giữ nguyên toàn bộ cây đường dẫn ảo).
   - Hỗ trợ cấu hình số luồng tải song song (`1`–`6`), theo dõi tốc độ thực (`MB/s`), thời gian ước tính (`ETA`), hủy từng tác vụ, thử lại file lỗi và xử lý trùng tên (`Hỏi`, `Bỏ qua`, `Thay thế an toàn`, `Tự động đổi tên`).
3. **Tự động quản lý GitHub Releases**:
   - Hệ thống tự động tìm hoặc khởi tạo Release lưu trữ theo chuẩn `storage-YYYY-MM-001` (xoay vòng sang `002` khi đạt ngưỡng tối đa `1.000` assets/release).
   - Chỉ quản lý các Release mang dấu hiệu hệ thống (`<!-- github-storage-manager:managed-release:v1 -->`), bảo vệ tuyệt đối các Release phát hành phần mềm (`v1.0.0`, v.v.) nếu có trong cùng Repository.
4. **Quản lý File & Thư mục ảo (File Manager)**:
   - Giao diện List View (tích hợp **Virtualized List** mượt mà với hàng chục nghìn file) và Grid View.
   - Chuột phải (**Context Menu**) trên từng file/thư mục để Xem trước (Ảnh, Video, Âm thanh, PDF, Mã nguồn/Văn bản), Tải xuống, Sao chép link công khai, Đổi tên, Di chuyển thư mục, Đánh dấu Yêu thích, Xem SHA-256 & Metadata chi tiết hoặc Xóa.
5. **Chuyển đổi Private <-> Public an toàn**:
   - **Private -> Public**: Hiển thị cảnh báo công khai, tải luồng dữ liệu xác thực từ kho Private, đối chiếu kích thước và mã băm **SHA-256**, tải lên kho Public, cập nhật Metadata hai bên và **chỉ xóa asset nguồn sau khi xác minh đích hoàn tất 100%**.
   - **Public -> Private**: Hiển thị cảnh báo không thể thu hồi các bản sao người khác đã tải trước đó, chuyển dữ liệu kèm kiểm tra toàn vẹn sang kho Private, sau đó xóa asset công khai để vô hiệu hóa đường dẫn tải cũ.
6. **Khôi phục dữ liệu khi đổi máy tính / trình duyệt**:
   - Toàn bộ cấu trúc thư mục ảo, tên gốc Unicode, trạng thái yêu thích và mã băm SHA-256 được lưu trong `.github-storage/metadata.v1.json` ngay trên từng Repository tương ứng (Metadata Private chỉ nằm trong Repo Private).
   - Khi đăng nhập trên trình duyệt mới, hệ thống tự động đồng bộ và đối soát Metadata với danh sách Release Assets thực tế trên GitHub (kể cả tự động khôi phục các asset mồ côi nếu phiên tải trước bị ngắt đột ngột).

---

## 8. Giới hạn kỹ thuật & Nguyên tắc Bảo mật

### Giới hạn của nền tảng GitHub
- **Dung lượng mỗi File (Release Asset)**: Tối đa **dưới 2 GiB** (`2,147,483,647 bytes`) theo quy định chính thức của GitHub Releases. Hệ thống tự động kiểm tra trước khi tải lên và không hỗ trợ file rỗng `0 byte` trên Release Assets.
- **Số lượng Asset mỗi Release**: Tối đa **1.000 assets / Release** (hệ thống tự động xoay vòng tạo Release mới khi đầy).
- **API Rate Limit**: `5.000 requests/giờ` với tài khoản xác thực bằng PAT (hiển thị trực tiếp theo thời gian thực trên Dashboard và Sidebar).

### Giới hạn kỹ thuật CORS trên trình duyệt tĩnh (`*.github.io`)
- Các endpoint REST JSON tại `https://api.github.com` hỗ trợ đầy đủ header `Access-Control-Allow-Origin: *`, cho phép trình duyệt trên GitHub Pages thực hiện trực tiếp 100% thao tác: Xác thực, Thống kê Dashboard, Tạo/Xóa Release, Đọc/Ghi/Đồng bộ Metadata, Quản lý thư mục ảo, Đổi tên, Di chuyển, Xóa Asset, Sao chép link Public và Tải xuống qua điều hướng trình duyệt.
- Tuy nhiên, hai tên miền truyền tải luồng nhị phân của GitHub là **`https://uploads.github.com`** (nhận `POST` binary asset) và **`https://objects.githubusercontent.com`** (đích `302 Redirect` khi đọc binary stream qua JS `fetch`) hiện **không trả về CORS header** cho các preflight request từ tên miền web tĩnh (`https://<user>.github.io`).
- Tuân thủ nghiêm ngặt yêu cầu **không dùng dữ liệu giả và không tự ý gửi Token qua proxy bên thứ ba không đáng tin cậy**, hệ thống xử lý minh bạch như sau:
  1. **Khi chạy tại máy cá nhân (`npm run dev` hoặc `npm run preview`)**: Vite tích hợp sẵn cầu nối stream nội bộ ngay trên `localhost` (`/__local_gh_uploads` và `/__local_gh_asset`, truyền luồng trực tiếp tới GitHub không lưu đệm RAM), giúp toàn bộ tính năng Upload `< 2 GiB`, Xem trước file Private và Chuyển đổi `Private <-> Public` hoạt động trọn vẹn 100%.
  2. **Khi chạy trực tiếp trên GitHub Pages (`*.github.io`)**: Công cụ chẩn đoán trong **Cài đặt -> Kết nối API & Chẩn đoán CORS** sẽ thông báo rõ trạng thái này. Nếu muốn upload nhị phân trực tiếp từ `*.github.io` mà không cần mở localhost, bạn có thể tự triển khai một **Cloudflare Worker cá nhân** (thuộc quyền sở hữu riêng của bạn) và điền URL HTTPS vào mục *URL Relay cá nhân tự triển khai* trong Cài đặt:

<details>
<summary>Mã mẫu Cloudflare Worker cá nhân tự triển khai (Tùy chọn)</summary>

```javascript
export default {
  async fetch(request) {
    const ALLOWED_ORIGIN = 'https://<username>.github.io';
    const corsHeaders = {
      'Access-Control-Allow-Origin': ALLOWED_ORIGIN,
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS',
      'Access-Control-Allow-Headers': 'Authorization, Accept, Content-Type, X-GitHub-Api-Version',
    };
    if (request.method === 'OPTIONS') {
      return new Response(null, { status: 204, headers: corsHeaders });
    }
    const url = new URL(request.url);
    if (url.pathname.startsWith('/uploads/')) {
      const target = 'https://uploads.github.com' + url.pathname.replace('/uploads', '') + url.search;
      const res = await fetch(target, {
        method: request.method,
        headers: request.headers,
        body: request.body,
      });
      const headers = new Headers(res.headers);
      Object.entries(corsHeaders).forEach(([k, v]) => headers.set(k, v));
      return new Response(res.body, { status: res.status, headers });
    }
    if (url.pathname.startsWith('/asset/')) {
      const target = 'https://api.github.com' + url.pathname.replace('/asset', '') + url.search;
      const res = await fetch(target, {
        method: 'GET',
        headers: {
          Authorization: request.headers.get('Authorization') || '',
          Accept: 'application/octet-stream',
          'User-Agent': 'Personal-GitHub-Storage-Worker',
        },
        redirect: 'follow',
      });
      const headers = new Headers(res.headers);
      Object.entries(corsHeaders).forEach(([k, v]) => headers.set(k, v));
      return new Response(res.body, { status: res.status, headers });
    }
    return new Response('Not Found', { status: 404, headers: corsHeaders });
  },
};
```
</details>

### Cam kết Bảo mật
- **Token chỉ nằm trong RAM (hoặc Két mã hóa AES-256-GCM)**: Mặc định GitHub Token và các API Key chỉ tồn tại trong bộ nhớ biến phiên chạy (`Zustand` volatile state), tự động xóa sạch ngay khi đóng tab, bấm Khóa phiên hoặc Đăng xuất. Nếu bật tính năng *Ghi nhớ Token trên thiết bị*, dữ liệu được mã hóa bằng **Web Crypto API (`AES-256-GCM` + `PBKDF2-SHA256` 310.000 vòng + Salt/IV ngẫu nhiên)** với mật khẩu mở khóa riêng — tuyệt đối không bao giờ lưu mật khẩu, khóa giải mã hay Token dạng plaintext trong `LocalStorage`, `SessionStorage`, `IndexedDB`, URL hay `console.log`.
- **Cô lập Metadata tuyệt đối**: Metadata của kho Private chỉ được lưu trong chính kho Private đó. Kho Public và mã nguồn web hoàn toàn không chứa bất kỳ dấu vết nào của file Private.

---

## 9. Setup Wizard & Tự động Khởi tạo Repository (Mục 17)

Ngay sau khi kết nối GitHub lần đầu (hoặc trong trang **Kho lưu trữ -> Tạo Repository mới**):
- Hệ thống tự động kiểm tra Repository lưu trữ đã tồn tại hay chưa và phân tích quyền tạo Repository của Token.
- Cho phép tùy chọn **Sử dụng Repository có sẵn** hoặc **Tự động tạo Repository mới** (Private / Public) với tên tùy ý.
- Tự động khởi tạo `README.md`, cấu trúc `.github-storage/metadata.v1.json`, tạo Release lưu trữ đầu tiên (`storage-YYYY-MM-001`) và kiểm tra quyền truy cập.
- **Bảo vệ an toàn**: Tuyệt đối không ghi đè Repository đã tồn tại và không tự ý thay đổi trạng thái Private/Public của Repository hiện có.

---

## 10. Két Bảo mật Lưu Token An toàn AES-256-GCM (Mục 18)

- Sử dụng **Web Crypto API** chuẩn trình duyệt:
  - Dẫn xuất khóa bằng **PBKDF2-SHA256** (`310.000` vòng lặp) với `salt` ngẫu nhiên `16 bytes`.
  - Mã hóa xác thực **AES-256-GCM** với `IV` ngẫu nhiên `12 bytes`.
- Chỉ lưu bản mã (`ciphertext`, `salt`, `iv`, `iterations`) trong IndexedDB.
- Hỗ trợ **Tự động khóa (Auto-Lock)** sau `5 / 15 / 30 / 60` phút không thao tác, **Khóa thủ công** trên thanh Header, **Đổi mật khẩu mở khóa** (tự động sinh Salt/IV mới) và **Xóa Vault khỏi thiết bị**.

---

## 11. Chia sẻ File, Mã QR & Dịch vụ Rút gọn Link Modular (Mục 19 & 20)

- Nút **Chia sẻ (Share)** xuất hiện trực tiếp trên từng dòng file, menu chuột phải (**Context Menu**) và bảng **Chi tiết (Details)**, kèm trang quản lý tập trung **File Đã chia sẻ** (`/files/shared`).
- Với file **Private**, hệ thống **bắt buộc hiển thị cảnh báo và yêu cầu người dùng xác nhận** trước khi chuyển sang kho Public (tuyệt đối không tự động công khai).
- Hỗ trợ:
  - Sao chép link **Trang tải độc lập** hoặc **Link tải trực tiếp**.
  - Sinh **Mã QR** cục bộ ngay trên trình duyệt (không gửi URL ra máy chủ tạo ảnh QR bên ngoài) và tải ảnh PNG.
  - Chia sẻ nhanh qua **Telegram, WhatsApp, Email, Zalo / Web Share**.
  - **Ngừng chia sẻ**: Thu hồi file về kho Private và xóa ngay Asset công khai để vô hiệu hóa đường dẫn cũ.
- **Short Link Service (Modular)**:
  - Hỗ trợ `Direct Link` (mặc định), `Short.io` (hỗ trợ CORS trực tiếp trên GitHub Pages qua `api.short.io/links/public`), `TinyURL`, `Bitly`, `Dub.co` và `Custom Endpoint`.
  - Tích hợp công cụ kiểm tra CORS trực tiếp từng nhà cung cấp trong **Cài đặt**, bảo vệ API Key trong RAM / Vault AES-256-GCM và chặn tuyệt đối việc gửi Token hay URL Private cho bên thứ ba.

---

## 12. Trang Tải File Độc lập Dành cho Người Ngoài (Mục 21)

- Đường dẫn dạng: `https://<username>.github.io/<repo>/share?r=<owner/public-repo>&a=<assetId>`
- Hoạt động hoàn toàn độc lập với khu vực quản trị:
  - **Chỉ hiển thị**: Tên file, Icon định dạng, Dung lượng, Ngày cập nhật, Lượt tải thực tế và nút **Tải xuống ngay** (không cần đăng nhập).
  - **Không hiển thị**: Sidebar quản trị, các file khác, danh sách Repository, danh sách Release, thông tin Private, GitHub Token hay API Key.
  - Gọi GitHub REST API **không kèm Authorization header**, đảm bảo ngay cả trên cùng trình duyệt của chủ sở hữu cũng không bao giờ lộ thông tin file Private ra trang tải công khai.

---

## 13. Kiến trúc Chia sẻ Bảo mật Nâng cao với Cloudflare Workers (Mục 22)

- Dành cho nhu cầu chia sẻ file **nhưng vẫn giữ nguyên file trong Repository Private**, kèm mật khẩu link, thời hạn hiệu lực, giới hạn số lượt tải và thu hồi tức thời phía server.
- Mã nguồn Worker tham chiếu đầy đủ đã được cung cấp sẵn tại `workers/secure-share-worker.ts` (sử dụng Cloudflare Workers + KV, giữ `GITHUB_TOKEN` trong biến bí mật của Worker, không bao giờ lộ Token cho người nhận).
- Chế độ này chỉ mở khóa giao diện tạo link khi đã cấu hình và xác thực kết nối tới Backend Worker hợp lệ trong **Cài đặt** — tuyệt đối không giả lập bảo mật bằng JavaScript phía trình duyệt.
