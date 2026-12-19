/**
 * Reusable Auto-Load Pagination (Infinite Scroll + fallback button)
 * Usage:
 *   initAutoLoad({
 *     sentinel: '#autoLoadSentinel',
 *     tbody: '#tableBody',
 *     statusEl: '#autoLoadStatus',
 *     buttonEl: '#autoLoadBtn',
 *     page: 1,
 *     totalPages: 10,
 *     total: 200,
 *     fetchPage: async (nextPage) => ({ rows: [], page, totalPages, total }),
 *     renderRow: (row, index) => '<tr>...</tr>'
 *   });
 */
window.initAutoLoad = function initAutoLoad(opts) {
    const sentinel = typeof opts.sentinel === 'string' ? document.querySelector(opts.sentinel) : opts.sentinel;
    const tbody    = typeof opts.tbody === 'string' ? document.querySelector(opts.tbody) : opts.tbody;
    const statusEl = typeof opts.statusEl === 'string' ? document.querySelector(opts.statusEl) : opts.statusEl;
    const buttonEl = typeof opts.buttonEl === 'string' ? document.querySelector(opts.buttonEl) : opts.buttonEl;

    if (!sentinel || !tbody) return;

    let currentPage = Number(opts.page) || 1;
    let totalPages  = Number(opts.totalPages) || 1;
    let total       = Number(opts.total) || 0;
    let loading     = false;

    const loadedCount = () => tbody.querySelectorAll('tr[data-autoload-row], tr:not([data-empty])').length;

    const updateUI = () => {
        if (currentPage >= totalPages) {
            if (buttonEl) buttonEl.style.display = 'none';
            if (statusEl) {
                statusEl.textContent = total > 0
                    ? `Semua data sudah ditampilkan (${total})`
                    : '';
            }
        } else {
            if (buttonEl) {
                buttonEl.style.display = 'inline-flex';
                buttonEl.disabled = loading;
                buttonEl.textContent = loading ? '⏳ Memuat data...' : 'Muat Lebih Banyak';
            }
            if (statusEl) {
                statusEl.textContent = loading
                    ? 'Memuat halaman berikutnya...'
                    : `Menampilkan ${loadedCount()} dari ${total} data (scroll ke bawah untuk memuat otomatis)`;
            }
        }
    };

    const loadNext = async () => {
        if (loading || currentPage >= totalPages) return;
        loading = true;
        updateUI();
        try {
            const nextPage = currentPage + 1;
            const data = await opts.fetchPage(nextPage);
            if (!data || !Array.isArray(data.rows)) {
                loading = false;
                updateUI();
                return;
            }
            const startIdx = loadedCount();
            const html = data.rows.map((row, idx) => opts.renderRow(row, startIdx + idx)).join('');
            if (html) tbody.insertAdjacentHTML('beforeend', html);

            currentPage = Number(data.page) || nextPage;
            totalPages  = Number(data.totalPages) || totalPages;
            total       = Number(data.total) || total;

            if (typeof opts.onLoaded === 'function') opts.onLoaded(data);
        } catch (err) {
            console.error('[autoLoad] error:', err);
            if (statusEl) statusEl.textContent = 'Gagal memuat data berikutnya. Klik tombol untuk coba lagi.';
        } finally {
            loading = false;
            updateUI();
        }
    };

    if (buttonEl) {
        buttonEl.addEventListener('click', loadNext);
    }

    updateUI();

    if ('IntersectionObserver' in window) {
        const observer = new IntersectionObserver((entries) => {
            if (entries.some((e) => e.isIntersecting)) {
                loadNext();
            }
        }, { rootMargin: '250px 0px' });
        observer.observe(sentinel);
    }
};

window.escapeHtml = function escapeHtml(val) {
    return String(val ?? '')
        .replace(/&/g, '&amp;')
        .replace(/</g, '&lt;')
        .replace(/>/g, '&gt;')
        .replace(/"/g, '&quot;')
        .replace(/'/g, '&#39;');
};
