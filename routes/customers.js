const express = require('express');
const router = express.Router();
const multer = require('multer');
const XLSX = require('xlsx');
const path = require('path');
const mikrotik = require('../helpers/mikrotik');
const { notifyIsolation, notifyPaymentReceived, notifyTechnicianNewCustomer } = require('../helpers/notification');
let pool;

const excelUpload = multer({
    storage: multer.memoryStorage(),
    limits: { fileSize: 10 * 1024 * 1024 },
    fileFilter: (req, file, cb) => {
        const ext = path.extname(file.originalname || '').toLowerCase();
        if (['.xlsx', '.xls', '.csv'].includes(ext)) return cb(null, true);
        cb(new Error('Format file harus .xlsx, .xls, atau .csv'));
    }
});

router.setPool = (dbPool) => { pool = dbPool; };

// GET - List customers
router.get('/', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page) || 1);
        const perPage = 20;
        const offset = (page - 1) * perPage;
        const search = req.query.search || '';
        const filter = req.query.filter || 'all';

        let conditions = [];
        let params = [];

        if (filter === 'active')   conditions.push("c.status = 'active'");
        else if (filter === 'isolated') conditions.push("c.status = 'isolated'");
        else if (filter === 'inactive') conditions.push("c.status = 'inactive'");
        else if (filter === 'unpaid') {
            const m = new Date().getMonth() + 1;
            const y = new Date().getFullYear();
            conditions.push(`c.status = 'active' AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = c.id AND MONTH(i.due_date) = ${m} AND YEAR(i.due_date) = ${y} AND i.status = 'paid')`);
        } else {
            // default 'all' — exclude nothing, show all statuses
        }
        if (search) {
            conditions.push("(c.name LIKE ? OR c.phone LIKE ? OR c.pppoe_username LIKE ?)");
            params.push(`%${search}%`, `%${search}%`, `%${search}%`);
        }

        const whereClause = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

        const [customers] = await pool.query(
            `SELECT c.*, p.name as package_name, p.price as package_price, r.name as router_name
             FROM customers c
             LEFT JOIN packages p ON c.package_id = p.id
             LEFT JOIN routers r ON c.router_id = r.id
             ${whereClause} ORDER BY c.created_at DESC LIMIT ${perPage} OFFSET ${offset}`,
            params
        );

        const [[{ total }]]        = await pool.query(`SELECT COUNT(*) as total FROM customers c ${whereClause}`, params);
        const [[{ activeCount }]]   = await pool.query("SELECT COUNT(*) as activeCount   FROM customers WHERE status = 'active'");
        const [[{ isolatedCount }]] = await pool.query("SELECT COUNT(*) as isolatedCount FROM customers WHERE status = 'isolated'");
        const [[{ inactiveCount }]] = await pool.query("SELECT COUNT(*) as inactiveCount FROM customers WHERE status = 'inactive'");
        const [[{ totalCount }]]    = await pool.query("SELECT COUNT(*) as totalCount FROM customers");
        const [packages]    = await pool.query('SELECT * FROM packages ORDER BY name ASC');
        const [routers]     = await pool.query('SELECT * FROM routers ORDER BY name ASC');
        const [odps]        = await pool.query("SELECT id, name FROM map_objects WHERE type = 'odp' ORDER BY name ASC");
        const [technicians] = await pool.query("SELECT id, username, telegram_id FROM users WHERE role = 'technician' ORDER BY username ASC");

        res.render('customers', {
            user: req.session, customers, packages, routers, odps, technicians,
            pagination: { total, page, perPage, totalPages: Math.ceil(total / perPage) },
            stats: { total: totalCount, active: activeCount, isolated: isolatedCount, inactive: inactiveCount },
            search, filter, currentPage: 'customers'
        });
    } catch (err) {
        console.error(err);
        res.status(500).send("Database error: " + err.message);
    }
});

// GET /customers/api/list — Auto-load paging endpoint
router.get('/api/list', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const perPage = Math.min(100, Math.max(10, parseInt(req.query.perPage, 10) || 20));
        const offset = (page - 1) * perPage;
        const search = req.query.search || '';
        const filter = req.query.filter || 'all';

        const conditions = [];
        const params = [];

        if (filter === 'active')        conditions.push("c.status = 'active'");
        else if (filter === 'isolated') conditions.push("c.status = 'isolated'");
        else if (filter === 'inactive') conditions.push("c.status = 'inactive'");
        else if (filter === 'unpaid') {
            const m = new Date().getMonth() + 1;
            const y = new Date().getFullYear();
            conditions.push(`c.status = 'active' AND NOT EXISTS (SELECT 1 FROM invoices i WHERE i.customer_id = c.id AND MONTH(i.due_date) = ${m} AND YEAR(i.due_date) = ${y} AND i.status = 'paid')`);
        }
        if (search) {
            conditions.push("(c.name LIKE ? OR c.phone LIKE ? OR c.pppoe_username LIKE ?)");
            params.push(`%${search}%`, `%${search}%`, `%${search}%`);
        }

        const whereClause = conditions.length ? 'WHERE ' + conditions.join(' AND ') : '';

        const [rows] = await pool.query(
            `SELECT c.*, p.name as package_name, p.price as package_price, r.name as router_name
             FROM customers c
             LEFT JOIN packages p ON c.package_id = p.id
             LEFT JOIN routers r ON c.router_id = r.id
             ${whereClause} ORDER BY c.created_at DESC LIMIT ? OFFSET ?`,
            [...params, perPage, offset]
        );
        const [[{ total }]] = await pool.query(`SELECT COUNT(*) as total FROM customers c ${whereClause}`, params);

        res.json({
            success: true,
            rows,
            page,
            perPage,
            total,
            totalPages: Math.max(1, Math.ceil(total / perPage))
        });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// GET /customers/template-excel — Download template Excel untuk import pelanggan
router.get('/template-excel', async (req, res) => {
    try {
        const [packages] = await pool.query('SELECT id, name, price, speed_limit FROM packages ORDER BY name ASC');
        const [routers]  = await pool.query('SELECT id, name FROM routers ORDER BY name ASC');

        const samplePkg = packages.length ? packages[0].name : 'Paket 10 Mbps';
        const sampleRtr = routers.length ? routers[0].name : 'Router Utama';

        const templateRows = [
            {
                nama: 'Budi Santoso',
                telepon: '081234567890',
                email: 'budi@example.com',
                nik: '3301010101900001',
                alamat: 'Jl. Merdeka No. 10, RT 01/02',
                paket: samplePkg,
                router: sampleRtr,
                pppoe_username: 'budi_pppoe',
                pppoe_password: '123456',
                metode_tagihan: 'fixed',
                tgl_isolir: 20,
                status: 'active',
                lat: '-7.123456',
                lng: '111.123456'
            }
        ];

        const wb = XLSX.utils.book_new();

        const wsTemplate = XLSX.utils.json_to_sheet(templateRows);
        wsTemplate['!cols'] = [
            { wch: 24 }, // nama
            { wch: 16 }, // telepon
            { wch: 22 }, // email
            { wch: 20 }, // nik
            { wch: 30 }, // alamat
            { wch: 22 }, // paket
            { wch: 20 }, // router
            { wch: 20 }, // pppoe_username
            { wch: 16 }, // pppoe_password
            { wch: 16 }, // metode_tagihan
            { wch: 12 }, // tgl_isolir
            { wch: 12 }, // status
            { wch: 14 }, // lat
            { wch: 14 }  // lng
        ];
        XLSX.utils.book_append_sheet(wb, wsTemplate, 'Template Pelanggan');

        const pkgRows = packages.map(p => ({
            ID: p.id,
            'Nama Paket': p.name,
            Harga: p.price || 0,
            'Speed Limit': p.speed_limit || ''
        }));
        const wsPkg = XLSX.utils.json_to_sheet(pkgRows.length ? pkgRows : [{ ID: '', 'Nama Paket': '(Belum ada paket)', Harga: 0, 'Speed Limit': '' }]);
        wsPkg['!cols'] = [{ wch: 8 }, { wch: 28 }, { wch: 15 }, { wch: 18 }];
        XLSX.utils.book_append_sheet(wb, wsPkg, 'Referensi Paket');

        const rtrRows = routers.map(r => ({ ID: r.id, 'Nama Router': r.name }));
        const wsRtr = XLSX.utils.json_to_sheet(rtrRows.length ? rtrRows : [{ ID: '', 'Nama Router': '(Belum ada router)' }]);
        wsRtr['!cols'] = [{ wch: 8 }, { wch: 28 }];
        XLSX.utils.book_append_sheet(wb, wsRtr, 'Referensi Router');

        const buffer = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' });
        res.setHeader('Content-Type', 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet');
        res.setHeader('Content-Disposition', 'attachment; filename="template-import-pelanggan.xlsx"');
        res.send(buffer);
    } catch (e) {
        console.error('[TEMPLATE-EXCEL]', e);
        res.status(500).send('Gagal membuat template Excel: ' + e.message);
    }
});

// POST /customers/import-excel — Import data pelanggan dari file Excel/CSV
router.post('/import-excel', (req, res) => {
    excelUpload.single('file')(req, res, async (uploadErr) => {
        if (uploadErr) {
            return res.status(400).json({ success: false, message: uploadErr.message });
        }
        if (!req.file) {
            return res.status(400).json({ success: false, message: 'Pilih file Excel (.xlsx / .xls / .csv) terlebih dahulu' });
        }

        const duplicateMode = req.body.duplicate_mode === 'update' ? 'update' : 'skip';

        try {
            const wb = XLSX.read(req.file.buffer, { type: 'buffer' });
            if (!wb.SheetNames || !wb.SheetNames.length) {
                return res.status(400).json({ success: false, message: 'File Excel kosong' });
            }

            const ws = wb.Sheets[wb.SheetNames[0]];
            const rawRows = XLSX.utils.sheet_to_json(ws, { defval: '' });
            if (!rawRows.length) {
                return res.status(400).json({ success: false, message: 'Tidak ada baris data pada sheet pertama' });
            }

            const [packages] = await pool.query('SELECT id, name FROM packages');
            const [routers]  = await pool.query('SELECT id, name FROM routers');

            const pkgByName = new Map(packages.map(p => [String(p.name || '').trim().toLowerCase(), p.id]));
            const pkgById   = new Map(packages.map(p => [String(p.id), p.id]));
            const rtrByName = new Map(routers.map(r => [String(r.name || '').trim().toLowerCase(), r.id]));
            const rtrById   = new Map(routers.map(r => [String(r.id), r.id]));

            const normKey = (k) => String(k || '').trim().toLowerCase().replace(/[\s_-]+/g, '');
            const pick = (row, aliases) => {
                for (const a of aliases) {
                    if (row[a] !== undefined && row[a] !== null && String(row[a]).trim() !== '') {
                        return String(row[a]).trim();
                    }
                }
                return '';
            };

            let imported = 0, updated = 0, skipped = 0;
            const errors = [];

            for (let i = 0; i < rawRows.length; i++) {
                const rowNum = i + 2; // row 1 is header
                const normRow = {};
                for (const [k, v] of Object.entries(rawRows[i])) {
                    normRow[normKey(k)] = v;
                }

                const name = pick(normRow, ['nama', 'name', 'namapelanggan', 'customername']);
                if (!name) {
                    skipped++;
                    continue;
                }

                const phone          = pick(normRow, ['telepon', 'telp', 'phone', 'nohp', 'hp', 'wa', 'whatsapp']);
                const email          = pick(normRow, ['email']) || null;
                const nik            = pick(normRow, ['nik', 'ktp']) || null;
                const address        = pick(normRow, ['alamat', 'address']);
                const pkgRaw         = pick(normRow, ['paket', 'package', 'packageid', 'namapaket', 'idpaket']);
                const rtrRaw         = pick(normRow, ['router', 'routerid', 'namarouter', 'idrouter']);
                const pppoeUsername  = pick(normRow, ['pppoeusername', 'pppoe', 'usernamepppoe', 'secret']);
                const pppoePassword  = pick(normRow, ['pppoepassword', 'passwordpppoe', 'password']) || '123456';
                const methodRaw      = pick(normRow, ['metodetagihan', 'metode', 'billingmethod']).toLowerCase();
                const billingMethod  = methodRaw === 'rolling' ? 'rolling' : 'fixed';
                const isolDateNum    = parseInt(pick(normRow, ['tglisolir', 'tanggalisolir', 'isolationdate']), 10);
                const isolationDate  = (!isNaN(isolDateNum) && isolDateNum >= 1 && isolDateNum <= 31) ? isolDateNum : 20;
                const statusRaw      = pick(normRow, ['status']).toLowerCase();
                const status         = ['active', 'isolated', 'inactive'].includes(statusRaw) ? statusRaw : 'active';
                const lat            = pick(normRow, ['lat', 'latitude']) || null;
                const lng            = pick(normRow, ['lng', 'lon', 'longitude']) || null;

                let packageId = null;
                if (pkgRaw) {
                    packageId = pkgById.get(pkgRaw) || pkgByName.get(pkgRaw.toLowerCase()) || null;
                }
                let routerId = null;
                if (rtrRaw) {
                    routerId = rtrById.get(rtrRaw) || rtrByName.get(rtrRaw.toLowerCase()) || null;
                }

                try {
                    let existingId = null;
                    if (pppoeUsername) {
                        const [exist] = await pool.query('SELECT id FROM customers WHERE pppoe_username = ? LIMIT 1', [pppoeUsername]);
                        if (exist.length) existingId = exist[0].id;
                    }

                    if (existingId) {
                        if (duplicateMode === 'update') {
                            await pool.query(
                                `UPDATE customers
                                 SET name=?, phone=?, email=?, nik=?, address=?, package_id=COALESCE(?, package_id),
                                     router_id=COALESCE(?, router_id), pppoe_password=?, billing_method=?,
                                     isolation_date=?, status=?, lat=COALESCE(?, lat), lng=COALESCE(?, lng), updated_at=NOW()
                                 WHERE id=?`,
                                [name, phone, email, nik, address, packageId, routerId, pppoePassword, billingMethod, isolationDate, status, lat, lng, existingId]
                            );
                            updated++;
                        } else {
                            skipped++;
                        }
                    } else {
                        await pool.query(
                            `INSERT INTO customers
                             (name, phone, email, nik, address, package_id, router_id, pppoe_username, pppoe_password, billing_method, isolation_date, status, lat, lng)
                             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                            [name, phone, email, nik, address, packageId, routerId, pppoeUsername || null, pppoePassword, billingMethod, isolationDate, status, lat, lng]
                        );
                        imported++;
                    }
                } catch (rowErr) {
                    skipped++;
                    if (errors.length < 20) errors.push(`Baris ${rowNum} (${name}): ${rowErr.message}`);
                }
            }

            res.json({
                success: true,
                message: `Import selesai: ${imported} ditambahkan, ${updated} diperbarui, ${skipped} dilewati.`,
                summary: { total: rawRows.length, imported, updated, skipped, errors }
            });
        } catch (e) {
            console.error('[IMPORT-EXCEL]', e);
            res.status(500).json({ success: false, message: 'Gagal membaca file Excel: ' + e.message });
        }
    });
});

// POST - Create customer
router.post('/', async (req, res) => {
    const { name, email, phone, nik, address, package_id, router_id, pppoe_username, pppoe_password, isolation_date, billing_method, lat, lng, odp_id, technician_id } = req.body;
    try {
        const [result] = await pool.query(
            'INSERT INTO customers (name, email, phone, nik, address, package_id, router_id, pppoe_username, pppoe_password, isolation_date, billing_method, lat, lng, odp_id, technician_id, status) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)',
            [name, email || null, phone, nik || null, address, package_id || null, router_id || null, pppoe_username, pppoe_password, isolation_date || 20, billing_method || 'fixed', lat || null, lng || null, odp_id || null, technician_id || null, 'active']
        );
        const newCustomerId = result.insertId;

        // Add PPPoE secret to MikroTik if router is selected
        if (router_id && pppoe_username) {
            const [[routerData]] = await pool.query('SELECT * FROM routers WHERE id=?', [router_id]);
            if (routerData) {
                const [pkgs] = await pool.query('SELECT speed_limit FROM packages WHERE id=?', [package_id]);
                const profile = pkgs.length > 0 && pkgs[0].speed_limit ? pkgs[0].speed_limit : 'default';
                const result = await mikrotik.addPPPoESecret(routerData, pppoe_username, pppoe_password || '123456', profile);
                if (!result.success) {
                    console.log(`[MikroTik] Gagal tambah PPPoE: ${result.message}`);
                }
            }
        }

        // Notify Technician via Telegram
        if (technician_id) {
            const [[tech]] = await pool.query('SELECT username, telegram_id FROM users WHERE id = ?', [technician_id]);
            const [[pkg]] = await pool.query('SELECT name FROM packages WHERE id = ?', [package_id]);
            if (tech && tech.telegram_id) {
                await notifyTechnicianNewCustomer(pool, tech, {
                    name, phone, address, 
                    package_name: pkg ? pkg.name : '-',
                    pppoe_username
                });
            }
        }

        res.json({ success: true, message: 'Customer berhasil ditambahkan' });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

router.put('/:id', async (req, res) => {
    const { name, email, phone, nik, address, package_id, router_id, pppoe_username, pppoe_password, isolation_date, billing_method, lat, lng, odp_id, technician_id } = req.body;
    try {
        let query = 'UPDATE customers SET name=?, email=?, phone=?, nik=?, address=?, package_id=?, router_id=?, pppoe_username=?, isolation_date=?, billing_method=?, lat=?, lng=?, odp_id=?, technician_id=?, updated_at=NOW()';
        let values = [name, email || null, phone, nik || null, address, package_id || null, router_id || null, pppoe_username, isolation_date || 20, billing_method || 'fixed', lat || null, lng || null, odp_id || null, technician_id || null];
        
        if (pppoe_password) {
            query += ', pppoe_password=?';
            values.push(pppoe_password);
        }
        
        query += ' WHERE id=?';
        values.push(req.params.id);
        
        await pool.query(query, values);
        res.json({ success: true, message: 'Customer berhasil diperbarui' });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// DELETE - Delete customer
router.delete('/:id', async (req, res) => {
    try {
        // Remove PPPoE from MikroTik first
        const [[customer]] = await pool.query('SELECT c.*, r.* FROM customers c LEFT JOIN routers r ON c.router_id = r.id WHERE c.id=?', [req.params.id]);
        if (customer && customer.pppoe_username && customer.ip_address) {
            await mikrotik.removePPPoESecret(customer, customer.pppoe_username);
        }

        await pool.query('DELETE FROM customers WHERE id = ?', [req.params.id]);
        res.json({ success: true, message: 'Customer berhasil dihapus' });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// POST - Deactivate customer (berhenti berlangganan)
router.post('/:id/deactivate', async (req, res) => {
    try {
        const { reason } = req.body;
        const [[customer]] = await pool.query(
            'SELECT c.*, r.ip_address as r_ip, r.username as r_user, r.password as r_pass, r.port as r_port FROM customers c LEFT JOIN routers r ON c.router_id = r.id WHERE c.id=?',
            [req.params.id]
        );
        if (!customer) return res.status(404).json({ success: false, message: 'Customer tidak ditemukan' });
        if (customer.status === 'inactive') return res.json({ success: false, message: 'Customer sudah non-aktif' });

        // Set inactive in DB
        await pool.query(
            "UPDATE customers SET status='inactive', inactive_at=NOW(), inactive_reason=? WHERE id=?",
            [reason || null, req.params.id]
        );

        // Disable PPPoE on MikroTik (same as isolate)
        if (customer.pppoe_username && customer.r_ip) {
            const routerData = { ip_address: customer.r_ip, username: customer.r_user, password: customer.r_pass, port: customer.r_port };
            await mikrotik.disablePPPoESecret(routerData, customer.pppoe_username).catch(() => {});
        }

        res.json({ success: true, message: `Pelanggan ${customer.name} berhasil dinonaktifkan` });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// POST - Reactivate customer
router.post('/:id/reactivate', async (req, res) => {
    try {
        const [[customer]] = await pool.query(
            'SELECT c.*, r.ip_address as r_ip, r.username as r_user, r.password as r_pass, r.port as r_port FROM customers c LEFT JOIN routers r ON c.router_id = r.id WHERE c.id=?',
            [req.params.id]
        );
        if (!customer) return res.status(404).json({ success: false, message: 'Customer tidak ditemukan' });
        if (customer.status !== 'inactive') return res.json({ success: false, message: 'Customer bukan non-aktif' });

        await pool.query(
            "UPDATE customers SET status='active', inactive_at=NULL, inactive_reason=NULL WHERE id=?",
            [req.params.id]
        );

        // Re-enable PPPoE on MikroTik
        if (customer.pppoe_username && customer.r_ip) {
            const routerData = { ip_address: customer.r_ip, username: customer.r_user, password: customer.r_pass, port: customer.r_port };
            await mikrotik.enablePPPoESecret(routerData, customer.pppoe_username).catch(() => {});
        }

        res.json({ success: true, message: `Pelanggan ${customer.name} berhasil diaktifkan kembali` });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// POST - Isolate (also disable in MikroTik + send WA)
router.post('/:id/isolate', async (req, res) => {
    try {
        const [[customer]] = await pool.query(
            'SELECT c.*, r.ip_address as r_ip, r.username as r_user, r.password as r_pass, r.port as r_port FROM customers c LEFT JOIN routers r ON c.router_id = r.id WHERE c.id=?',
            [req.params.id]
        );
        if (!customer) return res.status(404).json({ success: false, message: 'Customer tidak ditemukan' });
        if (customer.status === 'inactive') return res.status(400).json({ success: false, message: 'Tidak bisa isolir: pelanggan sudah non-aktif' });

        const billingHelper = require('../helpers/billing');
        const { mikrotikOk } = await billingHelper.isolateCustomer(pool, customer);

        // Send WA notification (cek toggle setting wa_notif_isolir)
        const [[waNotifRow]] = await pool.query("SELECT setting_value FROM settings WHERE setting_key='wa_notif_isolir'").catch(() => [[null]]);
        if (!waNotifRow || waNotifRow.setting_value !== '0') {
            await notifyIsolation(pool, customer);
        }

        const mtInfo = !customer.pppoe_username ? ' (PPPoE tidak dikonfigurasi)' : !customer.r_ip ? ' (router tidak dikonfigurasi)' : mikrotikOk ? '' : ' (MikroTik gagal dihubungi)';
        res.json({ success: true, message: `Customer berhasil di-isolate${mtInfo}` });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// POST - Unisolate (also enable in MikroTik)
router.post('/:id/unisolate', async (req, res) => {
    try {
        const [[customer]] = await pool.query(
            'SELECT c.*, r.ip_address as r_ip, r.username as r_user, r.password as r_pass, r.port as r_port FROM customers c LEFT JOIN routers r ON c.router_id = r.id WHERE c.id=?',
            [req.params.id]
        );
        if (!customer) return res.status(404).json({ success: false, message: 'Customer tidak ditemukan' });

        await pool.query("UPDATE customers SET status='active' WHERE id=?", [req.params.id]);

        // Enable PPPoE on MikroTik
        let mikrotikOk = true;
        if (customer.pppoe_username && customer.r_ip) {
            const routerData = { ip_address: customer.r_ip, username: customer.r_user, password: customer.r_pass, port: customer.r_port };
            const result = await mikrotik.enablePPPoESecret(routerData, customer.pppoe_username);
            mikrotikOk = result.success;
            if (!result.success) console.log(`[MikroTik] Gagal unisolir ${customer.pppoe_username}: ${result.message}`);
        }

        const mtInfo = !customer.pppoe_username ? ' (PPPoE tidak dikonfigurasi, aktifkan manual di MikroTik)' : !customer.r_ip ? ' (router tidak dikonfigurasi, aktifkan manual di MikroTik)' : mikrotikOk ? ' & PPPoE diaktifkan di MikroTik' : ' (MikroTik gagal dihubungi, aktifkan manual)';
        res.json({ success: true, message: `Customer berhasil diaktifkan${mtInfo}` });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// GET - Pay process page
router.get('/:id/pay', async (req, res) => {
    try {
        const year = parseInt(req.query.year) || new Date().getFullYear();
        const [[customer]] = await pool.query(
            `SELECT c.*, p.name as package_name, p.price as package_price 
             FROM customers c LEFT JOIN packages p ON c.package_id = p.id 
             WHERE c.id = ?`, [req.params.id]
        );
        if (!customer) return res.redirect('/customers');

        const [paidRows] = await pool.query(
            "SELECT MONTH(due_date) as m FROM invoices WHERE customer_id=? AND YEAR(due_date)=? AND status='paid'",
            [req.params.id, year]
        );
        const paidMonths = paidRows.map(r => r.m);

        const [payHistory] = await pool.query(
            "SELECT * FROM invoices WHERE customer_id=? AND status='paid' ORDER BY due_date DESC LIMIT 6",
            [req.params.id]
        );

        res.render('pay_process', { user: req.session, customer, paidMonths, payHistory, currentYear: year, currentPage: 'customers' });
    } catch (e) {
        console.error(e);
        res.status(500).send(e.message);
    }
});

// POST - Process payment for selected months
router.post('/:id/pay', async (req, res) => {
    const { months, year } = req.body;
    try {
        if (!months || months.length === 0) {
            return res.json({ success: false, message: 'Pilih minimal 1 bulan' });
        }
        const [[customer]] = await pool.query(
            `SELECT c.*, p.price as package_price,
                    r.ip_address as r_ip, r.username as r_user, r.password as r_pass, r.port as r_port
             FROM customers c
             LEFT JOIN packages p ON c.package_id = p.id
             LEFT JOIN routers r ON c.router_id = r.id
             WHERE c.id = ?`,
            [req.params.id]
        );
        if (!customer) return res.json({ success: false, message: 'Pelanggan tidak ditemukan' });

        let count = 0;
        let totalAmount = 0;
        for (const m of months) {
            const day = customer.isolation_date || 20;
            const dueDate = `${year}-${String(m).padStart(2,'0')}-${String(day).padStart(2,'0')}`;
            
            const [[existing]] = await pool.query(
                "SELECT id FROM invoices WHERE customer_id=? AND MONTH(due_date)=? AND YEAR(due_date)=? AND status='unpaid'",
                [req.params.id, m, year]
            );

            if (existing) {
                await pool.query("UPDATE invoices SET status='paid', paid_at=NOW(), payment_method=? WHERE id=?", [req.body.payment_method || 'Manual', existing.id]);
            } else {
                await pool.query(
                    "INSERT INTO invoices (customer_id, package_id, amount, due_date, status, paid_at, payment_method) VALUES (?,?,?,?,'paid',NOW(),?)",
                    [req.params.id, customer.package_id, customer.package_price || 0, dueDate, req.body.payment_method || 'Manual']
                );
            }
            totalAmount += parseFloat(customer.package_price || 0);
            count++;
        }

        // Unisolate + enable PPPoE + notif WA + rolling billing (helper terpusat)
        const billingHelper = require('../helpers/billing');
        if (customer) {
            await billingHelper.activateAfterPayment(pool, customer);
            await notifyPaymentReceived(pool, customer, totalAmount);
            await billingHelper.applyRollingBilling(pool, customer);
        }

        res.json({ success: true, message: `Pembayaran ${count} bulan berhasil diproses. Pelanggan diaktifkan kembali.` });
    } catch (e) {
        console.error(e);
        res.status(500).json({ success: false, message: e.message });
    }
});

// POST /:id/mark-installed — tandai pelanggan sudah terpasang
router.post('/:id/mark-installed', async (req, res) => {
    try {
        await pool.query(
            "UPDATE customers SET installation_status='completed' WHERE id=?",
            [req.params.id]
        );
        res.json({ success: true, message: 'Status instalasi diperbarui' });
    } catch(e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// POST /:id/send-wa — kirim pesan WA manual ke pelanggan via WA lokal
router.post('/:id/send-wa', async (req, res) => {
    try {
        const { message } = req.body;
        const [[cust]] = await pool.query('SELECT id, name, phone FROM customers WHERE id=?', [req.params.id]);
        if (!cust) return res.status(404).json({ success: false, message: 'Pelanggan tidak ditemukan' });
        if (!cust.phone) return res.json({ success: false, message: 'Pelanggan tidak memiliki nomor telepon' });

        const { sendWhatsApp, getSettings } = require('../helpers/notification');

        let finalMsg = message;
        if (!finalMsg) {
            // Pesan default jika tidak ada body
            const s = await getSettings(pool, ['company_name']);
            finalMsg = `Halo ${cust.name}, ada yang bisa kami bantu? - ${s.company_name || 'Dino-Bill ISP'}`;
        }

        const result = await sendWhatsApp(pool, cust.phone, finalMsg);
        if (result.success) {
            res.json({ success: true, message: `Pesan WA berhasil dikirim ke ${cust.name}` });
        } else {
            res.json({ success: false, message: 'Gagal kirim WA: ' + result.message });
        }
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

module.exports = router;
