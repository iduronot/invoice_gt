const express = require('express');
const router = express.Router();
let pool;
router.setPool = (p) => { pool = p; };

function buildFilter(query) {
    const conds = [];
    const params = [];

    const search   = String(query.search || '').trim();
    const role     = String(query.role || '').trim();
    const action   = String(query.action || '').trim();
    const dateFrom = String(query.dateFrom || '').trim();
    const dateTo   = String(query.dateTo || '').trim();

    if (search) {
        conds.push('(username LIKE ? OR description LIKE ? OR path LIKE ? OR ip_address LIKE ?)');
        params.push(`%${search}%`, `%${search}%`, `%${search}%`, `%${search}%`);
    }
    if (role && role !== 'all') {
        conds.push('role = ?');
        params.push(role);
    }
    if (action && action !== 'all') {
        conds.push('action = ?');
        params.push(action);
    }
    if (dateFrom) {
        conds.push('DATE(created_at) >= ?');
        params.push(dateFrom);
    }
    if (dateTo) {
        conds.push('DATE(created_at) <= ?');
        params.push(dateTo);
    }

    return {
        where: conds.length ? 'WHERE ' + conds.join(' AND ') : '',
        params,
        filters: { search, role, action, dateFrom, dateTo }
    };
}

// GET /activity-logs — halaman audit log akses & aktivitas user
router.get('/', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const perPage = 40;
        const offset = (page - 1) * perPage;
        const { where, params, filters } = buildFilter(req.query);

        const [logs] = await pool.query(
            `SELECT * FROM activity_logs ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
            [...params, perPage, offset]
        );
        const [[{ total }]] = await pool.query(
            `SELECT COUNT(*) AS total FROM activity_logs ${where}`,
            params
        );
        const [[stats]] = await pool.query(`
            SELECT
                COUNT(*) AS total_all,
                SUM(DATE(created_at) = CURDATE()) AS today_all,
                SUM(DATE(created_at) = CURDATE() AND action = 'LOGIN_SUCCESS') AS today_login_ok,
                SUM(DATE(created_at) = CURDATE() AND action = 'LOGIN_FAILED') AS today_login_fail
            FROM activity_logs
        `);
        const [actions] = await pool.query(
            'SELECT DISTINCT action FROM activity_logs ORDER BY action ASC'
        );

        res.render('activity_logs', {
            user: req.session,
            logs,
            stats: stats || {},
            actions: actions.map(a => a.action),
            filters,
            pagination: {
                total,
                page,
                perPage,
                totalPages: Math.max(1, Math.ceil(total / perPage))
            },
            currentPage: 'activity_logs'
        });
    } catch (e) {
        console.error('[ACTIVITY-LOGS]', e);
        res.status(500).send('Database error: ' + e.message);
    }
});

// GET /activity-logs/api/list — auto-load paging endpoint
router.get('/api/list', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const perPage = Math.min(100, Math.max(20, parseInt(req.query.perPage, 10) || 40));
        const offset = (page - 1) * perPage;
        const { where, params } = buildFilter(req.query);

        const [rows] = await pool.query(
            `SELECT * FROM activity_logs ${where} ORDER BY created_at DESC, id DESC LIMIT ? OFFSET ?`,
            [...params, perPage, offset]
        );
        const [[{ total }]] = await pool.query(
            `SELECT COUNT(*) AS total FROM activity_logs ${where}`,
            params
        );

        res.json({
            success: true,
            rows,
            page,
            perPage,
            total,
            totalPages: Math.max(1, Math.ceil(total / perPage))
        });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

// POST /activity-logs/api/cleanup — bersihkan log lama (> N hari, min 7 hari)
router.post('/api/cleanup', async (req, res) => {
    try {
        const days = Math.max(7, parseInt(req.body.days, 10) || 90);
        const [result] = await pool.query(
            'DELETE FROM activity_logs WHERE created_at < DATE_SUB(NOW(), INTERVAL ? DAY)',
            [days]
        );
        res.json({
            success: true,
            message: `Berhasil membersihkan ${result.affectedRows} log lebih lama dari ${days} hari.`
        });
    } catch (e) {
        res.status(500).json({ success: false, message: e.message });
    }
});

module.exports = router;
