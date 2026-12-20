# 🛠️ Manual Book Teknisi — Dino-Bill

Panduan operasional lengkap untuk pengguna dengan role **Teknisi** pada sistem manajemen ISP **Dino-Bill**.

---

## 📋 Daftar Isi

1. [Login ke Sistem](#1-login-ke-sistem)
2. [Menu Operasional](#2-menu-operasional)
   - [Presensi Harian (GPS)](#21-presensi-harian-gps)
   - [Tiket Saya (Trouble Ticket)](#22-tiket-saya-trouble-ticket)
3. [Menu Infrastruktur Fiber Optik (FO)](#3-menu-infrastruktur-fiber-optik-fo)
4. [Menu Layanan & Monitoring](#4-menu-layanan--monitoring)
   - [NOC Dashboard](#41-noc-dashboard)
   - [Manajemen OLT](#42-manajemen-olt)
5. [Menu Bimbingan Magang (Pembimbing)](#5-menu-bimbingan-magang-pembimbing)
   - [Siswa Bimbingan & Detail Profil](#51-siswa-bimbingan--detail-profil)
   - [Validasi Logbook Siswa](#52-validasi-logbook-siswa)
   - [Presensi Siswa Bimbingan](#53-presensi-siswa-bimbingan)
   - [Penilaian & Penerbitan Sertifikat](#54-penilaian--penerbitan-sertifikat)
6. [Profil Saya & Keamanan Akun](#6-profil-saya--keamanan-akun)
7. [Bot Telegram & WhatsApp Lapangan](#7-bot-telegram--whatsapp-lapangan)
8. [Batasan Hak Akses Teknisi](#8-batasan-hak-akses-teknisi)
9. [Troubleshooting & FAQ](#9-troubleshooting--faq)

---

## 1. Login ke Sistem

1. Buka alamat aplikasi melalui browser HP atau laptop (contoh: `https://DOMAIN-ANDA/login`).
2. Pilih metode masuk yang tersedia:
   - **Username & Password** — masukkan akun yang diberikan Admin.
   - **Masuk dengan Google (SSO)** — jika diaktifkan oleh Admin, pastikan email Gmail Anda sudah didaftarkan oleh Admin pada menu Kelola User.
   - *Catatan: jika Admin menonaktifkan login password, gunakan tombol **Masuk dengan Google**.*
3. Setelah berhasil login, Anda akan langsung diarahkan ke halaman **Tiket Saya** (`/tickets`).

---

## 2. Menu Operasional

### 2.1 Presensi Harian (GPS)
**Menu:** `Operasional → Presensi` (`/attendance`)

1. Aktifkan **GPS / Lokasi** pada HP atau laptop Anda dan izinkan browser mengakses lokasi.
2. Pastikan Anda berada di dalam **radius presensi** dari titik kantor pusat yang ditentukan Admin.
3. Klik tombol **Presensi Sekarang**.
4. Sistem otomatis mencatat:
   - **Hadir (Tepat Waktu)** — jika check-in sebelum/pada jam batas tepat waktu.
   - **Terlambat** — jika melewati jam batas tepat waktu.
   - **Ditolak** — jika jarak GPS melebihi batas radius.
5. Anda juga dapat melihat riwayat presensi bulan berjalan maupun bulan sebelumnya.

### 2.2 Tiket Saya (Trouble Ticket)
**Menu:** `Operasional → Tiket Saya` (`/tickets`)

1. Halaman ini **hanya menampilkan tiket yang ditugaskan kepada Anda**.
2. Gunakan filter **Status** (`open`, `in_progress`, `closed`), **Prioritas** (`critical`, `high`, `normal`, `low`), **Kategori**, atau kotak **Pencarian**.
3. Scroll ke bawah untuk memuat tiket berikutnya secara otomatis (*auto-load*), atau klik tombol **Muat Lebih Banyak**.
4. Klik salah satu tiket untuk:
   - Membaca deskripsi gangguan, informasi pelanggan, dan lokasi.
   - Menambahkan **komentar / progres penanganan** (misal: hasil pengecekan redaman, penggantian patchcord/ONT).
   - Memperbarui status tiket hingga selesai (`closed`).

---

## 3. Menu Infrastruktur Fiber Optik (FO)

**Menu:** `Infrastruktur`

| Submenu | URL | Fungsi Utama |
|---|---|---|
| **Infrastruktur FO** | `/fo` | Peta interaktif jaringan FO, jalur kabel, marker node & pelanggan, rute dari kantor, serta heatmap gangguan. |
| **Kelola Node** | `/fo/nodes` | Daftar dan pengelolaan node (ODC, ODP, Closure, Tiang, dll.) beserta koordinat GPS. |
| **Kabel FO** | `/fo/cables` | Data kabel FO, jumlah tube, core (warna standar ITU-T), dan status ketersediaan core. |
| **Inventaris FO** | `/fo/assets` | Pencatatan aset & material FO (splitter, ODP box, konektor, kabel, dll.). |

---

## 4. Menu Layanan & Monitoring

### 4.1 NOC Dashboard
**Menu:** `Layanan & Monitoring → NOC Dashboard` (`/monitoring`)

Dashboard pemantauan jaringan real-time (auto-refresh setiap 60 detik):
- **Card KPI Klikable:**
  - **ONU Online** — klik untuk membuka modal daftar semua ONU berstatus `Up`.
  - **ONU Offline** — klik untuk membuka modal daftar semua ONU berstatus `Down`.
  - **Sinyal Lemah** — klik untuk melihat ONU dengan `Rx < -27 dBm`.
  - **Tiket Aktif** — klik untuk langsung membuka halaman Tiket Saya.
  - Di dalam modal detail tersedia kolom **ONU/SN, Pelanggan, OLT, PON/Index, Rx/Tx (dBm), Status, dan Update Terakhir**, lengkap dengan **Pencarian** dan **auto-load saat scroll**.
- **Status Per OLT:** ringkasan jumlah ONU online, offline, rata-rata sinyal Rx, dan jumlah sinyal lemah per OLT.
- **Alert Feed:** daftar cepat ONU offline, sinyal lemah/kritis, dan tiket prioritas tinggi.
- **Tabel ONU Bermasalah:** menampilkan ONU offline/sinyal lemah lengkap dengan badge **PON**, otomatis memuat data berikutnya saat di-scroll.
- **Router MikroTik:** status online/offline, jumlah PPPoE aktif, CPU, RAM, dan uptime router.

### 4.2 Manajemen OLT
**Menu:** `Layanan & Monitoring → Manajemen OLT` (`/olt`)

1. **Tab Monitor ONU:**
   - Cari ONU berdasarkan **nama, SN, atau MAC**, serta filter per **OLT** dan **status**.
   - Scroll ke bawah untuk memuat data ONU berikutnya secara otomatis (*auto-load*).
   - Pantau kolom **Tx Power**, **Rx Power** (indikator warna sinyal), status Online/Offline, dan waktu update terakhir.
2. **Tab PON View:** ringkasan kondisi ONU per port PON pada tiap OLT.
3. **Catatan Hak Akses:** tab **Kelola OLT** (tambah/edit/hapus perangkat OLT, test SNMP, discovery) **disembunyikan & diblokir** khusus untuk Admin.

---

## 5. Menu Bimbingan Magang (Pembimbing)

Bagian ini aktif bagi teknisi yang ditunjuk Admin sebagai **Pembimbing Magang** pada data siswa.

### 5.1 Siswa Bimbingan & Detail Profil
**Menu:** `Bimbingan Magang → Siswa Bimbingan` (`/interns/mentor`)

- Menampilkan **hanya** siswa/mahasiswa magang yang menjadi bimbingan Anda.
- Kolom **Logbook** menampilkan ringkasan: `⏳` Menunggu, `✓` Disetujui, `✕` Ditolak.
- Klik **👁️ Detail** untuk membuka profil lengkap siswa (`/interns/detail/:id`): foto, biodata, sekolah/jurusan, kontak, dokumen yang diunggah, serta **Riwayat Periode Magang** (jika siswa pernah magang lebih dari 1 kali, mis. tahun 2025 & 2026).

### 5.2 Validasi Logbook Siswa
**Menu:** `Bimbingan Magang → Validasi Logbook` (`/interns/mentor/logbooks`)

1. Filter berdasarkan **Bulan**, **Siswa Bimbingan**, dan **Status Validasi** (`Menunggu`, `Disetujui`, `Ditolak`).
2. Periksa kegiatan dan kendala yang ditulis siswa.
3. Klik **✓ Setujui** atau **✕ Tolak**, lalu masukkan **catatan/alasan** (opsional).
4. Nama Anda dan status validasi otomatis tercatat pada logbook tersebut.

### 5.3 Presensi Siswa Bimbingan
**Menu:** `Bimbingan Magang → Presensi Bimbingan` (`/interns/mentor/attendance`)

- Filter berdasarkan **Bulan** dan **Siswa Bimbingan**.
- Menampilkan **Ringkasan Bulanan** (Total check-in, Tepat Waktu, Terlambat, Ditolak) serta **Detail Presensi Harian** (jam masuk, jarak GPS dari kantor, dan status).

### 5.4 Penilaian & Penerbitan Sertifikat
Dari halaman **Siswa Bimbingan** (`/interns/mentor`):

1. Klik tombol **⭐ Nilai** (atau **Edit Nilai**) pada baris siswa.
2. Isi nilai skala **0–100** untuk 5 kategori:
   - **Sikap**
   - **Kedisiplinan**
   - **Inovasi**
   - **Kerja Sama**
   - **Keterampilan Teknis**
3. Tambahkan **Catatan Pembimbing** (opsional — akan dicetak pada sertifikat).
4. Sistem menghitung otomatis **Rata-rata** dan **Predikat**:
   - `≥ 90` : **Sangat Baik**
   - `80–89` : **Baik**
   - `70–79` : **Cukup**
   - `< 70` : **Perlu Bimbingan**
5. Klik **💾 Simpan Penilaian**.
6. Setelah nilai tersimpan, tombol **🏁 Periode Magang Berakhir** akan **aktif**.
7. Klik **🏁 Periode Magang Berakhir** dan konfirmasi jika masa magang siswa benar-benar sudah selesai.
8. Setelah periode diakhiri:
   - Status siswa berubah menjadi **Selesai**.
   - Presensi dan pengisian logbook siswa otomatis **ditutup** (riwayat lama tetap bisa dilihat).
   - **Sertifikat Magang** (lengkap dengan tabel nilai, nama lengkap pembimbing, dan pimpinan) langsung dapat diunduh/dicetak oleh **Siswa**, **Pembimbing**, dan **Admin**.

---

## 6. Profil Saya & Keamanan Akun

**Menu:** `Akun → Profil Saya` (`/profile`)

1. **Edit Nama & Kontak Mandiri:**
   - **Nama Lengkap** — **penting diisi lengkap** (beserta gelar bila ada), karena otomatis dicetak sebagai nama pembimbing pada **sertifikat magang**.
   - **No. HP / WhatsApp** — digunakan untuk notifikasi WhatsApp operasional/OLT alert.
   - **Telegram ID** — digunakan agar Anda dapat memakai **Bot Telegram** dan menerima notifikasi pribadi **OLT Offline / Normal** & SLA kritis.
   - **Email** — **terkunci (`disabled`)** dan hanya dapat diubah oleh Admin (untuk menjaga keamanan Google SSO).
2. **Ganti Password:** masukkan password lama, password baru (min. 6 karakter), lalu konfirmasi.
3. Klik **Logout** setiap selesai menggunakan perangkat bersama.

---

## 7. Bot Telegram & WhatsApp Lapangan

### 7.1 Notifikasi Otomatis
- **PERINGATAN OLT — ONU Offline Tinggi** & **NORMAL — OLT Offline Berkurang** dikirim ke **grup monitoring** sekaligus ke **Telegram personal** setiap Admin & Teknisi yang sudah mengisi **Telegram ID** di profil.
- Notifikasi penugasan tiket/instalasi baru juga dikirim sesuai konfigurasi Admin.

### 7.2 Perintah Bot Telegram
Pastikan **Telegram ID** Anda sudah tersimpan di menu **Profil Saya**.

| Perintah | Fungsi |
|---|---|
| `/cek [nama]` | Cek detail ONU (rx/tx power, indikator sinyal, redaman ACS, uptime, info pelanggan). |
| `/status` | Ringkasan status semua OLT (online / offline / total). |
| `/lemah` | Daftar ONU dengan sinyal lemah (`rx < -27 dBm`). |
| `/kritis` | Daftar ONU dengan sinyal kritis (`rx < -30 dBm`). |
| `/offline` | Daftar ONU yang sedang `Down` (offline). |
| `/help` | Menampilkan daftar perintah bot. |

### 7.3 Perintah Bot WhatsApp (khusus nomor terdaftar)
Format perintah diawali `#`: `#cek [nama]`, `#status`, `#lemah`, `#kritis`, `#offline`, `#help`.

---

## 8. Batasan Hak Akses Teknisi

Demi keamanan data & operasional, akun Teknisi **tidak memiliki akses** ke:
- Manajemen Pelanggan, Paket Internet, Billing / Invoice, Dana Operasional, & Inventaris Umum.
- Tab **Kelola Perangkat OLT** (tambah/edit/hapus OLT, test SNMP, discovery).
- Manajemen Router MikroTik, GenieACS, IP Monitor, SLA Monitor, WA Manager, Pengaturan Sistem, & Log Aktivitas.
- Tambah/Edit/Hapus akun **Siswa Magang** maupun pembuatan periode magang baru (khusus Admin).
- Mengubah **Email** akun sendiri (hanya Admin).
- Mengakses/memvalidasi siswa magang yang **bukan** bimbingannya.

---

## 9. Troubleshooting & FAQ

| Masalah | Solusi |
|---|---|
| **Presensi ditolak (jarak terlalu jauh)** | Pastikan GPS aktif & mode akurasi tinggi, tunggu 5–10 detik hingga koordinat stabil, lalu coba ulang di area kantor. |
| **Bot Telegram tidak merespons perintah saya** | Pastikan **Telegram ID** (angka, bukan username `@...`) sudah diisi benar di menu **Profil Saya**. |
| **Nama di sertifikat magang masih berupa username** | Buka **Profil Saya**, isi **Nama Lengkap**, lalu klik **Simpan Profil**. Sertifikat akan langsung menampilkan nama terbaru. |
| **Tombol "Periode Magang Berakhir" terkunci (`🔒`)** | Klik **⭐ Nilai** dan simpan penilaian lengkap siswa terlebih dahulu. |
| **Sertifikat siswa belum bisa dibuka** | Pastikan tombol **🏁 Periode Magang Berakhir** sudah diklik sehingga status siswa berubah menjadi **Selesai**. |
| **Tidak bisa ganti email di Profil Saya** | Hubungi Admin untuk memperbarui alamat email akun Anda di menu **Pengaturan → Kelola User**. |
| **Tidak menemukan siswa magang tertentu** | Hanya siswa yang ditunjuk Admin dengan **Pembimbing = akun Anda** yang muncul di menu Siswa Bimbingan. |
