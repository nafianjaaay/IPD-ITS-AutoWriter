# IPD ITS AutoWriter

[![CI](https://github.com/nafianjaaay/IPD-ITS-AutoWriter/actions/workflows/ci.yml/badge.svg)](https://github.com/nafianjaaay/IPD-ITS-AutoWriter/actions/workflows/ci.yml)
[![Release](https://img.shields.io/github/v/release/nafianjaaay/IPD-ITS-AutoWriter)](https://github.com/nafianjaaay/IPD-ITS-AutoWriter/releases/latest)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue.svg)](LICENSE)

Ekstensi Chrome dan Edge (Manifest V3) untuk auto fill kuesioner evaluasi mata kuliah (IPM) dan dosen (IPD) di SIAKAD ITS. Sering juga dicari mahasiswa sebagai kuisioner IPD ITS. Semuanya berjalan langsung di tab `akademik.its.ac.id` yang sudah login, jadi kamu tidak perlu memasang Python, menyalin header cookie, atau memasukkan password ke mana pun.

Proyek komunitas independen, tidak berafiliasi dengan ITS maupun DPTSI.

[Unduh rilis terbaru (.zip)](https://github.com/nafianjaaay/IPD-ITS-AutoWriter/releases/latest)

![Demo penggunaan IPD ITS AutoWriter](docs/media/demo.gif)

*Rekaman langsung dari ekstensi hasil build pada HTML SIAKAD contoh, tanpa NRP atau nama dosen asli.*

## Cara Pasang

![Halaman chrome://extensions setelah memuat ekstensi](docs/media/install-chrome-extensions.png)

1. Unduh file `.zip` terbaru dari [Releases](https://github.com/nafianjaaay/IPD-ITS-AutoWriter/releases/latest), lalu ekstrak ke satu folder.
2. Buka `chrome://extensions` (di Edge: `edge://extensions`), lalu aktifkan **Developer mode**.
3. Klik **Load unpacked**, lalu pilih folder hasil ekstrak tadi.
4. Login ke SIAKAD ITS dan buka menu **Kuesioner Evaluasi Matakuliah (IPM)**.
5. Klik ikon **IPD ITS AutoWriter** di toolbar browser.

Tidak perlu install Node.js atau menjalankan perintah terminal apa pun.

## Cara Pakai

1. Pilih profil nilai (`Sangat Baik`, `Realistis`, atau `Seimbang`).
2. Jika ada dosen tertentu yang ingin diberi nilai berbeda, klik mata kuliahnya lalu ubah label menjadi `Terbaik`, `Kurang`, atau `Lewati`. Kamu juga bisa melewati satu mata kuliah penuh lewat toggle di sheet yang sama.
3. Tekan **Start**, cek ringkasan pengiriman, lalu tekan **Kirim**.

Pintasan keyboard di Side Panel: `Ctrl+Enter` (atau `Cmd+Enter`) untuk membuka konfirmasi kirim, `Space` untuk menjeda saat proses berjalan, dan `Esc` untuk menutup sheet.

| Penandaan Per Dosen | Mode Gelap |
|---|---|
| ![Penandaan per dosen](docs/media/preview-lecturer-tags.png) | ![Mode gelap](docs/media/preview-dark.png) |

![HUD progres mengambang di tab SIAKAD](docs/media/preview-running-hud.png)

## Perbandingan Singkat

| Kebutuhan | Skrip Cookie / CLI | Ekstensi Ini |
|---|---|---|
| Cara login | Salin cookie manual, simpan password lokal, atau baca keyring OS | Pakai sesi tab SIAKAD yang sedang aktif |
| Sistem operasi | Umumnya butuh Python, Playwright, atau khusus Linux | Chrome atau Edge di Windows, macOS, dan Linux |
| Penilaian per dosen | Satu angka sama untuk semua, atau edit file YAML per form | Profil global plus label `Terbaik`, `Kurang`, `Lewati` per dosen |
| Soal faktual (`MK10`) | Sering ikut terisi nilai acak atau sama dengan kualitas mengajar | Terpisah dan bisa dipilih sendiri (`1 kali` sampai `> 3 kali`) |
| Komentar wajib | Kadang dibiarkan kosong atau daftar statis | Unik per form (ID atau EN), mendukung `{mk}` dan `{dosen}` |
| Status setelah kirim | Sebagian tidak memeriksa ulang | Verifikasi ulang langsung ke server setelah setiap pengiriman |

## Detail Teknis yang Dijaga

- Parser membaca HTML `windows-1252` langsung dari halaman SIAKAD, sehingga pertanyaan S1 maupun S2 ikut terbaca otomatis tanpa daftar pertanyaan hardcoded.
- Daftar dosen di halaman mata kuliah dicocokkan ulang dengan tabel riwayat. Jika ada perbedaan jumlah atau nama, proses berhenti sebelum mengirim.
- Sebelum melakukan `POST`, runner memastikan struktur pertanyaan radio dan `#chkPermanent` masih ada di form agar perubahan DOM SIAKAD tidak berujung pengiriman kosong.
- Pengaturan **Target pengiriman** memisahkan mode `Semua`, `Mata kuliah saja`, dan `Dosen saja`.
- Tombol **Cek status live** di Pengaturan membaca status langsung dari tiap form secara berurutan (hanya membaca, tidak mengirim jawaban). Ini berguna karena tabel *Riwayat Pengisian Kuesioner* di halaman utama SIAKAD hanya diperbarui setiap 1 jam.
- Komentar dibersihkan ke karakter ASCII agar tidak berubah menjadi tanda tanya atau simbol rusak pada encoding `windows-1252`.
- Progres dan checkpoint disimpan langsung ke `chrome.storage.local` dari content script, jadi menutup Side Panel di tengah proses tidak menghilangkan riwayat yang sudah terkirim.
- Tersedia opsi **Uji 1 mata kuliah dulu**, ekspor/impor preset JSON tanpa kredensial, dan **Salin diagnostik** yang otomatis menyamarkan NRP, NIP, serta nama.

## Hal yang Perlu Diketahui

- Pengiriman kuesioner ke SIAKAD bersifat permanen. Periksa ulang sebelum menekan **Kirim**.
- SIAKAD menyimpan mata kuliah dan dosen aktif di sesi PHP yang sama. Ekstensi mengirim request secara berurutan dan mengunci aksi paralel agar nilai tidak tertukar antar mata kuliah.
- Jika sesi SSO habis atau halaman meminta verifikasi manual, proses berhenti aman sampai kamu menyelesaikannya sendiri di tab SIAKAD.
- Tidak ada server eksternal, analitik, atau pengiriman data ke pihak ketiga. Izin `host_permissions` hanya diberikan untuk `https://akademik.its.ac.id/*`. Rinciannya ada di [PRIVACY.md](PRIVACY.md).

## Pengembangan Lokal

Butuh Node.js 20+ dan npm.

```bash
npm install
npm test
npm run typecheck
npm run build
```

Hasil build berada di `.output/chrome-mv3`. Untuk membuat arsip distribusi seperti di Releases, jalankan `npm run zip`.

Struktur folder utama:

- `src/adapters/siakad/`: parser HTML `windows-1252`, pencocokan nama dosen, dan klien HTTP sekuensial.
- `src/core/`: logika murni tanpa API browser (skor, komentar, penyimpanan lokal, runner antrean, dan sinkronisasi status live).
- `src/entrypoints/`: `background.ts`, `content.ts` (HUD Shadow DOM), dan `sidepanel/` (UI React).
- `tests/`: fixture HTML tanpa data pribadi dan unit test Vitest.

Kalau suatu saat HTML SIAKAD berubah dan parser perlu disesuaikan, panduan laporan dan PR ada di [CONTRIBUTING.md](CONTRIBUTING.md).

## Lisensi

[MIT](LICENSE)

---

### English Summary

IPD ITS AutoWriter is an unofficial Chrome/Edge MV3 extension for autofilling course (IPM) and lecturer (IPD) evaluations directly inside your logged-in `akademik.its.ac.id` session. It runs on Windows, macOS, and Linux without Python, cookies, or stored passwords. It parses S1 and S2 forms dynamically (`windows-1252`), protects factual questions like `MK10`, supports per-lecturer overrides (`Ikut`, `Terbaik`, `Kurang`, `Lewati`), course skip, target filtering (`all`, `course`, `lecturer`), read-only live status sync, unique ASCII-safe comments (ID/EN), and readback verification. Grab the latest archive from [Releases](https://github.com/nafianjaaay/IPD-ITS-AutoWriter/releases/latest) and load it unpacked via `chrome://extensions`.
