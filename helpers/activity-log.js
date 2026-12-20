/**
 * Helper pencatatan log akses & aktivitas user.
 * Aman (fire-and-forget), tidak pernah menggagalkan request utama,
 * dan TIDAK menyimpan password/secret.
 */

function getClientIp(req) {
    const fwd = req.headers && req.headers['x-forwarded-for'];
    if (fwd) return String(fwd).split(',')[0].trim().slice(0, 64);
    return String(req.ip || (req.socket && req.socket.remoteAddress) || '').slice(0, 64);
}

function getActionLabel(method, path) {
    const m = String(method || '').toUpperCase();
    const p = String(path || '');
    if (m === 'DELETE') return 'DELETE';
    if (m === 'PUT' || m === 'PATCH') return 'UPDATE';
    if (p.includes('/validate')) return 'VALIDATE';
    if (p.includes('/finish')) return 'FINISH_INTERN';
    if (p.includes('/import')) return 'IMPORT';
    if (p.includes('/system/update')) return 'SYSTEM_UPDATE';
    if (p.includes('/checkin')) return 'CHECKIN';
    if (p.includes('/change-password')) return 'CHANGE_PASSWORD';
    if (p.includes('/profile/update')) return 'UPDATE_PROFILE';
    if (p.includes('/reboot')) return 'REBOOT';
    if (p.includes('/factory-reset')) return 'FACTORY_RESET';
    if (p.includes('/sync')) return 'SYNC';
    if (p.includes('/isolate') || p.includes('/deactivate')) return 'ISOLATE';
    if (p.includes('/reactivate') || p.includes('/unisolate')) return 'ACTIVATE';
    if (m === 'POST') return 'CREATE';
    return m || 'ACCESS';
}

function buildDescription(method, path) {
    const m = String(method || '').toUpperCase();
    const cleanPath = String(path || '').split('?')[0];
    const moduleMap = [
        ['/customers', 'Pelanggan'],
        ['/billing', 'Billing / Invoice'],
        ['/packages', 'Paket Internet'],
        ['/expenses', 'Dana Operasional'],
        ['/inventory', 'Inventaris'],
        ['/mikrotik', 'MikroTik'],
        ['/olt', 'OLT'],
        ['/acs', 'GenieACS'],
        ['/fo', 'Infrastruktur FO'],
        ['/ip-monitor', 'IP Monitor'],
        ['/tickets', 'Tiket Gangguan'],
        ['/attendance', 'Presensi'],
        ['/interns', 'Manajemen Magang'],
        ['/intern', 'Portal Magang'],
        ['/settings', 'Pengaturan'],
        ['/profile', 'Profil Saya'],
        ['/wa', 'WhatsApp'],
        ['/sla', 'SLA Monitor'],
        ['/activity-logs', 'Log Aktivitas'],
        ['/api/system/update', 'Update Sistem']
    ];
    let mod = cleanPath;
    for (const [prefix, label] of moduleMap) {
        if (cleanPath === prefix || cleanPath.startsWith(prefix + '/')) {
            mod = `${label} (${cleanPath})`;
            break;
        }
    }
    return `${m} ${mod}`;
}

async function logActivity(pool, req, opts = {}) {
    if (!pool) return;
    try {
        const userId   = opts.userId !== undefined ? opts.userId : (req && req.session ? req.session.userId || null : null);
        const username = opts.username !== undefined ? opts.username : (req && req.session ? req.session.username || null : null);
        const role     = opts.role !== undefined ? opts.role : (req && req.session ? req.session.role || null : null);
        const method   = String(opts.method || (req && req.method) || '').slice(0, 10);
        const reqPath  = String(opts.path || (req && (req.originalUrl || req.path)) || '').split('?')[0].slice(0, 255);
        const action   = String(opts.action || getActionLabel(method, reqPath)).slice(0, 60);
        const desc     = String(opts.description || buildDescription(method, reqPath)).slice(0, 1000);
        const ip       = req ? getClientIp(req) : null;
        const ua       = req && req.headers ? String(req.headers['user-agent'] || '').slice(0, 255) : null;
        const status   = opts.statusCode !== undefined ? parseInt(opts.statusCode, 10) || null : null;

        await pool.query(
            `INSERT INTO activity_logs
             (user_id, username, role, action, method, path, description, ip_address, user_agent, status_code)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
            [userId, username, role, action, method, reqPath, desc, ip, ua, status]
        );
    } catch (e) {
        // Jangan pernah mengganggu alur utama aplikasi
        console.error('[ACTIVITY-LOG] error:', e.message);
    }
}

function createActivityMiddleware(getPool) {
    const skipPrefixes = [
        '/login',
        '/magang/login',
        '/logout',
        '/auth/google',
        '/api/xendit/callback',
        '/api/tripay/callback',
        '/portal/',
        '/css/',
        '/js/',
        '/uploads/',
        '/favicon'
    ];
    const skipExact = ['/activity-logs/api/cleanup'];

    return (req, res, next) => {
        const m = req.method.toUpperCase();
        if (!['POST', 'PUT', 'PATCH', 'DELETE'].includes(m)) return next();

        const rawPath = String(req.originalUrl || req.path || '').split('?')[0];
        if (skipExact.includes(rawPath)) return next();
        if (skipPrefixes.some(p => rawPath.startsWith(p))) return next();

        res.on('finish', () => {
            if (!req.session || !req.session.userId) return;
            const pool = getPool();
            if (!pool) return;
            logActivity(pool, req, {
                method: m,
                path: rawPath,
                statusCode: res.statusCode
            });
        });
        next();
    };
}

module.exports = { logActivity, createActivityMiddleware, getClientIp };
