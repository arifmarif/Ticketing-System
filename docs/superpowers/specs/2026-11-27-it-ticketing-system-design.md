# Design Document: Sistem Ticketing IT Support

- **PRD version:** 2.0
- **Date:** 27 November 2026 (stakeholder decisions received: 28 November 2026)
- **Source:** `E:\PRD-Sistem-Ticketing-IT.md`
- **Status:** Draft for stakeholder approval

## 1. Intent and why

The office currently loses IT issue reports in informal conversation. The product is a single web application where employees (requesters) report issues and IT agents triage, prioritize, handle, resolve, and close tickets.

Success criteria from the PRD (§2.2): every valid report becomes a ticket that can be found, the requester can see its status, the agent can manage and record follow-up, every important change has actor + timestamp, and no user can access another user's ticket.

This document translates the PRD into an implementation-ready design. Requirements marked **WAJIB** in the PRD are binding. Configuration decisions required by the PRD (§19) must be settled or made configurable before the system is used.

## 2. Scope

### 2.1 Goals

- Single place to collect IT reports (§1.1).
- Prevent reports getting lost in informal conversation (§2.1).
- Show status, assignee, and next step (§2.1).
- Help requester follow progress (§2.1).
- Preserve history so repeat issues can be recognized (§2.1).

### 2.2 Non-goals (PRD §18 — explicitly outside version 1)

- Automatic printer/network monitoring.
- Toner stock / ordering management.
- Automatic asset inventory.
- Automatic SLA timers.
- Multi-level approvals.
- Chat / phone integrations.
- Native mobile app.
- Direct chat.
- Vendor portal.
- Design project management outside tickets.
- Predictive analytics.
- Corporate directory synchronization.

### 2.3 Anti-goals

- No ticket, internal note, or private file ever accessible publicly.
- No automatic deletion of history before retention is configured.
- No SLA time promises before targets are configured.

## 3. Constraints

Derived from the PRD's non-functional requirements (§15) and security/privacy section (§12):

- Authorization is checked server-side / database-side on every read/write; hiding in UI is not enough (NFR-001).
- Internal notes must not leak via API, notifications, browser logs, or private files (NFR-002).
- Ticket creation must be consistent: no false success, no partial ticket (NFR-003).
- Critical changes must store actor and time (NFR-004).
- Email failure must not lose ticket data (NFR-005).
- Errors and required fields must be understandable without color reliance (NFR-006).
- System and user-facing messages must be in Bahasa Indonesia (NFR-007).
- Time storage consistent; display in configured office timezone (NFR-008).
- Backup and recovery must be defined before production (NFR-009).

## 4. Approaches considered

### 4.1 Full PRD v2.0 as one build — **chosen**

The stakeholder selected this approach during brainstorming. The PRD is already versioned as a complete specification (v2.0), and the requirement text repeatedly ties behavior to PRD sections. Delivering in phases would create ambiguity about which PRD version a slice implements.

**Trade-off:** very large single delivery effort.

### 4.2 MVP-first phased build — **rejected**

Ship core workflow first (create, validate, requester/agent views, transitions). Rejected by stakeholder decision; also conflicts with the PRD's binding "WAJIB" wording for core behaviors.

### 4.3 Multi-service / microservices split — **ruled out**

Overhead before requirements are settled; not warranted for a single-office application.

## 5. Decisions from the conversation

- **Build scope:** Full PRD v2.0 as one build.

## 6. Design decisions recommended by the designer (pending stakeholder approval)

The PRD §19 requires decisions before use; where the design doc must record a call, the designer's recommendation is listed below. These are **designer calls**, not stakeholder agreements — each needs approval or correction.

| # | Keputusan konfigurasi (§19 PRD) | Rekomendasi desain | Catatan |
|---|---|---|---|
| 1 | Metode login dan siapa yang boleh membuat akun | Email + password; admin membuat akun petugas; tanpa self-signup | Desain memakai akun internal |
| 2 | Zona waktu kantor | Dikonfigurasi saat instalasi; penyimpanan konsisten, tampilan zona tersebut | Nilai pasti per kantor |
| 3 | Penerima notifikasi IT dan alamat pengirim | Alamat pengirim operasional IT + alamat penerima ops | Kanal awal: email |
| 4 | Batas ukuran, jenis, jumlah file | Max 10 MB; tipe allowlist; max 5 lampiran/tiket; privat; tanpa tautan publik permanen | Desain menolak file di luar batas |
| 5 | Pemindaian malware | Nonaktif pada versi awal | Kebijakan per vendor |
| 6 | Auto-close | Nonaktif default; durasi tunggu dan jadwal peringatan dapat dikonfigurasi | Hingga keputusan, auto-close tidak berjalan (§19 akhir PRD) |
| 7 | Periode reopen oleh pengguna | **Keputusan stakeholder (28 Nov 2026): Petugas saja (v1)** | Desain: pada v1 reopen hanya melalui petugas IT; periode reopen pengguna tidak berlaku. |
| 8 | Target respons/penyelesaian P1–P4 dan jam layanan | **Keputusan stakeholder (28 Nov 2026): Tidak ada SLA pada v1** | Desain: sistem tidak menjanjukan waktu respons/penyelesaian pada versi awal. |
| 9 | Masa retensi tiket/aktivitas/lampiran | **Keputusan stakeholder (28 Nov 2026): 12 bulan** | Retensi data ditetapkan 12 bulan; tidak ada penghapusan sebelum retensi berlaku. |
| 10 | Persetujuan desain/akses | **Keputusan stakeholder (28 Nov 2026): Persetujuan wajib** | Perubahan desain/akses memerlukan persetujuan sebelum diterapkan. |
| 11 | Tiket dapat ditugaskan ke grup atau individu | Individu saja (v1) | Desain v1 |
| 12 | Format nomor tiket | IT-YYYY-NNNNN (usulan PRD) | Tahun dari zona kantor |
| 13 | Pemilik akun hosting/database/email/backup | Per usaha/per kantor | Sebelum produksi |
| 14 | Prosedur saat petugas IT tidak tersedia | Per usaha/per kantor | Desain minimal |

Catatan prinsip: auto-close tidak berjalan (default desain), data tidak dihapus otomatis sebelum retensi berlaku, SLA tidak dijanjikan pada v1, dan tiket/lampiran tidak dapat diakses publik.

## 7. Key behavioral design points

### 7.1 Status model and transitions

Status aktif: Baru, Dalam triage, Menunggu informasi pengguna, Ditugaskan, Sedang dikerjakan, Menunggu pihak/barang lain, Menunggu konfirmasi pengguna.

Status terminal: Selesai, Ditutup, Dibatalkan.

Transisi yang diperbolehkan (Dari → Ke | Pelaku | Syarat wajib):

| Dari | Ke | Pelaku | Syarat wajib |
|---|---|---|---|
| Belum ada | Baru | Sistem | Pengiriman valid |
| Baru | Dalam triage | Petugas | Tiket ditinjau |
| Baru | Dibatalkan | Petugas | Alasan pembatalan |
| Dalam triage | Menunggu informasi pengguna | Petugas | Pertanyaan/tindakan yang diminta |
| Dalam triage | Ditugaskan | Petugas | Penanggung jawab aktif |
| Dalam triage | Sedang dikerjakan | Petugas | Penanggung jawab aktif |
| Dalam triage | Menunggu pihak/barang lain | Petugas | Alasan dan tindak lanjut |
| Dalam triage | Dibatalkan | Petugas | Alasan pembatalan |
| Menunggu informasi pengguna | Dalam triage | Pengguna/petugas | Jawaban atau aktivitas tercatat |
| Menunggu informasi pengguna | Sedang dikerjakan | Petugas | Penanggung jawab ada |
| Ditugaskan | Sedang dikerjakan | Petugas | Penanggung jawab ada |
| Ditugaskan | Menunggu informasi pengguna | Petugas | Pertanyaan tercatat |
| Ditugaskan | Menunggu pihak/barang lain | Petugas | Alasan tercatat |
| Sedang dikerjakan | Menunggu informasi pengguna | Petugas | Informasi yang diperlukan tercatat |
| Sedang dikerjakan | Menunggu pihak/barang lain | Petugas | Pihak/barang dan tindak lanjut tercatat |
| Sedang dikerjakan | Menunggu konfirmasi pengguna | Petugas | Catatan solusi/hasil tersedia |
| Sedang dikerjakan | Selesai | Petugas | Hasil dan alasan tanpa konfirmasi, bila ada |
| Menunggu pihak/barang lain | Sedang dikerjakan | Petugas | Ketergantungan selesai atau pekerjaan dilanjutkan |
| Menunggu pihak/barang lain | Menunggu informasi pengguna | Petugas | Pertanyaan untuk pelapor tercatat |
| Menunggu konfirmasi pengguna | Sedang dikerjakan | Pengguna/petugas | Kendala masih ada; alasan tercatat |
| Menunggu konfirmasi pengguna | Selesai | Pengguna/petugas | Konfirmasi atau alasan tercatat |
| Selesai | Ditutup | Petugas/sistem | Hasil penyelesaian tersedia |
| Selesai | Sedang dikerjakan | Pengguna/petugas | Reopen dan alasannya tercatat |
| Ditutup | Sedang dikerjakan | Petugas | Aturan reopen dipenuhi/disetujui; alasan wajib |
| Status aktif apa pun | Dibatalkan | Petugas | Alasan pembatalan |

Catatan transisi: transisi yang tidak tercantum harus ditolak tanpa mengubah tiket; sistem menyampaikan alasan penolakan. Status aktif adalah daftar di atas; status terminal adalah Selesai, Ditutup, dan Dibatalkan. Tiket terminal hanya dapat aktif lagi melalui transisi reopen yang tercatat.

### 7.2 Roles and permission matrix

- **Pengguna/pelapor:** membuat tiket; melihat dan mengelola tiket miliknya; membaca komentar publik; menambahkan informasi/komentar; mengunggah lampiran ke tiketnya yang masih aktif; mengonfirmasi hasil penyelesaian (dapat menyatakan berhasil atau belum berhasil; transisi status dilakukan oleh petugas).
- **Petugas IT:** melihat seluruh tiket dalam lingkup kantor; mencari dan memfilter tiket; memperbarui kategori, prioritas, status, dan penanggung jawab; meminta informasi; menulis komentar publik dan catatan internal; mencatat diagnosis, tindakan, hasil, pihak/barang yang ditunggu; serta membatalkan, menyelesaikan, menutup, membuka kembali, atau menandai tiket duplikat dengan alasan tercatat.
- **Administrator:** mengelola akun dan peran petugas serta konfigurasi sistem; dapat melihat catatan audit; tidak dapat menghapus riwayat tiket melalui fungsi normal.

### 7.3 Data entities (minimum)

- **Pengguna:** ID unik, nama, email/pengident login unik, peran (requester/it_agent/admin), unit kerja opsional, status akun aktif/nonaktif, waktu dibuat/diubah.
- **Tiket:** ID internal, nomor tiket unik, pelapor, judul, uraian, kategori, status, dampak, urgensi awal, urgensi triage, prioritas, lokasi, penanggung jawab, waktu dibuat/diubah, waktu pertama ditugaskan, waktu selesai/ditutup, tenggat opsional, alasan pembatalan/reopen/duplikat opsional, referensi tiket utama bila duplikat.
- **Komentar:** ID, tiket, penulis, isi, visibilitas public/internal, waktu dibuat, referensi lampiran opsional.
- **Aktivitas:** ID, tiket, aktor (pengguna/petugas/admin/sistem), jenis aktivitas, nilai sebelum/sesudah jika perubahan field, alasan/catatan, waktu.
- **Lampiran:** ID, tiket, pengunggah, nama asli, tipe media, ukuran, lokasi privat, visibilitas public/internal, waktu unggah, status validasi/pemindaian bila tersedia.

### 7.4 Validation summary

- **WAJIB:** kategori wajib; judul wajib (setelah trim: 5–120 karakter); deskripsi wajib (setelah trim: minimal 10 karakter); urgensi awal wajib; pelapor dari akun login dan tidak dapat diganti pengguna; lokasi opsional atau Tidak diketahui/Tidak relevan; prioritas dapat berstatus Belum ditentukan sebelum triage; waktu dan ID dibuat sistem; masukan disimpan sebagai teks aman dan tidak dieksekusi sebagai kode/HTML.
- Nomor tiket: dibuat di server, unik, tidak dapat digunakan ulang, format IT-YYYY-NNNNN, tahun dari zona kantor; nilai tidak boleh dari masukan browser.
- Field kategori spesifik: sebagaimana ketentuan per kategori pada PRD §8.4 (Printer, Ganti toner, Jaringan, Desain, Kendala IT lainnya).

## 8. Design decisions delegated to the builder (designer's recommendations)

- Monolithic full build; recommended stack to be finalized by builder from project context (greenfield workspace).
- File storage privat; penyimpanan tidak dikendalikan langsung oleh nama file pengguna.
- Input teks disimpan aman, tidak dieksekusi sebagai kode/HTML.

## 9. What's left to the builder

- Finalize stack and scaffold.
- Translate PRD sections into implementation modules and API surface.
- Define test strategy against acceptance criteria (AC-001 … AC-028).

### 9.1 Acceptance criteria coverage

- **AC-001:** valid submission → tepat satu tiket status Baru, nomor unik, pelapor benar.
- **AC-002:** judul/deskripsi kosong atau di bawah batas → ditolak tanpa membuat tiket.
- **AC-003:** lampiran di luar batas → ditolak dengan alasan jelas; tidak ada penyimpanan parsial.
- **AC-004:** setelah sukses, pelapor melihat tiket dan menerima nomor tiket.
- **AC-005:** manipulasi request tidak memungkinkan mengganti pelapor atau menetapkan diri sebagai petugas.
- **AC-006:** pengguna A tidak dapat membaca/mencari/mengunduh/mengubah/menebak tiket pengguna B.
- **AC-007:** petugas IT dapat melihat tiket lingkup kantor.
- **AC-008:** catatan internal tidak muncul pada akses atau notifikasi pengguna.
- **AC-009:** URL file privat menolak akses tanpa izin.
- **AC-010:** akun nonaktif tidak dapat login atau berkomentar.
- **AC-011:** perubahan kategori, dampak, urgensi, prioritas, penanggung jawab, status tercatat.
- **AC-012:** transisi status yang tidak diizinkan ditolak.
- **AC-013:** status Selesai ditolak jika catatan hasil kosong.
- **AC-014:** status Menunggu informasi pengguna ditolak tanpa pertanyaan/tindakan yang diminta.
- **AC-015:** status Menunggu pihak/barang lain ditolak tanpa alasan dan tindak lanjut.
- **AC-016:** pembatalan/reopen ditolak tanpa alasan.
- **AC-017:** balasan pengguna masuk ke riwayat dan menotifikasi petugas.
- **AC-018:** penutupan menyimpan aktor, waktu, dan hasil/alasan.
- **AC-019:** reopen tidak menghapus riwayat penyelesaian sebelumnya.
- **AC-020:** auto-close tidak aktif sebelum dikonfigurasi dan peringatan dikirim.
- **AC-021:** pernyataan "belum berhasil" mengaktifkan kembali tiket serta menotifikasi petugas.
- **AC-022:** tiket desain menyimpan brief, tenggat, lampiran, dan status kelengkapan.
- **AC-023:** draf baru tidak menimpa versi sebelumnya.
- **AC-024:** masukan revisi tersimpan pada tiket.
- **AC-025:** tenggat yang diminta tidak dianggap disetujui sampai petugas mencatat persetujuan.
- **AC-026:** riwayat perubahan menyimpan nilai lama/baru, aktor, waktu, dan alasan bila wajib.
- **AC-027:** tiket terminal tetap dapat dicari oleh petugas.
- **AC-028:** hasil pencarian pengguna hanya berisi tiket milik akun itu.

## 10. Open questions for the stakeholder

- Resolved via stakeholder decisions (received 28 November 2026): reopen period (#7), SLA/service hours (#8), retention (#9), design/access approval (#10).
- Remaining open items are designer's recommendations pending stakeholder approval: login method (#1), office timezone (#2), notification recipient (#3), file limits (#4), malware scan (#5), group assignment (#11), backup ownership (#13), IT-unavailable procedure (#14).

---

Status: **Draft for stakeholder approval.** Builder check completed (2026-11-27); design updated with stakeholder decisions (2026-11-28).

## Next step

After stakeholder approval of this design document, invoke the `writing-plans` skill and produce the implementation plan.
