const express = require('express');
const router  = express.Router();
let pool;
router.setPool = (p) => { pool = p; };

// Guard: hanya admin (route ini di-mount juga di /intern untuk siswa)
const adminGuard = (req, res, next) => {
    if (req.session.role !== 'admin') return res.status(403).json({ success:false, message:'Akses ditolak' });
    next();
};
// Guard: admin atau pembimbing magang (teknisi)
const mentorOrAdminGuard = (req, res, next) => {
    if (req.session.role !== 'admin' && req.session.role !== 'technician') {
        return res.status(403).json({ success:false, message:'Akses ditolak' });
    }
    next();
};
// Guard: hanya siswa magang
const internGuard = (req, res, next) => {
    if (req.session.role !== 'intern' && req.session.role !== 'admin') {
        return res.status(403).json({ success:false, message:'Akses ditolak' });
    }
    next();
};

function calcPredicate(avg) {
    if (avg >= 90) return 'Sangat Baik';
    if (avg >= 80) return 'Baik';
    if (avg >= 70) return 'Cukup';
    return 'Perlu Bimbingan';
}

async function resolveMentor(mentorUserId, fallbackName) {
    if (!mentorUserId) return { mentor_user_id: null, mentor: fallbackName || null };
    const [[u]] = await pool.query(
        "SELECT id, username, name FROM users WHERE id=? AND role='technician'",
        [mentorUserId]
    );
    if (!u) return { mentor_user_id: null, mentor: fallbackName || null };
    return { mentor_user_id: u.id, mentor: (u.name && u.name.trim()) ? u.name.trim() : u.username };
}

// ═════════════ SISWA: PROFIL LENGKAP & DOKUMEN MAGANG ═════════════

const multer = require('multer');
const path = require('path');
const fs = require('fs');

const internStorage = multer.diskStorage({
    destination: (req, file, cb) => {
        const dir = path.join(__dirname, '..', 'public', 'uploads', 'interns');
        fs.mkdirSync(dir, { recursive: true });
        cb(null, dir);
    },
    filename: (req, file, cb) => {
        const ext = path.extname(file.originalname).toLowerCase();
        cb(null, Date.now() + '-' + Math.random().toString(36).slice(2, 8) + ext);
    }
});
const imageFilter = (req, file, cb) => {
    const ok = ['.jpg', '.jpeg', '.png', '.webp'].includes(path.extname(file.originalname).toLowerCase());
    cb(ok ? null : new Error('Foto harus JPG, PNG, atau WebP'), ok);
};
const docFilter = (req, file, cb) => {
    const ok = ['.pdf', '.jpg', '.jpeg', '.png'].includes(path.extname(file.originalname).toLowerCase());
    cb(ok ? null : new Error('Dokumen harus PDF, JPG, atau PNG'), ok);
};
const photoUpload = multer({ storage: internStorage, fileFilter: imageFilter, limits: { fileSize: 2 * 1024 * 1024 } });
const docUpload   = multer({ storage: internStorage, fileFilter: docFilter,   limits: { fileSize: 5 * 1024 * 1024 } });

// GET /intern/profile — halaman profil siswa
router.get('/profile', internGuard, async (req, res) => {
    try {
        const [[intern]] = await pool.query(
            'SELECT * FROM interns WHERE user_id=?', [req.session.userId]);
        if (!intern) return res.redirect('/intern');
        const [docs] = await pool.query(
            'SELECT * FROM intern_documents WHERE intern_id=? ORDER BY created_at DESC', [intern.id]);
        res.render('intern_profile', {
            user: req.session, intern, docs,
            msg: req.query.msg || '', err: req.query.err || '',
            currentPage: 'intern'
        });
    } catch (e) { res.status(500).send('Error: ' + e.message); }
});

// PUT /intern/api/me — simpan data diri
// (path sengaja /api/me, bukan /api/profile — agar tidak tertangkap route admin PUT /api/:id)
router.put('/api/me', internGuard, async (req, res) => {
    try {
        const { birth_place, birth_date, address, phone } = req.body;
        await pool.query(
            `UPDATE interns SET birth_place=?, birth_date=?, address=?, phone=? WHERE user_id=?`,
            [birth_place || null, birth_date || null, address || null, phone || null, req.session.userId]);
        res.json({ success: true, message: 'Profil tersimpan' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// POST /intern/api/photo — upload foto profil
router.post('/api/photo', internGuard, photoUpload.single('file'), async (req, res) => {
    try {
        if (!req.file) return res.json({ success: false, message: 'File tidak ditemukan' });
        const [[intern]] = await pool.query('SELECT id, photo FROM interns WHERE user_id=?', [req.session.userId]);
        if (!intern) return res.json({ success: false, message: 'Data magang tidak ditemukan' });
        // Hapus foto lama
        if (intern.photo) {
            const old = path.join(__dirname, '..', 'public', intern.photo);
            fs.unlink(old, () => {});
        }
        const filePath = '/uploads/interns/' + req.file.filename;
        await pool.query('UPDATE interns SET photo=? WHERE id=?', [filePath, intern.id]);
        res.json({ success: true, message: 'Foto diperbarui', path: filePath });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// DELETE /intern/api/photo — hapus foto profil
router.delete('/api/photo', internGuard, async (req, res) => {
    try {
        const [[intern]] = await pool.query('SELECT id, photo FROM interns WHERE user_id=?', [req.session.userId]);
        if (!intern || !intern.photo) return res.json({ success: false, message: 'Foto tidak ditemukan' });
        const filePath = path.join(__dirname, '..', 'public', intern.photo);
        fs.unlink(filePath, () => {});
        await pool.query('UPDATE interns SET photo=NULL WHERE id=?', [intern.id]);
        res.json({ success: true, message: 'Foto dihapus' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// POST /intern/api/document — upload dokumen magang
router.post('/api/document', internGuard, docUpload.single('file'), async (req, res) => {
    try {
        const { title } = req.body;
        if (!req.file) return res.json({ success: false, message: 'File tidak ditemukan' });
        if (!title || !title.trim()) return res.json({ success: false, message: 'Nama dokumen wajib diisi' });
        const [[intern]] = await pool.query('SELECT id FROM interns WHERE user_id=?', [req.session.userId]);
        if (!intern) return res.json({ success: false, message: 'Data magang tidak ditemukan' });
        const filePath = '/uploads/interns/' + req.file.filename;
        await pool.query(
            'INSERT INTO intern_documents (intern_id, title, file_path) VALUES (?,?,?)',
            [intern.id, title.trim(), filePath]);
        res.json({ success: true, message: 'Dokumen terupload' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// DELETE /intern/api/document/:id — hapus dokumen sendiri
router.delete('/api/document/:id', internGuard, async (req, res) => {
    try {
        const [[doc]] = await pool.query(
            `SELECT d.* FROM intern_documents d JOIN interns i ON i.id=d.intern_id
             WHERE d.id=? AND i.user_id=?`, [req.params.id, req.session.userId]);
        if (!doc) return res.json({ success: false, message: 'Dokumen tidak ditemukan' });
        const filePath = path.join(__dirname, '..', 'public', doc.file_path);
        fs.unlink(filePath, () => {});
        await pool.query('DELETE FROM intern_documents WHERE id=?', [doc.id]);
        res.json({ success: true, message: 'Dokumen dihapus' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ═════════════ ADMIN: KELOLA SISWA MAGANG ═════════════

// POST /interns/api — tambah siswa magang (buat akun user role=intern + profil)
router.post('/api', adminGuard, async (req, res) => {
    try {
        const { username, password, full_name, school, major, start_date, end_date, mentor, mentor_user_id, email } = req.body;
        if (!username || !password || !full_name) {
            return res.json({ success: false, message: 'Username, password, dan nama lengkap wajib diisi' });
        }
        const bcrypt = require('bcryptjs');
        const hashed = await bcrypt.hash(password, 10);
        const resolved = await resolveMentor(mentor_user_id ? parseInt(mentor_user_id, 10) : null, mentor);

        // Buat akun user
        const [uResult] = await pool.query(
            'INSERT INTO users (username, password, role, email) VALUES (?,?,?,?)',
            [username, hashed, 'intern', email || null]);

        // Buat profil magang
        await pool.query(
            `INSERT INTO interns (user_id, full_name, school, major, start_date, end_date, mentor, mentor_user_id, status)
             VALUES (?,?,?,?,?,?,?,?, 'active')`,
            [uResult.insertId, full_name, school || null, major || null,
             start_date || null, end_date || null, resolved.mentor, resolved.mentor_user_id]);

        res.json({ success: true, message: 'Siswa magang berhasil ditambahkan' });
    } catch (e) {
        if (e.code === 'ER_DUP_ENTRY') {
            return res.json({ success: false, message: 'Username sudah dipakai' });
        }
        res.status(500).json({ success: false, message: e.message });
    }
});

// PUT /interns/api/:id — edit profil magang
router.put('/api/:id', adminGuard, async (req, res) => {
    try {
        const { full_name, school, major, start_date, end_date, mentor, mentor_user_id, status, password, email } = req.body;
        const resolved = await resolveMentor(mentor_user_id ? parseInt(mentor_user_id, 10) : null, mentor);
        await pool.query(
            `UPDATE interns SET full_name=?, school=?, major=?, start_date=?, end_date=?, mentor=?, mentor_user_id=?, status=?
             WHERE id=?`,
            [full_name, school || null, major || null, start_date || null,
             end_date || null, resolved.mentor, resolved.mentor_user_id, status || 'active', req.params.id]);

        // Update email akun
        if (typeof email !== 'undefined') {
            await pool.query(
                'UPDATE users u JOIN interns i ON i.user_id = u.id SET u.email=? WHERE i.id=?',
                [email || null, req.params.id]);
        }

        // Reset password jika diisi
        if (password && password.trim()) {
            const bcrypt = require('bcryptjs');
            const hashed = await bcrypt.hash(password, 10);
            await pool.query(
                'UPDATE users u JOIN interns i ON i.user_id = u.id SET u.password=? WHERE i.id=?',
                [hashed, req.params.id]);
        }
        res.json({ success: true, message: 'Data magang diperbarui' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// POST /interns/api/period — tambah periode magang baru untuk siswa yang sudah terdaftar (mis. 2025 -> 2026)
router.post('/api/period', adminGuard, async (req, res) => {
    try {
        const { source_intern_id, school, major, start_date, end_date, mentor_user_id } = req.body;
        if (!source_intern_id) return res.status(400).json({ success: false, message: 'Data siswa asal wajib dipilih' });
        const [[src]] = await pool.query('SELECT * FROM interns WHERE id = ?', [source_intern_id]);
        if (!src) return res.status(404).json({ success: false, message: 'Data siswa tidak ditemukan' });

        const resolved = await resolveMentor(mentor_user_id ? parseInt(mentor_user_id, 10) : null, null);
        await pool.query(
            `INSERT INTO interns
             (user_id, full_name, school, major, birth_place, birth_date, address, phone, photo, start_date, end_date, mentor, mentor_user_id, status)
             VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?, 'active')`,
            [
                src.user_id, src.full_name,
                school !== undefined ? (school || null) : src.school,
                major !== undefined ? (major || null) : src.major,
                src.birth_place, src.birth_date, src.address, src.phone, src.photo,
                start_date || null, end_date || null,
                resolved.mentor, resolved.mentor_user_id
            ]
        );
        res.json({ success: true, message: `Periode magang baru untuk ${src.full_name} berhasil ditambahkan` });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// DELETE /interns/api/:id — hapus 1 periode magang (hapus akun & riwayat hanya jika itu periode terakhir)
router.delete('/api/:id', adminGuard, async (req, res) => {
    try {
        const [[intern]] = await pool.query('SELECT user_id FROM interns WHERE id=?', [req.params.id]);
        if (!intern) return res.json({ success: false, message: 'Data tidak ditemukan' });

        const [[{ cnt }]] = await pool.query('SELECT COUNT(*) AS cnt FROM interns WHERE user_id=?', [intern.user_id]);
        await pool.query('DELETE FROM intern_evaluations WHERE intern_id=?', [req.params.id]);
        await pool.query('DELETE FROM interns WHERE id=?', [req.params.id]);

        if (cnt <= 1) {
            await pool.query('DELETE FROM logbooks WHERE user_id=?', [intern.user_id]);
            await pool.query('DELETE FROM attendances WHERE user_id=?', [intern.user_id]);
            await pool.query('DELETE FROM users WHERE id=?', [intern.user_id]);
            return res.json({ success: true, message: 'Siswa magang dan akunnya dihapus' });
        }
        res.json({ success: true, message: 'Periode magang dihapus (akun & periode lainnya tetap tersimpan)' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ═════════════ ADMIN & PEMBIMBING: DETAIL SISWA (profil + dokumen yang diisi siswa) ═════════════

// GET /interns/detail/:id — halaman detail lengkap (admin & pembimbing terkait)
router.get('/detail/:id', mentorOrAdminGuard, async (req, res) => {
    try {
        const [[intern]] = await pool.query(
            `SELECT i.*, u.username, u.email,
                    COALESCE(NULLIF(TRIM(m.name),''), m.username, i.mentor) AS mentor
             FROM interns i
             JOIN users u ON u.id = i.user_id
             LEFT JOIN users m ON m.id = i.mentor_user_id
             WHERE i.id=?`, [req.params.id]);
        if (!intern) return res.redirect(req.session.role === 'admin' ? '/interns?err=Siswa magang tidak ditemukan' : '/interns/mentor');
        if (req.session.role !== 'admin' && Number(intern.mentor_user_id) !== Number(req.session.userId)) {
            return res.status(403).send('Akses ditolak: Anda bukan pembimbing siswa ini');
        }

        const [[att]] = await pool.query(
            `SELECT COUNT(*) as total, SUM(status='hadir') as hadir, SUM(status='terlambat') as terlambat
             FROM attendances WHERE user_id=? AND status!='ditolak'`, [intern.user_id]);
        const [[{log_count}]] = await pool.query(
            'SELECT COUNT(*) as log_count FROM logbooks WHERE user_id=?', [intern.user_id]);
        const [docs] = await pool.query(
            'SELECT * FROM intern_documents WHERE intern_id=? ORDER BY created_at DESC', [intern.id]);
        const [periods] = await pool.query(
            `SELECT i.id, i.start_date, i.end_date, i.status, i.mentor,
                    e.avg_score, e.predicate
             FROM interns i
             LEFT JOIN intern_evaluations e ON e.intern_id = i.id
             WHERE i.user_id = ?
             ORDER BY COALESCE(i.start_date, i.created_at) DESC, i.id DESC`,
            [intern.user_id]
        );

        res.render('intern_detail', {
            user: req.session, intern, docs, periods,
            att: att || {}, log_count: log_count || 0,
            backUrl: req.session.role === 'technician' ? '/interns/mentor' : '/interns',
            currentPage: req.session.role === 'technician' ? 'intern_mentor' : 'interns'
        });
    } catch (e) { res.status(500).send('Error: ' + e.message); }
});

// ═════════════ ADMIN: REKAP LOGBOOK ═════════════

// GET /interns/logbook — rekap logbook semua/per siswa
router.get('/logbook', adminGuard, async (req, res) => {
    try {
        const userId = req.query.user_id || '';
        const month  = req.query.month || new Date(Date.now() + 7*3600e3).toISOString().slice(0,7);

        const [interns] = await pool.query(
            `SELECT i.id, i.user_id, i.full_name, i.school FROM interns i ORDER BY i.full_name ASC`);

        let logs = [];
        if (userId) {
            [logs] = await pool.query(
                `SELECT l.*, i.full_name, i.school
                 FROM logbooks l
                 JOIN interns i ON i.user_id = l.user_id
                 WHERE l.user_id = ? AND DATE_FORMAT(l.log_date,'%Y-%m') = ?
                 ORDER BY l.log_date DESC`, [userId, month]);
        } else {
            [logs] = await pool.query(
                `SELECT l.*, i.full_name, i.school
                 FROM logbooks l
                 JOIN interns i ON i.user_id = l.user_id
                 WHERE DATE_FORMAT(l.log_date,'%Y-%m') = ?
                 ORDER BY l.log_date DESC, i.full_name ASC`, [month]);
        }
        res.render('interns_logbook', {
            user: req.session, interns, logs, userId, month, currentPage: 'interns',
            subPage: 'logbook'
        });
    } catch (e) { res.status(500).send('Error: ' + e.message); }
});

// ═════════════ ADMIN: REKAP PRESENSI MAGANG ═════════════

// GET /interns/attendance — rekap presensi siswa magang
router.get('/attendance', adminGuard, async (req, res) => {
    try {
        const month = req.query.month || new Date(Date.now() + 7*3600e3).toISOString().slice(0,7);
        const [recap] = await pool.query(
            `SELECT i.full_name, i.school, MIN(a.username) as username,
                    COUNT(*) as total_hadir,
                    SUM(a.status='hadir') as tepat_waktu,
                    SUM(a.status='terlambat') as terlambat
             FROM attendances a
             JOIN interns i ON i.user_id = a.user_id
             WHERE DATE_FORMAT(a.date,'%Y-%m')=? AND a.status != 'ditolak'
             GROUP BY i.user_id, i.full_name, i.school
             ORDER BY i.full_name ASC`, [month]);

        const [details] = await pool.query(
            `SELECT a.*, i.full_name FROM attendances a
             JOIN interns i ON i.user_id = a.user_id
             WHERE DATE_FORMAT(a.date,'%Y-%m')=?
             ORDER BY a.date DESC, i.full_name ASC`, [month]);

        const [months] = await pool.query(
            "SELECT DISTINCT DATE_FORMAT(date,'%Y-%m') as m FROM attendances a JOIN interns i ON i.user_id=a.user_id ORDER BY m DESC");

        res.render('interns_attendance', {
            user: req.session, month, months, recap, details, currentPage: 'interns',
            subPage: 'attendance'
        });
    } catch (e) { res.status(500).send('Error: ' + e.message); }
});

// ═════════════ PEMBIMBING (TEKNISI): DASHBOARD, VALIDASI LOGBOOK & PENILAIAN ═════════════

// GET /interns/mentor — daftar siswa bimbingan teknisi (atau semua untuk admin)
router.get('/mentor', mentorOrAdminGuard, async (req, res) => {
    try {
        const isAdmin = req.session.role === 'admin';
        const where = isAdmin ? '' : 'WHERE i.mentor_user_id = ?';
        const params = isAdmin ? [] : [req.session.userId];

        const [interns] = await pool.query(`
            SELECT i.*, u.username, u.email,
                   COALESCE((SELECT COUNT(*) FROM logbooks l WHERE l.user_id = i.user_id), 0) AS log_total,
                   COALESCE((SELECT COUNT(*) FROM logbooks l WHERE l.user_id = i.user_id AND l.validation_status = 'pending'), 0) AS log_pending,
                   COALESCE((SELECT COUNT(*) FROM logbooks l WHERE l.user_id = i.user_id AND l.validation_status = 'approved'), 0) AS log_approved,
                   COALESCE((SELECT COUNT(*) FROM logbooks l WHERE l.user_id = i.user_id AND l.validation_status = 'rejected'), 0) AS log_rejected,
                   e.sikap, e.kedisiplinan, e.inovasi, e.kerjasama, e.keterampilan_teknis, e.avg_score, e.predicate, e.notes AS eval_notes
            FROM interns i
            JOIN users u ON u.id = i.user_id
            LEFT JOIN intern_evaluations e ON e.intern_id = i.id
            ${where}
            ORDER BY i.status ASC, i.full_name ASC
        `, params);

        res.render('intern_mentor', {
            user: req.session,
            interns,
            currentPage: 'intern_mentor'
        });
    } catch (e) { res.status(500).send('Error: ' + e.message); }
});

// GET /interns/mentor/attendance — rekap presensi siswa bimbingan
router.get('/mentor/attendance', mentorOrAdminGuard, async (req, res) => {
    try {
        const isAdmin = req.session.role === 'admin';
        const month = req.query.month || new Date(Date.now() + 7*3600e3).toISOString().slice(0, 7);
        const internId = req.query.intern_id ? parseInt(req.query.intern_id, 10) : '';

        const internWhere = isAdmin ? '' : 'WHERE mentor_user_id = ?';
        const internParams = isAdmin ? [] : [req.session.userId];
        const [interns] = await pool.query(
            `SELECT id, user_id, full_name, school, major FROM interns ${internWhere} ORDER BY full_name ASC`,
            internParams
        );

        const conds = ["DATE_FORMAT(a.date, '%Y-%m') = ?"];
        const params = [month];
        if (!isAdmin) {
            conds.push('i.mentor_user_id = ?');
            params.push(req.session.userId);
        }
        if (internId) {
            conds.push('i.id = ?');
            params.push(internId);
        }

        const [records] = await pool.query(`
            SELECT a.*, i.id AS intern_id, i.full_name, i.school
            FROM attendances a
            JOIN interns i ON i.user_id = a.user_id
            WHERE ${conds.join(' AND ')}
            ORDER BY a.date DESC, i.full_name ASC
        `, params);

        const [summary] = await pool.query(`
            SELECT i.id AS intern_id, i.full_name, i.school,
                   COUNT(a.id) AS total,
                   SUM(a.status='hadir') AS hadir,
                   SUM(a.status='terlambat') AS terlambat,
                   SUM(a.status='ditolak') AS ditolak
            FROM interns i
            LEFT JOIN attendances a ON a.user_id = i.user_id AND DATE_FORMAT(a.date, '%Y-%m') = ?
            ${isAdmin ? (internId ? 'WHERE i.id = ?' : '') : (internId ? 'WHERE i.mentor_user_id = ? AND i.id = ?' : 'WHERE i.mentor_user_id = ?')}
            GROUP BY i.id, i.full_name, i.school
            ORDER BY i.full_name ASC
        `, isAdmin ? (internId ? [month, internId] : [month]) : (internId ? [month, req.session.userId, internId] : [month, req.session.userId]));

        res.render('intern_mentor_attendance', {
            user: req.session,
            interns,
            records,
            summary,
            month,
            internId,
            currentPage: 'intern_mentor_attendance'
        });
    } catch (e) { res.status(500).send('Error: ' + e.message); }
});

// GET /interns/mentor/logbooks — halaman validasi logbook siswa bimbingan
router.get('/mentor/logbooks', mentorOrAdminGuard, async (req, res) => {
    try {
        const isAdmin = req.session.role === 'admin';
        const month = req.query.month || new Date(Date.now() + 7*3600e3).toISOString().slice(0, 7);
        const internId = req.query.intern_id ? parseInt(req.query.intern_id, 10) : '';
        const statusFilter = req.query.status || 'all';

        const internWhere = isAdmin ? '' : 'WHERE mentor_user_id = ?';
        const internParams = isAdmin ? [] : [req.session.userId];
        const [interns] = await pool.query(
            `SELECT id, user_id, full_name, school, major FROM interns ${internWhere} ORDER BY full_name ASC`,
            internParams
        );

        const conds = ["DATE_FORMAT(l.log_date, '%Y-%m') = ?"];
        const params = [month];
        if (!isAdmin) {
            conds.push('i.mentor_user_id = ?');
            params.push(req.session.userId);
        }
        if (internId) {
            conds.push('i.id = ?');
            params.push(internId);
        }
        if (['pending', 'approved', 'rejected'].includes(statusFilter)) {
            conds.push('l.validation_status = ?');
            params.push(statusFilter);
        }

        const [logs] = await pool.query(`
            SELECT l.*, i.id AS intern_id, i.full_name, i.school, i.major, i.mentor,
                   v.username AS validator_name
            FROM logbooks l
            JOIN interns i ON i.user_id = l.user_id
            LEFT JOIN users v ON v.id = l.validated_by
            WHERE ${conds.join(' AND ')}
            ORDER BY l.log_date DESC, i.full_name ASC
        `, params);

        res.render('intern_mentor_logbooks', {
            user: req.session,
            interns,
            logs,
            month,
            internId,
            statusFilter,
            currentPage: 'intern_mentor_logbooks'
        });
    } catch (e) { res.status(500).send('Error: ' + e.message); }
});

// POST /interns/api/logbook/:id/validate — setujui / tolak logbook
router.post('/api/logbook/:id/validate', mentorOrAdminGuard, async (req, res) => {
    try {
        const status = req.body.status === 'rejected' ? 'rejected' : 'approved';
        const note = req.body.note ? String(req.body.note).trim() : null;

        const [[row]] = await pool.query(
            `SELECT l.id, i.mentor_user_id
             FROM logbooks l
             JOIN interns i ON i.user_id = l.user_id
             WHERE l.id = ?`,
            [req.params.id]
        );
        if (!row) return res.status(404).json({ success: false, message: 'Logbook tidak ditemukan' });
        if (req.session.role !== 'admin' && Number(row.mentor_user_id) !== Number(req.session.userId)) {
            return res.status(403).json({ success: false, message: 'Anda bukan pembimbing siswa ini' });
        }

        await pool.query(
            `UPDATE logbooks
             SET validation_status = ?, validated_by = ?, validated_at = NOW(), validation_note = ?
             WHERE id = ?`,
            [status, req.session.userId, note, req.params.id]
        );

        res.json({
            success: true,
            message: status === 'approved' ? 'Logbook disetujui' : 'Logbook ditolak'
        });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// GET /interns/api/evaluation/:internId — ambil nilai penilaian magang
router.get('/api/evaluation/:internId', mentorOrAdminGuard, async (req, res) => {
    try {
        const [[intern]] = await pool.query('SELECT id, full_name, mentor_user_id FROM interns WHERE id = ?', [req.params.internId]);
        if (!intern) return res.status(404).json({ success: false, message: 'Siswa tidak ditemukan' });
        if (req.session.role !== 'admin' && Number(intern.mentor_user_id) !== Number(req.session.userId)) {
            return res.status(403).json({ success: false, message: 'Anda bukan pembimbing siswa ini' });
        }
        const [[evaluation]] = await pool.query('SELECT * FROM intern_evaluations WHERE intern_id = ?', [intern.id]);
        res.json({ success: true, intern, evaluation: evaluation || null });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// POST /interns/api/evaluation/:internId — simpan penilaian magang oleh pembimbing
router.post('/api/evaluation/:internId', mentorOrAdminGuard, async (req, res) => {
    try {
        const [[intern]] = await pool.query('SELECT id, full_name, mentor_user_id FROM interns WHERE id = ?', [req.params.internId]);
        if (!intern) return res.status(404).json({ success: false, message: 'Siswa tidak ditemukan' });
        if (req.session.role !== 'admin' && Number(intern.mentor_user_id) !== Number(req.session.userId)) {
            return res.status(403).json({ success: false, message: 'Anda bukan pembimbing siswa ini' });
        }

        const clampScore = (v) => {
            const n = parseInt(v, 10);
            if (isNaN(n)) return 0;
            return Math.min(100, Math.max(0, n));
        };
        const sikap               = clampScore(req.body.sikap);
        const kedisiplinan        = clampScore(req.body.kedisiplinan);
        const inovasi             = clampScore(req.body.inovasi);
        const kerjasama           = clampScore(req.body.kerjasama);
        const keterampilan_teknis = clampScore(req.body.keterampilan_teknis);
        const notes               = req.body.notes ? String(req.body.notes).trim() : null;
        const avg_score           = Number(((sikap + kedisiplinan + inovasi + kerjasama + keterampilan_teknis) / 5).toFixed(2));
        const predicate           = calcPredicate(avg_score);

        await pool.query(
            `INSERT INTO intern_evaluations
             (intern_id, evaluator_id, sikap, kedisiplinan, inovasi, kerjasama, keterampilan_teknis, avg_score, predicate, notes)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
             ON DUPLICATE KEY UPDATE
               evaluator_id = VALUES(evaluator_id),
               sikap = VALUES(sikap),
               kedisiplinan = VALUES(kedisiplinan),
               inovasi = VALUES(inovasi),
               kerjasama = VALUES(kerjasama),
               keterampilan_teknis = VALUES(keterampilan_teknis),
               avg_score = VALUES(avg_score),
               predicate = VALUES(predicate),
               notes = VALUES(notes),
               updated_at = NOW()`,
            [intern.id, req.session.userId, sikap, kedisiplinan, inovasi, kerjasama, keterampilan_teknis, avg_score, predicate, notes]
        );

        res.json({
            success: true,
            message: `Penilaian ${intern.full_name} disimpan (Rata-rata: ${avg_score} — ${predicate})`,
            evaluation: { sikap, kedisiplinan, inovasi, kerjasama, keterampilan_teknis, avg_score, predicate, notes }
        });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// POST /interns/api/:id/finish — akhiri periode magang (hanya jika sudah dinilai)
router.post('/api/:id/finish', mentorOrAdminGuard, async (req, res) => {
    try {
        const [[intern]] = await pool.query('SELECT id, full_name, status, end_date, mentor_user_id FROM interns WHERE id = ?', [req.params.id]);
        if (!intern) return res.status(404).json({ success: false, message: 'Siswa magang tidak ditemukan' });
        if (req.session.role !== 'admin' && Number(intern.mentor_user_id) !== Number(req.session.userId)) {
            return res.status(403).json({ success: false, message: 'Anda bukan pembimbing siswa ini' });
        }

        const [[evaluation]] = await pool.query('SELECT id FROM intern_evaluations WHERE intern_id = ?', [intern.id]);
        if (!evaluation) {
            return res.status(400).json({
                success: false,
                message: 'Harap isi penilaian terlebih dahulu sebelum mengakhiri periode magang.'
            });
        }

        const todayWib = new Date(Date.now() + 7*3600e3).toISOString().split('T')[0];
        await pool.query(
            "UPDATE interns SET status = 'finished', end_date = COALESCE(end_date, ?) WHERE id = ?",
            [todayWib, intern.id]
        );

        res.json({
            success: true,
            message: `Periode magang ${intern.full_name} telah diakhiri. Sertifikat kini dapat diunduh.`
        });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// ═════════════ ADMIN & PEMBIMBING: SERTIFIKAT ═════════════

// Helper render sertifikat
async function renderCertificate(req, res, intern) {
    if (intern.status !== 'finished') {
        return res.status(403).send(
            '<div style="font-family:sans-serif;max-width:520px;margin:80px auto;text-align:center;padding:32px;border:1px solid #e2e8f0;border-radius:16px;">'
            + '<h2 style="margin-top:0;">🔒 Sertifikat Belum Tersedia</h2>'
            + '<p style="color:#475569;line-height:1.6;">Sertifikat hanya dapat diunduh setelah pembimbing mengisi nilai dan menekan tombol <b>Periode Magang Berakhir</b>.</p>'
            + '<button onclick="history.back()" style="margin-top:12px;padding:10px 20px;border:none;border-radius:8px;background:#2563EB;color:#fff;font-weight:600;cursor:pointer;">← Kembali</button>'
            + '</div>'
        );
    }

    const [[att]] = await pool.query(
        `SELECT COUNT(*) as total,
                SUM(status='hadir') as hadir,
                SUM(status='terlambat') as terlambat
         FROM attendances WHERE user_id=? AND status!='ditolak'`, [intern.user_id]);
    const [[{log_count}]] = await pool.query(
        'SELECT COUNT(*) as log_count FROM logbooks WHERE user_id=?', [intern.user_id]);
    const [[evaluation]] = await pool.query(
        'SELECT * FROM intern_evaluations WHERE intern_id=?', [intern.id]);

    const [settingsRows] = await pool.query(
        "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('company_name','company_logo','company_address','company_phone','cert_director_name','cert_director_title')");
    const settings = {};
    settingsRows.forEach(s => settings[s.setting_key] = s.setting_value);

    const backUrl = req.session.role === 'intern' ? '/intern' : (req.session.role === 'technician' ? '/interns/mentor' : '/interns');
    res.render('intern_certificate', {
        user: req.session, intern,
        att: att || {}, log_count: log_count || 0, evaluation: evaluation || null, settings,
        backUrl,
        currentPage: 'interns'
    });
}

// GET /intern/certificate — download sertifikat oleh siswa sendiri (opsional ?intern_id= untuk riwayat periode lain)
router.get('/certificate', internGuard, async (req, res) => {
    try {
        const reqInternId = req.query.intern_id ? parseInt(req.query.intern_id, 10) : null;
        let query, params;
        if (reqInternId) {
            query = `SELECT i.*, u.username,
                            COALESCE(NULLIF(TRIM(m.name),''), m.username, i.mentor) AS mentor
                     FROM interns i
                     JOIN users u ON u.id=i.user_id
                     LEFT JOIN users m ON m.id=i.mentor_user_id
                     WHERE i.id=? AND i.user_id=?`;
            params = [reqInternId, req.session.userId];
        } else {
            query = `SELECT i.*, u.username,
                            COALESCE(NULLIF(TRIM(m.name),''), m.username, i.mentor) AS mentor
                     FROM interns i
                     JOIN users u ON u.id=i.user_id
                     LEFT JOIN users m ON m.id=i.mentor_user_id
                     WHERE i.user_id=?
                     ORDER BY (i.status='finished') DESC, COALESCE(i.start_date, i.created_at) DESC, i.id DESC
                     LIMIT 1`;
            params = [req.session.userId];
        }
        const [[intern]] = await pool.query(query, params);
        if (!intern) return res.status(404).send('Data magang tidak ditemukan');
        return renderCertificate(req, res, intern);
    } catch (e) { res.status(500).send('Error: ' + e.message); }
});

// GET /interns/certificate/:id — sertifikat siap cetak (admin & pembimbing terkait, hanya setelah finished)
router.get('/certificate/:id', mentorOrAdminGuard, async (req, res) => {
    try {
        const [[intern]] = await pool.query(
            `SELECT i.*, u.username,
                    COALESCE(NULLIF(TRIM(m.name),''), m.username, i.mentor) AS mentor
             FROM interns i
             JOIN users u ON u.id=i.user_id
             LEFT JOIN users m ON m.id=i.mentor_user_id
             WHERE i.id=?`,
            [req.params.id]);
        if (!intern) return res.redirect(req.session.role === 'admin' ? '/interns?err=Siswa magang tidak ditemukan' : '/interns/mentor');
        if (req.session.role !== 'admin' && Number(intern.mentor_user_id) !== Number(req.session.userId)) {
            return res.status(403).send('Akses ditolak: Anda bukan pembimbing siswa ini');
        }
        return renderCertificate(req, res, intern);
    } catch (e) { res.status(500).send('Error: ' + e.message); }
});

// ═════════════ SISWA: DASHBOARD MAGANG ═════════════

// GET / — root handler dipakai dua mount point:
//   /interns  (admin)     → daftar kelola siswa magang
//   /interns  (teknisi)   → redirect ke /interns/mentor
//   /intern   (siswa)     → dashboard presensi + logbook
router.get('/', async (req, res) => {
    if (req.session.role === 'admin') return adminList(req, res);
    if (req.session.role === 'technician') return res.redirect('/interns/mentor');
    return internDashboard(req, res);
});

async function adminList(req, res) {
    try {
        const [interns] = await pool.query(`
            SELECT i.*, u.username, u.role, u.email,
                   e.avg_score, e.predicate
            FROM interns i
            JOIN users u ON u.id = i.user_id
            LEFT JOIN intern_evaluations e ON e.intern_id = i.id
            ORDER BY i.created_at DESC`);
        const [technicians] = await pool.query(
            "SELECT id, username, name FROM users WHERE role = 'technician' ORDER BY COALESCE(NULLIF(name,''), username) ASC"
        );
        res.render('interns_manage', {
            user: req.session, interns, technicians, currentPage: 'interns',
            msg: req.query.msg || '', err: req.query.err || ''
        });
    } catch (e) { res.status(500).send('Error: ' + e.message); }
}

async function internDashboard(req, res) {
    try {
        const userId = req.session.userId;

        const [allPeriods] = await pool.query(
            `SELECT i.*, e.avg_score, e.predicate
             FROM interns i
             LEFT JOIN intern_evaluations e ON e.intern_id = i.id
             WHERE i.user_id = ?
             ORDER BY (i.status='active') DESC, COALESCE(i.start_date, i.created_at) DESC, i.id DESC`,
            [userId]
        );
        const intern = allPeriods[0] || null;

        // Cek presensi hari ini
        const wibNow = new Date(Date.now() + 7*3600e3);
        const today  = wibNow.toISOString().split('T')[0];
        const [[todayAttendance]] = await pool.query(
            'SELECT * FROM attendances WHERE user_id=? AND date=?', [userId, today]);

        // Logbook bulan dipilih (default bulan ini)
        const month = (req.query.month && /^\d{4}-\d{2}$/.test(req.query.month))
            ? req.query.month
            : wibNow.toISOString().slice(0,7);
        const hasActivePeriod = allPeriods.some(p => p.status === 'active');
        const [logs] = await pool.query(
            `SELECT * FROM logbooks WHERE user_id=? AND DATE_FORMAT(log_date,'%Y-%m')=?
             ORDER BY log_date DESC`, [userId, month]);

        // Sudah isi logbook hari ini?
        const [[todayLog]] = await pool.query(
            'SELECT * FROM logbooks WHERE user_id=? AND log_date=?', [userId, today]);

        // Statistik
        const [[attStats]] = await pool.query(
            `SELECT COUNT(*) as total, SUM(status='hadir') as hadir, SUM(status='terlambat') as terlambat
             FROM attendances WHERE user_id=? AND status!='ditolak'`, [userId]);
        const [[{logTotal}]] = await pool.query(
            'SELECT COUNT(*) as logTotal FROM logbooks WHERE user_id=?', [userId]);

        const [[evaluation]] = intern
            ? await pool.query('SELECT * FROM intern_evaluations WHERE intern_id=?', [intern.id])
            : [[null]];

        // Setting presensi
        const [cfgRows] = await pool.query(
            "SELECT setting_key, setting_value FROM settings WHERE setting_key IN ('map_center_lat','map_center_lng','attendance_radius','attendance_late_time')");
        const cfg = {};
        cfgRows.forEach(s => cfg[s.setting_key] = s.setting_value);

        res.render('intern_dashboard', {
            user: req.session, intern: intern || {},
            allPeriods,
            hasActivePeriod,
            evaluation: evaluation || null,
            today, month, todayAttendance, todayLog, logs,
            attStats: attStats || {}, logTotal: logTotal || 0,
            cfg, currentPage: 'intern'
        });
    } catch (e) { res.status(500).send('Error: ' + e.message); }
}

async function hasActiveInternPeriod(userId) {
    const [[row]] = await pool.query(
        "SELECT id FROM interns WHERE user_id=? AND status='active' LIMIT 1",
        [userId]
    );
    return !!row;
}

// POST /intern/api/logbook — simpan logbook hari ini (1x per hari, upsert)
router.post('/api/logbook', internGuard, async (req, res) => {
    try {
        const userId = req.session.userId;
        if (req.session.role === 'intern' && !(await hasActiveInternPeriod(userId))) {
            return res.status(403).json({
                success: false,
                message: 'Tidak ada periode magang aktif. Anda hanya dapat melihat riwayat logbook sebelumnya.'
            });
        }
        const { activities, problems, log_date } = req.body;
        if (!activities || !activities.trim()) {
            return res.json({ success: false, message: 'Kegiatan wajib diisi' });
        }
        const date = log_date || new Date(Date.now() + 7*3600e3).toISOString().split('T')[0];

        await pool.query(
            `INSERT INTO logbooks (user_id, log_date, activities, problems)
             VALUES (?,?,?,?)
             ON DUPLICATE KEY UPDATE activities=VALUES(activities), problems=VALUES(problems)`,
            [userId, date, activities.trim(), (problems || '').trim() || null]);

        res.json({ success: true, message: 'Logbook tersimpan' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

// DELETE /intern/api/logbook/:id — siswa hapus entry-nya sendiri
router.delete('/api/logbook/:id', internGuard, async (req, res) => {
    try {
        if (req.session.role === 'intern' && !(await hasActiveInternPeriod(req.session.userId))) {
            return res.status(403).json({
                success: false,
                message: 'Tidak ada periode magang aktif. Riwayat logbook tidak dapat diubah.'
            });
        }
        await pool.query('DELETE FROM logbooks WHERE id=? AND user_id=?',
            [req.params.id, req.session.userId]);
        res.json({ success: true, message: 'Logbook dihapus' });
    } catch (e) { res.status(500).json({ success: false, message: e.message }); }
});

module.exports = router;
