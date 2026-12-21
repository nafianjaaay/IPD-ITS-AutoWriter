# IPD ITS AutoWriter

[![CI](https://github.com/nafianjaaay/IPD-ITS-AutoWriter/actions/workflows/ci.yml/badge.svg)](https://github.com/nafianjaaay/IPD-ITS-AutoWriter/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/nafianjaaay/IPD-ITS-AutoWriter)](https://github.com/nafianjaaay/IPD-ITS-AutoWriter/releases)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Ekstensi Chrome dan Edge (Manifest V3) untuk mengisi kuesioner evaluasi mata kuliah (IPM) dan dosen (IPD) di SIAKAD ITS langsung dari sesi browser yang sudah login.

Proyek komunitas independen, bukan bagian resmi dari ITS maupun DPTSI.

![Demo penggunaan IPD ITS AutoWriter](docs/media/demo.gif)

*Rekaman langsung dari ekstensi hasil build yang dijalankan pada HTML SIAKAD contoh (tanpa NRP atau nama dosen asli).*

## Cara Pasang (Tanpa Coding)

![Halaman chrome://extensions setelah memuat ekstensi](docs/media/install-chrome-extensions.png)

1. Unduh file `.zip` terbaru dari halaman [Releases](https://github.com/nafianjaaay/IPD-ITS-AutoWriter/releases), lalu ekstrak.
2. Buka `chrome://extensions` (atau `edge://extensions`) dan aktifkan **Developer mode**.
3. Klik **Load unpacked**, lalu pilih folder hasil ekstrak.
4. Login ke SIAKAD ITS dan buka menu **Kuesioner Evaluasi Matakuliah (IPM)**.
5. Klik ikon **IPD ITS AutoWriter** di toolbar browser.

## Cara Pakai

1. Pilih profil nilai (`Sangat Baik`, `Realistis`, atau `Seimbang`).
2. Bila ada dosen tertentu yang ingin diberi penilaian berbeda, klik mata kuliahnya lalu tandai `Terbaik`, `Kurang`, atau `Lewati`.
3. Tekan **Start**, tinjau konfirmasi (atau klik **Lihat ringkasan**), lalu tekan **Kirim**.

| Penandaan Per Dosen | Mode Gelap |
|---|---|
| ![Penandaan per dosen](docs/media/preview-lecturer-tags.png) | ![Mode gelap](docs/media/preview-dark.png) |

![HUD progres mengambang di tab SIAKAD](docs/media/preview-running-hud.png)

## Apa yang Didukung

- Berjalan langsung dengan sesi `akademik.its.ac.id` yang aktif. Tidak meminta password dan tidak perlu menyalin header Cookie.
- Mengisi kuesioner mata kuliah (IPM), memverifikasi ulang statusnya ke server, lalu membuka dan mengisi kuesioner tiap dosen pengampu (*team teaching*).
- Penandaan per dosen (`Ikut`, `Terbaik`, `Kurang`, `Lewati`) yang mengalahkan profil global, serta opsi melewati satu mata kuliah penuh.
- Pilihan **Target pengiriman** (`Semua`, `Mata kuliah saja`, `Dosen saja`) dan aksi **Cek status live** untuk membaca status aktual langsung dari tiap form tanpa menunggu lag 1 jam tabel riwayat.
- Membaca pertanyaan langsung dari HTML SIAKAD sehingga format S1 maupun S2 didukung otomatis tanpa daftar pertanyaan hardcoded.
- Memeriksa kesamaan daftar dosen antara tabel riwayat dan halaman mata kuliah, serta memastikan struktur radio dan `#chkPermanent` valid sebelum mengirim.
- Menjaga pertanyaan faktual seperti jumlah tes (`MK10`) agar tidak ikut teracak.
- Komentar otomatis Bahasa Indonesia atau English yang unik per form, mendukung template pribadi (`{mk}`, `{dosen}`), dan dibersihkan ke ASCII agar aman pada encoding `windows-1252`.
- HUD progres di bagian bawah tab SIAKAD (Shadow DOM) serta checkpoint otomatis di `chrome.storage.local` bila Side Panel tertutup atau sesi SSO habis.
- Opsi **Uji 1 mata kuliah dulu**, **Lihat ringkasan**, ekspor/impor preset JSON tanpa kredensial, dan tombol **Salin diagnostik** yang menyamarkan ID dan nama.

## Catatan Penting

- Pengiriman kuesioner ke SIAKAD bersifat permanen dan tidak bisa diubah.
- Tabel *Riwayat Pengisian Kuesioner* di halaman utama SIAKAD hanya diperbarui setiap 1 jam. Status akurat dibaca langsung dari tiap form.
- Jika sesi SSO habis atau muncul halaman verifikasi manual, proses berhenti aman sampai Anda menyelesaikannya sendiri di tab SIAKAD.

## Privasi

Seluruh proses berjalan lokal di browser tanpa server eksternal atau analitik. Izin `host_permissions` hanya berlaku untuk `https://akademik.its.ac.id/*`. Rincian lengkap ada di [PRIVACY.md](PRIVACY.md).

## Pengembangan Lokal

Kebutuhan: Node.js 20+ dan npm.

```bash
npm install
npm test
npm run typecheck
npm run build
```

Hasil build tersedia di `.output/chrome-mv3`. Untuk membuat arsip distribusi, jalankan `npm run zip`.

### Struktur Folder

- `src/adapters/siakad/`: parser HTML `windows-1252`, pencocokan nama dosen, dan klien HTTP sekuensial.
- `src/core/`: logika murni tanpa API browser (skor, komentar, penyimpanan lokal, runner antrean).
- `src/entrypoints/`: `background.ts`, `content.ts` (HUD Shadow DOM), dan `sidepanel/` (UI React).
- `tests/`: fixture HTML tanpa data pribadi beserta unit test Vitest.

Jika HTML SIAKAD berubah, panduan kontribusi ada di [CONTRIBUTING.md](CONTRIBUTING.md).

## Lisensi

[MIT](LICENSE)

---

### English Summary

IPD ITS AutoWriter is an unofficial Chrome/Edge MV3 extension that helps ITS students complete course (IPM) and lecturer (IPD) evaluations directly inside their logged-in `akademik.its.ac.id` tab. It collects no telemetry, stores no passwords, parses S1 and S2 forms dynamically, supports per-lecturer overrides (`Ikut`, `Terbaik`, `Kurang`, `Lewati`), course skip, target filtering (`all` / `course` / `lecturer`), read-only live status sync, factual question protection, unique ASCII-safe comments (ID/EN), and readback verification. Download the latest archive from [Releases](https://github.com/nafianjaaay/IPD-ITS-AutoWriter/releases) and load it unpacked via `chrome://extensions`.
