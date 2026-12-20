const express = require('express');
const router = express.Router();
const axios = require('axios');
let pool;

router.setPool = (dbPool) => { pool = dbPool; };

// Helper to get ACS settings
async function getACSSettings() {
    const [rows] = await pool.query("SELECT * FROM settings WHERE setting_key IN ('acs_url', 'acs_user', 'acs_pass', 'acs_vparams', 'acs_path_pppoe', 'acs_path_ip', 'acs_online_threshold')");
    const s = {};
    rows.forEach(r => s[r.setting_key] = r.setting_value);
    return s;
}

function getAxiosConfig(s) {
    return {
        timeout: 15000,
        auth: s.acs_user ? { username: s.acs_user, password: s.acs_pass } : undefined
    };
}

// Cache perangkat GenieACS di memori selama 60 detik agar paging cepat & tidak membebani server ACS
const _acsCache = { ts: 0, url: '', devices: [], online: false };
const ACS_CACHE_TTL_MS = 60 * 1000;

async function fetchACSDevices(s, forceRefresh = false) {
    const vParams = s.acs_vparams ? s.acs_vparams.split(/\r?\n/).filter(p => p.trim()) : [];
    const acsOnlineThreshold = parseInt(s.acs_online_threshold, 10) || 15;
    const acsThresholdMs     = acsOnlineThreshold * 60 * 1000;

    if (!s.acs_url) {
        return { devices: [], acsOnline: false, vParams, acsOnlineThreshold };
    }

    if (!forceRefresh && _acsCache.url === s.acs_url && (Date.now() - _acsCache.ts) < ACS_CACHE_TTL_MS) {
        return { devices: _acsCache.devices, acsOnline: _acsCache.online, vParams, acsOnlineThreshold };
    }

    let devices = [];
    let acsOnline = false;
    try {
        let projection = '_id,_lastInform,_deviceId._Manufacturer,_deviceId._ProductClass,_deviceId._SerialNumber';
        const pppoePaths = [
            s.acs_path_pppoe,
            'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.Username',
            'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.2.WANPPPConnection.1.Username',
            'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.2.Username',
            'VirtualParameters.PPPoEUser',
            'VirtualParameters.pppUsername',
            'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANIPConnection.1.Username'
        ].filter(Boolean);
        const commonPaths = [
            ...pppoePaths,
            s.acs_path_ip || 'VirtualParameters.IPAddress',
            'VirtualParameters.userconnected',
            'InternetGatewayDevice.LANDevice.1.Hosts.HostNumberOfEntries',
            'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.ExternalIPAddress',
            'InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANIPConnection.1.ExternalIPAddress'
        ];
        projection += ',' + [...new Set(commonPaths)].join(',');
        if (vParams.length > 0) projection += ',' + vParams.join(',');

        const isIPv4 = (v) => /^(\d{1,3}\.){3}\d{1,3}$/.test(String(v || '').trim());

        const response = await axios.get(`${s.acs_url}/devices`, {
            ...getAxiosConfig(s),
            params: { projection }
        });
        acsOnline = true;
        if (Array.isArray(response.data)) {
            devices = response.data.map(d => {
                const getVal = (path) => {
                    if (!path) return null;
                    const parts = path.split('.');
                    let val = d;
                    for (const part of parts) {
                        val = (val && val[part]) ? val[part] : undefined;
                    }
                    return (val && typeof val === 'object' && '_value' in val) ? val._value : val;
                };
                // Prioritaskan username PPPoE asli (bukan string IP)
                let pppoeUser = null;
                let pppoeFallback = null;
                for (const p of [...new Set(pppoePaths)]) {
                    const v = getVal(p);
                    if (v !== null && v !== undefined && String(v).trim() !== '') {
                        const sVal = String(v).trim();
                        if (!isIPv4(sVal)) { pppoeUser = sVal; break; }
                        if (!pppoeFallback) pppoeFallback = sVal;
                    }
                }
                if (!pppoeUser) pppoeUser = pppoeFallback;

                const ucRaw = getVal('VirtualParameters.userconnected') ?? getVal('InternetGatewayDevice.LANDevice.1.Hosts.HostNumberOfEntries');
                const device = {
                    id: d._id,
                    sn: (d._deviceId && d._deviceId._SerialNumber) ? d._deviceId._SerialNumber : d._id,
                    manufacturer: (d._deviceId && d._deviceId._Manufacturer) ? d._deviceId._Manufacturer : 'Unknown',
                    product_class: (d._deviceId && d._deviceId._ProductClass) ? d._deviceId._ProductClass : 'ONT',
                    last_inform: d._lastInform || null,
                    isOnline: d._lastInform ? (Date.now() - new Date(d._lastInform).getTime() < acsThresholdMs) : false,
                    pppoe_user: pppoeUser || '-',
                    ip_address: getVal(s.acs_path_ip) || getVal('VirtualParameters.IPAddress') || getVal('InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANPPPConnection.1.ExternalIPAddress') || getVal('InternetGatewayDevice.WANDevice.1.WANConnectionDevice.1.WANIPConnection.1.ExternalIPAddress') || '-',
                    user_connected: (ucRaw !== null && ucRaw !== undefined && String(ucRaw).trim() !== '') ? String(ucRaw).trim() : null,
                    vparams: {}
                };
                vParams.forEach(p => { device.vparams[p] = getVal(p); });
                return device;
            });
        }
        _acsCache.ts = Date.now();
        _acsCache.url = s.acs_url;
        _acsCache.devices = devices;
        _acsCache.online = true;
    } catch (err) {
        console.error("ACS API unreachable:", err.message);
        _acsCache.online = false;
    }

    return { devices, acsOnline, vParams, acsOnlineThreshold };
}

function paginateDevices(allDevices, page, perPage, search, status) {
    let filtered = allDevices;
    const q = String(search || '').trim().toLowerCase();
    if (q) {
        filtered = filtered.filter(d =>
            String(d.sn || '').toLowerCase().includes(q) ||
            String(d.pppoe_user || '').toLowerCase().includes(q) ||
            String(d.ip_address || '').toLowerCase().includes(q) ||
            String(d.manufacturer || '').toLowerCase().includes(q)
        );
    }
    if (status === 'online') filtered = filtered.filter(d => d.isOnline);
    else if (status === 'offline') filtered = filtered.filter(d => !d.isOnline);

    const total = filtered.length;
    const totalPages = Math.max(1, Math.ceil(total / perPage));
    const safePage = Math.min(Math.max(1, page), totalPages);
    const offset = (safePage - 1) * perPage;
    return {
        rows: filtered.slice(offset, offset + perPage),
        page: safePage,
        perPage,
        total,
        totalPages
    };
}

// GET /acs (dengan paging 50 device/halaman)
router.get('/', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const perPage = 50;
        const search = req.query.search || '';
        const status = req.query.status || '';
        const forceRefresh = req.query.refresh === '1';

        const s = await getACSSettings();
        const { devices: allDevices, acsOnline, vParams, acsOnlineThreshold } = await fetchACSDevices(s, forceRefresh);
        const paged = paginateDevices(allDevices, page, perPage, search, status);

        res.render('acs', {
            user: req.session,
            devices: paged.rows,
            totalDevices: allDevices.length,
            onlineCount: allDevices.filter(d => d.isOnline).length,
            offlineCount: allDevices.filter(d => !d.isOnline).length,
            pagination: { total: paged.total, page: paged.page, perPage: paged.perPage, totalPages: paged.totalPages },
            search,
            status,
            acsOnline,
            acsUrl: s.acs_url || '',
            vParams,
            acsOnlineThreshold,
            currentPage: 'acs'
        });
    } catch (err) {
        console.error(err);
        res.render('acs', {
            user: req.session,
            devices: [],
            totalDevices: 0,
            onlineCount: 0,
            offlineCount: 0,
            pagination: { total: 0, page: 1, perPage: 50, totalPages: 1 },
            search: '',
            status: '',
            acsOnline: false,
            acsUrl: '',
            vParams: [],
            acsOnlineThreshold: 15,
            currentPage: 'acs'
        });
    }
});

// GET /acs/api/list — Auto-load paging endpoint
router.get('/api/list', async (req, res) => {
    try {
        const page = Math.max(1, parseInt(req.query.page, 10) || 1);
        const perPage = Math.min(100, Math.max(20, parseInt(req.query.perPage, 10) || 50));
        const search = req.query.search || '';
        const status = req.query.status || '';
        const s = await getACSSettings();
        const { devices: allDevices, vParams } = await fetchACSDevices(s, false);
        const paged = paginateDevices(allDevices, page, perPage, search, status);
        res.json({ success: true, ...paged, vParams });
    } catch (err) {
        res.status(500).json({ success: false, message: err.message });
    }
});

// POST /acs/api/reboot/:deviceId — Reboot device
router.post('/api/reboot/:deviceId', async (req, res) => {
    try {
        const s = await getACSSettings();
        if (!s.acs_url) return res.json({ success: false, message: 'ACS URL belum dikonfigurasi' });

        const deviceId = decodeURIComponent(req.params.deviceId);
        await axios.post(
            `${s.acs_url}/devices/${encodeURIComponent(deviceId)}/tasks`,
            { name: 'reboot' },
            { ...getAxiosConfig(s), params: { connection_request: '' } }
        );
        res.json({ success: true, message: `Perintah reboot dikirim ke ${deviceId}` });
    } catch (e) {
        const errorData = (e.response && e.response.data) ? e.response.data : e.message;
        res.json({ success: false, message: `Gagal: ${errorData}` });
    }
});

// POST /acs/api/refresh/:deviceId — Refresh device parameters
router.post('/api/refresh/:deviceId', async (req, res) => {
    try {
        const s = await getACSSettings();
        if (!s.acs_url) return res.json({ success: false, message: 'ACS URL belum dikonfigurasi' });

        const deviceId = decodeURIComponent(req.params.deviceId);
        await axios.post(
            `${s.acs_url}/devices/${encodeURIComponent(deviceId)}/tasks`,
            { name: 'refreshObject', objectName: '' },
            { ...getAxiosConfig(s), params: { connection_request: '' } }
        );
        res.json({ success: true, message: `Refresh parameter dikirim ke ${deviceId}` });
    } catch (e) {
        const errorData = (e.response && e.response.data) ? e.response.data : e.message;
        res.json({ success: false, message: `Gagal: ${errorData}` });
    }
});

// POST /acs/api/factory-reset/:deviceId — Factory reset device
router.post('/api/factory-reset/:deviceId', async (req, res) => {
    try {
        const s = await getACSSettings();
        if (!s.acs_url) return res.json({ success: false, message: 'ACS URL belum dikonfigurasi' });

        const deviceId = decodeURIComponent(req.params.deviceId);
        await axios.post(
            `${s.acs_url}/devices/${encodeURIComponent(deviceId)}/tasks`,
            { name: 'factoryReset' },
            { ...getAxiosConfig(s), params: { connection_request: '' } }
        );
        res.json({ success: true, message: `Factory reset dikirim ke ${deviceId}` });
    } catch (e) {
        const errorData = (e.response && e.response.data) ? e.response.data : e.message;
        res.json({ success: false, message: `Gagal: ${errorData}` });
    }
});

// GET /acs/api/wifi/:deviceId — Fetch current WiFi SSID values
router.get('/api/wifi/:deviceId', async (req, res) => {
    try {
        const s = await getACSSettings();
        if (!s.acs_url) return res.json({ success: false, message: 'ACS URL belum dikonfigurasi' });

        const deviceId = decodeURIComponent(req.params.deviceId);
        // Accept optional custom paths via query, fallback to defaults
        const pathSsid24 = req.query.pathSsid24 || 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.SSID';
        const pathPass24 = req.query.pathPass24 || 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.PreSharedKey.1.PreSharedKey';
        const pathSsid5  = req.query.pathSsid5  || 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.SSID';
        const pathPass5  = req.query.pathPass5  || 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.PreSharedKey.1.PreSharedKey';

        // Also try alternate password paths (KeyPassphrase variant used by some vendors)
        const altPass24 = 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.1.KeyPassphrase';
        const altPass5  = 'InternetGatewayDevice.LANDevice.1.WLANConfiguration.5.KeyPassphrase';

        const allPaths = [...new Set([pathSsid24, pathPass24, pathSsid5, pathPass5, altPass24, altPass5])];
        const projection = `_id,${allPaths.join(',')}`;

        const response = await axios.get(`${s.acs_url}/devices`, {
            ...getAxiosConfig(s),
            params: { query: JSON.stringify({ _id: deviceId }), projection }
        });

        if (!Array.isArray(response.data) || response.data.length === 0)
            return res.json({ success: false, message: 'Perangkat tidak ditemukan' });

        const d = response.data[0];
        const getVal = (path) => {
            const parts = path.split('.');
            let val = d;
            for (const part of parts) { val = (val && val[part]) ? val[part] : undefined; }
            return (val && typeof val === 'object' && '_value' in val) ? val._value : (val || '');
        };
        // Use first non-empty value between primary and alternate path
        const resolvePass = (primary, alt) => getVal(primary) || getVal(alt);

        res.json({
            success: true,
            ssid24: getVal(pathSsid24),
            pass24: resolvePass(pathPass24, altPass24),
            ssid5:  getVal(pathSsid5),
            pass5:  resolvePass(pathPass5, altPass5)
        });
    } catch (e) {
        const errorData = (e.response && e.response.data) ? e.response.data : e.message;
        res.json({ success: false, message: `Gagal: ${errorData}` });
    }
});

// POST /acs/api/wifi/:deviceId — Set WiFi SSID / Password via setParameterValues
router.post('/api/wifi/:deviceId', async (req, res) => {
    try {
        const s = await getACSSettings();
        if (!s.acs_url) return res.json({ success: false, message: 'ACS URL belum dikonfigurasi' });

        const deviceId = decodeURIComponent(req.params.deviceId);
        const { params } = req.body; // [[path, value, xsdType], ...]

        if (!params || !Array.isArray(params) || params.length === 0)
            return res.json({ success: false, message: 'Tidak ada parameter yang dikirim' });

        // Basic path validation — only allow IGD WiFi paths
        for (const p of params) {
            if (!Array.isArray(p) || !p[0] || !p[1])
                return res.json({ success: false, message: 'Format parameter tidak valid' });
            if (!/^InternetGatewayDevice\.LANDevice\.\d+\.WLANConfiguration\.\d+\./i.test(p[0]))
                return res.json({ success: false, message: `Path tidak diizinkan: ${p[0]}` });
        }

        await axios.post(
            `${s.acs_url}/devices/${encodeURIComponent(deviceId)}/tasks`,
            {
                name: 'setParameterValues',
                parameterValues: params.map(p => [p[0], p[1], p[2] || 'xsd:string'])
            },
            { ...getAxiosConfig(s), params: { connection_request: '' } }
        );
        res.json({ success: true, message: 'Konfigurasi WiFi berhasil dikirim ke perangkat.' });
    } catch (e) {
        const errorData = (e.response && e.response.data) ? JSON.stringify(e.response.data) : e.message;
        res.json({ success: false, message: `Gagal: ${errorData}` });
    }
});

// DELETE /acs/api/device/:deviceId — Delete device from ACS
router.delete('/api/device/:deviceId', async (req, res) => {
    try {
        const s = await getACSSettings();
        if (!s.acs_url) return res.json({ success: false, message: 'ACS URL belum dikonfigurasi' });

        const deviceId = decodeURIComponent(req.params.deviceId);
        await axios.delete(
            `${s.acs_url}/devices/${encodeURIComponent(deviceId)}`,
            getAxiosConfig(s)
        );
        res.json({ success: true, message: `Device ${deviceId} dihapus dari ACS` });
    } catch (e) {
        const errorData = (e.response && e.response.data) ? e.response.data : e.message;
        res.json({ success: false, message: `Gagal: ${errorData}` });
    }
});

module.exports = router;
